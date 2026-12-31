// Finds the numbers makers do not publish, so that the simulated engine gives the declared power and torque.
//   node tools/fit-cars.mjs                 every car
//   node tools/fit-cars.mjs <id> <id>       some cars
//   node tools/fit-cars.mjs --part 0/2      half of them (run --part 1/2 in a second terminal, then --join)
//   node tools/fit-cars.mjs --check         only measure, change nothing
//   node tools/fit-cars.mjs --core          use only the matcher of the library, much faster and a little less precise
import { readFileSync, writeFileSync } from 'node:fs';
import { Sim } from '../docs/js/sim.js';
import { CARS } from '../docs/js/cars.js';
import { toSpec } from '../docs/js/designer.js';

const bytes = readFileSync(new URL('../core/eaenginesim.wasm', import.meta.url)), OUT = new URL('../docs/js/cars.fit.js', import.meta.url);
const save = all => writeFileSync(OUT, '// Written by tools/fit-cars.mjs: the numbers makers do not publish, found by matching declared power and torque.\nexport const FIT = {\n' + CARS.filter(c => all[c.id]).map(c => `  '${c.id}': ${JSON.stringify(all[c.id])},`).join('\n') + '\n};\n');
const args = process.argv.slice(2), check = args.includes('--check'), part = args.includes('--part') ? args[args.indexOf('--part') + 1].split('/').map(Number) : null;
const ids = args.filter(a => !a.startsWith('--') && !/^\d\/\d$/.test(a));
if (args.includes('--join')) { const { readdirSync, unlinkSync } = await import('node:fs'); const { FIT } = await import(OUT.href), all = { ...FIT }; for (const f of readdirSync('.').filter(f => /^fit-part-\d+\.json$/.test(f))) { Object.assign(all, JSON.parse(readFileSync(f))); unlinkSync(f); } save(all); process.exit(0); }
let list = ids.length ? CARS.filter(c => ids.includes(c.id)) : CARS.filter(c => check || !c.byHand); if (part) list = list.filter((_, i) => i % part[1] === part[0]);
const fast = new Sim(bytes, 24000), fine = new Sim(bytes, 48000), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), PS = 0.73549875;

function curve(sim, car, fix, rpms, quality) {
  const spec = toSpec({ simple: { ...car.simple, fix: { ...car.simple.fix, ...fix } }, over: {} });
  sim.load({ ...spec, params: { ...spec.params, cellMm: quality ? 32 : 62 } }); sim.x.es_seed(7);
  return rpms.map((n, i) => { const m = sim.measure(n, { first: !i, settle: quality ? 12 : 9, avg: quality ? 6 : 4 }); return m || { torque: 0, power: 0, boost: 0 }; });
}
function neldermead(f, x0, step, evals) {
  const n = x0.length; let s = [x0, ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? step[j] : 0)))].map(x => ({ x, v: f(x) })), used = n + 1;
  while (used < evals) {
    s.sort((a, b) => a.v - b.v); if (s[0].v < 0.0004) break;
    const c = x0.map((_, j) => s.slice(0, n).reduce((a, p) => a + p.x[j] / n, 0)), at = k => c.map((v, j) => v + k * (s[n].x[j] - v)), go = k => { const x = at(k); used++; return { x, v: f(x) }; };
    const r = go(-1);
    if (r.v < s[0].v) { const e = go(-1.8); s[n] = e.v < r.v ? e : r; } else if (r.v < s[n - 1].v) s[n] = r;
    else { const k = go(r.v < s[n].v ? -0.5 : 0.5); if (k.v < Math.min(r.v, s[n].v)) s[n] = k; else s = s.map((p, i) => i ? (used++, (x => ({ x, v: f(x) }))(p.x.map((v, j) => s[0].x[j] + 0.5 * (v - s[0].x[j])))) : p); }
  }
  s.sort((a, b) => a.v - b.v); return s[0];
}

