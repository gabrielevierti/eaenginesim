// The designer turns the few choices of the simple mode into a complete, sensible engine.
// The rules are ordinary workshop rules: gas speed for the ducts, wave travel time for the
// lengths, piston speed for the red line.
import { layoutById, cylinders } from './layouts.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const r = (x, s = 1) => { const v = Math.round(x / s) * s; return +v.toFixed(6); };

export const SIMPLE_DEFAULT = { layout: 'i4', cc: 1600, style: 0.35, air: 'na', boost: 0.8, exhaust: 'sport', fuel: 'petrol', heads: 4 };

// s.fix holds numbers that are known for sure (a real car's bore, stroke, red line...): the rest is designed around them.
export function design(s) {
  const F = s.fix || {};
  const L = s.custom || layoutById(s.layout), n = L.n, c = clamp(s.style, 0, 1), diesel = s.fuel === 'diesel';
  const turbo = s.air !== 'na', b = turbo ? s.boost : 0, two = L.kind !== 'I';
  const vcyl = s.cc / n;                                    // cm3
  const small = clamp((330 - vcyl) / 280, 0, 1);            // small cylinders spin faster and are breathed by thin pipes
  const race = Math.max(0, c - 0.6) / 0.4;

  // bottom end
  let bs = diesel ? 0.92 : 0.94 + 0.22 * c + 0.45 * race + 0.65 * race * race + 0.10 * small;
  if (s.heads === 2 && !diesel) bs += 0.10;
  const bore = F.bore || Math.cbrt(4 * vcyl * 1000 * bs / Math.PI), stroke = F.stroke || bore / bs;
  const sp = (diesel ? 13.2 + 2 * c : 15.6 + 6.0 * c + 3.6 * race) * (s.heads === 2 ? 0.93 : 1);
  const red = F.evRed || F.redline || r(clamp(sp * 30000 / stroke, 2200, 19500), 100);
  const rodRatio = 1.62 + 0.25 * c + 0.3 * race;
  const cr = diesel ? 16.5 - 1.2 * c : clamp((10.4 + 2.2 * c + 0.8 * race) - 1.75 * b * (s.fuel === 'petrol' ? 1 : 0.6) + (s.fuel === 'petrol' ? 0 : 1.0), 7.5, 15.5);

  // head
  const h2 = s.heads === 2, big = 0.03 * race;
  const dIn = bore * (h2 ? 0.485 : 0.375 + big), dEx = bore * (h2 ? 0.395 : 0.325 + big * 0.7);
  const dur = 188 + 52 * c + 22 * race - (diesel ? 14 : 0) - 8 * b;
  const lift = dIn * (h2 ? 0.225 + 0.04 * c : 0.25 + 0.085 * c);
  const lsa = 113 - 8 * c + (turbo ? 2 : 0);

  // ducts
  const peak = red * (diesel ? 0.62 : 0.72 + 0.1 * c), tq = red * (0.55 + 0.17 * c);
  const area = vcyl * red / 60 * 2 / (68 + 22 * c) * 10;    // mm2, mean gas speed at the red line (m/s)
  const runD = clamp(Math.sqrt(4 * area * 10 / Math.PI) * 1.0, bore * 0.3, bore * 0.62);
  const runLen = clamp(1750000 / tq * 1.0 - 60, 70, 520) * (turbo ? 0.75 : 1);
  const evo = 40 + 38 * c;
  const priLen = clamp((850 * (180 + evo) / peak - 3) * 25.4, 260, 950) * (turbo ? 0.5 : 1);
  const priIn = priLen / (turbo ? 0.5 : 1) / 25.4;
  const priD = clamp(Math.sqrt(vcyl / ((priIn + 3) * 25)) * 2.1 * 25.4 * (turbo ? 0.94 : 1), bore * 0.28, bore * 0.6);
  const lines = two && n >= 6 ? 2 : 1;
  const flow = s.cc * red / 1e6 * (1 + 0.8 * b);            // rough air flow
  const pipe = clamp(17.5 * Math.sqrt(flow / lines) * (0.95 + 0.25 * c), 22, 100);
  // where the engine sits decides how much pipe there is behind it: a rear engine has barely two metres, a front one five
  const [pl1, pl2, pl3] = { rear: [0.27, 0.25, 0.65], mid: [0.5, 0.45, 0.8] }[s.place] || [1, 1, 1];
  const open = s.exhaust === 'open', quiet = s.exhaust === 'quiet';
  const it = F.itb ?? (F.bore || turbo ? 0 : c > 0.72 ? 1 : 0);                  // individual throttle bodies on racy engines
  const thr = it ? runD * 1.05 : clamp(15.2 * Math.sqrt(flow / (1 + 0.55 * b)) * (0.95 + 0.2 * c), 16, 120);

  const p = {
    bore: r(bore, 0.1), stroke: r(stroke, 0.1), rod: r(stroke * rodRatio, 0.5), cr: r(cr, 0.1),
    nIn: h2 ? 1 : 2, nEx: h2 ? 1 : 2, dIn: r(dIn, 0.1), dEx: r(dEx, 0.1), headFlow: r(0.94 + 0.2 * c + 0.06 * race, 0.01),
    inDur: r(dur + (h2 ? 8 : 0)), inLift: r(lift, 0.1), inCtr: r(lsa - 2 - 2 * c + (c > 0.1 && c < 0.75 && !h2 && !diesel ? 7 : 0)), exDur: r(dur + (h2 ? 10 : -3)), exLift: r(lift * 0.94, 0.1), exCtr: r(lsa + 2 - (turbo ? 0 : 0)), camShape: r(2.2 + 0.5 * c, 0.1),
    vvt: c > 0.1 && c < 0.75 && !h2 && !diesel ? 25 : 0, vvtLo: r(red * 0.28, 50), vvtHi: r(red * 0.75, 50),
    vvl: 0, vvlRpm: r(red * 0.68, 50), vvlDur: 32, vvlLift: 2,
    itb: it, runLen: r(runLen, 5), runDia: r(runD, 0.5), runTaper: it ? 1.18 : 1.08, plenVol: r(clamp(s.cc / 1000 * (turbo ? 1.2 : 1.5) + 0.2, 0.15, 14), 0.05), thrDia: r(thr, 0.5),
    ductLen: r(clamp(180 + 260 * Math.cbrt(s.cc / 1600), 120, 600), 10), ductDia: r(clamp(thr * (it ? Math.sqrt(n) * 0.8 : 1.12), 20, 170), 1), boxVol: r(clamp(s.cc / 1000 * 3, 0.4, 20), 0.1), filterFlow: r(0.7 + 0.35 * c, 0.05),
    exMode: lines === 2 ? 2 : (n === 4 && !turbo && c > 0.45 ? 3 : n === 1 && open ? 0 : 1), cross: lines === 2 && !quiet && n >= 8 ? (c > 0.45 ? 2 : 1) : lines === 2 && !quiet && s.place === 'rear' && !turbo ? 2 : 0,
    priLen: r(n === 4 && !turbo && c > 0.45 && lines === 1 ? priLen * 0.62 : priLen, 5), priDia: r(priD, 0.5), priTaper: 1, priUneven: L.uneven && c < 0.7 ? L.uneven : 0, secLen: r(priLen * 0.55, 5), secDia: r(priD * 1.22, 0.5),
    colLen: r(clamp(260 + 520 * Math.cbrt(s.cc / 2000), 150, 1000) * (open ? Math.max(0.5, Math.min(1, 0.75 / pl1)) * pl1 : pl1), 10), colDia: r(pipe, 0.5), cat: open || (c > 0.8 && !F.bore) ? 0 : 1,
    midLen: r(clamp(220 + 760 * Math.cbrt(s.cc / 2000), 150, 1600) * (open ? Math.max(0.4, Math.min(1, 0.6 / pl2)) * pl2 : pl2), 10),
    mufVol: open ? 0 : r(clamp((quiet ? 11 : 4) * Math.sqrt(s.cc / 2000), 0.3, 22), 0.1), mufType: quiet && !diesel ? 1 : 0, mufAbs: open ? 0.06 : quiet ? 0.6 : 0.2,
    tailLen: r(clamp(300 * Math.cbrt(s.cc / 2000), 120, 500) * (open ? 0.8 : 1) * pl3, 10), pipeGap: s.place === 'rear' ? 0.12 : 0.4, edge: 1, tailDia: r(pipe * (quiet ? 0.86 : 0.98), 0.5), tailTaper: open && c > 0.6 ? 1.25 : 1,
    forced: s.air === 'turbo' ? 1 : s.air === 'super' ? 2 : 0, boost: r(b || 0.8, 0.05),
    boostTop: 0, boostFrom: 0.55, compDia: r(clamp(10.7 * Math.sqrt(flow), 26, 110), 0.5), turbArea: r(clamp(flow * 0.13, 0.4, 40), 0.1), turboJ: r(clamp(2.8 * Math.pow(10.7 * Math.sqrt(flow) / 54, 4.5), 0.1, 90), 0.05), icEff: 0.75,
    scRatio: 2.36, scDisp: r(s.cc / 1000 * 0.246 * (1 + b), 0.01), scKind: 1, bov: s.exhaust === 'open' ? 2 : 1, turboVol: 1, antilag: 0,
    fuel: { petrol: 0, e85: 1, diesel: 2, methanol: 3 }[s.fuel] ?? 0, ron: c > 0.75 ? 102 : c > 0.3 ? 98 : 95,
    lamIdle: 1, lamPart: 1, lamFull: turbo ? 0.84 : 0.88,
    ignAuto: 1, ca50: 8, advLow: 12, advMid: 28, advHigh: 34, advVac: 10, burnRate: h2 ? 1.08 : r(1 - 0.06 * c, 0.01), cyclic: 1, spread: 1,
    redline: red, limiter: quiet || diesel ? 0 : open ? 2 : 1, limHz: open && !quiet && !diesel ? 11 : 18, idle: r(clamp(680 + 200 * c + 700 * small + Math.max(0, dur + (h2 ? 8 : 0) - 208) * 7 + 1700 * race * race * race, 600, 4500), 10), pops: quiet || diesel ? 0 : r(0.15 + 0.6 * c, 0.05), fuelCut: 1,
    friction: r(1.04 - 0.16 * c - 0.05 * race, 0.01), inertia: 0,
    ambT: 293, ambP: 1.013,
  };
  p.inertia = r(Math.max(0.008, 0.112 * Math.pow(s.cc / 2000, 1.35) * (1.5 - 0.85 * c - 0.25 * race) * (n === 1 ? 2.9 : n === 2 ? 1.9 : 1) * (diesel ? 1.7 : 1)), 0.0005);
  // vehicle around the engine: a bike for one and two small cylinders, a car otherwise
  const kw = s.cc / 1000 * (55 + 60 * c) * (1 + b), bike = s.cc < 1300 && (n <= 2 || c > 0.55) && !(F.mass > 400);
  p.mass = r(bike ? 150 + s.cc * 0.09 : clamp(780 + 2.1 * kw + (diesel ? 150 : 0) - 380 * race, 620, 2100), 10);
  p.cda = bike ? 0.36 : 0.62; p.wheelR = 0.31;
  const vmax = s.top ? s.top / 3.6 : clamp(Math.cbrt(kw * 1000 * 0.85 / (0.6 * p.cda)), 15, 105), top = red * Math.PI / 30 * p.wheelR / vmax / 1.02;
  // the first gear is for starting, the steps get closer and closer; with seven or eight gears the last one only saves fuel
  const N = F.gears || 6, over = N > 6 ? 0.8 : 1, ratio = bike ? 2.6 : { 4: 3.6, 5: 4 }[N] || 4.4, m = N > 6 ? N - 1 : N, STEPS = bike ? [1, 0.76, 0.615, 0.515, 0.443, 1 / ratio] : [1, 0.655, 0.47, 0.36, 0.285, 1 / ratio], g6 = top / 4;
  p.shiftKind = bike || c > 0.75 ? 0 : 2; p.shiftMs = bike ? 90 : c > 0.75 ? 140 : r(520 - 200 * c, 10);      // racy ones with two clutches, the others by hand
  p.finalG = 4; p.gears = N; for (let i = 1; i <= 8; i++) p['g' + i] = i > N ? 0 : i > m ? r(g6 * over, 0.001) : r(g6 * ratio * (m === 6 ? STEPS[i - 1] : Math.pow(ratio, -Math.pow((i - 1) / (m - 1), 0.78))), 0.001);
  return Object.assign(p, F);
}

