import { T } from './text.js';
import { LAYOUTS, layoutById, cylinders, crankPins, firingOrder, intervals, evenFire, balance } from './layouts.js';
import { SIMPLE_DEFAULT, design, toSpec, release, PIPES, HUMS } from './designer.js';
import { CARS, CHECKED, carById, startOf, aidsOf } from './cars.js';
import { SECTIONS, PARAM, PRESETS, LIVE, RETUNE } from './params.js';
import { Audio, wasmBytes, wav, zip } from './audio.js';
import { Panel, accentOf, lookOf } from './panel.js';
import { Car, carFrom } from './car.js';
import { Tyres } from './tyres.js';
import { Lock, STOPS } from './key.js';
import { Bar } from './bars.js';
import { toEngine, fromEngine } from './loop.js';
import { lines, waveMap, ring, color, fit } from './plots.js';

const $ = id => document.getElementById(id), KEY = 'eaenginesim.1', OLD = 'scoppio.1';      // the first name of the project: what was saved then is still good
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) { const v = props[k]; if (k === 'on') for (const n in v) e.addEventListener(n, v[n]); else if (k === 'html') e.innerHTML = v; else if (k === 'data') Object.assign(e.dataset, v); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); } e.append(...kids.flat().filter(x => x != null && x !== false)); return e; };
const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD)) || {}; } catch { return {}; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window */ } } };

// ---------------------------------------------------------------- state
const saved = store.get();
let mode = saved.mode || 'simple', garage = saved.garage || [];
const clone = o => JSON.parse(JSON.stringify(o));
const carState = c => ({ name: '', simple: clone(c.simple), over: {}, preset: null, car: c.id });
// Cars saved by an older version get today's calibration; the exhaust and the changes made by hand stay.
const DATA = 8, renew = s => { const c = s && s.car && carById(s.car); if (!c) return s; const n = carState(c); return { ...s, simple: { ...n.simple, exhaust: s.simple.exhaust || n.simple.exhaust }, over: s.over || {} }; };
if (saved.data !== DATA) { if (saved.state) saved.state = renew(saved.state); garage = garage.map(renew); }
let state = saved.state || carState(carById('porsche-911-gt3-rs'));
let spec = toSpec(state), hist = [], future = [];
const mix = Object.assign({ ex: 1, in: 0.7, me: 0.45, bo: 1, vol: 0.8, place: 'open', rev: 1 }, saved.mix);
const road = Object.assign({ surface: 'asphalt', down: 60, wind: 0, height: 0, auto: true, tc: true, lc: true, tyres: 50, aid: { slide: 2, lift: 2, engine: 1, map: 1, pit: false } }, saved.road), down = c => Math.round(c.down * 0.6 * 55.56 * 55.56 / 9.81 / 20) * 20; road.aid = { slide: 2, lift: 2, engine: 1, map: 1, ...road.aid, pit: false }; if (!saved.road && state.car) road.down = down(carById(state.car));      // downforce in kg at 200 km/h, head wind in km/h, metres above the sea
const t = (k, v = {}) => { let s = T[k] ?? k; if (typeof s === 'string') for (const n in v) s = s.replace(`{${n}}`, v[n]); return s; };
const nf = (v, d = 0) => (Number.isFinite(v) && Math.abs(v) >= 0.5 * 10 ** -d ? v : 0).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: true });
const PSK = () => 1.34102;          // kW to hp
const theCar = () => (state.car ? carById(state.car) : null), carName = c => `${c.brand} ${c.model}`;
const isStock = () => { const c = theCar(); return !!c && !Object.keys(state.over).length && JSON.stringify(state.simple) === JSON.stringify(c.simple); };
const engineName = () => state.name || (theCar() ? carName(theCar()) + (isStock() ? '' : `, ${t('carMod')}`) : null) || (state.preset != null && PRESETS[state.preset] ? PRESETS[state.preset].name : `${LAY().name || ''} ${nf(spec.cc / 1000, spec.cc < 1000 ? 2 : 1)}`.trim());
const LAY = () => { const c = state.simple.custom; return c ? c.name ? c : { ...c, name: `${c.kind === 'I' ? 'Inline ' : c.kind === 'V' ? 'V' : 'Flat '}${c.n}` } : layoutById(state.simple.layout); };
const save = () => store.set({ data: DATA, mode, garage, state, mix, road });
const snap = () => JSON.stringify(state);
let lastSnap = snap();

function change(fn, { commit = true } = {}) {
  fn(state); if (!state.car && state.pipe && state.pipe !== 'tuned') delete state.pipe; const old = spec; spec = toSpec(state);
  if (commit) { const s = snap(); if (s !== lastSnap) { hist.push(lastSnap); if (hist.length > 80) hist.shift(); future = []; lastSnap = s; } }
  applied(old);
}
function restore(s) { const old = spec; state = JSON.parse(s); lastSnap = s; spec = toSpec(state); applied(old, true); }
function applied(old, full) {
  const diff = [...new Set([...Object.keys(spec.params), ...Object.keys(old.params)])].filter(k => spec.params[k] !== old.params[k]), topo = JSON.stringify(spec.cyl) !== JSON.stringify(old.cyl);
  if (topo || diff.length || clean) {
    const live = !topo && diff.every(k => LIVE.has(k)), tune = !topo && !live && diff.every(k => LIVE.has(k) || RETUNE.has(k));
    if ((live || tune) && !clean && diff.every(k => k in spec.params)) audio.post({ t: 'set', v: Object.fromEntries(diff.map(k => [k, spec.params[k]])), retune: tune }); else loadEngine(topo);
    later('dyno', runDyno, 260);
  }
  if (full) build(); else refresh();
  $('undo').disabled = !hist.length; $('redo').disabled = !future.length; later('save', save, 400);
}
const timers = {}; const later = (k, f, ms) => { clearTimeout(timers[k]); timers[k] = setTimeout(f, ms); };

// ---------------------------------------------------------------- engine in the audio thread
let auto = 0, tele = null, wave = null, running = false, wanted = false, gas = 0, gasTo = 0, brakeTo = 0, keyGas = false, keyBrake = false, brake = 0, car = null, link = null, pull = null, holdRpm = null, slow = 1, crankT = 0, aloneT = 0, quality = 0, load = 0, message = '';
const audio = new Audio(onAudio);
function specFor() { return { params: { ...spec.params }, cyl: spec.cyl }; }
function controls() { return { throttle: gas, ignition: wanted ? 1 : 0, starter: crankT > 0 ? 1 : 0, mode: pull || holdRpm ? 2 : 4, clutchIn: 0, holdRpm: pull ? pull.rpm : holdRpm || 3000 }; }
let clean = false;      // another vehicle: nothing of the old engine is carried over
function loadEngine(topo) { later('load', () => (audio.post({ t: 'load', spec: specFor(), keep: !clean && (!topo || running), live: controls() }), clean = false), 40); told = ''; }
const push = () => { told = ''; if (pull || holdRpm) audio.post({ t: 'set', v: { ...controls(), ram: 0, roadVol: 0, windVol: 0, gearNo: 0, driveW: 0, revLimit: 0, torqueCut: 0, ambT: spec.params.ambT, ambP: spec.params.ambP } }); else audio.post({ t: 'set', v: { starter: crankT > 0 ? 1 : 0, ignition: wanted ? 1 : 0 } }); };
// The page is a small game: the car, in neutral or in gear, says what it is doing, the engine answers with the torque for its wheels.
const weather = () => ({ airTemperature: 20 - road.height * 0.0065, airPressure: 1.013 * Math.pow(1 - road.height / 44330, 5.255) }), answer = {};
let told = '', around = null, aroundOf = null;                       // what the car needs to know about this engine
const tyres = new Tyres();                                         // only for this page: the engine has no tyres
// The electronics of a bike: what it has, and where the rider has put them
const aidsNow = () => aidsOf(theCar()), rider = () => { const a = aidsNow(), q = road.aid, on = k => a.has.includes(k); return { traction: on('S') && q.slide > 0, slide: q.slide, lift: on('L') ? q.lift : 0, engine: on('E') ? q.engine : 1, map: on('M') ? q.map : 1, pit: on('P') && q.pit, launch: road.lc && on('G'), hole: a.hole, low: a.low }; };
function drive(dt) {
  const p = spec.params; if (aroundOf !== spec || (dyno && dyno.done && around.of !== dyno)) { const c = theCar(), top = dyno && dyno.done && best(dyno, 'power'), tq = dyno && dyno.done && best(dyno, 'torque'); aroundOf = spec; around = { of: dyno, ...carFrom(p, state.simple, { powerAt: top ? top.rpm : isStock() ? c.psAt : 0, torque: tq ? tq.torque : isStock() ? c.nm : 0, torqueAt: isStock() ? c.nmAt : tq ? tq.rpm : 0 }) }; }
  if (!car) car = new Car({ neutral: true }); Object.assign(car, around, { automatic: road.auto, traction: road.tc, launch: road.lc, ...(state.simple.bike ? rider() : {}), cla: road.down * 9.81 / (0.6 * 55.56 * 55.56) });
  if (auto) { if (!wanted || !road.lc) auto = 0; else if (auto === 1) { gas = car.speed < 0.4 ? 1 : 0; brake = 1; } else { brake = 0; gas = 1; } if (!auto) gas = brake = 0; }      // the launch button holds both pedals for you
  if (p.evKw > 0 && wanted && car.neutral && gas > 0.05 && !car.speed) car.to(1);                 // an electric car has no neutral to rev in
  const out = tele && link && audio.ctx ? fromEngine(k => tele[k], link, p.inertia, spec.cyl.length, answer) : answer;
  car.step(dt, out, { brake, wind: road.wind / 3.6, surface: road.surface, throttle: gas, ...weather() }); if (road.tyres > 0 || tyres.told) { tyres.level = road.tyres / 100; if (audio.ctx) tyres.attach(audio); tyres.update(car, brake, road.surface); } const said = car.input(gas); link = toEngine(said); link.said = said;
  const sig = car.neutral && !car.speed ? [said.throttle, road.height, road.wind, crankT > 0, wanted].join() : ''; if (sig && sig === told) return; told = sig;      // standing in neutral there is nothing new to say
  audio.post({ t: 'set', v: { ...link.set, ignition: wanted ? 1 : 0, starter: crankT > 0 ? 1 : 0 } });
}
function onAudio(m) {
  if (m.t === 'tele') {
    const o = {}; audio.names.forEach((k, i) => (o[k] = m.T[i])); if (tele) for (const k of ['torque', 'power', 'egt', 'adv', 'lambda', 'boost']) o[k] = tele[k] + (o[k] - tele[k]) * 0.12; tele = o;
    const was = running; running = o.running > 0.5 && (o.rpm > 60 || spec.params.evKw > 0); if (was && !running && wanted && !crankT) { wanted = turnsKey(); say('stalled'); push(); drawStart(); }
    load = m.load;
  } else if (m.t === 'quality') quality = m.q;
  else if (m.t === 'wave') { wave = { ...m, live: true }; paneLive(); }
  else if (m.t === 'rec') { deliver(`${slug()}.wav`, wav(m.chunks, m.sr), 'audio/wav'); }
}
// Two ways to start: a button (one tap, the electronics do the rest), or a key with its positions, Ignition, On and Start, the last one held. Cars and motorcycles have the same key
const startKind = () => { const c = theCar(); return c ? startOf(c) : 'button'; }, turnsKey = () => /key|bike/.test(startKind()); let pressed = false, held = false, keyT = 0, acc = false;
const lock = new Lock($('key'), [...$('lock').querySelectorAll('button')]);
const wake = async () => { if (!audio.ctx) audio.post({ t: 'load', spec: specFor(), keep: false, live: controls() }); await audio.start(); audio.post({ t: 'mix', v: { ex: mix.ex, in: mix.in, me: mix.me, bo: mix.bo } }); audio.post({ t: 'quality', v: mix.q ?? -1 }); push(); }, rouse = () => wake().catch(e => console.error(e));
// the small click of the lock at each position. It is the key, not the engine: this page only
function detent(v = 1) { const c = audio.ctx; if (!c || c.state !== 'running') return; const n = c.sampleRate * 0.03 | 0, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0), g = c.createGain(), q = c.createBufferSource(); for (let i = 0; i < n; i++) { const u = i / c.sampleRate; d[i] = (Math.random() * 2 - 1) * Math.exp(-u * 420) * 0.7 + Math.sin(u * 15700) * Math.exp(-u * 260) * 0.4; if (u > 0.011) d[i] += ((Math.random() * 2 - 1) * 0.5 + Math.sin(u * 7200) * 0.6) * Math.exp(-(u - 0.011) * 330); } g.gain.value = 0.16 * v * mix.vol; q.buffer = b; q.connect(g).connect(c.destination); q.start(); }
// 0 off, 1 ignition, 2 on, 3 start. From On the key goes on to Start against a spring, and comes back by itself
const keyAt = () => (wanted ? 2 : acc ? 1 : 0);
function turnTo(k) { if (k === keyAt()) return; clearTimeout(timers.sleep); const was = wanted; acc = k > 0; wanted = k > 1; crankT = 0; if (was || wanted) { told = ''; push(); } detent(); say(['keyOff', 'keyAcc', 'keyOn'][k]); drawStart(); if (!wanted) sleepy(); }
function keyDown(to) {
  if (pressed || performance.now() - lastTurn < 60) return; pressed = true; if (audio.ctx && audio.ctx.state !== 'running') rouse(); if (wanted && running && to === undefined) { startStop(); return; }
  if (to === 3) { if (running) return; const on = wanted; turnTo(2); keyT = setTimeout(turn, on ? 0 : 120); return; }
  const k = keyAt(); if (k < 2) { turnTo(k + 1); keyT = setTimeout(() => { if (!pressed) return; turnTo(2); keyT = setTimeout(turn, k ? 0 : 180); }, 260); } else turn();
}
// turned on to Start, for as long as the finger stays. The very first time the phone wants a tap before it lets a page make sound
function turn() { if (!pressed || !wanted || held) return; if (audio.ctx?.state !== 'running' || !tele) { if (!audio.ctx) rouse(); keyT = setTimeout(turn, 30); return; } held = true; crankT = performance.now(); detent(0.7); say('cranking'); push(); drawStart(); }
function letGo() { if (!held) return; held = false; crankT = 0; push(); detent(0.6); say(running ? (car && !car.neutral ? 'hintRoad' : 'hintGas') : 'keyShort'); drawStart(); }
function keyUp() { if (!pressed) return; pressed = false; clearTimeout(keyT); if (held) letGo(); else if (audio.ctx?.state !== 'running') rouse(); }
// the finger on the key itself: to the right it turns towards Start, to the left back to Off. A finger that does not move turns it one position, and if it stays, all the way
function grabKey(c) {
  let from = null, deg = 0, moved = false; c.oncontextmenu = e => e.preventDefault();
  c.onpointerdown = e => { if (e.button) return; c.setPointerCapture(e.pointerId); from = e.clientX; deg = STOPS[keyAt()]; moved = false; keyDown(); };
  c.onpointermove = e => {
    if (from === null) return; const dx = e.clientX - from; if (!moved) { if (Math.abs(dx) < 7) return; moved = true; clearTimeout(keyT); deg = (held ? STOPS[3] : STOPS[keyAt()]) - dx; }
    const a = deg + dx; lock.hold(a); const k = a < -40 ? 0 : a < 0 ? 1 : a < 44 ? 2 : 3; if (held && a < 36) letGo(); if (k === 3) { if (!held) { turnTo(2); clearTimeout(keyT); turn(); } } else if (!held) { clearTimeout(keyT); if (!running || k < 2) turnTo(k); }
  };
  c.onpointerup = c.onpointercancel = () => { from = null; keyUp(); lock.hold(null); };
}
const sleepy = () => later('sleep', () => { if (!wanted && !acc && audio.ctx) audio.ctx.suspend(); }, 30000);
// for whoever needs a running engine and has no finger on the key
async function getGoing() { if (!wanted) return startStop(); if (!running && !crankT) { crankT = performance.now(); say('cranking'); push(); drawStart(); } }
async function startStop() {
  if (wanted) { wanted = acc = false; auto = 0; crankT = 0; holdRpm = null; pull = null; if (car) car.to(0); push(); drawStart(); say(turnsKey() ? 'keyOff' : 'hintStart'); sleepy(); return; }      // engine off: after the last echo the sound sleeps too
  clearTimeout(timers.sleep); wanted = acc = true; crankT = performance.now(); say('cranking'); drawStart();
  if (!audio.ctx) audio.post({ t: 'load', spec: specFor(), keep: false, live: controls() });
  try { await audio.start(); } catch (e) { console.error(e); say('noAudio'); wanted = false; crankT = 0; drawStart(); return; }
  audio.post({ t: 'mix', v: { ex: mix.ex, in: mix.in, me: mix.me, bo: mix.bo } }); audio.post({ t: 'quality', v: mix.q ?? -1 }); push();
}
const say = k => { message = k; $('msg').textContent = t(k); };
// a word about the switch just pressed, for a moment
const note = k => { noted = k; $('msg').textContent = t(k); later('note', () => (noted = ''), 2600); }; let noted = '';
let was = '', lastTurn = 0;
const drawStart = () => { const b = $('start'), k = turnsKey(), at = !k ? (wanted ? 'run' : 'off') : crankT ? 'crank' : wanted ? (running ? 'run' : 'on') : acc ? 'acc' : 'off'; if (!k) acc = false; b.classList.toggle('on', wanted); b.dataset.kind = k ? 'key' : 'button'; b.dataset.at = at; b.lastElementChild.textContent = t(wanted ? 'stop' : 'start'); if (was !== at) { was = at; lastTurn = performance.now(); } b.setAttribute('aria-label', t(wanted ? 'stop' : 'start'));
  $('dash').classList.toggle('off', !wanted); $('lock').hidden = !k; const i = { off: 0, acc: 1, on: 2, run: 2, crank: 3 }[at]; [...$('lock').querySelectorAll('button')].forEach((q, j) => press(q, i === j));
  if (k) { const c = theCar(); lock.set(i, startKind() === 'bike' ? 'bike' : c && c.year < 1994 ? 'old' : 'modern'); } };

