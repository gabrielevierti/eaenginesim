// The ignition lock: a barrel seen from a little above, with a real key in it that turns under the finger and springs back from Start.
// The barrel lies in the plane of the screen; the key stands out of it towards you, so its length is drawn downwards and its blade turns around that axis.
export const STOPS = [-60, -20, 20, 60];                 // Off, Ignition, On, Start, in degrees
const P2 = Math.PI * 2, RAD = Math.PI / 180;
// half outlines, from the barrel outwards: [half width, distance along the key]
const BOWS = {
  modern: { base: [58, 68, 72], edge: [24, 30, 33], hole: [0, 43, 4.5], pts: [[7, 15], [15, 17], [19, 22], [20, 30], [18, 42], [13, 50], [6, 52]] },
  old: { base: [196, 190, 170], edge: [112, 106, 90], hole: [0, 41, 6.5], pts: [[6, 15], [8, 20], [15, 23], [20, 30], [20, 39], [16, 47], [8, 52], [3, 53]] },
  bike: { base: [58, 68, 72], edge: [24, 30, 33], hole: [0, 41, 4], pts: [[6, 15], [11, 18], [13, 25], [14, 36], [12, 45], [6, 49]] },
};
const rgb = (c, k) => `rgb(${c.map(v => Math.max(0, Math.min(255, Math.round(v * k)))).join()})`;
// s: pixels for one unit; th: how far the key is turned, in degrees; tag: how far the tag swings; small: no ring, for the button
export function drawKey(g, cx, cy, s, th, { kind = 'modern', tag = 0, lit = false, small = false } = {}) {
  const B = BOWS[kind] || BOWS.modern, c = Math.cos(th * RAD), n = Math.sin(th * RAD), at = (u, z, off) => [cx + (u * c + off * n) * s, cy + (u * n - off * c + z) * s];
  const path = (pts, off) => { pts.forEach(([u, z], i) => g[i ? 'lineTo' : 'moveTo'](...at(u, z, off))); g.closePath(); };
  // the barrel
  const disc = (r, f) => { g.beginPath(); g.arc(cx, cy, r * s, 0, P2); g.fillStyle = f; g.fill(); }, metal = (r, a, b) => { const q = g.createLinearGradient(cx, cy - r * s, cx, cy + r * s); q.addColorStop(0, a); q.addColorStop(1, b); return q; };
  disc(34, metal(34, '#8e9a9d', '#3c474a')); disc(31.5, metal(31, '#39454a', '#56646a')); disc(23, metal(23, '#1b2326', '#4a575c')); disc(21, metal(21, '#aab5b8', '#6c787c'));
  // the slot turns with the key
  g.beginPath(); path([[-11, 0], [11, 0], [11, 0.01], [-11, 0.01]], 0); g.lineWidth = 5 * s; g.lineCap = 'round'; g.strokeStyle = '#12181a'; g.stroke();
  g.beginPath(); g.moveTo(cx + 17 * n * s, cy - 17 * c * s); g.lineTo(cx + 20.5 * n * s, cy - 20.5 * c * s); g.lineWidth = 2.6 * s; g.strokeStyle = lit ? '#ffb52e' : '#12181a'; g.stroke();
  const slab = (half, t, base, edge, hole) => {
    const pts = [...half, ...half.map(([u, z]) => [-u, z]).reverse()], light = 0.92 + 0.34 * n; g.lineJoin = 'round';
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; g.beginPath(); g.moveTo(...at(...a, -t)); g.lineTo(...at(...b, -t)); g.lineTo(...at(...b, t)); g.lineTo(...at(...a, t)); g.closePath(); g.fillStyle = g.strokeStyle = rgb(edge, 1); g.lineWidth = 0.8 * s; g.fill(); g.stroke(); }
    g.beginPath(); path(pts, t); if (hole) { const N = 20; for (let i = 0; i < N; i++) g[i ? 'lineTo' : 'moveTo'](...at(hole[0] + hole[2] * Math.cos(i / N * P2), hole[1] + hole[2] * Math.sin(i / N * P2), t)); g.closePath(); }
    const q = g.createLinearGradient(...at(0, half[0][1], t), ...at(0, half.at(-1)[1], t)); q.addColorStop(0, rgb(base, light * 1.22)); q.addColorStop(1, rgb(base, light * 0.86)); g.fillStyle = q; g.fill('evenodd'); g.strokeStyle = rgb(base, light * 1.65); g.lineWidth = 0.9 * s; g.stroke();
  };
  slab([[5, 0], [5, 17]], 1.3, [188, 198, 201], [96, 106, 110]);
  slab(B.pts, kind === 'old' ? 1.6 : 4, B.base, B.edge, B.hole);
  if (small) return;
  // the ring goes through the hole, and the tag hangs from it whatever the key does
  const [hx, hy] = at(0, B.hole[1], 0), a = tag * RAD, rx = hx + Math.sin(a) * 7 * s, ry = hy + Math.cos(a) * 7 * s;
  g.beginPath(); g.arc(rx, ry, 7.5 * s, 0, P2); g.lineWidth = 1.7 * s; g.strokeStyle = '#cdd6d8'; g.stroke();
  g.save(); g.translate(rx + Math.sin(a) * 7 * s, ry + Math.cos(a) * 7 * s); g.rotate(-a * 1.15); g.beginPath(); g.roundRect(-5.5 * s, -1.5 * s, 11 * s, 20 * s, 3 * s); g.fillStyle = '#c22a20'; g.fill(); g.strokeStyle = '#ef6a5d'; g.lineWidth = 0.9 * s; g.stroke(); g.beginPath(); g.arc(0, 2 * s, 1.5 * s, 0, P2); g.fillStyle = '#12181a'; g.fill(); g.restore();
}