// what stops being true when one of the simple choices is changed on a real car
const BREATH = ['headFlow', 'inDur', 'exDur', 'runLen', 'friction'], CHARGE = ['boost', 'boostTop', 'boostFrom', 'turbArea', 'compDia', 'turboJ', 'scDisp'];
const BOUND = {
  heads: ['nIn', 'nEx', 'dIn', 'dEx', ...BREATH], boost: ['boost', 'boostTop', 'boostFrom'], style: ['redline', 'idle', 'itb', 'vvt', 'vvtLo', 'vvl', 'vvlRpm', ...BREATH],
  air: ['cr', 'itb', ...CHARGE, ...BREATH], layout: ['itb', 'priUneven', ...CHARGE, ...BREATH], fuel: ['ron'],
};
export function release(simple, key, value) {
  const f = simple.fix; if (!f) return;
  if (key === 'cc' && f.bore) { const k = Math.cbrt(value / simple.cc); f.bore = r(f.bore * k, 0.1); f.stroke = r(f.stroke * k, 0.1); CHARGE.slice(3).forEach(q => delete f[q]); }
  else if (key === 'fuel' && (value === 'diesel') !== (simple.fuel === 'diesel')) ['cr', 'redline', 'idle', ...BREATH, ...CHARGE].forEach(k => delete f[k]);
  (BOUND[key] || []).forEach(k => delete f[k]);
}