// ---------------------------------------------------------------- dyno, in workers
const pool = [], CORES = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)); let job = 0, dyno = null, before = null, pinned = saved.pinned || null, busyDyno = false, wasmB = null;
function worker(i) { if (!pool[i]) { const w = new Worker(new URL('./dyno-worker.js', import.meta.url), { type: 'module' }); w.onmessage = e => onDyno(e.data); w.onerror = e => console.warn('worker', e.message); w.postMessage({ t: 'init', wasm: (wasmB || (wasmB = wasmBytes())).slice(0) }); pool[i] = w; } return pool[i]; }
let fresh = false;                                       // another engine altogether: nothing to compare it with
function runDyno() {
  const hadBefore = !!before, crew = wanted ? Math.min(CORES, 2) : CORES;      // while the engine is running the test leaves the processor to the sound
  if (fresh) { const c = theCar(), own = c && isStock(); $('rPow').textContent = own ? nf(psOut(c.ps)) : '–'; $('rTq').textContent = own ? nf(c.nm) : '–'; before = null; fresh = false; later('pane', pane, 0); } else if (dyno && dyno.done) before = dyno; if (!hadBefore && before && tab === 'dyno') later('pane', pane, 0); const id = ++job, red = spec.params.redline, lo = Math.max(900, red * 0.15), N = 18, pts = Array.from({ length: N }, (_, i) => Math.round((lo + (red - lo) * i / (N - 1)) / 10) * 10);
  const stock = isStock() && theCar(); if (stock) for (const v of [stock.psAt, Math.round(plateau(stock))]) { let k = 0; pts.forEach((r, i) => { if (Math.abs(r - v) < Math.abs(pts[k] - v)) k = i; }); pts[k] = v; }      // a real car is measured exactly where its maker did
  dyno = { id, x: pts, p: Array(N).fill(null), done: false, left: crew, red }; busyDyno = true; $('result').classList.add('busy');
  for (let k = 0; k < crew; k++) worker(k).postMessage({ t: 'dyno', id, fine: !!stock, spec: { params: spec.params, cyl: spec.cyl }, points: pts.map((r, i) => [i, r]).filter(([i]) => i % crew === k), snap: 10 });
}
let loopFiles = null;
function onDyno(m) {
  if (m.t === 'match') { if (m.id === matching && matched) matched(m.r); return; }
  if (m.t === 'loop') { if (!loopFiles) return; loopFiles.push(m); const b = $('loopGo'); if (b) b.textContent = t('sLoopsRun', { a: m.k, b: m.of }); return; }
  if (m.t === 'loopsDone') { const mx = Math.max(...loopFiles.map(f => f.data.reduce((a, v) => Math.max(a, Math.abs(v)), 0))); deliver(`${slug()}-loops.zip`, zip([['loops.json', new TextEncoder().encode(JSON.stringify({ engine: engineName(), idle: spec.params.idle, redline: spec.params.redline, loops: loopFiles.map(f => ({ file: `${slug()}_${String(f.rpm).padStart(5, '0')}_${f.thr ? 'on' : 'off'}.wav`, rpm: f.rpm, throttle: f.thr })) }, null, 1))], ...loopFiles.map(f => { const pk = f.data.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-6), g = 0.9 / Math.pow(pk, 0.7) / Math.pow(mx, 0.3); return [`${slug()}_${String(f.rpm).padStart(5, '0')}_${f.thr ? 'on' : 'off'}.wav`, wav([f.data.map(v => v * g)], f.sr)]; })]), 'application/zip'); loopFiles = null; const b = $('loopGo'); if (b) { b.textContent = t('sLoopsGo'); b.disabled = false; } return; }
  if (!dyno || m.id !== dyno.id) return;
  if (m.t === 'point') { dyno.p[m.i] = m.p; if (dyno.p.filter(Boolean).length > 4) results(); paneDyno(); }
  if (m.t === 'snap' && !(running && wave && wave.live)) { wave = m; paneLive(true); }
  if (m.t === 'done' && --dyno.left === 0) { dyno.done = true; busyDyno = false; $('result').classList.remove('busy'); results(); advise(); paneDyno(); refresh(); if (tab === 'spec') pane(); }
}
const best = (d, k) => d.p.reduce((a, q) => (q && (!a || q[k] > a[k]) ? q : a), null);
function results() { let a = best(dyno, 'power'), b = best(dyno, 'torque'); if (!a) return; if (isStock() && dyno.done) { const c = theCar(), q = plateau(c); a = { rpm: c.psAt, power: at(c.psAt, 'power') }; b = { rpm: Math.round(q / 50) * 50, torque: at(q, 'torque') }; }      // a stock car is quoted at the maker's own speeds
  $('rPow').textContent = nf(a.power * PSK()); $('rTq').textContent = nf(b.torque, b.torque < 30 ? 1 : 0); }

