// The instruments, one cluster for each kind of machine: a round rev counter for cars, a sweep across the whole width for motorcycles
// and racing cars, a power meter for electric ones. They are drawn again only when something changes, so an engine that stands still
// costs nothing and the device keeps its power for the sound.
const TAU = Math.PI * 2, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), FONT = 'Barlow, sans-serif';
const INK = '#f3f5f6', DIM = '#a9b3ba', TRACK = '#323a40', RED = '#ff4b3e', FLASH = '#56b6ff', FACE = '#1b1f23';
const steps = (red, much = 15) => { const top = Math.ceil(red * 1.07 / 1000), step = top > much ? 4 : top > 10 ? 2 : 1; return { step, max: Math.ceil(top / step) * step }; };

export class Panel {
  constructor(canvas) { this.cv = canvas; this.was = ''; }
  // o: kind ('car', 'bike', 'race', 'ev'), accent, rpm, red, gear ('N', 1, 2, 'D'), speed, going, power (share of the most, negative when it brakes), running, limit, lamps: [[name, on, colour]], rows: [[label, value]]
  draw(o) {
    const cv = this.cv, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; const d = Math.min(devicePixelRatio || 1, 2.5), now = performance.now();
    const flash = o.running && o.kind !== 'ev' && (o.rpm > o.red * 0.972 || o.limit), lit = flash && now % 130 < 75, leds = !o.running || o.kind === 'ev' ? 0 : flash ? (lit ? 11 : 0) : Math.ceil(clamp((o.rpm / o.red - 0.68) / 0.29, 0, 1) * 10);
    const key = [w, h, d, o.kind, o.accent, Math.round(o.rpm / o.red * 900), Math.round(o.rpm / 10), o.red, o.gear, Math.round(o.speed), o.going, Math.round(o.power * 300), leds, lit, o.running, o.lamps.map(l => +l[1]), o.rows, document.fonts?.status].join('|'); if (key === this.was) return; this.was = key;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const c = this.c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); c.lineCap = 'butt'; c.lineJoin = 'round'; const P = w > 700 ? 28 : 16;
    if (o.kind === 'bike' || o.kind === 'race') { this.sweep(P, 12, w - 2 * P, h - 20, o, lit); return; }
    if (h > 330 && w < 700) { const D = Math.min(w * 0.82, h - 118); this.dial(w / 2, 10 + D / 2, D / 2, o, lit); this.leds(w / 2 - 110, 10 + D * 0.97, 220, leds); this.lamps(P, 10 + D + 24, w - 2 * P, o, true); this.line(P, h - 44, w - 2 * P, o); return; }
    const D = Math.min(h - 16, w * (w > 700 ? 0.46 : 0.54)), x = P; this.dial(x + D / 2, h / 2, D / 2, o, lit); const sx = x + D + (w > 700 ? 40 : 18), sw = Math.min(360, w - sx - P), top = h / 2 - D * 0.44;
    this.leds(sx, top, sw, leds); this.lamps(sx, top + 24, sw, o); this.list(sx, top + 46, sw, D * 0.9 - 46, o, sw > 290 ? 2 : 1);
  }
  // figures keep their places: every digit has a cell of the same width, so nothing trembles while the numbers run
  num(t, x, y, px, { align = 'left', color = INK, weight = 600 } = {}) {
    const c = this.c; t = String(t); c.font = `${weight} ${px}px ${FONT}`; const cell = c.measureText('0').width, wd = [...t].map(k => (/\d/.test(k) ? cell : c.measureText(k).width)), all = wd.reduce((a, b) => a + b, 0); let at = align === 'center' ? x - all / 2 : align === 'right' ? x - all : x;
    c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; [...t].forEach((k, i) => { c.fillText(k, at + wd[i] / 2, y); at += wd[i]; }); return all;
  }
  text(t, x, y, px, color = DIM, align = 'left', weight = 500) { const c = this.c; c.font = `${weight} ${px}px ${FONT}`; c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillStyle = color; c.fillText(t, x, y); return c.measureText(t).width; }
  dial(x, y, r, o, lit) {
    const c = this.c, A0 = Math.PI * 0.75, A1 = Math.PI * 2.25, W = r * 0.13, R = r - W / 2 - 1, arc = (a, b, col, w = W, q = R) => { if (b - a < 1e-3) return; c.beginPath(); c.arc(x, y, q, a, b); c.lineWidth = w; c.strokeStyle = col; c.stroke(); };
    const tick = (a, r0, r1, w, col) => { c.beginPath(); c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); c.lineWidth = w; c.strokeStyle = col; c.stroke(); };
    if (o.kind === 'ev') {                              // to the left of zero the car gives back, to the right it takes
      const Z = A0 + (A1 - A0) * 0.25, a = o.power >= 0 ? Z + (A1 - Z) * Math.min(1, o.power) : Z + (Z - A0) * Math.max(-1, o.power / 0.3); arc(A0, Z - 0.02, '#26453a'); arc(Z + 0.02, A1, TRACK); arc(Math.min(Z, a), Math.max(Z, a), a < Z ? '#38c98a' : o.accent);
      for (const v of [0, 25, 50, 75, 100]) { const q = Z + (A1 - Z) * v / 100; tick(q, r * 0.84, r * 0.79, 2, DIM); this.text(String(v), x + Math.cos(q) * r * 0.68, y + Math.sin(q) * r * 0.68 + r * 0.04, Math.max(12, r * 0.12), DIM, 'center'); } const e = A0 + 0.16; this.text('Regen', x + Math.cos(e) * r * 0.6, y + Math.sin(e) * r * 0.66, Math.max(12, r * 0.11), '#38c98a', 'center'); tick(a, r * 0.8, r - 1, 4, INK);
      this.num(Math.round(o.speed), x, y + r * 0.14, r * 0.58, { align: 'center' }); this.text('km/h', x, y + r * 0.32, Math.max(13, r * 0.13), DIM, 'center'); this.num(o.gear, x, y + r * 0.72, r * 0.24, { align: 'center', color: o.accent }); return;
    }
    const { step, max } = steps(o.red), ang = v => A0 + (A1 - A0) * clamp(v / 1000 / max, 0, 1), a = ang(o.rpm), ar = ang(o.red);
    arc(A0, ar, TRACK); arc(ar, A1, '#6b2420'); arc(A0, Math.min(a, ar), lit ? FLASH : o.accent); arc(ar, a, lit ? FLASH : RED);
    for (let v = 0; v <= max + 1e-6; v += step / 2) { const big = Math.abs(v / step - Math.round(v / step)) < 1e-6, q = ang(v * 1000); tick(q, r * 0.85, r * (big ? 0.77 : 0.81), big ? 2.5 : 1.5, v * 1000 >= o.red ? RED : big ? INK : DIM); if (big) this.text(String(v), x + Math.cos(q) * r * 0.655, y + Math.sin(q) * r * 0.655 + r * 0.05, Math.max(12, r * 0.15), v * 1000 >= o.red ? RED : INK, 'center', 600); }
    if (o.running) tick(a, r * 0.74, r, Math.max(3, r * 0.035), INK);
    this.num(o.gear, x, y + r * 0.2, r * 0.74, { align: 'center', color: lit ? FLASH : INK }); this.num(o.going ? Math.round(o.speed) : Math.round(o.rpm / 10) * 10, x, y + r * 0.62, r * 0.27, { align: 'center' }); this.text(o.going ? 'km/h' : 'rpm', x, y + r * 0.79, Math.max(13, r * 0.13), DIM, 'center');
  }
  // the whole width of a screen on the handlebar or on a racing wheel: it climbs at the left and runs to the right
  sweep(x, y, w, h, o, lit) {
    const c = this.c, W = clamp(h * 0.12, 18, 34), rise = Math.min(h * 0.44, w * 0.16), bend = Math.min(rise * 0.9, w * 0.14), P = [], N = 90; const x0 = x + W / 2, y0 = y + W / 2, flat = w - W / 2 - bend, curve = Math.hypot(bend, rise) * 1.13, L = flat + curve;
    for (let i = 0; i <= N; i++) { const s = i / N * L; if (s < curve) { const t = s / curve, u = 1 - t; P.push([u * u * x0 + 2 * u * t * x0 + t * t * (x0 + bend), u * u * (y0 + rise) + 2 * u * t * y0 + t * t * y0]); } else P.push([x0 + bend + s - curve, y0]); }
    const { step, max } = steps(o.red, 20), at = f => { const q = clamp(f, 0, 1) * N, i = Math.min(N - 1, Math.floor(q)), k = q - i; return [P[i][0] + (P[i + 1][0] - P[i][0]) * k, P[i][1] + (P[i + 1][1] - P[i][1]) * k]; }, run = (a, b, col) => { if (b <= a) return; c.beginPath(); c.moveTo(...at(a)); for (let i = Math.ceil(a * N); i <= b * N; i++) c.lineTo(...P[i]); c.lineTo(...at(b)); c.lineWidth = W; c.strokeStyle = col; c.stroke(); };
    const f = clamp(o.rpm / 1000 / max, 0, 1), fr = o.red / 1000 / max; run(0, fr, TRACK); run(fr, 1, '#6b2420'); run(0, Math.min(f, fr), lit ? FLASH : o.accent); run(fr, f, lit ? FLASH : RED);
    for (let v = step / 2; v < max; v += step / 2) { const [a, b] = at(v / max), [a1, b1] = at(v / max - 0.004), big = Math.abs(v / step - Math.round(v / step)) < 1e-6, l = Math.hypot(a - a1, b - b1) || 1, nx = -(b - b1) / l, ny = (a - a1) / l; c.beginPath(); c.moveTo(a + nx * W / 2, b + ny * W / 2); c.lineTo(a + nx * (big ? -W / 2 : W * 0.2), b + ny * (big ? -W / 2 : W * 0.2)); c.lineWidth = big ? 2.5 : 1.5; c.strokeStyle = FACE; c.stroke(); if (big) this.text(String(v), a + nx * (W / 2 + 12), b + ny * (W / 2 + 12) + 5, clamp(w * 0.022, 14, 18), v * 1000 >= o.red ? RED : INK, 'center', 600); }
    // below: the gear, the biggest thing of all, then speed, revs and the rest
    const top = y + W + 26, H = h - W - 26, G = Math.min(H * 0.98, w * 0.3), gx = x + bend * 0.55 + G * 0.3, base = top + H * 0.5 + G * 0.35; this.num(o.gear, gx, base, G, { align: 'center', color: lit ? FLASH : o.accent });
    const mx = gx + G * 0.42, q = Math.min(H * 0.46, w * 0.14); const sw = this.num(Math.round(o.speed), mx, top + q * 0.92, q); this.text('km/h', mx + sw + 6, top + q * 0.92, clamp(q * 0.34, 13, 20)); const rq = q * 0.62, rw = this.num(Math.round(o.rpm / 10) * 10, mx, top + q * 0.92 + rq * 1.15, rq, { color: DIM }); this.text('rpm', mx + rw + 6, top + q * 0.92 + rq * 1.15, clamp(rq * 0.45, 13, 18));
    const sx = Math.max(mx + q * 2.9, x + w * 0.62), cw = x + w - sx; if (cw > 90) this.list(sx, top - 2, cw, H - 26, o, cw > 290 ? 2 : 1); this.lamps(mx, y + h - 8, x + w - mx, o);
  }
  leds(x, y, w, leds) { const c = this.c, n = 10, g = 4, lw = (w - (n - 1) * g) / n; for (let i = 0; i < n; i++) { c.fillStyle = leds > 10 ? FLASH : i < leds ? (i < 4 ? '#38c98a' : i < 7 ? '#ffc233' : RED) : TRACK; c.beginPath(); c.roundRect(x + i * (lw + g), y, lw, 8, 4); c.fill(); } }
  lamps(x, y, w, o, mid) {
    const c = this.c; c.font = `600 13px ${FONT}`; const L = o.lamps, tw = L.map(q => c.measureText(q[0]).width + 15), gap = Math.min(18, (w - tw.reduce((a, b) => a + b, 0)) / (L.length - 1)); let at = mid ? x + (w - tw.reduce((a, b) => a + b, 0) - gap * (L.length - 1)) / 2 : x;
    L.forEach(([name, lit, col], i) => { c.beginPath(); c.arc(at + 5, y - 4.5, 4.5, 0, TAU); c.fillStyle = lit ? col : TRACK; c.fill(); this.text(name, at + 13, y, 13, lit ? INK : DIM, 'left', 600); at += tw[i] + gap; });
  }
  list(x, y, w, h, o, cols) {
    const rows = o.rows.slice(0, Math.max(1, Math.floor(h / 38)) * cols), per = Math.ceil(rows.length / cols), rh = Math.min(54, h / per);
    rows.forEach(([lab, val], i) => { const cx = x + Math.floor(i / per) * (w / cols), ry = y + (i % per) * rh, px = clamp(rh * 0.46, 17, 25); this.num(val, cx, ry + px * 0.9, px); this.text(lab, cx, ry + px * 0.9 + 15, 13); });
  }
  line(x, y, w, o) { const n = Math.min(3, o.rows.length); o.rows.slice(0, n).forEach(([lab, val], i) => { const cx = x + w * (i + 0.5) / n; this.num(val, cx, y + 16, 22, { align: 'center' }); this.text(lab, cx, y + 33, 13, DIM, 'center'); }); }
}
// racing colours: before sponsors, a car wore the colour of its country. The cockpit lights up in them
const LAND = { '#ff5346': 'Ferrari Lamborghini Pagani Maserati Fiat Abarth Alfa_Romeo Lancia Autobianchi De_Tomaso Dallara Ducati Aprilia Vespa', '#d3dde3': 'Porsche Mercedes-AMG Mercedes-Benz Mercedes BMW Audi Volkswagen Opel Smart RUF Sauber-Mercedes', '#3fc481': 'McLaren Aston_Martin Jaguar Mini Lotus Land_Rover Bentley Rolls-Royce Cooper Brabham GMA Caterham Ariel BAC TVR Morgan Triumph MG Austin-Healey Reliant Williams BRM Royal_Enfield', '#5b93ff': 'Bugatti Renault Peugeot Citroën Alpine Matra', '#f6ead2': 'Lexus Toyota Nissan Honda Mazda Subaru Mitsubishi Suzuki Daihatsu Yamaha Kawasaki', '#74c6f5': 'Ford Chevrolet Dodge Jeep Shelby NASCAR Cadillac Pontiac Buick GMC Hummer Chrysler RAM Plymouth Hennessey DeLorean Harley-Davidson Tesla Lucid', '#ffd24a': 'Volvo Volvo_Trucks Koenigsegg Saab Scania', '#ffa23a': 'KTM Red_Bull SEAT Cupra' }, OF = {};
for (const k in LAND) LAND[k].split(' ').forEach(b => (OF[b.replace(/_/g, ' ')] = k));
export const accentOf = brand => OF[brand] || '#ffc76b';