// The three positions of the exhaust: as the factory made it, valves open, modified. The library has the same in eaes_set_exhaust()
export const PIPES = ['stock', 'open', 'tuned'];
export function pipeWork(p, at, cc) {
  if (p.evKw > 0) return p;                         // nothing comes out of an electric motor
  const oil = p.fuel === 2, up = p.mufType > 0.5 ? 1.7 : 1, can = 2 * Math.sqrt(cc / 2000), edge = p.edge ?? 1, q = { ...p, loud: 1 };
  if (at === 'open') Object.assign(q, { pipeKind: 1, mufVol: r(p.mufVol * 0.45, 0.01), mufAbs: r(p.mufAbs * 0.4, 0.01), mufType: 0, edge: r(edge * 0.9, 0.01), pops: oil ? 0 : Math.max(p.pops, 0.55), loud: r(1.75 * up, 0.01) });
  // what a good exhaust maker does: pipes of equal length, the two banks joined in an X, a wider pipe and a small silencer that takes away the noise and leaves the notes. Louder and fuller, not rougher
  if (at === 'tuned') Object.assign(q, { pipeKind: 2, mufVol: r(Math.max(can * 0.4, 1), 0.01), mufAbs: 0.3, mufType: 0, priUneven: r((p.priUneven ?? 0) * 0.25, 0.001), spread: r((p.spread ?? 1) * 0.55, 0.001), cross: p.exMode === 2 ? 2 : p.cross, tailDia: r(p.tailDia * 1.08, 0.1), edge: r(edge * 0.75, 0.01), pops: oil ? 0 : Math.max(Math.min(p.pops, 0.55), 0.45), loud: r(1.6 * up, 0.01) });
  return q;
}

// The voice of an electric car: the one it came with, or another
export const HUMS = [0, 1, 2, 3, 6, 7, 8, 9, 4, 5];      // 4 needs the pistons, pipes and turbo of a real engine: only the cars that come with one have it
export const humWork = (p, k) => k === 4 && !(p.evRed > 0) ? p : ({ ...p, evSound: k, evAmt: k ? Math.max(p.evAmt, 1) : 0, evWhine: k === 5 ? 2.2 : k === 4 ? 0.3 : k ? Math.min(p.evWhine, 1.2) : Math.max(p.evWhine, 0.9), loud: k ? 0.85 : p.loud });

// simple choices + manual changes -> what the core needs
export function toSpec(state) {
  const L = state.simple.custom || layoutById(state.simple.layout);
  const auto = design(state.simple); let params = { ...auto, ...state.over }; params = pipeWork(params, state.pipe, Math.PI / 4 * params.bore ** 2 * params.stroke * L.n / 1000); if (params.evKw > 0 && HUMS.includes(state.hum)) params = humWork(params, state.hum);
  return { params, auto, layout: L, cyl: cylinders(L), cc: Math.PI / 4 * params.bore ** 2 * params.stroke * L.n / 1000 };
}
