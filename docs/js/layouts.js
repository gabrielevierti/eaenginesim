// Engine layouts. Each cylinder only needs two numbers: the angle of its bank and the crank
// angle at which it fires. The crankshaft follows from those, so every combination is buildable.

const even = (order, step) => { const f = []; order.forEach((c, i) => (f[c - 1] = i * step)); return f; };
// second bank on the same crank pins as the first
const shared = (fa, v, extra = 0) => { const f = []; fa.forEach((a, i) => { f[2 * i] = a; f[2 * i + 1] = (((a - v + extra) % 720) + 720) % 720; }); return f; };

const I4 = even([1, 3, 4, 2], 180), I5 = even([1, 2, 4, 5, 3], 144), I6 = even([1, 5, 3, 6, 2, 4], 120);

export const LAYOUTS = [
  { id: 'i1', kind: 'I', n: 1, v: 0, fire: [0], name: 'Single', cc: [50, 125, 700] },
  { id: 'i2', kind: 'I', n: 2, v: 0, fire: [0, 270], name: 'Parallel twin', cc: [250, 700, 1250] },
  { id: 'v2', kind: 'V', n: 2, v: 45, fire: [0, 315], name: 'Narrow V-twin', cc: [500, 1600, 2200] },
  { id: 'l2', kind: 'V', n: 2, v: 90, fire: [0, 270], name: '90° V-twin', cc: [400, 1100, 1500] },
  { id: 'b2', kind: 'B', n: 2, v: 180, fire: [0, 360], name: 'Flat twin', cc: [500, 1200, 1900] },
  { id: 'i3', kind: 'I', n: 3, v: 0, fire: even([1, 3, 2], 240), name: 'Inline 3', cc: [600, 1200, 2500] },
  { id: 'i4', kind: 'I', n: 4, v: 0, fire: I4, name: 'Inline 4', cc: [400, 1600, 3000] },
  { id: 'i4x', kind: 'I', n: 4, v: 0, fire: [0, 450, 270, 540], name: 'Crossplane inline 4', cc: [600, 1000, 1600] },
  { id: 'v4', kind: 'V', n: 4, v: 90, fire: [0, 90, 290, 380], name: 'V4', cc: [400, 1100, 2000] },
  { id: 'b4', kind: 'B', n: 4, v: 180, fire: even([1, 3, 2, 4], 180), name: 'Flat 4', cc: [1000, 2000, 3000], uneven: 0.28 },
  { id: 'i5', kind: 'I', n: 5, v: 0, fire: I5, name: 'Inline 5', cc: [1800, 2300, 3200] },
  { id: 'i6', kind: 'I', n: 6, v: 0, fire: I6, name: 'Inline 6', cc: [2000, 3000, 4500] },
  { id: 'v6', kind: 'V', n: 6, v: 60, fire: even([1, 2, 3, 4, 5, 6], 120), name: 'V6', cc: [1600, 3000, 4500] },
  { id: 'b6', kind: 'B', n: 6, v: 180, fire: even([1, 6, 3, 2, 5, 4], 120), name: 'Flat 6', cc: [2000, 3600, 4500] },
  { id: 'v8', kind: 'V', n: 8, v: 90, fire: even([1, 8, 4, 3, 6, 5, 7, 2], 90), name: 'Crossplane V8', cc: [3500, 5700, 8500] },
  { id: 'v8f', kind: 'V', n: 8, v: 90, fire: even([1, 4, 5, 2, 7, 6, 3, 8], 90), name: 'Flat-plane V8', cc: [2500, 4500, 6000] },
  { id: 'v10', kind: 'V', n: 10, v: 72, fire: shared(I5, 72), name: 'V10', cc: [3000, 5200, 8500] },
  { id: 'v12', kind: 'V', n: 12, v: 60, fire: shared(I6, 60, 360), name: 'V12', cc: [3000, 6000, 9000] },
];
export const layoutById = id => LAYOUTS.find(l => l.id === id) || LAYOUTS[6];

export const firingOrder = fire => fire.map((f, i) => [f, i + 1]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[1]);
export const intervals = fire => { const s = [...fire].sort((a, b) => a - b); return s.map((f, i) => (i + 1 < s.length ? s[i + 1] : s[0] + 720) - f); };

// kind/n/v/fire -> cylinders with bank angle, exhaust line, header pair and place along the crank
export function cylinders({ kind, n, v, fire }) {
  const two = kind !== 'I', list = [];
  for (let i = 0; i < n; i++) {
    const bankIx = two ? i % 2 : 0;
    list.push({ bank: two ? (bankIx ? -v / 2 : v / 2) : 0, bankIx, row: two ? i >> 1 : i, fire: fire[i], line: two ? bankIx : (n > 3 ? (firingOrder(fire).indexOf(i + 1) % 2) : 0), group: 0 });
  }
  // 4-2-1 headers join the cylinders that fire one turn apart
  let g = 0;
  for (const line of two ? [0, 1] : [null]) {
    const m = list.filter(c => line === null || c.line === line).sort((a, b) => a.fire - b.fire), half = Math.ceil(m.length / 2);
    m.forEach((c, i) => (c.group = g + (i % half)));
    g += half;
  }
  return list;
}
export const crankPins = cyl => cyl.map(c => (((c.bank - c.fire) % 360) + 360) % 360);
export const evenFire = (n, order) => { const f = []; order.forEach((c, i) => (f[c - 1] = i * 720 / n)); return f; };

// Shaking forces of the reciprocating masses, relative to one cylinder (first and second order).
export function balance(cyl, rodRatio) {
  const max = Math.max(...cyl.map(c => c.row)), res = {};
  for (const [key, k, amp] of [['f1', 1, 1], ['f2', 2, 1 / rodRatio]]) {
    let F = 0, M = 0;
    for (let t = 0; t < 360; t += 5) {
      let fx = 0, fy = 0, mx = 0, my = 0;
      for (const c of cyl) {
        const a = (t - c.fire) * Math.PI / 180 * k, b = c.bank * Math.PI / 180, f = Math.cos(a) * amp, z = c.row - max / 2 + (c.bankIx ? 0.2 : 0);
        fx += f * Math.sin(b); fy += f * Math.cos(b); mx += f * Math.sin(b) * z; my += f * Math.cos(b) * z;
      }
      F = Math.max(F, Math.hypot(fx, fy)); M = Math.max(M, Math.hypot(mx, my));
    }
    res[key] = F; res[key.replace('f', 'm')] = M;
  }
  return res;
}
