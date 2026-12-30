import { readFileSync } from 'node:fs';
import { Sim } from '../docs/js/sim.js';
import { toSpec, SIMPLE_DEFAULT } from '../docs/js/designer.js';
const bytes = readFileSync(new URL('./eaenginesim.wasm', import.meta.url));
export const mk = (simple, over = {}, sr = 48000) => { const spec = toSpec({ simple: { ...SIMPLE_DEFAULT, ...simple }, over }); const s = new Sim(bytes, sr); s.load(spec); return { s, spec }; };
export function sweep(simple, over, pts = 8) {
  const { s, spec } = mk(simple, over); const red = spec.params.redline, out = []; const t0 = performance.now(); 
  for (let i = 0; i < pts; i++) { const rpm = Math.round(Math.max(1000, red * 0.16) + (red - Math.max(1000, red * 0.16)) * i / (pts - 1)); const m = s.measure(rpm, { first: i === 0 }); out.push(m); }
  return { spec, out, ms: performance.now() - t0 };
}
if (process.argv[1].endsWith('bench.mjs')) {
  const cases = [
    ['1.2 city', { cc: 1200, style: 0.1 }], ['1.6 mid', {}], ['2.0 sport', { cc: 2000, style: 0.6 }], ['2.0 turbo', { cc: 2000, style: 0.35, air: 'turbo', boost: 1 }],
    ['5.7 V8 2v', { layout: 'v8', cc: 5700, style: 0.25, heads: 2 }], ['4.5 V8 flat', { layout: 'v8f', cc: 4500, style: 0.7, exhaust: 'open' }], ['3.0 V10 race', { layout: 'v10', cc: 3000, style: 1, exhaust: 'open' }],
    ['125 single', { layout: 'i1', cc: 125, style: 0.3 }], ['2.0 diesel turbo', { cc: 2000, style: 0.3, fuel: 'diesel', air: 'turbo', boost: 1.3 }], ['6.0 V12', { layout: 'v12', cc: 6000, style: 0.55 }], ['1000 i4 bike', { cc: 1000, style: 0.85 }], ['V2 1600', { layout: 'v2', cc: 1600, style: 0.1, heads: 2 }],['5.7 V8 blower', { layout: 'v8', cc: 5700, style: 0.3, heads: 2, air:'super', boost:0.6 }],
  ];
  const f = (x, d = 0, w = 6) => (x ?? NaN).toFixed(d).padStart(w);
  for (const [name, simple, over] of cases) {
    if (process.argv[2] && !name.includes(process.argv[2])) continue;
    const { spec, out, ms } = sweep(simple, over); const p = spec.params;
    const pk = out.filter(Boolean).reduce((a, b) => (b.power > a.power ? b : a), { power: 0 }), tk = out.filter(Boolean).reduce((a, b) => (b.torque > a.torque ? b : a), { torque: 0 });
    console.log(`\n== ${name}: ${p.bore}x${p.stroke} CR${p.cr} red ${p.redline} run ${p.runLen}/${p.runDia} pri ${p.priLen}/${p.priDia} pipe ${p.colDia} dur ${p.inDur} lift ${p.inLift}  -> ${(pk.power * 1.35962).toFixed(0)} CV @${pk.rpm}, ${tk.torque.toFixed(0)} Nm @${tk.rpm}  (${ms.toFixed(0)} ms, ${mk(simple, over).s.x.es_cells()} cells)`);
    console.log('   rpm  torque   bmep   ve%   map  boost  egtC  pmax  bsfc  adv  ca50  retd  knock resid fmep  kTurbo mis');
    for (const m of out) console.log(m ? f(m.rpm) + f(m.torque, 1, 8) + f(m.bmep, 2, 7) + f(m.ve * 100) + f(m.map, 2) + f(m.boost, 2, 7) + f(m.egt - 273) + f(m.pmax) + f(m.bsfc) + f(m.adv, 1) + f(m.ca50, 1) + f(m.retard, 1) + f(m.knock, 2) + f(m.residual, 1) + f(m.fmep, 2) + f(m.turboRpm / 1000, 0, 7) + f(m.misfire, 1, 5) : '  FAILED');
  }
}
