// Engines for browser games. One AudioWorklet node per engine, nothing to load besides this folder.
//
//   import { createEngine, stepWheels } from './js/game.js';
//   const e = await createEngine(audioContext, 'ferrari-812-superfast');
//   e.connect(audioContext.destination);
//   e.start();
//   // every frame: what the car is doing goes in...
//   e.update({ throttle, clutch, gear, gearRatio, wheelSpeed, airSpeed, torqueCut, revLimit });
//   // ...and what the engine does to the car comes out. car.js is a small car that closes the loop
//   wheelSpeed = stepWheels(e.output, wheelSpeed, torqueOfTyresAndBrakes, wheelInertia, dt);
//
// If your game already has an engine model and only needs the sound: e.throttle = 0..1; e.rpm = 4500;
// What comes out is the engine and nothing else: tyres, wind and road are your game's.
// For 3D sound connect e.exhaust, e.intake, e.mechanical and e.boost (turbo or supercharger) to PannerNodes instead of calling connect().
import { wasmBytes } from './audio.js';
export { impulse } from './audio.js';
import { CARS, carById } from './cars.js';
import { toSpec, pipeWork } from './designer.js';
import { LAYOUTS } from './layouts.js';
import { toEngine, fromEngine } from './loop.js';
export { stepWheels } from './loop.js';
export { Car, ratiosOf, carFrom } from './car.js';

export const cars = CARS.map(c => ({ id: c.id, brand: c.brand, model: c.model, year: c.year, power: c.ps, torque: c.nm, idle: c.simple.fix.idle, redline: c.simple.fix.redline }));

// the text of a .eaengine file exported from the page
export function parse(text) {
  const params = {}, cyl = [];
  for (const line of text.split('\n')) {
    const w = line.trim().split(/\s+/); if (!w[0] || w[0][0] === '#') continue; const v = w.slice(1).map(Number); if (!v.length || v.some(Number.isNaN)) continue;
    if (w[0] === 'cyl') cyl.push({ bank: v[0], fire: v[1], line: v[2] || 0, group: v[3] || 0 }); else params[w[0]] = v[0];
  }
  if (!cyl.length || cyl.length > 16) throw new Error('Not an EAEngineSim engine file'); return { params, cyl };
}
export const specOf = what => {
  if (typeof what !== 'string') return what; const c = carById(what);
  if (c) { const s = toSpec({ simple: c.simple, over: {} }); return { params: s.params, cyl: s.cyl }; }
  return parse(what);
};

let wasm = null; const bytes = () => wasm || (wasm = wasmBytes());
// An engine from its data sheet. Takes about a second, in a worker; keep the result, it can be passed to createEngine() any number of times.
//   await fromData({ layout: 'v8f', displacement: 4497, bore: 94, stroke: 81, redline: 9000, power: 419, powerAt: 9000, torque: 540, torqueAt: 6000, place: 'mid' })
// layout is a name from layouts.js, or { kind: 'I' | 'V' | 'B', n, v, fire: [degrees] }. Power in kW, torque in Nm, sizes in millimetres and cm3.
// Also: compression, idle, torqueTo, aspiration ('turbo', 'supercharged'), boost, fuel ('diesel', 'e85', 'methanol'), valves (2 or 4), exhaust ('quiet', 'sport', 'open'), place ('front', 'mid', 'rear'), character (0..1), individualThrottles.
export function fromData(data) {
  const layout = typeof data.layout === 'object' ? data.layout : LAYOUTS.find(l => l.id === data.layout); if (!layout) return Promise.reject(new Error('Unknown layout: ' + data.layout));
  const w = new Worker(new URL('./dyno-worker.js', import.meta.url), { type: 'module' });
  return new Promise((ok, no) => { w.onmessage = e => { if (e.data.t === 'spec') { w.terminate(); ok(e.data.r); } }; w.onerror = e => { w.terminate(); no(new Error(e.message)); }; w.postMessage({ t: 'init', wasm: bytes() }); const { layout: _, ...rest } = data; w.postMessage({ t: 'spec', id: 1, data: rest, layout: { kind: layout.kind, n: layout.n, v: layout.v, fire: layout.fire, uneven: layout.uneven } }); });
}

const ready = new WeakMap();
export async function createEngine(ctx, what, { quality = 'auto' } = {}) {
  if (!ready.has(ctx)) ready.set(ctx, ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url))); await ready.get(ctx);
  return new Engine(ctx, specOf(what), quality);
}

