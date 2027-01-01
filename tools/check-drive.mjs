// Drives the cars as a player would and checks that engine and wheels never part company for long.
//   node tools/check-drive.mjs              every car
//   node tools/check-drive.mjs <id> <id>    some cars
// Each one leaves with launch control, pulls through the gears, brakes hard while the driver keeps pulling the left paddle,
// and accelerates again. Reported: seconds to 100 km/h, the longest time the clutch stayed open while moving, the highest revs.
import { readFileSync } from 'node:fs';
import { EngineHost } from '../docs/js/host.js'; import { CARS } from '../docs/js/cars.js'; import { toSpec } from '../docs/js/designer.js'; import { Car, carFrom } from '../docs/js/car.js'; import { toEngine, fromEngine } from '../docs/js/loop.js';
const bytes = readFileSync(new URL('../core/eaenginesim.wasm', import.meta.url)), only = process.argv.slice(2).filter(a => !/^\d+\/\d+$/.test(a)), part = (process.argv.find(a => /^\d+\/\d+$/.test(a)) || '0/1').split('/').map(Number), sr = 48000, dt = 1 / 60; let bad = 0;
export function drive(c) {
  const spec = toSpec({ simple: c.simple, over: {} }), p = spec.params, blank = () => new Float32Array(128); let tele = null, link = null, acc = 0; const h = new EngineHost(bytes, sr, m => { if (m.t === 'tele') tele = m.T; }), names = h.sim.tnames, o = {};
  h.quality = 0; h.message({ t: 'load', spec, live: { ignition: 1, starter: 1, throttle: 0, mode: 0 } }); h.wantQ = 2; h.setQuality(2); const run = n => { for (let i = 0; i < n; i++) h.process([blank(), blank()], blank(), blank(), blank(), blank()); };
  run(340); for (let i = 0; i < 40 && !c.ev && !(tele && tele[names.indexOf('running')] > 0.5 && tele[names.indexOf('rpm')] > p.idle * 0.7); i++) run(38);      // the key is held until the engine catches
  h.message({ t: 'set', v: { starter: 0 } }); run(340); const car = new Car(carFrom(p, c.simple, { powerAt: c.psAt, torque: c.nm, torqueAt: c.nmAt, cla: c.down }));
  let gas = 0, brake = 0, phase = 0, t0 = 0, open = 0, worst = 0, when = '', high = 0, t100 = 0, launched = 0, top = 0; const go = Math.min(c.simple.top * 0.62, 160) / 3.6;
  for (let f = 0; f < 60 * 70; f++) {
    const t = f * dt, G = phase === 2 ? 0 : 1, B = phase === 0 || phase === 2 ? 1 : 0; gas += (G - gas) * Math.min(1, dt * 18); brake += (B - brake) * Math.min(1, dt * 18);
    const out = tele && link ? fromEngine(k => tele[names.indexOf(k)], link, p.inertia, spec.cyl.length, o) : o; if (phase === 2 && f % 22 === 0) car.down(); car.step(dt, out, { throttle: gas, brake }); link = toEngine(car.input(gas)); h.message({ t: 'set', v: { ...link.set, ignition: 1, starter: 0 } }); acc += sr / 60 / 128; const n = acc | 0; acc -= n; run(n);
    if (!t100 && car.timer?.t100) t100 = car.timer.t100; launched = Math.max(launched, car.start); high = Math.max(high, (o.rpm || 0) / p.redline); top = Math.max(top, car.speed);
    if (phase && car.speed > 4 && !car.start && !car.flow && !car.cvt) { open = o.clutchLock < 0.5 ? open + dt : 0; /* a motorcycle slips its clutch off the line for about a second */ const limit = c.simple.bike && phase !== 2 && car.gear === 1 ? 1.3 : 0; if (open > worst && open > limit) { worst = open; when = `${['', 'pulling away', 'braking', 'pulling again'][phase]} in ${car.gear}`; } }
    if (phase === 0 && t > 1.2) { phase = 1; t0 = t; } else if (phase === 1 && (car.speed > go || t - t0 > 45)) phase = 2; else if (phase === 2 && car.speed < 7) { phase = 3; t0 = t; } else if (phase === 3 && t - t0 > 2.5) return { t100, worst, when, high, launched, top: top * 3.6, running: o.running, gear: car.gear, shift: car.shiftTime, down: Math.max(car.downTime || 0, car.shiftTime), box: car.box, at: car.at };
  }
  return { t100, worst, when, high, launched, top: top * 3.6, running: o.running, stuck: true, shift: car.shiftTime, down: Math.max(car.downTime || 0, car.shiftTime), box: car.box, at: car.at };
}
const list = (only.length ? CARS.filter(c => only.includes(c.id)) : CARS).filter((_, i) => i % part[1] === part[0]);
for (const c of list) {
  const r = drive(c), wrong = r.stuck || !r.running || r.worst > (r.box === 'manual' ? 2 : 1) * r.down + 0.3 || r.high > 1.09 || (!c.simple.cvt && !c.ev && !r.launched); if (wrong) bad++;
  console.log(`${wrong ? 'CHECK ' : '      '}${c.id.padEnd(32)} 0-100 ${r.t100 ? r.t100.toFixed(1).padStart(5) : '    -'} s   clutch open ${r.worst.toFixed(2)} s ${r.when.padEnd(20)} ${r.box.padEnd(6)} ${(r.shift * 1000).toFixed(0).padStart(3)} ms  leaves at ${String(Math.round(r.at || 0)).padStart(5)}   revs ${(r.high * 100).toFixed(0)}%${r.stuck ? '  did not finish' : ''}${r.running ? '' : '  stalled'}`);
}
console.log(`${list.length} cars, ${bad} to check`); process.exit(bad ? 1 : 0);
