// The designer exists twice: docs/js/designer.js for the page and core/spec.inc for the library. This compares them on
// thousands of engines. Differences of one rounding step are normal, anything larger is a mistake.
//   node tools/check-design.mjs
import { readFileSync } from 'node:fs';
import { Sim } from '../docs/js/sim.js';
import { toSpec } from '../docs/js/designer.js';
import { CARS } from '../docs/js/cars.js';
import { LAYOUTS } from '../docs/js/layouts.js';

const sim = new Sim(readFileSync(new URL('../core/eaenginesim.wasm', import.meta.url)), 24000), STEP = { cr: 0.1, mufVol: 0.1, colDia: 0.5, turbArea: 0.1, scDisp: 0.01 }, seen = {}; let engines = 0, wrong = 0;
for (const L of LAYOUTS) for (const style of [0.05, 0.35, 0.6, 0.8, 1]) for (const [air, aspiration] of [['na'], ['turbo', 'turbo'], ['super', 'supercharged']]) for (const exhaust of ['quiet', 'sport', 'open']) for (const fuel of ['petrol', 'diesel']) for (const place of [undefined, 'mid', 'rear']) for (const valves of [2, 4]) {
  const cc = L.cc[1], page = toSpec({ simple: { layout: L.id, cc, style, air, boost: 1, exhaust, fuel, heads: valves, place }, over: {} }), lib = sim.spec({ displacement: cc, character: style, aspiration, boost: 1, exhaust, fuel, valves, place }, L, false); engines++;
  for (const k in page.params) { const a = page.params[k], b = lib.params[k]; if (b === undefined || Math.abs(a - b) > Math.max(1e-4, Math.abs(a) * 2e-3, (STEP[k] || 0) * 1.01)) { wrong++; seen[k] ||= `${L.id} ${style} ${air} ${exhaust} ${fuel} ${place}: page ${a}, library ${b}`; } }
  page.cyl.forEach((c, i) => { for (const k of ['bank', 'fire', 'line', 'group']) if (c[k] !== lib.cyl[i][k]) { wrong++; seen['cylinders'] ||= `${L.id}, cylinder ${i + 1}: ${k}`; } });
}
for (const c of CARS) { const p = toSpec({ simple: c.simple, over: {} }).params; for (let i = 2; i <= p.gears; i++) if (p['g' + i] >= p['g' + (i - 1)] * 0.97) { wrong++; seen.gears ||= `${c.id}: gear ${i} is not longer than gear ${i - 1}`; } }
console.log(`${engines} engines, ${wrong} differences`); for (const k in seen) console.log(`  ${k}: ${seen[k]}`); process.exit(wrong ? 1 : 0);