// ---------------------------------------------------------------- instruments, frame by frame
const dials = new Panel($('panel')), barL = new Bar($('brake'), -1), barR = new Bar($('pedal'), 1);
// a gamepad, when there is one: triggers for the pedals, A or right shoulder up, X or left shoulder down, Y launch, Start for the engine
let padOn = false, padWas = [];
function pad() {
  const g = padOn && navigator.getGamepads ? [...navigator.getGamepads()].find(x => x && x.connected && x.buttons.length > 9) : null; if (!g) return; const b = g.buttons.map(x => x.value), hit = i => b[i] > 0.5 && !(padWas[i] > 0.5), t7 = b[7] > 0.04 ? b[7] : 0, t6 = b[6] > 0.04 ? b[6] : 0;
  if (t7 || padWas[7] > 0.04) { gasTo = t7; if (t7) auto = auto === 2 ? 0 : auto; } if (t6 || padWas[6] > 0.04) brakeTo = t6; if (hit(0) || hit(5)) shift(1); if (hit(2) || hit(4)) shift(-1); if (hit(3)) launch(); if (hit(9)) startStop(); padWas = b;
}
addEventListener('gamepadconnected', () => { padOn = true; say('padOn'); });
let lastT = 0, needle = 0, reads = 0;
function frame(now) {
  const dt = Math.min((now - lastT) / 1000, 0.1); lastT = now;
  // pedal and keys
  pad(); const g0 = gas, b0 = brake, ease = (v, to) => { v += (to - v) * Math.min(1, dt * (to > v ? 32 : 40)); return Math.abs(to - v) < 0.004 ? to : v; }; if (!auto) { gas = ease(gas, keyGas ? 1 : gasTo); brake = ease(brake, keyBrake ? 1 : brakeTo); }
  if (pull) { pull.t += dt; pull.rpm = Math.min(pull.from + (pull.to - pull.from) * Math.max(0, pull.t - 0.8) / pull.dur, pull.to); gas = 1; if (pull.rpm >= pull.to) { pull = null; gas = 0; say('hintGas'); } push(); }
  else if (!holdRpm) drive(dt * slow); else if (gas !== g0) push();
  if (state.simple.bike) { barR.draw(gas); barL.draw(brake); }
  for (const [id, v, v0] of [['pedal', gas, g0], ['brake', brake, b0]]) if (v !== v0) { const f = $(id); f.firstElementChild.style.height = v * 100 + '%'; f.style.setProperty('--v', v.toFixed(3)); f.setAttribute('aria-valuenow', Math.round(v * 100)); }
  if (held) { if (running && tele && tele.rpm > spec.params.idle * 0.75 && message !== 'keyGo') say('keyGo'); }
  else if (crankT) { const s = now - crankT, alone = tele && running && (tele.rpm > spec.params.idle * 0.75 || spec.params.evKw > 0); aloneT = alone ? aloneT || now : 0; if ((alone && now - aloneT > 200 && s > 500) || s > 4500) { crankT = 0; push(); say(running ? (car && !car.neutral ? 'hintRoad' : 'hintGas') : 'stalled'); if (!running) wanted = false; drawStart(); } }
  const rpm = tele && audio.ctx ? tele.rpm : 0; needle += (rpm - needle) * Math.min(1, dt * 24);
  if (now - reads > 110) { reads = now; readouts(); }
  if (document.visibilityState === 'visible' && $('panel').clientWidth) dials.draw(panel(needle < 15 ? 0 : needle));
  // nothing moves: look again ten times a second instead of sixty
  const still = !wanted && !running && !pull && !gas && !brake && needle < 1 && !(car && car.speed); still ? setTimeout(() => requestAnimationFrame(frame), 100) : requestAnimationFrame(frame);
}
// what the instruments show
let gearWas = 0, shown = { t: 0, rows: [] }, look = { kind: 'screen', skin: 'steel' }, accent = '#ffc76b';
const lampsOf = L => { if (!state.simple.bike) return L; const a = aidsNow().has; return L.filter(([n]) => n === 'TC' ? a.includes('S') : n === 'LC' ? a.includes('G') : true); };
function bikeNow(on, live) {
  const a = aidsNow(), q = road.aid, w = on && live && gas > 0.1 && car.speed > 0.5 ? car.working : '', C = [['S', 'TC', q.slide, w === 'slide'], ['L', 'AW', q.lift, w === 'lift'], ['E', 'EB', q.engine, on && live && gas < 0.05 && car.speed > 8 && q.engine > 1], ['M', 'MAP', q.map, false]].filter(k => a.has.includes(k[0])).map(k => k.slice(1));
  return { bike: live ? { nose: car.nose, fork: car.fork, tail: car.tail, low: car.latched || car.squat } : { nose: 0, fork: 0.3, tail: 0.3 }, aids: C, sign: on && live && (car.pit ? 'PIT 60' : car.start === 1 ? 'LAUNCH' : '') };
}
function panel(rpm) {
  const p = spec.params, T0 = tele || {}, on = running, live = car && !pull && !holdRpm, going = live && (!car.neutral || car.speed > 0.3), now = performance.now(), T1 = live && car.timer;
  if (now - shown.t > 110) {
    const r = [[t('rPow'), on ? `${nf(Math.max(0, T0.power) * PSK())} ${t('pow')}` : '–'], [t('rTq'), on ? `${nf(T0.torque)} Nm` : '–']], forced = p.forced && !(p.evKw > 0) && [t('rBoost'), on ? `${nf(Math.max(0, T0.boost), 2)} bar` : '–'], map = [t('rMap'), on ? `${nf(T0.map, 2)} bar` : '–'], s = v => (v ? `${nf(v, 1)} s` : '–');
    if (going) r.unshift(T1 && !T1.t100 && T1.on && T1.t < 60 ? [t('r100'), `${nf(T1.t, 1)}…`] : [t('r100'), s(T1 && T1.t100)]); r.push(forced || (going ? [t('rG'), `${nf(car.pull / 9.81, 2)} g`] : p.evKw > 0 ? [t('rpm'), nf(Math.round(rpm / 10) * 10)] : map)); if (going) { if (forced) r.push([t('rG'), `${nf(car.pull / 9.81, 2)} g`]); r.push([t('r200'), s(T1 && T1.t200)], [t('r400'), s(T1 && T1.d400)]); } else if (forced) r.push(map);
    shown = { t: now, rows: r };
  }
  return { look, accent, top: +state.simple.top || 220, boost: on && p.forced && !(p.evKw > 0) ? T0.boost : 0, boostMax: p.forced && !(p.evKw > 0) ? Math.max(0.3, p.boost || 0.8) : 0, load: on ? Math.max(0, Math.min(1, pull ? 1 : gas)) : 0, speed: live ? car.speed * 3.6 : 0, going, power: on && p.evKw > 0 ? T0.power / p.evKw : 0, rpm, red: p.redline, running: on, gear: live && !car.neutral ? (car.cvt || p.evKw > 0 ? 'D' : car.gear) : 'N', limit: on && T0.cut > 0.5 && !(live && car.start === 1) && !(car && car.pit), rows: shown.rows,  ...(state.simple.bike ? bikeNow(on, live) : {}),
    lamps: lampsOf([['TC', !!(going && on && road.tc && gas > 0.1 && (car.working === 'slide' || car.cut > 0.06 || (car.cap < gas * 0.97 && car.speed > 0.5))), '#e8a915'], ['LC', !!(live && car.start), '#35a853'], ['LIM', !!(on && T0.cut > 0.5), '#e0402c'], ['M', !!(live && !car.cvt && (!road.auto || car.hand > 0)), '#4aa3ff']]) };
}
// the switches on the handlebar, each with its value on it. In the colours riders use: red engine braking, orange traction, green map, white pit lane, blue wheelie and launch
const STEP = { E: ['engine', 1], S: ['slide', 0], M: ['map', 1], L: ['lift', 0] };
function podsBuild() {
  const box = $('pods'); box.replaceChildren(); if (!state.simple.bike) return; const a = aidsNow(), B = { E: ['EB', '#ff6a5c'], S: ['TC', '#ffa23a'], M: ['MAP', '#4fd08f'], P: ['PIT', '#eef3f5'], L: ['AW', '#6fb2ff'], G: ['LC', '#6fb2ff'], R: ['RIDE', '#ffd84a'], A: ['AUTO', '#c3ced3'] };
  const make = k => { const [lab, col] = B[k], b = el('button', { type: 'button', className: 'pb', style: `--k:${col}`, 'aria-label': t('a' + k) }, el('i'), lab); b.dataset.k = k; tap(b, () => podTap(k)); return b; }, cvt = state.simple.cvt;
  for (const g of [['E', 'S', 'M', 'P'], ['L', 'G', 'R', 'A']]) { const own = g.filter(k => (k === 'A' ? !cvt : k === 'R' ? a.hole || a.low : a.has.includes(k))); if (own.length) box.append(el('div', { className: 'pod' }, own.map(make))); }
}
function podTap(k) {
  const q = road.aid; if (STEP[k]) { const [n, lo] = STEP[k]; q[n] = q[n] >= 3 ? lo : q[n] + 1; note('a' + k + q[n]); } else if (k === 'P') { q.pit = !q.pit; note(q.pit ? 'aP1' : 'aP0'); } else if (k === 'A') { setBox(!road.auto); note(road.auto ? 'aA1' : 'aA0'); } else if (k === 'G') launch();
  else if (k === 'R' && car) { Object.assign(car, rider()); if (car.ride()) note(car.latched || car.squat ? (car.speed < 1 ? 'aR1' : 'aR2') : 'aR0'); } save(); readouts();
}
function pods(launching) {
  const q = road.aid; for (const b of $('pods').querySelectorAll('.pb')) { const k = b.dataset.k, i = b.firstChild, v = STEP[k] ? q[STEP[k][0]] || 'off' : k === 'P' ? (q.pit ? '60' : 'off') : k === 'A' ? (road.auto ? 'A' : 'M') : k === 'G' ? ['', 'GO', '↑'][launching] || (auto ? '…' : '▲') : car && (car.latched || car.squat) ? '▼' : '–', x = String(v === 'off' ? (k === 'P' ? '60' : '0') : v); if (i.textContent !== x) i.textContent = x;
    const act = k === 'P' ? q.pit : k === 'G' ? launching > 0 : k === 'R' ? !!(car && (car.latched || car.squat)) : k === 'S' ? !!(car && car.working === 'slide' && gas > 0.1 && car.speed > 0.5) : k === 'L' ? !!(car && car.working === 'lift' && gas > 0.1) : false; b.classList.toggle('on', act); b.classList.toggle('off', v === 'off' || v === '–'); if (k === 'G') b.disabled = !road.lc; }
}
function readouts() {
  const L = $('launch'), k = auto === 2 || (car && car.start === 2) ? 2 : car && car.start === 1 ? 1 : 0, cvt = !!(car && car.cvt), g = car && !car.neutral ? car.gear : 0, B = $('box'), C = $('tc'), G = $('gear'), put = (e, v) => { if (e.textContent !== v) e.textContent = v; };
  L.dataset.s = k; pods(k); put(L, k === 2 ? t(auto ? 'lcLift' : 'lcGone') : k === 1 ? t(auto ? 'lcGo' : 'lcBrake') : auto ? t('lcWait') : t('lcArm')); L.disabled = !road.lc || cvt || !!state.simple.ev; put(B, t(road.auto ? 'gbAuto' : 'gbMan')); press(B, !road.auto); B.disabled = cvt || !!state.simple.ev; put(C, t(road.tc ? 'tcBOn' : 'tcBOff')); press(C, !road.tc);
  const next = !!(car && car.want && car.want !== g); put(G, next ? String(car.want) : g ? (cvt || state.simple.ev ? 'D' : String(g)) : 'N'); G.classList.toggle('next', next);
  // the gear goes in: the number slides into its place, from below going up and from above going down
  if (g !== gearWas) { const d = g > gearWas ? 1 : -1; gearWas = g; if (G.animate && !lock.calm.matches) G.animate([{ transform: `translateY(${d * 46}%) scale(.8)`, color: accent, opacity: 0.2 }, { transform: `translateY(${-d * 5}%) scale(1.08)`, color: accent, opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 190, easing: 'ease-out' }); } G.setAttribute('aria-label', t('gearNow', { g: G.textContent }));
  if (view !== 'drive') { const M = $('mini'), p = spec.params, r = running ? needle : 0; M.firstElementChild.style.transform = `scaleX(${Math.min(1, r / p.redline)})`; M.classList.toggle('hot', r > p.redline * 0.965); put(M.children[1], `${nf(Math.round(r / 10) * 10)} ${t('rpm')}`); put(M.children[2], car && car.speed > 0.4 ? `${nf(car.speed * 3.6)} km/h` : ''); }
  put($('msg'), noted ? t(noted) : car && car.start === 1 ? t(car.box === 'manual' ? 'lcFoot' : car.box === 'auto' ? 'lcOil' : 'lcUnit', { n: nf(Math.round(car.at / 50) * 50) }) : car && car.speed > 3 && /^(hint|key)/.test(message) ? '' : t(message));
  if (tab === 'road') roadLive();
  const r = $('reads'); if (!r.clientWidth) return; const T0 = tele || {}, on = running, rows = [[t('rMap'), on ? nf(T0.map, 2) + ' bar' : '–'], [t('rEgt'), on ? nf(T0.egt - 273) + ' °C' : '–'], [t('rAdv'), on ? nf(T0.adv) + '°' : '–'], [t('rLam'), on ? nf(T0.lambda, 2) : '–']];
  if (r.children.length !== rows.length) r.replaceChildren(...rows.map(() => el('div', {}, el('b'), el('span')))); rows.forEach(([a, b], i) => { put(r.children[i].firstChild, b); put(r.children[i].lastChild, a); });
}

// ---------------------------------------------------------------- driving
// a full-throttle run on the dyno, from low revs to the limiter
function sweep() { if (!wanted || !running) { getGoing().then(() => setTimeout(() => running && sweep(), 3200)); return; } holdRpm = null; auto = 0; if (car) { car.to(0); car.speed = car.wheel = 0; } const red = spec.params.redline, from = Math.max(900, red * 0.16); pull = { t: 0, rpm: from, from, to: red, dur: 7 }; say('pulling'); push(); }
// the lever. Touching it ends whatever the dyno was doing
function lever(f) { if (pull || holdRpm) { pull = null; holdRpm = null; gas = 0; push(); if (tab === 'dyno') pane(); } if (!car) drive(0); auto = 0; const was = car.neutral; f(); if (was !== car.neutral && wanted && !crankT) say(car.neutral ? 'hintGas' : 'hintRoad'); readouts(); }
// a paddle: it gives way and clicks. On a motorcycle the click is left out, there the gearbox itself is loud enough
function pull2(d) {
  const b = $(d > 0 ? 'gUp' : 'gDown'), k = 'hit' + (d > 0 ? 'Up' : 'Down'), G = $('gears'); b.classList.add('hit'); G.classList.add(k); later(k, () => { b.classList.remove('hit'); G.classList.remove(k); }, 110);
  const c = audio.ctx; if (state.simple.bike || !c || c.state !== 'running') return; const sr = c.sampleRate, n = sr * 0.07 | 0, q = c.createBuffer(1, n, sr), x = q.getChannelData(0), s = c.createBufferSource(), g = c.createGain();
  for (let i = 0; i < n; i++) { const u = i / sr, v = u - 0.042, w = Math.random() * 2 - 1; x[i] = (w * 0.5 + Math.sin(u * 6900) * 0.6 + Math.sin(u * 15100) * 0.35) * Math.exp(-u * 300) + (v > 0 ? (w * 0.3 + Math.sin(v * 5200) * 0.4) * Math.exp(-v * 380) * 0.5 : 0); } g.gain.value = 0.2 * mix.vol; s.buffer = q; s.connect(g).connect(c.destination); s.start();
}
const shift = d => lever(() => (d > 0 ? car.up() : car.down())), toGear = k => lever(() => car.to(k));
const setBox = v => { road.auto = v; if (car) car.hand = 0; save(); if (tab === 'road') pane(); readouts(); };
// Launch control with one finger: the first tap holds brake and gas, the second lets the brake go; touching a pedal gives them back to you.
const launch = () => { if (!road.lc || (car && car.cvt)) return; const was = auto; if (!was) { lever(() => { if (car.neutral) car.up(); }); getGoing(); } if (!was && state.simple.bike && car && car.speed < 1 && !car.latched && !car.squat) { Object.assign(car, rider()); car.ride(); } auto = was === 1 ? (car && car.start === 1 ? 2 : 0) : was === 2 ? 0 : 1; if (!auto) gas = brake = 0; };
// A second finger must work while the first holds a pedal. Phones make no 'click' out of it, so buttons answer to the touch itself;
// the click that may follow is ignored, and a click from the keyboard still counts
function tap(b, f) { let last = -1e9; b.addEventListener('pointerdown', e => { if (e.button) return; last = performance.now(); e.preventDefault(); f(); }); b.addEventListener('click', e => { if (!e.detail && performance.now() - last > 700) f(); }); }
{
  // the two pedals are the same thing: the higher you press, the more you ask
  for (const [id, set] of [['pedal', v => (gasTo = v)], ['brake', v => (brakeTo = v)]]) {
    // a pedal: the higher you press, the more you ask. A grip or a lever on a handlebar: take it and pull it down, as your wrist would
    let y0 = 0; const p = $(id), at = e => { const b = p.getBoundingClientRect(); set(state.simple.bike ? Math.max(0.1, Math.min(1, 0.22 + (e.clientY - y0) / 84)) : Math.max(0.12, Math.min(1, 1.12 - (e.clientY - b.top) / b.height))); };
    p.addEventListener('pointerdown', e => { p.setPointerCapture(e.pointerId); y0 = e.clientY; if (wanted && audio.ctx && audio.ctx.state !== 'running') audio.ctx.resume(); auto = 0; at(e); if (!wanted) say(turnsKey() ? 'keyOff' : 'hintStart'); e.preventDefault(); }); p.addEventListener('pointermove', e => { if (p.hasPointerCapture(e.pointerId)) at(e); });
    const up = () => set(0); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) p.addEventListener(n, up); p.addEventListener('contextmenu', e => e.preventDefault());
  }
  tap($('launch'), launch); for (const [id, d] of [['gUp', 1], ['gDown', -1]]) tap($(id), () => { pull2(d); shift(d); }); tap($('box'), () => setBox(!road.auto)); tap($('gear'), () => toGear(car && !car.neutral ? 0 : 1)); tap($('tc'), () => { road.tc = !road.tc; save(); say(road.tc ? 'tcOn' : 'tcOff'); if (tab === 'road') build(); });
  for (const n of ['touchstart', 'touchmove']) $('dash').addEventListener(n, e => { if (e.cancelable && !e.target.closest('#start')) e.preventDefault(); }, { passive: false });      // no zoom and no scroll with two thumbs on the pedals
  for (const n of ['gesturestart', 'contextmenu', 'selectstart']) $('dash').addEventListener(n, e => e.preventDefault());
  { const b = $('start'), hold = (q, to) => { q.onpointerdown = e => { if (!turnsKey() || e.button) return; q.setPointerCapture(e.pointerId); keyDown(to); }; q.onpointerup = q.onpointercancel = keyUp; q.oncontextmenu = e => e.preventDefault(); }; b.onclick = e => { if (!turnsKey() || !e.detail) startStop(); }; hold(b); const [O, A, B, C] = $('lock').querySelectorAll('button'); hold(C, 3); grabKey($('key')); C.onclick = e => { if (!e.detail) getGoing(); };
    tap(O, () => (wanted ? startStop() : turnTo(0))); tap(A, () => { turnTo(1); rouse(); }); tap(B, () => { turnTo(2); rouse(); }); }
  // the engine is built and waits in silence from the first touch of the page, so that the key or the button answers at once
  const ready = () => { removeEventListener('pointerup', ready, true); if (!audio.ctx) { rouse(); sleepy(); } }; addEventListener('pointerup', ready, true);
  for (const k of ['pointerup', 'touchend']) addEventListener(k, () => { if ((acc || wanted) && audio.ctx && audio.ctx.state !== 'running') rouse(); }, true);      // phones let a page make sound only when a finger is lifted
  addEventListener('keyup', e => { if (e.key === ' ') keyUp(); }); addEventListener('blur', keyUp);
  addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (e.target.matches('input:not([type=range]),textarea,select') || (e.target.matches('input') && k.startsWith('arrow')) || $('dlg').open) return; if (k === 'arrowup' || k === 'w') { keyGas = true; auto = 0; e.preventDefault(); } else if (k === 'arrowdown' || k === 's' || k === 'b') { keyBrake = true; auto = 0; e.preventDefault(); } else if (e.repeat) return; else if (k === ' ' && !e.target.matches('button,summary')) { e.preventDefault(); if (turnsKey()) keyDown(); else startStop(); } else if (k === 'e') { pull2(1); shift(1); } else if (k === 'q') { pull2(-1); shift(-1); } else if (k === 'n') toGear(0); else if (k >= '1' && k <= '8' && car && k <= car.ratios.length && !e.ctrlKey && !e.metaKey) toGear(+k); else if (k === 'l') launch(); else if (k === 'm') setBox(!road.auto); else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); } });
  addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (k === 'arrowup' || k === 'w') keyGas = false; if (k === 'arrowdown' || k === 's' || k === 'b') keyBrake = false; }); addEventListener('blur', () => { keyGas = keyBrake = false; gasTo = brakeTo = 0; }); document.addEventListener('visibilitychange', () => { if (document.hidden) { keyGas = keyBrake = false; gasTo = brakeTo = 0; } });
}