// where the declared torque is compared: inside the plateau, or at its only speed
const plateau = car => Math.round(car.nmTo > car.nmAt ? car.nmAt * 0.4 + car.nmTo * 0.6 : car.nmAt);
function fitNA(car) {
  const red = car.simple.fix.redline, base = toSpec({ simple: { ...car.simple, fix: { ...car.simple.fix, headFlow: undefined, inDur: undefined, exDur: undefined, runLen: undefined, friction: undefined } }, over: {} }).auto;
  const clean = { ...toSpec({ simple: { ...car.simple, fix: { bore: car.simple.fix.bore, stroke: car.simple.fix.stroke, cr: car.simple.fix.cr, redline: red, itb: car.simple.fix.itb } }, over: {} }).auto };
  const rpms = [red * 0.33, red * 0.5, car.nmAt, (car.nmAt + car.psAt) / 2, car.psAt, red].map(Math.round), Tp = car.ps * PS * 30000 / Math.PI / car.psAt;
  const most = car.cls === 'r' || car.cls === 's' ? 270 : 244;      // a wilder cam than this does not idle in a road car
  const vtec = car.simple.fix.vvl === 1;             // two cam profiles: a calm one that is known, and the wild one to find
  const map = x => vtec ? { headFlow: +clamp(x[0], 0.6, 1.5).toFixed(3), inDur: 198, exDur: 196, vvlDur: Math.round(clamp(30 + x[1] * 100, 8, 70)), vvlLift: 3, runLen: Math.round(clamp(clean.runLen * x[2], 60, 700)), friction: +clamp(x[3], 0.55, 1.7).toFixed(3) } : ({ headFlow: +clamp(x[0], 0.6, 1.5).toFixed(3), inDur: Math.round(clamp(clean.inDur + x[1] * 100, 165, most)), exDur: Math.round(clamp(clean.exDur + x[1] * 100, 165, most)), runLen: Math.round(clamp(clean.runLen * x[2], 60, 700)), friction: +clamp(x[3], 0.55, 1.7).toFixed(3) });
  const race = car.cls === 'r', low = race || car.cls === 's' ? 0.62 : 0.7, pull = race ? 0.6 : 2.5;      // how much torque must be there at a third of the revs, and how much it matters
  const cost = x => {
    const c = curve(fast, car, map(x), rpms, 0), T = c.map(m => m.torque / car.nm); let e = 0;
    e += 3 * (c[2].torque / car.nm - 1) ** 2 + 3 * (c[4].torque / Tp - 1) ** 2;
    [0, 1, 3].forEach(i => { e += Math.max(0, T[i] - 1.005) ** 2 * 2; }); e += Math.max(0, low - T[0]) ** 2 * pull + Math.max(0, low + 0.16 - T[1]) ** 2 * pull;
    if (red > car.psAt * 1.03) e += Math.max(0, c[5].power / (car.ps * PS) - 1) ** 2;
    [[x[0], 0.75, 1.35], [x[1], -0.25, 0.3], [x[2], 0.5, 1.7], [x[3], 0.7, 1.4]].forEach(([v, a, b]) => { e += (Math.max(0, a - v) + Math.max(0, v - b)) ** 2 * 0.15; });
    return e;
  };
  let a = neldermead(cost, [clean.headFlow, 0, 1, clean.friction], [0.12, 0.1, 0.25, 0.15], 42);
  for (const x of [[0.72, -0.2, 1.4, 1.3], [1.25, 0.2, 0.75, 1.15]]) if (a.v > 0.003) { const o = neldermead(cost, x, [0.12, 0.1, 0.25, 0.15], 42); if (o.v < a.v) a = o; }      // stuck: start again from a slow engine, then from a lively one
  const fix = map(a.x);
  // last touch at full quality: friction moves the whole curve, head flow its upper end
  for (let k = 0; k < 3; k++) {
    const [t, p] = curve(fine, car, fix, [car.nmAt, car.psAt], 1), et = 1 - t.torque / car.nm, ep = 1 - p.torque / Tp, m = (et + ep) / 2, d = ep - et; if (Math.abs(et) < 0.006 && Math.abs(ep) < 0.006) break;
    fix.friction = +clamp(fix.friction - m * 8, 0.5, 2).toFixed(3); fix.headFlow = +clamp(fix.headFlow * (1 + d * 1.4), 0.6, 1.6).toFixed(3);
  }
  return fix;
}