const Q = { auto: -1, high: 0, medium: 1, low: 2 };
export class Engine {
  #node; #out = { rpm: 0, wheelTorque: 0, wheelInertia: 0, torque: 0, power: 0, clutchLock: 0, boost: 0, manifold: 1, exhaustTemp: 20, fuel: 0, air: 0, flame: 0, shake: 0, firing: 0, knock: 0, running: false, limiter: false, shifting: false, cpu: 0 };
  #on = false; #cranking = 0; #drive = 0; #rpm = 0; #thr = 0; #names = null; #spec; #made = null; #link = { ratio: 0, efficiency: 0.92 };      // drive: 0 against a load, 1 follows a speed, 2 whole car
  constructor(ctx, spec, quality) {
    this.context = ctx; this.#spec = spec;
    this.#node = new AudioWorkletNode(ctx, 'eaenginesim', { numberOfInputs: 0, numberOfOutputs: 4, outputChannelCount: [2, 1, 1, 1], processorOptions: { wasm: bytes(), light: true } });
    [this.exhaust, this.intake, this.mechanical, this.boost] = [0, 1, 2, 3].map(i => { const g = ctx.createGain(); this.#node.connect(g, i); return g; });
    this.#node.port.onmessage = e => this.#receive(e.data); this.#post({ t: 'quality', v: Q[quality] ?? -1 }); this.load(spec);
  }
  #post(m) { this.#node.port.postMessage(m); }
  #receive(m) {
    if (m.t === 'ready') this.#names = m.names;
    if (m.t !== 'tele' || !this.#names) return; const o = fromEngine(k => m.T[this.#names.indexOf(k)], this.#drive === 2 ? this.#link : { ratio: 0, efficiency: 1 }, this.#spec.params.inertia, this.#spec.cyl.length, this.#out); o.cpu = m.load;
    if (this.#cranking && (this.#cranking = o.running && o.rpm > this.idle * 0.7 ? this.#cranking + 1 : 1) > 12) {      // it has run by itself for a fifth of a second
      this.#cranking = 0; this.#post({ t: 'set', v: { starter: 0 } }); this.#mode(); }
  }
  #mode() { if (this.#drive === 2) this.#post({ t: 'set', v: { mode: 4 } }); else if (this.#on && !this.#cranking) this.#post({ t: 'set', v: this.#drive ? { mode: 3, holdRpm: this.#rpm } : { mode: 0 } }); }
  // another car, a .eaengine text or a spec; keeps running
  load(what) { this.#spec = specOf(what); this.#post({ t: 'load', spec: { params: { ...this.#spec.params }, cyl: this.#spec.cyl }, keep: this.#on, live: { throttle: this.#thr, ignition: this.#on ? 1 : 0, starter: this.#cranking ? 1 : 0, mode: this.#drive === 2 ? 4 : this.#on && this.#drive && !this.#cranking ? 3 : 0, holdRpm: this.#rpm } }); }
  get idle() { return this.#spec.params.idle; } get redline() { return this.#spec.params.redline; } get output() { return this.#out; } get state() { return this.#out; }
  start() { if (this.#on) return; this.#on = true; this.#cranking = 1; this.#post({ t: 'set', v: { ignition: 1, starter: 1 } }); if (this.#drive !== 2) this.#post({ t: 'set', v: { mode: 0 } }); }
  // as the driver does it: key on (the fuel pump primes), then the starter for as long as it is held
  ignition(on) { if (!on) return this.stop(); if (this.#on) return; this.#on = true; this.#post({ t: 'set', v: { ignition: 1, ...(this.#drive !== 2 ? { mode: 0 } : {}) } }); }
  starter(held) { this.#cranking = 0; this.#post({ t: 'set', v: { starter: held ? 1 : 0 } }); if (!held) this.#mode(); }
  stop() { this.#on = false; this.#cranking = 0; this.#post({ t: 'set', v: { ignition: 0, starter: 0, throttle: 0 } }); if (this.#drive !== 2) this.#post({ t: 'set', v: { mode: 0 } }); }

  // The complete loop: call it every frame with what the car is doing (loop.js lists the names), then read output.
  update(car) { const l = toEngine(car); this.#drive = 2; this.#link = l; this.#thr = l.set.throttle; if (!this.#on) l.set.throttle = 0; this.#post({ t: 'set', v: l.set }); }

  // Sound only: your own engine model decides the speed...
  get throttle() { return this.#thr; } set throttle(v) { v = Math.min(1, Math.max(0, +v || 0)); if (v === this.#thr) return; this.#thr = v; this.#post({ t: 'set', v: { throttle: v } }); }
  get rpm() { return this.#out.rpm; } set rpm(v) { this.#drive = 1; this.#rpm = Math.max(200, v); this.#mode(); }
  // ...or the engine turns by itself against a load (Nm at the crank, and the inertia it feels in kg m2)
  setLoad(nm, inertia = 0) { this.#drive = 0; this.#post({ t: 'set', v: { load: nm, loadJ: inertia } }); this.#mode(); }

  // the exhaust: 'stock', 'open' or 'tuned'. While it runs, too
  exhaust(at) { const s = this.#spec, base = this.#made?.now === s ? this.#made.base : s, p = base.params; const now = { ...base, params: pipeWork(p, at, Math.PI / 4 * p.bore ** 2 * p.stroke * base.cyl.length / 1000) }; this.load(now); this.#made = { base, now }; }
  set(name, value) { this.#spec.params[name] = value; this.load(this.#spec); }
  mix({ exhaust = 1, intake = 0.7, mechanical = 0.45, boost = 1 } = {}) { this.#post({ t: 'mix', v: { ex: exhaust, in: intake, me: mechanical, bo: boost } }); }
  set quality(q) { this.#post({ t: 'quality', v: Q[q] ?? -1 }); }
  connect(to) { [this.exhaust, this.intake, this.mechanical, this.boost].forEach(g => g.connect(to)); return to; }
  disconnect() { this.#node.disconnect(); [this.exhaust, this.intake, this.mechanical, this.boost].forEach(g => g.disconnect()); }
}