// ---------------------------------------------------------------- building: simple mode
const binds = [];                                       // functions that bring the controls up to date
const press = (b, on) => b.setAttribute('aria-pressed', on);
function layoutIcon(L) {
  const cyl = cylinders(L), two = L.kind !== 'I', rows = Math.max(...cyl.map(c => c.row)) + 1, sz = Math.min(9, 40 / rows), x0 = 44, out = [];
  const banks = [...new Set(cyl.map(c => c.bank))]; banks.forEach(b => { const v = L.kind === 'B' ? b : b * 0.8; out.push(`<g transform="translate(18 ${L.kind === 'B' ? 21 : 31}) rotate(${-v})"><path class="bk" d="M-4.500 -5V-23H4.500V-5Z"/><path d="M-4.500 -17H4.500"/></g>`); }); out.push(`<circle cx="18" cy="${L.kind === 'B' ? 21 : 31}" r="5.500"/>`);
  cyl.forEach(c => out.push(`<circle cx="${x0 + (two ? (c.bankIx ? 14 : 4) : 9)}" cy="${21 + (c.row - (rows - 1) / 2) * sz + (two ? (c.bankIx ? 1 : -1) * Math.min(1, sz * 0.1) : 0)}" r="${Math.min(4.6, sz * 0.44)}"/>`)); return `<svg viewBox="0 0 72 42" aria-hidden="true">${out.join('')}</svg>`;
}
function slider({ min, max, step, get, set, log }) {
  const enc = v => (log ? Math.log(v / min) / Math.log(max / min) * 1000 : v), dec = v => (log ? min * Math.pow(max / min, v / 1000) : v), i = el('input', { type: 'range', min: log ? 0 : min, max: log ? 1000 : max, step: log ? 1 : step });
  const paint = () => i.style.setProperty('--p', (i.value - i.min) / (i.max - i.min) * 100 + '%');
  i.addEventListener('input', () => { set(dec(+i.value), false); paint(); }); i.addEventListener('change', () => set(dec(+i.value), true)); binds.push(() => { if (document.activeElement !== i || !i.matches(':active')) i.value = enc(get()); paint(); }); return i;
}
const choice = (items, get, set, cls = '') => { const box = el('div', { className: 'opts' }); items.forEach(([v, label, svg]) => { const b = el('button', { className: 'opt ' + cls, type: 'button', on: { click: () => set(v) } }); if (svg) b.innerHTML = svg; b.append(label); binds.push(() => press(b, get() === v)); box.append(b); }); return box; };
const setS = (k, v, commit = true) => change(s => { if (s.simple[k] === v) return; release(s.simple, k, v); s.simple[k] = v; s.preset = null; }, { commit });
const ccNice = v => (v < 200 ? Math.round(v) : v < 1000 ? Math.round(v / 10) * 10 : Math.round(v / 50) * 50);