function fitBoost(car) {
  const red = car.simple.fix.redline, Tp = car.ps * PS * 30000 / Math.PI / car.psAt, sup = car.simple.air === 'super', end = car.nmTo || car.nmAt, from = clamp(Math.max(Math.min((end + 100) / red, car.psAt / red - 0.22), plateau(car) / red + 0.01), 0.3, 0.97);
  const auto = toSpec({ simple: { ...car.simple, fix: { ...car.simple.fix, boostTop: undefined } }, over: {} }).auto, free = toSpec({ simple: { ...car.simple, fix: { bore: car.simple.fix.bore, stroke: car.simple.fix.stroke, cr: car.simple.fix.cr, redline: red } }, over: {} }).auto;
  let dur = 0, hf = +clamp(free.headFlow + 0.1, 0.95, 1.3).toFixed(3), b = car.simple.boost, top = b * clamp(Tp / car.nm, 0.5, 1.05), tur = free.turbArea, comp = free.compDia, J = free.turboJ, disp = free.scDisp;
  const mid = plateau(car), w = (car.psAt / red - from) / (1 - from);      // weight of boostTop at the power speed
  const mk = () => ({ headFlow: hf, ...(dur ? { inDur: free.inDur + dur, exDur: free.exDur + dur } : {}), boost: +b.toFixed(3), boostTop: +top.toFixed(3), boostFrom: +from.toFixed(3), ...(sup ? { scDisp: +disp.toFixed(3) } : { turbArea: +tur.toFixed(2), compDia: +comp.toFixed(1), turboJ: +J.toFixed(2) }) });
  for (let k = 0; k < 16; k++) {
    const q = k > 9, [pre, lo, m, p] = curve(q ? fine : fast, car, mk(), [Math.round(car.nmAt * 0.72), car.nmAt, mid, car.psAt], q), rm = car.nm / m.torque, rp = Tp / p.torque;
    const okLow = lo.torque > car.nm * 0.93 || sup;
    if (q && Math.abs(rm - 1) < 0.007 && Math.abs(rp - 1) < 0.007) break;
    const asked = w > 0.12 ? b * (1 - w) + top * w : b;
    b = clamp((1 + b) * (1 + (rm - 1) * 0.85) - 1, 0.12, 3);
    const want = clamp((1 + asked) * (1 + (rp - 1) * 0.85) - 1, 0.05, 3.2); const cap = Math.max(1.3 * b, b + 0.25), raw = (want - b * (1 - w)) / w; top = w > 0.12 ? clamp(raw, 0.05, cap) : clamp(want, 0.05, 3.4);
    if (w > 0.12 && raw > cap && rp > 1.01 && dur < 36) { dur += 6; hf = +Math.min(hf * 1.03, 1.35).toFixed(3); }        // boost alone cannot do it: let the engine breathe more
    if (!sup && !q) { if (!okLow && tur > free.turbArea * 0.35) { tur *= 0.9; J *= 0.92; } else if (pre.torque > car.nm * 1.02 && tur < free.turbArea * 2.2) { tur *= 1.1; comp *= 1.02; } else if (p.boost < want * 0.93 && rp > 1.02) { tur *= 1.1; comp *= 1.04; } }
    if (sup && (m.boost < b * 0.95 || p.boost < want * 0.93)) disp *= 1.06;
    if (w <= 0.12 && Math.abs(rp - 1) > 0.02) hf = +clamp(hf * (1 + (rp - 1) * 0.5), 0.7, 1.45).toFixed(3);       // power peak right after the plateau: only the head can move it
  }
  return mk();
}

const FOUND = new Set(['headFlow', 'inDur', 'exDur', 'runLen', 'friction', 'boost', 'boostTop', 'boostFrom', 'turbArea', 'turboJ', 'compDia', 'scDisp', 'vvlDur', 'thrDia', 'burnRate']), core = args.includes('--core');
const res = {}, report = [];
if (!check) for (const car of list) if (!car.byHand || ids.length) for (const k of FOUND) if (k in car.own) car.simple.fix[k] = car.own[k]; else delete car.simple.fix[k];      // start afresh, not from the last result
for (const car of list) {
  const t0 = Date.now(), red = car.simple.fix.redline, probe = f => curve(fine, car, f, [Math.round(red * 0.35), plateau(car), car.psAt, red], 1), off = r => Math.max(Math.abs(r[1].torque / car.nm - 1), Math.abs(r[2].power / PS / car.ps - 1));
  let fix = check || core ? {} : (car.simple.air === 'na' ? fitNA : fitBoost)(car), got = probe(fix);
  if (!check && off(got) > (car.simple.fix.vvl === 1 ? 0.05 : 0.03)) {                    // the library's own matcher (eaes_load_spec) works in a different way: keep the better of the two
    const { params, cyl } = toSpec({ simple: { ...car.simple, fix: Object.fromEntries(Object.entries(car.simple.fix).filter(([k]) => !FOUND.has(k))) }, over: {} }), f = fast.match({ params, cyl }, { power: car.ps * PS, powerAt: car.psAt, torque: car.nm, torqueAt: car.nmAt, torqueTo: car.nmTo }).params, r = probe(f); if (off(r) < off(got)) { fix = f; got = r; }
  }
  const [a, t, p, z] = got, eT = t.torque / car.nm - 1, eP = p.power / PS / car.ps - 1;
  if (!check && Object.keys(fix).length) res[car.id] = fix;
  const line = `${car.id.padEnd(30)} ${String(car.ps).padStart(5)} PS -> ${(p.power / PS).toFixed(0).padStart(5)} (${(eP * 100).toFixed(1).padStart(5)}%)   ${String(car.nm).padStart(5)} Nm -> ${t.torque.toFixed(0).padStart(5)} (${(eT * 100).toFixed(1).padStart(5)}%)   at 35% ${a.torque.toFixed(0)} Nm, at red ${(z.power / PS).toFixed(0)} PS  ${((Date.now() - t0) / 1000).toFixed(0)}s ${JSON.stringify(fix)}`;
  console.log(line); report.push(line); if (!check && part) writeFileSync(`fit-part-${part[0]}.json`, JSON.stringify(res));
}
if (!check) {
  if (part) { writeFileSync(`fit-part-${part[0]}.json`, JSON.stringify(res)); console.log(`Written fit-part-${part[0]}.json. When every part is done: node tools/fit-cars.mjs --join`); }
  else { const { FIT } = await import(OUT.href), all = { ...FIT, ...res }; save(all); }
}