export class Lock {
  // names: the four buttons around the barrel, in the order of STOPS
  constructor(canvas, names) { this.c = canvas; this.names = names; this.th = this.goal = STOPS[0]; this.v = this.tag = this.tv = 0; this.kind = 'modern'; this.at = 0; this.run = 0; this.calm = matchMedia('(prefers-reduced-motion: reduce)'); if (globalThis.ResizeObserver) new ResizeObserver(() => this.fit()).observe(canvas.parentElement); }
  fit() {
    const w = this.c.parentElement.clientWidth, h = this.c.parentElement.clientHeight, d = Math.min(3, devicePixelRatio || 1); if (!w || !h) return;
    this.w = w; this.h = h; this.d = d; this.s = Math.min(h / 152, w / 160); this.cx = w / 2; this.cy = h / 2 - 5 * this.s; this.c.width = w * d; this.c.height = h * d;
    this.names.forEach((b, i) => { const a = STOPS[i] * RAD, r = 40 * this.s + 4, x = this.cx + Math.sin(a) * r, y = this.cy - Math.cos(a) * r - (i === 1 || i === 2 ? 9 : 0); b.style.top = Math.max(0, y - 15) + 'px'; if (i < 2) { b.style.right = w - x + 'px'; b.style.left = 'auto'; } else b.style.left = x + 'px'; });
    this.draw();
  }
  // where the key is meant to be; a finger on it gives the angle itself
  set(at, kind) { this.at = at; if (kind) this.kind = kind; if (this.grip == null) this.goal = STOPS[at]; this.wake(); }
  hold(deg) { this.grip = deg == null ? null : Math.max(-66, Math.min(66, deg)); this.goal = this.grip ?? STOPS[this.at]; this.wake(); }
  wake() { if (this.run) return; let last = 0; const f = now => { const dt = last ? Math.min(0.03, (now - last) / 1000) : 0.016; last = now; this.run = this.step(dt) ? requestAnimationFrame(f) : 0; this.draw(); }; this.run = requestAnimationFrame(f); }
  step(dt) {
    const old = this.th; if (this.calm.matches) { this.th = this.goal; this.tag = 0; return false; }
    for (let i = 0; i < 4; i++) { const h = dt / 4, k = this.grip == null ? 1500 : 6000, c = this.grip == null ? 48 : 150; this.v += ((this.goal - this.th) * k - this.v * c) * h; this.th += this.v * h; }
    this.tv += -(this.th - old) * 5.5; this.tv += (-this.tag * 95 - this.tv * 2.6) * dt; this.tag += this.tv * dt; this.tag = Math.max(-70, Math.min(70, this.tag));
    return Math.abs(this.goal - this.th) > 0.05 || Math.abs(this.v) > 0.5 || Math.abs(this.tag) > 0.3 || Math.abs(this.tv) > 2;
  }
  draw() {
    const g = this.c.getContext('2d'); if (!this.w) return; g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, this.w, this.h);
    STOPS.forEach((a, i) => { const q = a * RAD, r0 = 36 * this.s, r1 = 41 * this.s; g.beginPath(); g.moveTo(this.cx + Math.sin(q) * r0, this.cy - Math.cos(q) * r0); g.lineTo(this.cx + Math.sin(q) * r1, this.cy - Math.cos(q) * r1); g.lineWidth = 2.4; g.lineCap = 'round'; g.strokeStyle = i === this.at ? (i === 3 ? '#ff5a45' : '#ffb52e') : '#8a969a'; g.stroke(); });
    drawKey(g, this.cx, this.cy, this.s, this.th, { kind: this.kind, tag: this.tag, lit: this.at > 0 });
  }
}