function buildSimple() {
  const box = $('simple'), s = () => state.simple, Q = (h, sub, ...k) => el('div', { className: 'q' }, h && el('h2', {}, h), sub && el('p', { className: 'sub' }, sub), ...k);
  const val = (h, get) => { const b = el('b'); binds.push(() => (b.textContent = get())); return el('div', { className: 'val' }, el('h2', {}, h), b); };
  const fam = { I: t('fI'), V: t('fV'), B: t('fB') }, lays = el('div'), famBox = choice(Object.entries(fam), () => LAY().kind, k => { const L = LAYOUTS.find(l => l.kind === k && l.n === LAY().n) || LAYOUTS.find(l => l.kind === k && l.n >= Math.min(LAY().n, 6)) || LAYOUTS.find(l => l.kind === k); pickLayout(L.id); });
  let shown = ''; binds.push(() => { const k = LAY().kind; if (shown !== k) { shown = k; lays.replaceChildren(choiceNow(LAYOUTS.filter(l => l.kind === LAY().kind).map(l => [l.id, l.name, layoutIcon(l)]), () => (s().custom ? null : s().layout), pickLayout, 'lay')); } lays.sync(); });
  function choiceNow(items, get, set, cls) { const b0 = binds.length, b = choice(items, get, set, cls), mine = binds.splice(b0); lays.sync = () => mine.forEach(f => f()); return b; }
  const boost = Q(null, null, val(t('qBoost'), () => nf(s().boost, 2) + ' bar'), slider({ min: 0.2, max: 2.5, step: 0.05, get: () => s().boost, set: (v, c) => setS('boost', +v.toFixed(2), c) })); binds.push(() => (boost.hidden = s().air === 'na'));
  const note = el('div', { className: 'bar' }, el('p', { className: 'note', style: 'margin:0' }), el('button', { className: 'btn', on: { click: () => change(q => (q.over = {})) } }, t('customReset'))); binds.push(() => { const n = Object.keys(state.over).length; note.hidden = !n; note.firstChild.textContent = t(n === 1 ? 'custom1' : 'custom', { n }); });
  if (state.simple.ev) { box.replaceChildren(carBar(), el('p', { className: 'note' }, t('evNote'))); return; }
  box.replaceChildren(carBar(),
    Q(t('qLayout'), t('qLayoutS'), famBox, lays),
    Q(null, null, val(t('qCc'), () => (s().cc < 1000 ? nf(s().cc) + ' cm³' : nf(s().cc / 1000, s().cc % 100 ? 2 : 1) + ' L')), slider({ min: 50, max: 9000, log: true, get: () => s().cc, set: (v, c) => setS('cc', ccNice(v), c) })),
    Q(null, null, val(t('qStyle'), () => nf(spec.params.redline) + ' ' + t('rpm')), (() => { const p = el('p', { className: 'sub' }); binds.push(() => (p.textContent = t('styles')[Math.min(4, Math.floor(s().style * 4.99))])); return p; })(), slider({ min: 0, max: 1, step: 0.01, get: () => s().style, set: (v, c) => setS('style', v, c) }), el('div', { className: 'ends' }, el('span', {}, t('calm')), el('span', {}, t('wild')))),
    Q(t('qAir'), null, choice([['na', t('airNa')], ['turbo', t('airTurbo')], ['super', t('airSuper')]], () => s().air, v => setS('air', v))), boost,
    Q(t('qPlace'), t('qPlaceS'), choice([[undefined, t('plFront')], ['mid', t('plMid')], ['rear', t('plRear')]], () => (s().place === 'mid' || s().place === 'rear' ? s().place : undefined), v => setS('place', v))),
    Q(t('qFuel'), null, choice([['petrol', t('petrol')], ['e85', t('e85')], ['diesel', t('diesel')], ['methanol', t('methanol')]], () => s().fuel, v => setS('fuel', v))),
    Q(t('qHeads'), null, choice([[2, '2'], [4, '4']], () => s().heads, v => setS('heads', v))), dataForm(), note);
}
// a real engine from its data sheet: the core looks for what the maker does not say
let sheet = {}, matching = 0;
function dataForm() {
  const box = el('details', { className: 'sec', style: 'margin-top:14px' }), F = [['ps', t('power'), t('pow')], ['psAt', t('dfAt'), t('rpm')], ['nm', t('torque'), 'Nm'], ['nmAt', t('dfFrom'), t('rpm')], ['nmTo', t('dfTo'), t('rpm')], ['bore', t('dfBore'), 'mm'], ['stroke', t('dfStroke'), 'mm'], ['cr', t('dfCr'), ':1'], ['redline', t('dfRed'), t('rpm')]], msg = el('p', { className: 'note', role: 'status' }), num = k => { const v = parseFloat(String(sheet[k] ?? '').replace(',', '.')); return v > 0 ? v : 0; };
  const go = el('button', { className: 'btn go', on: { click: () => {
    const kw = num('ps') / PSK(), d = { power: kw, powerAt: num('psAt'), torque: num('nm'), torqueAt: num('nmAt'), torqueTo: num('nmTo') }; if (!d.power && !d.torque) { msg.textContent = t('dfNeed'); return; }
    change(st => { const m = st.simple, fix = { ...(num('bore') && { bore: num('bore') }), ...(num('stroke') && { stroke: num('stroke') }), ...(num('cr') && { cr: num('cr') }), ...(num('redline') && { redline: num('redline') }) }, L = m.custom || layoutById(m.layout); if (fix.bore && fix.stroke) m.cc = Math.round(Math.PI / 4 * fix.bore ** 2 * fix.stroke * L.n / 1000); if (d.torque && m.air !== 'na') m.boost = Math.min(2.8, Math.max(0.2, d.torque / (m.cc / 1000) / (m.fuel === 'diesel' ? 92 : 107) - 1)); if (d.power && m.fuel !== 'diesel') m.style = +Math.min(1, Math.max(0.03, (d.power * 1.35962 / (m.cc / 1000) / (1 + (m.air === 'na' ? 0 : 0.9 * m.boost)) - 50) / 88)).toFixed(2); m.fix = fix; st.over = {}; st.car = undefined; st.preset = null; });
    if (!d.powerAt) d.powerAt = spec.params.redline * 0.92; go.disabled = true; msg.textContent = t('dfWork'); matching = ++job; worker(0).postMessage({ t: 'match', id: matching, spec: { params: spec.params, cyl: spec.cyl }, data: d });
    matched = m => { change(st => Object.assign(st.simple.fix ||= {}, m.params)); go.disabled = false; msg.textContent = t(m.error < 0.05 ? 'dfDone' : 'dfFar', { e: nf(m.error * 100, 1) }); };
  } } }, t('dfGo'));
  box.append(el('summary', {}, t('dfTitle')), el('p', { className: 'sub note' }, t('dfText')), el('div', { className: 'sheet' }, F.map(([k, lab, unit]) => el('label', {}, el('span', {}, lab), el('input', { type: 'text', inputMode: 'decimal', value: sheet[k] ?? '', on: { input: e => (sheet[k] = e.target.value) } }), el('small', {}, unit)))), el('div', { className: 'bar' }, go), msg); return box;
}
let matched = null;
// a real car: which one, what the maker declares, what comes out here
const at = (rpm, k) => { const d = dyno; if (!d || !d.done) return null; const q = d.p.map((p, i) => [d.x[i], p && p[k]]).filter(([, v]) => v != null); for (let i = 1; i < q.length; i++) if (q[i][0] >= rpm) { const [x0, a] = q[i - 1], [x1, b] = q[i]; return a + (b - a) * (rpm - x0) / (x1 - x0); } return q.length ? q[q.length - 1][1] : null; };
const plateau = c => (c.nmTo > c.nmAt ? c.nmAt * 0.4 + c.nmTo * 0.6 : c.nmAt), psOut = v => v * 0.98632;
// the exhaust can be opened while the engine runs
// One exhaust, one control. A real car has its own pipes, the same with open valves, and the modified exhaust; an engine built from nothing starts from quiet, sport or open.
const setPipe = v => change(s => { const c = carById(s.car); if (c && s.simple.exhaust !== c.simple.exhaust) { release(s.simple, 'exhaust', c.simple.exhaust); s.simple.exhaust = c.simple.exhaust; } if (v === 'stock') delete s.pipe; else s.pipe = v; }), setMade = v => change(s => { const e = v === 'tuned' ? 'sport' : v; if (s.simple.exhaust !== e) { release(s.simple, 'exhaust', e); s.simple.exhaust = e; s.preset = null; } if (v === 'tuned') s.pipe = v; else delete s.pipe; });
const setHum = v => change(s => { if (v === undefined) delete s.hum; else s.hum = v; });
function carBar() {
  const box = el('div', { className: 'car' }); binds.push(() => {
    const c = theCar(); if (!c) { box.replaceChildren(el('button', { className: 'btn go', on: { click: showCars } }, t('pickCar')), el('p', { className: 'sub' }, t('carSub', { n: CARS.length }))); return; }
    const stock = isStock(), a = stock && !fresh && at(c.psAt, 'power'), b = stock && !fresh && at(plateau(c), 'torque');      // while the new one is not measured yet, no figures of the one before
    box.replaceChildren(el('h2', {}, carName(c)), el('p', { className: 'sub' }, stock ? (a && b ? t('carDecl', { p: nf(psOut(c.ps)), u: t('pow'), pr: nf(c.psAt), q: nf(c.nm), qr: c.nmTo ? `${nf(c.nmAt)}–${nf(c.nmTo)}` : nf(c.nmAt), a: nf(a * PSK()), b: nf(b) }) : `${c.year}, ${LAY().name}, ${nf(c.cc)} cm³`) : t('carMod')), el('div', { className: 'bar' }, el('button', { className: 'btn go', on: { click: showCars } }, t('carChange')), stock ? '' : el('button', { className: 'btn', on: { click: () => open(carState(c)) } }, t('carReset'))));
  }); return box;
}
let carCls = '', carBrand = '', moreOpen = false; const pickF = {};      // pickF: what the other filters are set to
// every filter is a question that one vehicle can answer. They add up, and each choice shows how many are left
const ncyl = c => c.layout.n, airOf = c => (c.ev ? '' : c.simple.air), FILTERS = [
  ['fuel', [['petrol', 'fPetrol', c => !c.ev && c.simple.fuel !== 'diesel'], ['diesel', 'fDiesel', c => !c.ev && c.simple.fuel === 'diesel'], ['ev', 'fElec', c => c.ev]]],
  ['air', [['na', 'fNa', c => airOf(c) === 'na'], ['turbo', 'fTurbo', c => /^(turbo|bi)/.test(airOf(c))], ['super', 'fSuper', c => airOf(c) === 'super']]],
  ['cyl', [['1', '1–2', c => !c.ev && ncyl(c) < 3], ['3', '3', c => !c.ev && ncyl(c) === 3], ['4', '4', c => !c.ev && ncyl(c) === 4], ['5', '5', c => !c.ev && ncyl(c) === 5], ['6', '6', c => !c.ev && ncyl(c) === 6], ['8', '8', c => !c.ev && ncyl(c) === 8], ['10', '10', c => !c.ev && ncyl(c) === 10], ['12', '12+', c => !c.ev && ncyl(c) >= 12]]],
  ['shape', [['I', 'fInline', c => !c.ev && c.layout.kind === 'I' && ncyl(c) > 1], ['V', 'fV', c => !c.ev && c.layout.kind === 'V'], ['B', 'fFlat', c => !c.ev && c.layout.kind === 'B'], ['x', 'fOther', c => !c.ev && !/^[VB]$/.test(c.layout.kind) && !(c.layout.kind === 'I' && ncyl(c) > 1)]]],
  ['drive', [['fwd', 'fFwd', c => !c.simple.bike && c.simple.drive === 'fwd'], ['rwd', 'fRwd', c => !c.simple.bike && c.simple.drive === 'rwd'], ['awd', 'fAwd', c => !c.simple.bike && c.simple.drive === 'awd'], ['bike', 'fBike', c => !!c.simple.bike]]],
  ['box', [['manual', 'fMan', c => c.simple.box === 'manual' || (c.simple.bike && c.simple.fix.shiftKind === 2)], ['dct', 'fDct', c => c.simple.box === 'dct'], ['auto', 'fAuto', c => c.simple.box === 'auto' || c.simple.box === 'cvt'], ['seq', 'fSeq', c => c.simple.box === 'amt' || (c.simple.box === 'seq' && c.simple.fix.shiftKind !== 2)]]],
  ['year', [['60', 'fOld', c => c.year < 1970], ['70', '1970–89', c => c.year >= 1970 && c.year < 1990], ['90', '1990–2009', c => c.year >= 1990 && c.year < 2010], ['10', '2010+', c => c.year >= 2010]]],
  ['power', [['a', 'fP1', c => c.ps < 150], ['b', 'fP2', c => c.ps >= 150 && c.ps < 300], ['c', 'fP3', c => c.ps >= 300 && c.ps < 600], ['d', 'fP4', c => c.ps >= 600]]],
];
const ALIAS = { Volkswagen: 'vw', Chevrolet: 'chevy', Lamborghini: 'lambo' }; // other words people type, besides the id
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), byName = (a, b) => a.localeCompare(b, 'en', { numeric: true });
function showCars() {
  const find = el('input', { className: 'find', type: 'search', placeholder: t('carFind'), 'aria-label': t('carFindL') }), make = el('select', { className: 'find', 'aria-label': t('carMake') }), out = el('div'), chips = el('div', { className: 'opts' }), more = el('details', { className: 'filters', open: moreOpen }), told = el('p', { className: 'sub', role: 'status' }); more.addEventListener('toggle', () => (moreOpen = more.open));
  const pass = (c, but) => FILTERS.every(([k, o]) => k === but || !pickF[k] || o.find(x => x[0] === pickF[k])[2](c));
  const draw = () => {
    const ofCls = CARS.filter(c => !carCls || (carCls === 'ev' ? c.ev : c.cls === carCls)), inCls = ofCls.filter(c => pass(c)), count = {}; inCls.forEach(c => { count[c.brand] = (count[c.brand] || 0) + 1; });
    const all = Object.keys(count).sort(byName); if (carBrand && !count[carBrand]) all.push(carBrand);
    make.replaceChildren(el('option', { value: '' }, `${t('carMakes')} (${inCls.length})`), ...all.map(b => el('option', { value: b }, `${b} (${count[b] || 0})`))); make.value = carBrand;
    const q = norm(find.value).split(/\s+/).filter(Boolean), list = inCls.filter(c => (!carBrand || c.brand === carBrand) && q.every(w => norm(`${carName(c)} ${c.year} ${c.layout.name} ${c.id} ${ALIAS[c.brand] || ''}`).includes(w))), brands = [...new Set(list.map(c => c.brand))].sort(byName);
    [...chips.children].forEach(b => press(b, b.dataset.v === carCls));
    const on = FILTERS.filter(([k]) => pickF[k]).length, label = k => (k in T ? t(k) : k); told.textContent = t('fFound', { n: list.length });
    more.replaceChildren(el('summary', {}, t('fMore') + (on ? ` (${on})` : '')), ...FILTERS.map(([k, o]) => { const base = ofCls.filter(c => pass(c, k) && (!carBrand || c.brand === carBrand)); return el('div', { className: 'frow' }, el('span', {}, t('f_' + k)), el('div', { className: 'opts' }, o.map(([v, name, is]) => { const n = base.filter(is).length, b = el('button', { className: 'opt', type: 'button', disabled: !n && pickF[k] !== v, on: { click: () => { if (pickF[k] === v) delete pickF[k]; else pickF[k] = v; draw(); more.querySelector(`[data-f="${k}${v}"]`)?.focus(); } }, data: { f: k + v } }, label(name), el('small', {}, String(n))); press(b, pickF[k] === v); return b; }))); }), on ? el('button', { className: 'btn', type: 'button', on: { click: () => { FILTERS.forEach(([k]) => delete pickF[k]); draw(); } } }, t('fClear')) : '');
    out.replaceChildren(...(list.length ? brands.flatMap(b => [el('h3', {}, b), el('div', { className: 'list' }, list.filter(c => c.brand === b).sort((x, y) => byName(x.model, y.model)).map(c => el('div', {}, el('button', { 'aria-current': state.car === c.id, on: { click: () => { dlg.close(); open({ ...carState(c), pipe: state.pipe }); show('drive'); document.activeElement?.blur(); } } }, c.model, el('small', {}, `${c.layout.name}, ${c.ev ? '' : nf(c.cc / 1000, c.cc < 950 ? 2 : 1) + ' L, '}${nf(psOut(c.ps))} ${t('pow')}, ${c.year}`)))))]) : [el('p', { className: 'note' }, t('carNone'))]));
  };
  [['', 'cAll'], ['s', 'cS'], ['p', 'cP'], ['d', 'cD'], ['c', 'cC'], ['r', 'cR'], ['m', 'cM'], ['b', 'cB'], ['ev', 'cE']].forEach(([v, k]) => chips.append(el('button', { className: 'opt', data: { v }, on: { click: () => { carCls = v; draw(); dlg.scrollTop = 0; } } }, t(k))));
  find.addEventListener('input', () => { draw(); dlg.scrollTop = 0; }); make.addEventListener('change', () => { carBrand = make.value; draw(); dlg.scrollTop = 0; }); draw();
  dlg.replaceChildren(el('div', { className: 'dhead' }, el('h2', {}, t('pickCar')), el('button', { className: 'btn', on: { click: () => dlg.close() } }, t('close')), el('div', { className: 'pick' }, find, make), chips), more, told, out, el('p', { className: 'note', style: 'margin-top:18px' }, t('carNote', { n: CHECKED.size }))); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
function pickLayout(id) { const L = layoutById(id), s = state.simple, per = s.cc / LAY().n; let cc = s.cc; if (per && (s.cc < L.cc[0] * 0.6 || s.cc > L.cc[2] * 1.2)) cc = L.cc[1]; change(q => { release(q.simple, 'layout'); if (cc !== q.simple.cc) release(q.simple, 'cc', cc); delete q.simple.custom; q.car = undefined; q.simple.layout = id; q.simple.cc = cc; q.preset = null; ['exMode', 'cross', 'priUneven'].forEach(k => delete q.over[k]); }); }

// ---------------------------------------------------------------- building: expert mode
const fmtP = (p, v) => { const d = p.step >= 1 ? 0 : p.step >= 0.1 ? 1 : p.step >= 0.01 ? 2 : 3; return nf(v, d); };
const setP = (k, v, commit = true) => change(s => { if (v === null || v === spec.auto[k]) delete s.over[k]; else s.over[k] = v; }, { commit });
const openSec = new Set(['block']); let query = '';
function buildExpert() {
  const box = $('expert'), find = el('input', { className: 'find', type: 'search', id: 'find', placeholder: t('find'), 'aria-label': t('find'), value: query }), secs = el('div');
  const secEls = SECTIONS.map(x => ({ ...x, items: x.items.filter(p => spec.params[p.key] !== undefined) })).filter(x => x.items.length).map(sec => {
    const small = el('small'), d = el('details', { className: 'sec', open: openSec.has(sec.id) }, el('summary', {}, sec.name, small)); d.addEventListener('toggle', () => { if (!query) d.open ? openSec.add(sec.id) : openSec.delete(sec.id); });
    if (sec.id === 'block') d.append(customLayout());
    const rows = sec.items.map(p => {
      const lab = p.name, help = p.help, back = el('button', { className: 'back', type: 'button', on: { click: () => setP(p.key, null) } }), row = el('div', { className: 'par' });
      if (p.options) row.append(el('label', {}, lab), choice(p.options, () => spec.params[p.key], v => setP(p.key, v)), el('p', {}, help), back);
      else {
        const id = 'p-' + p.key, num = el('input', { type: 'number', id, min: p.min, max: p.max, step: 'any', inputMode: 'decimal', on: { change: () => { const v = parseFloat(num.value); if (Number.isFinite(v)) setP(p.key, Math.min(p.max, Math.max(p.min, v))); else refresh(); } } }); binds.push(() => { if (document.activeElement !== num) num.value = +spec.params[p.key].toFixed(4); });
        const wideR = p.max / Math.max(p.min, 1e-3) > 40 && p.min > 0; row.append(el('div', { className: 'row' }, el('label', { htmlFor: id }, lab), el('span', { className: 'num' }, num, p.unit)), slider({ min: p.min, max: p.max, step: p.step, log: wideR, get: () => spec.params[p.key], set: (v, c) => setP(p.key, +(Math.round(v / p.step) * p.step).toFixed(5), c) }), el('p', {}, help), back); row.querySelector('input[type=range]').setAttribute('aria-label', lab);
      }
      binds.push(() => { const m = p.key in state.over; row.classList.toggle('mod', m); if (m) { const a = spec.auto[p.key]; back.textContent = t('auto', { v: p.options ? ((o) => (o ? o[1] : a))(p.options.find(o => o[0] === a)) : fmtP(p, a) + ' ' + p.unit }); } });
      row.find = (lab + ' ' + help + ' ' + p.key).toLowerCase(); d.append(row); return row;
    });
    binds.push(() => { const n = sec.items.filter(p => p.key in state.over).length; small.textContent = n ? t('changed', { n }) : ''; }); d.rows = rows; d.id0 = sec.id; return d;
  });
  const filter = () => { query = find.value.trim().toLowerCase(); secEls.forEach(d => { let n = 0; d.rows.forEach(r => { const ok = !query || r.find.includes(query); r.hidden = !ok; n += ok; }); d.hidden = !n; d.open = query ? n > 0 : openSec.has(d.id0); }); }; find.addEventListener('input', filter);
  const reset = el('button', { className: 'btn', on: { click: () => change(q => (q.over = {})) } }, t('customReset')); binds.push(() => (reset.hidden = !Object.keys(state.over).length));
  if (state.simple.ev) { box.replaceChildren(carBar(), el('p', { className: 'note' }, t('evNote'))); return; } secs.append(...secEls); box.replaceChildren(carBar(), find, secs, el('div', { className: 'bar' }, reset)); if (query) filter();
}
function customLayout() {
  const box = el('div', { className: 'par' }); let d = null;
  const draw = () => {
    const L = LAY(); if (!d) { const c = state.simple.custom; box.replaceChildren(el('div', { className: 'row' }, el('label', {}, t('custLay')), el('b', {}, L.name)), el('p', {}, `${t('spOrder')}: ${firingOrder(L.fire).join('-')}`), el('div', { className: 'bar', style: 'margin:10px 0 4px' }, el('button', { className: 'btn', on: { click: () => { d = { kind: L.kind, n: L.n, v: L.v || 60, order: firingOrder(L.fire).join('-'), gaps: '' }; const g = intervals(L.fire); if (g.some(x => Math.abs(x - g[0]) > 0.5)) d.gaps = g.join(' '); draw(); } } }, t('custOn')), c && el('button', { className: 'btn', on: { click: () => pickLayout(LAYOUTS.find(l => l.kind === c.kind && l.n === c.n)?.id || 'i4') } }, t('custOff')))); return; }
    const err = el('p', { style: 'color:var(--red);font-weight:600' }), def = () => { d.order = Array.from({ length: d.n }, (_, i) => i + 1).join('-'); const S = LAYOUTS.find(l => l.kind === d.kind && l.n === d.n); if (S) d.order = firingOrder(S.fire).join('-'); d.gaps = ''; }, inp = (k, w) => el('input', { type: 'text', value: d[k], className: 'find', style: 'margin:4px 0 8px', placeholder: w || '', on: { input: e => (d[k] = e.target.value) } }), sl = (k, min, max, step) => { const b = el('b', {}, d[k]), i = el('input', { type: 'range', min, max, step, value: d[k], 'aria-label': k }); const p = () => i.style.setProperty('--p', (i.value - min) / (max - min) * 100 + '%'); p(); i.addEventListener('input', () => { d[k] = +i.value; b.textContent = i.value; p(); }); i.addEventListener('change', () => { if (k === 'n') { if (d.kind === 'B' && d.n % 2) d.n = Math.min(16, d.n + 1); def(); draw(); } }); return [b, i]; };
    const [nb, ni] = sl('n', d.kind === 'I' ? 1 : 2, d.kind === 'I' ? 12 : 16, d.kind === 'I' ? 1 : 2), [vb, vi] = sl('v', 10, 170, 1);
    const kinds = el('div', { className: 'opts' }, ['I', 'V', 'B'].map(k => { const b = el('button', { className: 'opt', type: 'button', on: { click: () => { d.kind = k; if (k !== 'I' && d.n % 2) d.n = Math.max(2, d.n + 1); if (k === 'I') d.n = Math.min(12, d.n); def(); draw(); } } }, t('f' + k)); press(b, d.kind === k); return b; }));
    box.replaceChildren(el('label', {}, t('custLay')), kinds, el('div', { className: 'val', style: 'margin-top:12px' }, el('span', {}, t('custN')), nb), ni, d.kind === 'V' ? el('div', { className: 'val' }, el('span', {}, t('custV')), vb) : '', d.kind === 'V' ? vi : '', el('label', {}, t('custOrder')), inp('order'), el('label', {}, t('custGaps')), inp('gaps', t('custEven')), el('p', {}, t('custNote')), err, el('div', { className: 'bar' }, el('button', { className: 'btn go', on: { click: () => {
      const o = d.order.split(/[^0-9]+/).filter(Boolean).map(Number); if (o.length !== d.n || new Set(o).size !== d.n || o.some(x => x < 1 || x > d.n)) { err.textContent = t('custBad', { n: d.n }); return; }
      const g = d.gaps.replace(/,/g, '.').split(/[^0-9.]+/).filter(Boolean).map(Number), sum = g.reduce((a, b) => a + b, 0); if (g.length && (g.length !== d.n || Math.abs(sum - 720) > 0.6)) { err.textContent = t('custGapBad', { n: d.n, s: nf(sum) }); return; }
      let fire = evenFire(d.n, o); if (g.length) { let a = 0; o.forEach((c, i) => { fire[c - 1] = a; a += g[i]; }); } const c = { kind: d.kind, n: d.n, v: d.kind === 'I' ? 0 : d.kind === 'B' ? 180 : d.v, fire }; d = null; change(q => { release(q.simple, 'layout'); q.car = undefined; q.simple.custom = c; q.preset = null; ['exMode', 'cross'].forEach(k => delete q.over[k]); });
    } } }, t('custApply')), el('button', { className: 'btn', on: { click: () => { d = null; draw(); } } }, t('close'))));
  };
  let key = ''; binds.push(() => { const k = JSON.stringify([state.simple.layout, state.simple.custom]); if (k !== key) { key = k; d = null; draw(); } }); return box;
}

// ---------------------------------------------------------------- advice
function advise() { if (state.simple.ev) { $('advice').replaceChildren(); return; }
  const p = spec.params, d = dyno, out = [], q = d.p.filter(Boolean), a = best(d, 'power'); if (!a || !q.length) return; const top = q[q.length - 1], add = (sev, txt, ...fix) => out.push([sev, txt, fix]), over = (k, v) => () => change(s => (s.over[k] = v)), rnd = (k, v) => { const P = PARAM[k]; return Math.min(P.max, Math.max(P.min, +(Math.round(v / P.step) * P.step).toFixed(4))); };
  const hi = q.filter(x => x.rpm > p.redline * 0.35), kn = hi.reduce((s, x) => s + x.retard, 0) / Math.max(hi.length, 1);
  if (kn > 7 && p.fuel !== 2) add(kn > 14 ? 2 : 1, t('aKnock', { v: nf(kn) }), p.fuel === 0 ? [t('aKnockF'), () => change(s => { release(s.simple, 'fuel', 'e85'); s.simple.fuel = 'e85'; delete s.over.fuel; })] : null, p.forced && kn > 12 ? [t('aKnockB'), () => change(s => { release(s.simple, 'boost'); s.simple.boost = Math.max(0.2, +(p.boost * 0.75).toFixed(2)); delete s.over.boost; })] : [t('aKnockC'), over('cr', rnd('cr', p.cr - 1))]);
  const sp = 2 * p.stroke / 1000 * p.redline / 60; if (sp > 25.6) add(sp > 28 ? 2 : 1, t('aSpeed', { v: nf(sp, 1) }), [t('aSpeedF'), over('redline', rnd('redline', 25 * 30000 / p.stroke))]);
  if (top.map < (p.forced ? 0.9 : 0.925) && !p.itb && p.fuel !== 2) add(1, t('aThr', { v: nf(top.map / p.ambP * 100) }), [t('aThrF'), over('thrDia', rnd('thrDia', p.thrDia * 1.18))]);
  const egt = Math.max(...q.map(x => x.egt)) - 273; if (egt > 1130 && p.fuel !== 2) add(1, t('aHot', { v: nf(egt) }), p.lamFull > 0.8 ? [t('aHotF'), over('lamFull', rnd('lamFull', p.lamFull - 0.05))] : null);
  const pk = Math.max(...q.map(x => x.pmax)); if (pk > (p.fuel === 2 ? 215 : 135)) add(2, t('aPeak', { v: nf(pk) }), p.forced ? [t('aKnockB'), () => change(s => { release(s.simple, 'boost'); s.simple.boost = Math.max(0.2, +(p.boost * 0.8).toFixed(2)); delete s.over.boost; })] : [t('aKnockC'), over('cr', rnd('cr', p.cr - 1))]);
  if (top.collP > (p.forced === 1 ? 4.2 : 1.55)) add(1, t('aBack', { v: nf(top.collP, 1) }), p.forced === 1 ? [t('aBackF'), over('turbArea', rnd('turbArea', p.turbArea * 1.25))] : [t('aBackF'), over('colDia', rnd('colDia', p.colDia * 1.15))]);
  if (p.forced === 1) { const w = q.find(x => x.boost > p.boost * 0.8); if (w && w.rpm > p.redline * 0.55) add(0, t('aLag', { v: nf(w.rpm) }), [t('aLagF'), () => change(s => { s.over.compDia = rnd('compDia', p.compDia * 0.88); s.over.turbArea = rnd('turbArea', p.turbArea * 0.78); })]); }
  if (a === top && sp < 24 && top.torque > 0.86 * best(d, 'torque').torque) add(0, t('aMore'), [t('aMoreF'), over('redline', rnd('redline', Math.min(p.redline * 1.08, 25 * 30000 / p.stroke)))]); else if (top.power < a.power * 0.86) add(0, t('aFall', { v: nf(a.rpm) }));
  if (p.inDur + p.exDur > 474 && p.idle < 1000 && mode === 'expert') add(0, t('aIdle'), [t('aIdleF'), over('idle', rnd('idle', p.idle + 200))]);
  out.sort((x, y) => y[0] - x[0]); const icon = s => `<svg viewBox="0 0 20 20" aria-hidden="true">${s ? `<path d="M10 2 19 18H1Z" fill="${s > 1 ? 'var(--red)' : 'none'}" stroke="${s > 1 ? 'var(--red)' : 'var(--s3)'}" stroke-width="2" stroke-linejoin="round"/><path d="M10 8v4.500M10 14.800v.4" stroke="${s > 1 ? 'var(--onred)' : 'var(--s3)'}" stroke-width="2" stroke-linecap="round"/>` : '<circle cx="10" cy="10" r="8" fill="none" stroke="var(--s2)" stroke-width="2"/><path d="M10 9v5M10 6v.2" stroke="var(--s2)" stroke-width="2" stroke-linecap="round"/>'}</svg>`;
  $('advice').replaceChildren(el('h2', {}, t('advice')), ...(out.length ? out.slice(0, mode === 'simple' ? 3 : 9).map(([s, txt, fix]) => { const f = fix.filter(Boolean)[mode === 'simple' ? 0 : fix.filter(Boolean).length - 1]; const r = el('div', { className: 'tip' }); r.innerHTML = icon(s); r.append(el('span', {}, txt), f ? el('button', { className: 'btn', on: { click: f[1] } }, f[0]) : ''); return r; }) : [el('p', { className: 'note' }, t('allGood'))]));
}

// ---------------------------------------------------------------- instruments
let tab = 'dyno', logPV = false; const TABS = () => (mode === 'expert' ? ['dyno', 'road', 'cyl', 'wave', 'bal', 'sound', 'spec'] : ['dyno', 'road', 'sound', 'spec']), TN = { road: 'testRoad', dyno: 'tDyno', cyl: 'tCyl', wave: 'tWave', bal: 'tBal', sound: 'tSound', spec: 'tSpec' };
function tabs() { if (!TABS().includes(tab)) tab = 'dyno'; const look = tab === 'cyl' || tab === 'wave'; audio.post({ t: 'watch', v: look }); if (!look && wave) wave.live = false; $('tabs').replaceChildren(...TABS().map(k => el('button', { role: 'tab', 'aria-selected': k === tab, on: { click: () => { tab = k; tabs(); pane(); } } }, t(TN[k])))); }
const plot = (id, title, keys = []) => el('div', { className: 'plot' }, el('h3', {}, title, ...keys.map(([c, n, dash]) => { const s = el('span', {}, el('i', { style: dash ? `background:repeating-linear-gradient(90deg,${c} 0 4px,transparent 4px 8px)` : `background:${c}` }), n); return s; })), el('canvas', { id, role: 'img', 'aria-label': title }));
function pane() {
  const P = $('pane');
  if (tab === 'dyno') {
    const ks = before ? [['var(--ghost)', t('before')]] : []; if (pinned) ks.push(['var(--s3)', t('pinned'), 1]); if (isStock()) ks.push(['var(--s3)', t('declared')]);
    P.replaceChildren(el('div', { className: 'two' }, plot('cPow', `${t('power')}, ${t('pow')}`, ks), plot('cTq', `${t('torque')}, Nm`, [])), el('div', { className: 'bar' }, el('button', { className: 'btn go', on: { click: sweep } }, t('pull')), el('button', { className: 'btn', on: { click: () => { pinned = pinned ? null : dyno && { x: dyno.x, p: dyno.p }; pane(); } } }, t(pinned ? 'unpin' : 'pin')), mode === 'expert' ? holdCtl() : ''),
      mode === 'expert' ? el('div', {}, el('h2', { style: 'font-size:18px;margin:14px 0 8px' }, t('more')), el('div', { className: 'two' }, plot('cVe', t('mVe') + ', %'), plot('cBs', t('mBsfc') + ', g/kWh'), plot('cMap', t('mMap') + ', bar'), plot('cEgt', t('mEgt') + ', °C'), plot('cAdv', t('mAdv') + ', °'))) : ''); paneDyno();
  } else if (tab === 'road') roadPane(P);
  else if (tab === 'cyl') {
    P.replaceChildren(el('p', { className: 'note' }, t('cNote')), el('div', { className: 'two' }, plot('cP', t('cPT') + ', bar'), plot('cPV', t('cPV') + ', bar'), plot('cL', t('cLift') + ', mm', [['var(--s2)', t('inn')], ['var(--s1)', t('exx')]]), plot('cPt', t('cPort') + ', bar', [['var(--s2)', t('inn')], ['var(--s1)', t('exx')]])), el('button', { className: 'chip', 'aria-pressed': logPV, on: { click: e => { logPV = !logPV; press(e.target, logPV); paneLive(true); } } }, t('logS'))); paneLive(true);
  } else if (tab === 'wave') { P.replaceChildren(el('p', { className: 'note' }, t('wNote')), el('div', { className: 'two' }, el('div', {}, plot('wEx', t('wEx')), el('p', { className: 'note' }, t('atValve'))), el('div', {}, plot('wIn', t('wIn')), el('p', { className: 'note' }, t('atValveIn')))), holdCtl()); paneLive(true); }
  else if (tab === 'bal') {
    const g = intervals(spec.cyl.map(c => c.fire)), ev = g.every(x => Math.abs(x - g[0]) < 0.6), b = balance(spec.cyl, 2 * spec.params.rod / spec.params.stroke), f = v => (v < 0.03 ? t('bZero') : nf(v, 2) + ' ' + t('bUnit')), pins = crankPins(spec.cyl);
    P.replaceChildren(el('div', { className: 'two' }, el('div', {}, plot('cRing', t('bRing')), el('p', { className: 'note' }, ev ? t('bEven', { v: nf(g[0], g[0] % 1 ? 1 : 0) }) : t('bOdd', { v: g.map(x => nf(x) + '°').join(', ') }), ' ', t('bNote'))), el('div', {}, el('div', { className: 'plot' }, el('h3', {}, t('bForces'))), el('table', {}, [['bF1', b.f1], ['bF2', b.f2], ['bM1', b.m1], ['bM2', b.m2]].map(([k, v]) => el('tr', {}, el('td', {}, t(k)), el('td', {}, f(v))))), el('div', { className: 'plot', style: 'margin-top:18px' }, el('h3', {}, t('bPins'))), el('p', { className: 'note' }, pins.map((x, i) => `${i + 1}: ${nf(x)}°`).join('   '))))); ring($('cRing'), spec.cyl);
  } else if (tab === 'sound') {
    const sl = (k, lab) => { const o = el('output', {}, Math.round(mix[k] * 100)), i = el('input', { type: 'range', min: 0, max: k === 'vol' ? 1 : k === 'rev' ? 2 : 1.5, step: 0.01, value: mix[k], 'aria-label': lab }), p = () => i.style.setProperty('--p', i.value / i.max * 100 + '%'); p(); i.addEventListener('input', () => { mix[k] = +i.value; o.textContent = Math.round(i.value * 100); p(); k === 'vol' ? audio.setVolume(mix.vol) : k === 'rev' ? audio.setPlace(mix.place, mix.rev) : audio.post({ t: 'mix', v: { [k]: mix[k] } }); later('save', save, 400); }); return [el('span', {}, lab), i, o]; };
    const group = (items, get, set) => { const b = el('div', { className: 'opts', style: 'margin-bottom:12px' }); items.forEach(([v, n]) => { const x = el('button', { className: 'opt', on: { click: () => { set(v); [...b.children].forEach(q => press(q, q === x)); } } }, n); press(x, get() === v); b.append(x); }); return b; };
    P.replaceChildren(el('div', { className: 'two' },
      el('div', {}, el('div', { className: 'plot' }, el('h3', {}, t('sMix'))), el('div', { className: 'mix' }, ...(spec.params.evKw > 0 && spec.params.evSound !== 4 ? [] : sl('ex', t('sEx'))), ...sl('in', t(spec.params.evKw > 0 ? 'sRoad' : 'sIn')), ...sl('me', t(spec.params.evKw > 0 ? 'sMot' : 'sMe')), ...(spec.params.forced > 0.5 && !(spec.params.evKw > 0) ? sl('bo', t(spec.params.forced > 1.5 ? 'sSc' : 'sTu')) : []), ...sl('vol', t('sVol'))), el('div', { className: 'plot', style: 'margin-top:14px' }, el('h3', {}, t('sPlace'))), group([['dry', t('pDry')], ['open', t('pOpen')], ['garage', t('pGarage')], ['tunnel', t('pTunnel')]], () => mix.place, setPlace), el('div', { className: 'mix' }, ...sl('rev', t('sRev'))), el('div', { className: 'plot' }, el('h3', {}, t('sSlow'))), group([[1, '1×'], [0.5, '1/2'], [0.25, '1/4'], [0.1, '1/10']], () => slow, v => { slow = v; audio.post({ t: 'speed', v }); }), el('div', { className: 'plot' }, el('h3', {}, t('sQual'))), group([[-1, t('qAuto')], [0, t('qHigh')], [1, t('qMed')], [2, t('qLow')]], () => mix.q ?? -1, v => { mix.q = v; audio.post({ t: 'quality', v }); save(); }), el('p', { className: 'note', id: 'qNow' })),
      el('div', {}, plot('cSp', t('sSpec')), plot('cWf', t('sWave')), el('div', { className: 'bar' }, el('button', { className: 'btn', id: 'rec', on: { click: record } }, t(recOn ? 'sRecStop' : 'sRec'))), el('div', { className: 'plot' }, el('h3', {}, t('sLoops'))), el('p', { className: 'note' }, t('sLoopsN')), el('div', { className: 'bar' }, el('button', { className: 'btn', id: 'loopGo', disabled: !!loopFiles, on: { click: loops } }, t('sLoopsGo')), el('button', { className: 'btn', on: { click: () => deliver(slug() + '.eaengine', engineText(), 'text/plain') } }, t('gmFile')), el('button', { className: 'btn', on: { click: showGame } }, t('gmHow')))))); 
  } else if (tab === 'spec') {
    const p = spec.params, a = dyno && best(dyno, 'power'), b = dyno && best(dyno, 'torque'), q = dyno ? dyno.p.filter(Boolean) : [], ov = Math.max(0, 360 - p.exCtr + p.exDur / 2 - (360 + p.inCtr - p.inDur / 2)), bs = q.filter(x => x.bsfc > 0).reduce((m, x) => Math.min(m, x.bsfc), 1e9), rows = [['spDisp', nf(spec.cc) + ' cm³'], ['power', a ? `${nf(a.power * PSK())} ${t('pow')} (${nf(a.power)} kW), ${nf(a.rpm)} ${t('rpm')}` : '–'], ['torque', b ? `${nf(b.torque, b.torque < 30 ? 1 : 0)} Nm, ${nf(b.rpm)} ${t('rpm')}` : '–'], ['spLit', a ? `${nf(a.power * PSK() / spec.cc * 1000)} ${t('pow')}/L` : '–'], ['spBmep', b ? nf(b.bmep, 1) + ' bar' : '–'], ['spBs', `${nf(p.bore, 1)} × ${nf(p.stroke, 1)} mm`], ['spCr', nf(p.cr, 1) + ':1'], ['spRed', `${nf(p.redline)} ${t('rpm')}`], ['spPist', nf(2 * p.stroke / 1000 * p.redline / 60, 1) + ' m/s'], ['spOver', nf(ov) + '°'], ['spBsfc', bs < 1e9 ? nf(bs) + ' g/kWh' : '–'], ['spOrder', firingOrder(spec.cyl.map(c => c.fire)).join('-')]]; if (p.forced && q.length) rows.splice(5, 0, ['spBoost', nf(Math.max(...q.map(x => x.boost)), 2) + ' bar']);
    P.replaceChildren(el('div', { className: 'two' }, el('table', {}, rows.map(([k, v]) => el('tr', {}, el('td', {}, t(k)), el('td', {}, v)))), el('div', { className: 'wide' }, el('table', {}, el('tr', {}, [t('rpm'), t('pow'), 'Nm', '%', 'bar', '°C', 'g/kWh'].map(h => el('th', {}, h))), q.map(x => el('tr', {}, [nf(x.rpm), nf(x.power * PSK()), nf(x.torque, x.torque < 30 ? 1 : 0), nf(x.ve * 100), nf(x.map, 2), nf(x.egt - 273), nf(x.bsfc)].map(v => el('td', {}, v))))))));
  }
}
// the road: what surrounds the car, and the numbers that go back and forth between car and engine
function roadPane(P) {
  const group = (items, get, set) => { const b = el('div', { className: 'opts', style: 'margin:0 0 12px' }); items.forEach(([v, n]) => { const x = el('button', { className: 'opt', on: { click: () => { set(v); save(); [...b.children].forEach(q => press(q, q === x)); } } }, n); press(x, get() === v); b.append(x); }); return b; }, h = k => el('div', { className: 'plot' }, el('h3', {}, t(k)));
  const sl = (k, lab, min, max, step, unit) => { const o = el('output', {}, `${nf(road[k])} ${unit}`), i = el('input', { type: 'range', min, max, step, value: road[k], 'aria-label': lab }), p = () => i.style.setProperty('--p', (i.value - min) / (max - min) * 100 + '%'); p(); i.addEventListener('input', () => { road[k] = +i.value; o.textContent = `${nf(road[k])} ${unit}`; p(); later('save', save, 400); }); return [el('span', {}, lab), i, o]; };
  P.replaceChildren(el('div', { className: 'stops', id: 'rdStops' }), el('div', { className: 'two' },
    el('div', {}, h('rdGround'), group(['asphalt', 'wet', 'gravel', 'grass', 'snow'].map(k => [k, t('rd_' + k)]), () => road.surface, v => (road.surface = v)), h('rdAir'), el('div', { className: 'mix road' }, ...sl('down', t('rdDown'), 0, 1200, 20, 'kg'), ...sl('wind', t('rdWind'), -80, 80, 5, 'km/h'), ...sl('height', t('rdHeight'), 0, 3000, 100, 'm'), ...sl('tyres', t('rdTyres'), 0, 100, 5, '%')), h('rdHelp'), group([[true, t('rdAuto')], [false, t('rdMan')]], () => road.auto, v => (road.auto = v)), group([[true, t('rdTc')], [false, t('rdNoTc')]], () => road.tc, v => (road.tc = v)), group([[true, 'Launch control'], [false, t('rdNoLc')]], () => road.lc, v => (road.lc = v)), el('p', { className: 'note', id: 'rdBox' }), h('sPlace'), group([['open', t('pOpen')], ['tunnel', t('pTunnel')], ['garage', t('pGarage')]], () => mix.place, setPlace), el('div', { className: 'bar' }, el('button', { className: 'btn go', on: { click: async () => { if (!wanted) await startStop(); lever(() => { if (car.neutral) car.up(); }); } } }, t('rdGo')))),
    el('div', {}, h('rdSays'), el('table', { id: 'rdIn' }), el('div', { className: 'plot', style: 'margin-top:16px' }, el('h3', {}, t('rdAnswers'))), el('table', { id: 'rdOut' }), el('p', { className: 'note' }, t('rdNote')))));
  roadLive();
}
function roadLive() {
  if (around && $('rdBox')) { const s = t('bx_' + around.box) + (around.cvt ? '.' : `, ${t('bxMs', { n: nf(around.shiftTime * 1000) })}.${car && car.launchRpm && road.lc ? ' ' + t(around.box === 'manual' ? 'lcFoot' : around.box === 'auto' ? 'lcOil' : 'lcUnit', { n: nf(Math.round((around.box === 'auto' ? car.stallRpm() : car.launchRpm()) / 50) * 50) }) + '.' : ''}`); if ($('rdBox').textContent !== s) $('rdBox').textContent = s; }
  const A = $('rdIn'), B = $('rdOut'); if (!A) return; const W = car && car.timer || {}; $('rdStops').replaceChildren(...[['r100', W.t100], ['r200', W.t200], ['r400', W.d400]].map(([k, v]) => el('p', {}, el('b', {}, v ? nf(v, 1) + ' s' : '–'), el('span', {}, t(k))))); const on = car && !car.neutral && link, s = on ? link.said : {}, o = on ? answer : {}, d = '–', lit = o.fuel && car.speed > 1.5 ? o.fuel / (spec.params.fuel === 2 ? 0.84 : 0.745) / car.speed * 100 : 0;
  const fill = (T0, rows) => { if (T0.rows.length !== rows.length) T0.replaceChildren(...rows.map(() => el('tr', {}, el('td'), el('td')))); rows.forEach(([a, b], i) => { T0.rows[i].cells[0].textContent = a; T0.rows[i].cells[1].textContent = on ? b : d; }); };
  fill(A, [[t('rSpeed'), nf((s.roadSpeed || 0) * 3.6) + ' km/h'], [t('rdWheel'), nf((s.wheelSpeed || 0) * (car ? car.wheelR : 0) * 3.6) + ' km/h'], [t('rdSlip'), nf((s.slipSpeed || 0) * 3.6) + ' km/h'], [t('rdLoad'), nf((s.tyreLoad || 1) * 100) + ' %'], [t('rdAirS'), nf((s.airSpeed || 0) * 3.6) + ' km/h'], [t('rdRatio'), s.gear ? `${s.gear}, ${nf(s.gearRatio, 2)}:1` : 'N']]);
  fill(B, [[t('rdWT'), nf(o.wheelTorque) + ' Nm'], [t('rdWJ'), nf(o.wheelInertia, 1) + ' kg m²'], [t('rdET'), nf(o.torque) + ' Nm'], [t('rPow'), nf(o.power * PSK()) + ' ' + t('pow')], [t('rdLock'), !(o.clutchMax > 1) ? t('rdOpen') : o.clutchLock > 0.5 ? t('rdLocked') : t('rdSlipping')], [t('rdFuel'), lit > 0 && lit < 400 ? `${nf(lit, 1)} L/100 km` : `${nf(o.fuel, 2)} g/s`]]);
}
function holdCtl() { const box = el('div', { className: 'q', style: 'padding:6px 0;flex:1 1 260px' }); const draw = () => { const red = spec.params.redline, b = el('b', {}, holdRpm ? nf(holdRpm) + ' ' + t('rpm') : ''), i = el('input', { type: 'range', min: 600, max: red, step: 50, value: holdRpm || red * 0.5, 'aria-label': t('hold') }), p = () => i.style.setProperty('--p', (i.value - 600) / (red - 600) * 100 + '%'); p(); i.addEventListener('input', () => { holdRpm = +i.value; b.textContent = nf(holdRpm) + ' ' + t('rpm'); p(); push(); getGoing(); off.hidden = false; }); const off = el('button', { className: 'back', style: 'display:inline;color:var(--red);font-weight:600;text-decoration:underline', hidden: !holdRpm, on: { click: () => { holdRpm = null; push(); draw(); } } }, t('holdOff')); box.replaceChildren(el('div', { className: 'val' }, el('span', { style: 'font-weight:700' }, t('hold')), b), i, off); }; draw(); return box; }
function paneDyno() {
  if (tab !== 'dyno' || !dyno || !$('cPow')) return; const X = [0, dyno.red * 1.02], fx = v => (v ? nf(v / 1000, v % 1000 ? 1 : 0) + 'k' : '0'), fxt = v => nf(v) + ' ' + t('rpm'), K = PSK(), get = (d, f) => d.p.map(q => (q ? f(q) : null)), vline = running && tele ? tele.rpm : null;
  const draw = (id, f, col, { fy, unit = '', zero, h = 190, name } = {}) => { const cv = $(id); if (!cv) return; const all = [dyno, before, pinned].filter(Boolean).flatMap(d => get(d, f)).filter(v => v != null); if (!all.length) return; const mx = Math.max(...all), mn = Math.min(...all), pad = (mx - mn) * 0.12 || 1, y = zero ? [0, mx * 1.1] : [mn - pad, mx + pad], s = []; const F = v => (fy || nf)(v) + unit; if (before) s.push({ x: before.x, y: get(before, f), color: '--ghost', width: 2, name: t('before'), fmt: F }); if (pinned) s.push({ x: pinned.x, y: get(pinned, f), color: '--s3', width: 2, dash: [5, 4], name: t('pinned'), fmt: F }); const ys = get(dyno, f), top = ys.reduce((a, v, i) => (v != null && (a < 0 || v > ys[a]) ? i : a), -1); s.push({ x: dyno.x, y: ys, color: col, width: 2.6, name, fmt: F, mark: zero && top >= 0 && dyno.done ? top : null }); const cr = zero && isStock() ? theCar() : null; if (cr) { const pw = id === 'cPow'; s.push({ x: [pw ? cr.psAt : plateau(cr)], y: [pw ? psOut(cr.ps) : cr.nm], color: '--s3', name: t('declared'), fmt: F, mark: 0 }); y[1] = Math.max(y[1], s[s.length - 1].y[0] * 1.06); } lines(cv, { series: s, x: X, y, fx, fxt, fy: fy || (v => nf(v)), h, vline }); };
  draw('cPow', q => q.power * K, '--s1', { zero: true, unit: ' ' + t('pow'), name: t('power') }); draw('cTq', q => q.torque, '--s2', { zero: true, unit: ' Nm', name: t('torque') });
  if (mode === 'expert') { draw('cVe', q => q.ve * 100, '--s2', { h: 140, unit: ' %', name: t('mVe') }); draw('cBs', q => (q.bsfc > 0 ? q.bsfc : null), '--s1', { h: 140, name: t('mBsfc') }); draw('cMap', q => q.map, '--s2', { h: 140, fy: v => nf(v, 2), name: t('mMap') }); draw('cEgt', q => q.egt - 273, '--s1', { h: 140, name: t('mEgt') }); draw('cAdv', q => q.adv, '--s2', { h: 140, name: t('mAdv') }); }
}
let lastLive = 0;
function paneLive(force) {
  if (!wave || (!force && performance.now() - lastLive < 150)) return; lastLive = performance.now(); const s = wave.scope, A = Array.from({ length: 720 }, (_, i) => i), row = k => s.subarray(k * 720, k * 720 + 720), f1 = v => nf(v, 1), deg = v => nf(v) + '°', xt = [0, 180, 360, 540, 720], mx = r => r.reduce((a, v) => Math.max(a, v), 0), mn = r => r.reduce((a, v) => Math.min(a, v), 1e9);
  if (tab === 'cyl' && $('cP')) {
    const P = row(0), V = row(1), M = mx(P); // centre the bang
    const sh = A.map(i => (i + 360) % 720), X = A.map(i => i - 360), pick = r => sh.map(i => r[i]); lines($('cP'), { series: [{ x: X, y: pick(P), color: '--s1', name: t('cPT'), fmt: v => f1(v) + ' bar' }], x: [-360, 360], y: [0, M * 1.08], xt: [-360, -180, 0, 180, 360], fx: deg, h: 190 });
    lines($('cPV'), { series: [{ x: V, y: P, color: '--s1', close: true }], x: [0, mx(V) * 1.04], y: logPV ? [0.15, M * 1.4] : [0, M * 1.08], log: logPV, fx: v => nf(v), fy: v => nf(v, v < 1 ? 1 : 0), h: 190, nohover: true });
    lines($('cL'), { series: [{ x: A, y: row(3), color: '--s1', name: t('exx'), fmt: v => f1(v) + ' mm' }, { x: A, y: row(2), color: '--s2', name: t('inn'), fmt: v => f1(v) + ' mm' }], x: [0, 720], y: [0, Math.max(mx(row(2)), mx(row(3))) * 1.12], xt, fx: deg, fy: f1, h: 170 });
    const a = Math.min(mn(row(4)), mn(row(5))), b = Math.max(mx(row(4)), mx(row(5))); lines($('cPt'), { series: [{ x: A, y: row(5), color: '--s1', name: t('exx'), fmt: v => nf(v, 2) + ' bar' }, { x: A, y: row(4), color: '--s2', name: t('inn'), fmt: v => nf(v, 2) + ' bar' }], x: [0, 720], y: [a - 0.05, b + 0.08], xt, fx: deg, fy: v => nf(v, 1), h: 170 });
  }
  if (tab === 'wave' && $('wEx')) {
    const I = wave.info, nc = wave.cells; let c0 = 0; const f = spec.cyl[0].fire, li = row(2), le = row(3), span = r => { let a = -1, b = -1; for (let i = 0; i < 720; i++) if (r[i] > 0.2 && r[(i + 719) % 720] <= 0.2) a = i; else if (r[i] <= 0.2 && r[(i + 719) % 720] > 0.2) b = i; return a < 0 ? [] : [[a, b]]; };
    for (let i = 0; i < I.length; i += 3) { const n = I[i + 2], tp = I[i]; if (I[i + 1] === 0 && (tp === 0 || tp === 1)) { const m = []; for (let a = 0; a < 120; a++) { const b = (a + Math.round(f / 6)) % 120, r = []; for (let c = 0; c < n; c++) r.push(wave.waves[b * nc + c0 + (tp === 0 ? n - 1 - c : c)]); m.push(r); } waveMap($(tp ? 'wEx' : 'wIn'), m, { open: span(tp ? le : li), h: 190 }); } c0 += n; }
  }
}
function soundPlots() {
  if (tab !== 'sound' || !$('cSp') || !audio.analyser) return; const an = audio.analyser, F = new Float32Array(an.frequencyBinCount), W = new Float32Array(1600), sr = audio.ctx.sampleRate; an.getFloatFrequencyData(F); an.getFloatTimeDomainData(W);
  const x = [], y = []; for (let i = 1; i < 260; i++) { const hz = 25 * Math.pow(480, i / 259), k = Math.min(F.length - 1, Math.max(1, Math.round(hz / (sr / 2) * F.length))); x.push(i / 259); y.push(Math.max(-110, F[k])); } const pos = h => Math.log(h / 25) / Math.log(480);
  lines($('cSp'), { series: [{ x, y, color: '--s1', width: 1.6 }], x: [0, 1], y: [-100, -15], xt: [50, 200, 1000, 5000].map(pos), fx: v => { const h = 25 * Math.pow(480, v); return h > 900 ? nf(h / 1000) + ' kHz' : nf(h) + ' Hz'; }, fy: v => nf(v) + ' dB', h: 170, nohover: true });
  lines($('cWf'), { series: [{ x: Array.from(W, (_, i) => i / sr * 1000), y: W, color: '--s2', width: 1.4 }], x: [0, 1600 / sr * 1000], y: [-1, 1], fx: v => nf(v) + ' ms', fy: v => nf(v, 1), h: 130, nohover: true });
}
setInterval(() => { soundPlots(); const qn = $('qNow'); if (qn) qn.textContent = running ? t('qNow', { q: t(['qHigh', 'qMed', 'qLow'][quality]).toLowerCase(), l: nf(load * 100) }) : ''; if (tab === 'dyno' && running) paneDyno(); }, 90);

// ---------------------------------------------------------------- files, garage, sharing
let recOn = false; const slug = () => engineName().normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'engine';
let hostSave = null; if (globalThis.claude?.use) globalThis.claude.use('downloads').then(d => (hostSave = d)).catch(() => {});
async function deliver(name, data, type) { const blob = data instanceof Blob ? data : new Blob([data], { type }); if (hostSave) { try { await hostSave.save({ filename: name, data: blob }); } catch (e) { console.warn(e); } return; } const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }
async function record() { if (!recOn) { await getGoing(); audio.post({ t: 'rec', on: true }); } else audio.post({ t: 'rec', on: false }); recOn = !recOn; const b = $('rec'); if (b) b.textContent = t(recOn ? 'sRecStop' : 'sRec'); }
function loops() { const red = spec.params.redline, lo = Math.max(900, Math.round(spec.params.idle / 50) * 50); loopFiles = []; $('loopGo').disabled = true; worker(0).postMessage({ t: 'loops', id: ++job, spec: { params: spec.params, cyl: spec.cyl }, rpms: Array.from({ length: 8 }, (_, i) => Math.round(lo * Math.pow(red / lo, i / 7) / 50) * 50), mix }); if (dyno && !dyno.done) later('dyno', runDyno, 100); }
const enc = s => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(s)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const pack = () => 'e-' + enc(isStock() && !state.name ? { c: state.car, e: state.pipe, h: state.hum } : { e: state.pipe, h: state.hum, n: engineName(), s: state.simple, o: state.over, c: state.car });
// the text file read by eaes_load_text() in the C library and by the web module
const engineText = () => `# ${engineName()}\n# EAEngineSim engine file\n${spec.cyl.map(c => `cyl ${c.bank} ${+c.fire.toFixed(3)} ${c.line} ${c.group}`).join('\n')}\n${Object.entries(spec.params).map(([k, v]) => `${k} ${v}`).join('\n')}\n`;
function showGame() {
  const id = isStock() ? state.car : null, code = s => el('pre', {}, el('code', {}, s)), file = `${slug()}.eaengine`;
  dlg.replaceChildren(el('h2', {}, t('gmHow')), el('p', { className: 'note' }, t('gmIntro')), el('h3', {}, t('gm1')), el('p', { className: 'note' }, t('gm1t')),
    el('h3', {}, t('gm2')), el('p', { className: 'note' }, t('gm2t')), code(`#include "eaenginesim.h"\n\neaes_engine* e = eaes_create(48000, EAES_MEDIUM);\n${id ? `eaes_load_car(e, "${id}");` : `eaes_load_text(e, text);   // ${file}`}\neaes_start(e);\n\n// every frame: the car says what it is doing\neaes_input in; eaes_input_init(&in);\nin.throttle = pedal;  in.gear = gear;  in.gear_ratio = ratio;\nin.wheel_speed = wheels;  in.air_speed = speed;\neaes_update(e, &in);\n\n// and the engine answers\neaes_output out; eaes_get_output(e, &out);\nwheels = eaes_step_wheels(&out, wheels, tyres_torque, inertia, dt);\n\n// on the audio thread\neaes_render(e, buffer, frames, 2);`),
    el('h3', {}, t('gm3')), el('p', { className: 'note' }, t('gm3t')), code(`import { createEngine, stepWheels } from './js/game.js';\n\nconst e = await createEngine(audioContext, ${id ? `'${id}'` : 'text'});\ne.connect(audioContext.destination);\ne.start();\n\n// every frame\ne.update({ throttle, gear, gearRatio, wheelSpeed, airSpeed });\nwheelSpeed = stepWheels(e.output, wheelSpeed, tyresTorque, inertia, dt);`),
    el('p', { className: 'note' }, t('gmRepo')), el('div', { className: 'bar' }, el('button', { className: 'btn', on: { click: () => deliver(file, engineText(), 'text/plain') } }, t('gmFile')), el('button', { className: 'btn', on: { click: () => dlg.close() } }, t('close')))); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
function unpack(txt) {
  let s = String(txt).trim(); const h = s.lastIndexOf('e-'); let o;
  if (s.startsWith('{')) o = JSON.parse(s); else { if (h < 0) throw 0; o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.slice(s.lastIndexOf('#') + 1).replace(/^e-/, '').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); }
  const pipe = o && PIPES.includes(o.e) ? { pipe: o.e } : {}; if (o && HUMS.includes(o.h)) pipe.hum = o.h; if (o && o.c && !o.s && carById(o.c)) return { ...carState(carById(o.c)), ...pipe };
  if (!o || !o.s) throw 0; const simple = { ...SIMPLE_DEFAULT }, src = o.s; simple.layout = layoutById(src.layout).id; simple.cc = Math.min(20000, Math.max(30, +src.cc || 1600)); simple.style = Math.min(1, Math.max(0, +src.style || 0)); simple.boost = Math.min(3, Math.max(0.1, +src.boost || 0.8)); simple.heads = src.heads === 2 ? 2 : 4; if (['na', 'turbo', 'super'].includes(src.air)) simple.air = src.air; if (['quiet', 'sport', 'open'].includes(src.exhaust)) simple.exhaust = src.exhaust; if (['mid', 'rear'].includes(src.place)) simple.place = src.place; if (['rwd', 'fwd', 'awd'].includes(src.drive)) simple.drive = src.drive; if (src.cvt) simple.cvt = 1; if (src.bike) simple.bike = 1; if (src.ev) simple.ev = 1; if (['dct', 'auto', 'amt', 'seq', 'manual'].includes(src.box)) simple.box = src.box; if (+src.front) simple.front = Math.min(0.75, Math.max(0.25, +src.front)); if (+src.grip) simple.grip = Math.min(2, Math.max(0.5, +src.grip)); if (['petrol', 'e85', 'diesel', 'methanol'].includes(src.fuel)) simple.fuel = src.fuel;
  const c = src.custom; if (c && ['I', 'V', 'B'].includes(c.kind) && c.n >= 1 && c.n <= 16 && Array.isArray(c.fire) && c.fire.length === c.n) simple.custom = { kind: c.kind, n: c.n | 0, v: +c.v || 0, fire: c.fire.map(x => ((+x || 0) % 720 + 720) % 720) };
  const safe = src => { const out = {}; for (const k in src || {}) { const p = PARAM[k], v = +src[k]; if (p && Number.isFinite(v)) out[k] = p.options ? (p.options.some(q => q[0] === v) ? v : p.options[0][0]) : Math.min(p.max, Math.max(p.min, v)); } return out; }, over = safe(o.o); if (src.fix) { simple.fix = safe(src.fix); if (+src.fix.gears) simple.fix.gears = Math.min(8, Math.max(4, Math.round(+src.fix.gears))); } if (+src.top) simple.top = Math.min(600, Math.max(30, +src.top)); return { name: String(o.n || '').slice(0, 40), simple, over, preset: null, car: carById(o.c) ? o.c : undefined, ...pipe };
}
const open = s => { const c = s.car && carById(s.car); if (c) road.down = down(c); const moving = wanted && car && !car.neutral; car = null; link = null; pull = null; holdRpm = null; auto = 0; brakeTo = gasTo = 0; fresh = clean = true; change(() => { state = s; });
  // the new engine starts by itself if the old one was on, and the lever stays in gear if it was. An electric motor that stands still has no speed to hand over, so the starter always turns
  if (wanted) { crankT = performance.now(); car = new Car({ neutral: true }); if (moving) car.to(1); say('cranking'); push(); } build(); };
const dlg = $('dlg'); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
function showGarage() {
  const mine = garage.map((g, i) => el('div', {}, el('button', { on: { click: () => { open(JSON.parse(JSON.stringify(g))); dlg.close(); } } }, g.name, el('small', {}, g.info || '')), el('button', { className: 'del', 'aria-label': `${t('gDel')} ${g.name}`, on: { click: () => { garage.splice(i, 1); save(); showGarage(); } } }, '×')));
  dlg.replaceChildren(el('h2', {}, t('gTitle')), el('button', { className: 'btn go', on: { click: () => { const a = dyno && best(dyno, 'power'); garage.unshift({ ...JSON.parse(snap()), name: engineName(), preset: null, info: a ? `${nf(a.power * PSK())} ${t('pow')}, ${nf(spec.cc)} cm³` : '' }); save(); showGarage(); } } }, t('gSave')), el('h3', {}, t('gMine')), mine.length ? el('div', { className: 'list' }, mine) : el('p', { className: 'note' }, t('gNone')), el('h3', {}, t('gPre')), el('div', { className: 'list' }, PRESETS.map((p, i) => el('div', {}, el('button', { on: { click: () => { open({ name: '', simple: { ...SIMPLE_DEFAULT, ...p.simple }, over: { ...p.over }, preset: i }); dlg.close(); } } }, p.name, el('small', {}, `${layoutById(p.simple.layout).name}, ${nf(p.simple.cc)} cm³`))))), el('div', { className: 'bar' }, el('button', { className: 'btn', on: { click: () => dlg.close() } }, t('close')))); if (!dlg.open) dlg.showModal();
}
function showShare() {
  const url = location.href.split('#')[0] + '#' + pack(), ta = el('textarea', { 'aria-label': t('shInText'), placeholder: t('shInText') }), err = el('p', { style: 'color:var(--red);font-weight:600' }), copy = (txt, b) => navigator.clipboard.writeText(txt).then(() => (b.textContent = t('copied'))).catch(() => { ta.value = txt; ta.select(); }), load = txt => { try { open(unpack(txt)); dlg.close(); } catch { err.textContent = t('shBad'); } }, file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, on: { change: async e => { const f = e.target.files[0]; if (f) load(await f.text()); } } });
  dlg.replaceChildren(el('h2', {}, t('shTitle')), el('p', { className: 'note' }, t('shText')), el('div', { className: 'bar' }, el('button', { className: 'btn go', on: { click: e => copy(url, e.target) } }, t('shCopy')), el('button', { className: 'btn', on: { click: e => copy(pack(), e.target) } }, t('shCode')), el('button', { className: 'btn', on: { click: () => deliver(slug() + '.eaengine.json', JSON.stringify({ n: engineName(), s: state.simple, o: state.over }, null, 1), 'application/json') } }, t('shFile'))), el('h3', {}, t('shIn')), el('p', { className: 'note' }, t('shInText')), ta, err, el('div', { className: 'bar' }, el('button', { className: 'btn', on: { click: () => load(ta.value) } }, t('shLoad')), el('button', { className: 'btn', on: { click: () => file.click() } }, t('shPick')), file, el('button', { className: 'btn', on: { click: () => dlg.close() } }, t('close')))); if (!dlg.open) dlg.showModal();
}

// ---------------------------------------------------------------- putting it on screen
function refresh() { binds.forEach(f => f()); $('who').textContent = engineName(); if (document.activeElement !== $('name')) $('name').value = engineName(); }
const WIDE = matchMedia('(min-width:980px)'); let view = 'drive';
// one room at a time on a phone; on a large screen they are all in sight
function show(v) { view = v; document.body.dataset.view = v; document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-selected', b.dataset.v === v)); if (v === 'lab' || WIDE.matches) { paneDyno(); paneLive(true); if (tab === 'bal') pane(); } lock.fit(); readouts(); }
const setPlace = v => { mix.place = v; audio.setPlace(v); save(); if (tab === 'sound' || tab === 'road') pane(); };
// the things one wants under the finger while the engine runs: how it breathes out (an electric car: its voice), where it is heard
function quick() {
  const row = (lab, items, get, set) => el('div', { className: 'qk' }, el('span', {}, lab), el('div', { className: 'qs', role: 'group', 'aria-label': lab }, items.map(([v, name]) => { const b = el('button', { type: 'button' }, name); tap(b, () => set(v)); binds.push(() => press(b, get() === v)); return b; })));
  const c = theCar(), q = k => t('pq_' + k); look = lookOf(c, state.simple); accent = accentOf(c && c.brand); document.body.classList.toggle('bike', !!state.simple.bike); document.documentElement.style.setProperty('--acc', accent); podsBuild(); $('gasL').textContent = t(state.simple.bike ? 'throttle' : 'gas');
  if (state.simple.ev) { const s = el('select', { 'aria-label': t('qHum') }, el('option', { value: '' }, t('humOwn')), HUMS.filter(k => k !== 4 || spec.params.evRed > 0).map(k => el('option', { value: k }, t('hum' + k)))); s.addEventListener('change', () => setHum(s.value === '' ? undefined : +s.value)); binds.push(() => (s.value = state.hum ?? '')); $('qEx').replaceChildren(el('div', { className: 'qk' }, el('span', {}, t('qHum')), s)); }
  else $('qEx').replaceChildren(c ? row(t('qEx'), PIPES.map(p => [p, q(p)]), () => state.pipe || 'stock', setPipe) : row(t('qEx'), ['quiet', 'sport', 'open', 'tuned'].map(p => [p, q(p)]), () => (state.pipe === 'tuned' ? 'tuned' : state.simple.exhaust), setMade));
}
function build() {
  binds.length = 0; document.querySelectorAll('[data-t]').forEach(e => (e.textContent = t(e.dataset.t))); document.querySelectorAll('[data-la]').forEach(e => e.setAttribute('aria-label', t(e.dataset.la)));
  document.querySelectorAll('#mode button').forEach(b => press(b, b.dataset.v === mode)); document.body.classList.toggle('expert', mode === 'expert'); $('simple').hidden = mode !== 'simple'; $('expert').hidden = mode !== 'expert';
  if (mode === 'simple') buildSimple(); else buildExpert(); quick(); refresh(); drawStart(); message = message && message !== 'hintStart' && message !== 'keyOff' ? message : turnsKey() ? 'keyOff' : 'hintStart'; tabs(); pane(); if (dyno && dyno.p.some(Boolean)) { results(); if (dyno.done) advise(); } readouts(); $('undo').disabled = !hist.length; $('redo').disabled = !future.length;
}
$('views').onclick = e => { const v = e.target.dataset.v; if (v) show(v); }; WIDE.addEventListener('change', () => show(view));
$('mode').onclick = e => { if (e.target.dataset.v) { mode = e.target.dataset.v; save(); build(); } };
$('undo').onclick = () => { if (hist.length) { future.push(lastSnap); restore(hist.pop()); } }; $('redo').onclick = () => { if (future.length) { hist.push(lastSnap); restore(future.pop()); } };
$('garage').onclick = showGarage; $('cars').onclick = showCars; $('share').onclick = showShare;
$('name').addEventListener('change', e => { const v = e.target.value.trim(); if (v !== engineName()) change(s => (s.name = v)); });
if (location.hash.length > 4) { try { state = unpack(location.hash); spec = toSpec(state); lastSnap = snap(); mode = mode || 'simple'; } catch { /* some other anchor */ } }
audio.volume = mix.vol; audio.place = mix.place; audio.echo = mix.rev;
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { paneDyno(); paneLive(true); if (tab === 'bal') pane(); }); let rw = innerWidth; addEventListener('resize', () => { if (innerWidth !== rw) { rw = innerWidth; later('size', () => { paneDyno(); paneLive(true); if (tab === 'bal') pane(); }, 120); } });
if (window.claude?.hot?.snapshot) window.claude.hot.snapshot(() => ({ state, mode })); const boot = d => { if (d && d.state) { ({ state, mode } = d); spec = toSpec(state); lastSnap = snap(); } build(); show('drive'); runDyno(); say(turnsKey() ? 'keyOff' : 'hintStart'); requestAnimationFrame(frame); }; window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data);
document.fonts?.ready.then(() => { paneDyno(); });
void color; void fit; void design; globalThis.eaengine = { get tele() { return tele; }, get state() { return state; }, get dyno() { return dyno; }, audio, get car() { return car; } };
