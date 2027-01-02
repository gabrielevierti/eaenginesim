// The instruments. The place they stand in never changes; what stands there follows the vehicle: chrome dials before 1975, orange light in the eighties, a big rev counter in the middle
// for sports cars, screens for modern ones, a bar with a huge gear for motorcycles and racing cars, kilowatts for electric ones. The scales are the vehicle's own: its red line, its top speed.
// They are families of our own, by age and kind, not copies of any maker's cluster. What stands still is painted once on a sheet and kept; only needles and figures are drawn again, and only when they move.
const TAU = Math.PI * 2, RAD = Math.PI / 180, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), FONT = 'Barlow, sans-serif';
const INK = '#f3f5f6', DIM = '#a9b3ba', TRACK = '#323a40', RED = '#ff4b3e', FLASH = '#56b6ff', DARK = '#14171a';
const revs = red => { const top = Math.ceil(red * 1.07 / 1000), step = top > 15 ? 4 : top > 10 ? 2 : 1; return { step: step * 1000, max: Math.ceil(top / step) * step * 1000, red, div: 1000, sub: 2 }; };
const speeds = top => { const t = Math.max(80, top * 1.04), step = t > 320 ? 50 : t > 170 ? 40 : 20; return { step, max: Math.ceil(t / step) * step, div: 1, sub: 2 }; };

// faces: colour of the dial, of its figures, of the needle, of the rim
const SKIN = {
  chrome: { face: '#121517', ink: '#f0e7d0', needle: '#f0e7d0', rim: ['#f4f7f8', '#6f7b81'], red: '#e2493a', thin: 1 },
  glow: { face: '#0d1012', ink: '#ffab54', needle: '#ff5a36', rim: ['#3d464c', '#171b1e'], red: '#ff4b3e' },
  steel: { face: '#15191c', ink: '#eef2f4', needle: '#ff4b3e', rim: ['#b7c1c6', '#4a555b'], red: '#ff4b3e' },
  yellow: { face: '#f2c51d', ink: '#15181a', needle: '#d62a1c', rim: ['#4a5359', '#171b1e'], red: '#d62a1c' },
  white: { face: '#eef1f2', ink: '#15181a', needle: '#d62a1c', rim: ['#b7c1c6', '#4a555b'], red: '#d62a1c' },
  black: { face: '#0f1214', ink: '#f3f5f6', needle: '#ffc233', rim: ['#3d464c', '#171b1e'], red: '#ff4b3e' },
  truck: { face: '#12171a', ink: '#e8eef0', needle: '#ff8a2a', rim: ['#59656c', '#20272b'], red: '#ff4b3e', green: 1 },
};

export class Panel {
  constructor(canvas) { this.cv = canvas; this.was = ''; this.sheet = document.createElement('canvas'); this.sheetKey = ''; }
  // o: look (from lookOf), accent, top (km/h), rpm, red, gear ('N', 1, 2, 'D'), speed, going, power (share of the most, negative when it brakes), boost and boostMax (bar, 0 without), load (0..1), running, limit,
  // lamps: [[name, on, colour]], rows: [[label, value]]
  draw(o) {
    const cv = this.cv, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; const d = Math.min(devicePixelRatio || 1, 2.5), now = performance.now(), ev = o.look.kind.startsWith('ev');
    o.flash = o.running && !ev && (o.rpm > o.red * 0.972 || o.limit); o.lit = o.flash && now % 130 < 75; o.leds = !o.running || ev ? 0 : o.flash ? (o.lit ? 99 : 0) : clamp((o.rpm / o.red - 0.68) / 0.29, 0, 1);
    const still = [w, h, d, o.look.kind, o.look.skin, o.accent, o.red, o.top, o.boostMax, o.aids ? o.aids.length : -1, document.fonts?.status].join('|'), key = [still, Math.round(o.rpm / o.red * 900), Math.round(o.rpm / 10), o.gear, Math.round(o.speed * 2), o.going, Math.round(o.power * 300), Math.round(o.boost * 50), Math.round(o.load * 100), Math.ceil(o.leds * 12), o.lit, o.running, o.lamps.map(l => +l[1]), o.rows, o.bike ? [Math.round(o.bike.nose * 150), Math.round(o.bike.fork * 40), Math.round(o.bike.tail * 40), !!o.bike.low] : '', o.aids, o.sign && (o.look.kind === 'race' ? Math.floor(now / 160) : o.sign)].join('|');
    if (key === this.was) return; this.was = key; const W = Math.round(w * d), H = Math.round(h * d), look = this[o.look.kind] ? o.look.kind : 'screen', skin = SKIN[o.look.skin] || SKIN.steel;
    const ready = c => { c.setTransform(d, 0, 0, d, 0, 0); c.lineCap = 'butt'; c.lineJoin = 'round'; this.c = c; };
    if (this.sheetKey !== still) { this.sheetKey = still; this.sheet.width = W; this.sheet.height = H; this.st = true; ready(this.sheet.getContext('2d')); this[look](w, h, o, skin); this.st = false; }
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.drawImage(this.sheet, 0, 0); ready(c); this[look](w, h, o, skin);
  }

  // ---- hands: every look is run twice, once for the sheet (this.st) and then for what moves
  label(t, x, y, px, color = DIM, align = 'center', weight = 500) { if (this.st) this.text(t, x, y, px, color, align, weight); }
  text(t, x, y, px, color = DIM, align = 'left', weight = 500) { const c = this.c; c.font = `${weight} ${px}px ${FONT}`; c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillStyle = color; c.fillText(t, x, y); }
  // figures keep their places: every digit has a cell of the same width, so nothing trembles while the numbers run
  num(t, x, y, px, { align = 'center', color = INK, weight = 600 } = {}) {
    if (this.st) return 0; const c = this.c; t = String(t); c.font = `${weight} ${px}px ${FONT}`; const cell = c.measureText('0').width, wd = [...t].map(k => (/\d/.test(k) ? cell : c.measureText(k).width)), all = wd.reduce((a, b) => a + b, 0); let at = align === 'center' ? x - all / 2 : align === 'right' ? x - all : x;
    c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; [...t].forEach((k, i) => { c.fillText(k, at + wd[i] / 2, y); at += wd[i]; }); return all;
  }
  box(x, y, w, h, r, fill, line) { if (!this.st) return; const c = this.c; c.beginPath(); c.roundRect(x, y, w, h, r); if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.lineWidth = 1.5; c.strokeStyle = line; c.stroke(); } }
  // a round dial with a needle. s: { max, step, div, sub, red }
  gauge(x, y, r, v, s, k, { title = '', unit = '', a0 = 135, a1 = 405, big = 0.17, hub = 0.11 } = {}) {
    const c = this.c, A = q => (a0 + (a1 - a0) * clamp(q / s.max, 0, 1)) * RAD, R = r * 0.93;
    if (this.st) {
      const g = c.createLinearGradient(x, y - r, x, y + r); g.addColorStop(0, k.rim[0]); g.addColorStop(1, k.rim[1]); c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = g; c.fill(); c.beginPath(); c.arc(x, y, R, 0, TAU); c.fillStyle = k.face; c.fill();
      if (s.red) { c.beginPath(); c.arc(x, y, R * 0.95, A(s.red), A(s.max)); c.lineWidth = R * 0.07; c.strokeStyle = k.red; c.stroke(); } if (s.green) { c.beginPath(); c.arc(x, y, R * 0.95, A(s.green[0]), A(s.green[1])); c.lineWidth = R * 0.07; c.strokeStyle = '#38c98a'; c.stroke(); }
      const n = s.sub * 2, px = Math.max(11, r * big), m = Math.round(s.max / s.step);
      for (let i = 0; i <= m * n; i++) { const q = i * s.step / n, f = A(q), main = i % n === 0, half = i % (n / 2) === 0, r1 = R * (main ? 0.82 : half ? 0.87 : 0.91); if (!half && r < 62) continue; c.beginPath(); c.moveTo(x + Math.cos(f) * R * 0.97, y + Math.sin(f) * R * 0.97); c.lineTo(x + Math.cos(f) * r1, y + Math.sin(f) * r1); c.lineWidth = (main ? 0.026 : 0.014) * r + 0.5; c.strokeStyle = s.red && q >= s.red ? k.red : k.ink; c.stroke();
        if (main && !(r < 62 && m > 5 && (i / n) % 2)) this.text(String(Math.round(q / s.div * 10) / 10), x + Math.cos(f) * R * 0.66, y + Math.sin(f) * R * 0.66 + px * 0.35, px, s.red && q >= s.red ? k.red : k.ink, 'center', 600); }
      if (title) this.text(title, x, y + r * 0.46, Math.max(11, r * 0.12), k.ink, 'center', 500); if (unit) this.text(unit, x, y + r * 0.72, Math.max(11, r * 0.11), k.ink, 'center', 500);
    } else {
      const f = A(v), t = k.thin ? 0.018 : 0.03; c.beginPath(); c.moveTo(x + Math.cos(f) * R * 0.86, y + Math.sin(f) * R * 0.86); c.lineTo(x + Math.cos(f + Math.PI / 2) * r * t * 1.6 - Math.cos(f) * r * 0.16, y + Math.sin(f + Math.PI / 2) * r * t * 1.6 - Math.sin(f) * r * 0.16); c.lineTo(x - Math.cos(f + Math.PI / 2) * r * t * 1.6 - Math.cos(f) * r * 0.16, y - Math.sin(f + Math.PI / 2) * r * t * 1.6 - Math.sin(f) * r * 0.16); c.closePath(); c.fillStyle = k.needle; c.strokeStyle = k.needle; c.lineWidth = r * 0.012; c.fill(); c.stroke();
      c.beginPath(); c.arc(x, y, r * hub, 0, TAU); c.fillStyle = k.thin ? '#c9d2d6' : '#262d32'; c.fill(); c.beginPath(); c.arc(x, y, r * hub * 0.55, 0, TAU); c.fillStyle = k.thin ? '#7d888e' : '#0d1012'; c.fill();
    }
  }
  // the small dial beside the big ones: boost when there is some, else how hard the engine works
  side(x, y, r, o, k) { if (o.boostMax > 0) { const m = Math.max(1, Math.ceil(o.boostMax * 1.15 * 2) / 2); this.gauge(x, y, r, Math.max(0, o.boost), { max: m, step: m > 2 ? 1 : 0.5, div: 1, sub: 1 }, k, { title: 'bar', big: 0.24 }); } else this.gauge(x, y, r, o.load * 100, { max: 100, step: 25, div: 1, sub: 1 }, k, { title: 'load', big: 0.24 }); }
  lamps(x, y, w, o, color = DIM) {
    const c = this.c; c.font = `600 13px ${FONT}`; const L = o.lamps, tw = L.map(q => c.measureText(q[0]).width + 15), sum = tw.reduce((a, b) => a + b, 0), gap = Math.min(16, (w - sum) / (L.length - 1)); let at = x + (w - sum - gap * (L.length - 1)) / 2; if (this.st) return;
    L.forEach(([name, lit, col], i) => { c.beginPath(); c.arc(at + 5, y - 4.5, 4.5, 0, TAU); c.fillStyle = lit ? col : TRACK; c.fill(); this.text(name, at + 13, y, 13, lit ? INK : color, 'left', 600); at += tw[i] + gap; });
  }
  lamp(x, y, o, i) { if (this.st || !o.lamps[i]) return; const [name, lit, col] = o.lamps[i], c = this.c; c.beginPath(); c.roundRect(x - 17, y - 9, 34, 18, 5); c.fillStyle = lit ? col : '#242b30'; c.fill(); this.text(name, x, y + 4.5, 12, lit ? DARK : '#7e8a91', 'center', 700); }
  leds(x, y, w, hh, o, n = 12) { if (this.st) return; const c = this.c, g = 4, lw = (w - (n - 1) * g) / n, on = o.leds > 1 ? n : Math.ceil(o.leds * n); for (let i = 0; i < n; i++) { c.fillStyle = o.leds > 1 ? FLASH : i < on ? (i < n * 0.4 ? '#38c98a' : i < n * 0.75 ? '#ffc233' : RED) : TRACK; c.beginPath(); c.roundRect(x + i * (lw + g), y, lw, hh, hh / 2); c.fill(); } }
  list(x, y, w, h, o, cols = 1, align = 'left') {
    if (this.st) return; const rows = o.rows.slice(0, Math.max(1, Math.floor(h / 36)) * cols), per = Math.ceil(rows.length / cols), rh = Math.min(52, h / per);
    rows.forEach(([lab, val], i) => { const cx = x + Math.floor(i / per) * (w / cols) + (align === 'center' ? w / cols / 2 : align === 'right' ? w / cols : 0), ry = y + (i % per) * rh, px = clamp(Math.min(rh * 0.46, w / cols * 0.24), 15, 24); this.num(val, cx, ry + px * 0.9, px, { align }); this.text(lab, cx, ry + px * 0.9 + 14, 12.5, DIM, align); });
  }
  // the switches of a motorcycle: name and value, lit while that system is at work
  chips(x, y, o, { cols = 4, w = 46, ink = INK, back = '#242b30' } = {}) { if (this.st || !o.aids) return 0; const c = this.c; o.aids.forEach(([name, v, lit], i) => { const X = x + (i % cols) * (w + 5), Y = y + Math.floor(i / cols) * 27; c.beginPath(); c.roundRect(X, Y, w, 22, 6); c.fillStyle = lit ? '#ffc233' : back; c.fill(); const col = lit ? DARK : v ? ink : '#7e8a91'; this.text(name, X + 6, Y + 15.5, 11.5, col, 'left', 600); this.text(v ? String(v) : 'off', X + w - 6, Y + 16, v ? 15 : 11.5, col, 'right', 700); }); return Math.min(cols, o.aids.length) * (w + 5); }
  // The motorcycle from the side, as its own sensors feel it: how high the front wheel is, how far fork and back are pressed down. An outline of no model in particular
  figure(x, y, w, o, ink = INK, soft = '#8b98a0') {
    if (this.st || !o.bike) return; const c = this.c, { nose, fork, tail, low } = o.bike, k = w / 148, F = (fork - 0.3) * 13, R = (tail - 0.3) * 13; c.save(); c.beginPath(); c.moveTo(x, y + 1); c.lineTo(x + w, y + 1); c.lineWidth = 1.5; c.strokeStyle = soft + '88'; c.stroke(); c.translate(x + 24 * k, y); c.rotate(-nose); c.scale(k, k); c.lineJoin = c.lineCap = 'round';
    const wheel = (a, r, col) => { c.beginPath(); c.arc(a, -r, r - 3, 0, TAU); c.lineWidth = 6; c.strokeStyle = col; c.stroke(); c.beginPath(); c.arc(a, -r, 3.5, 0, TAU); c.fillStyle = col; c.fill(); }, line = (lw, col, ...p) => { c.beginPath(); p.forEach(([a, b], i) => c[i ? 'lineTo' : 'moveTo'](a, b)); c.lineWidth = lw; c.strokeStyle = col; c.stroke(); };
    line(6, soft, [0, -23], [38, -30 + R]); line(5, soft, [100, -22], [84, -66 + F]); wheel(0, 23, nose > 0.03 ? ink : soft); wheel(100, 22, nose > 0.03 ? '#ffc233' : soft);
    c.beginPath(); c.moveTo(-14, -73 + R); c.lineTo(22, -60 + R); c.quadraticCurveTo(40, -58 + R, 46, -72 + F * 0.5 + R * 0.5); c.quadraticCurveTo(60, -82 + F, 74, -74 + F); c.lineTo(88, -88 + F); c.quadraticCurveTo(103, -74 + F, 106, -60 + F); c.lineTo(84, -50 + F); c.quadraticCurveTo(80, -26 + F, 66, -16 + F * 0.6 + R * 0.4); c.lineTo(34, -15 + R); c.quadraticCurveTo(30, -40 + R, 14, -50 + R); c.closePath(); c.fillStyle = low ? '#ffd84a' : ink; c.fill(); c.restore();
    if (nose > 0.035) this.text(`${Math.round(nose * 57.3)}°`, x + w, y - w * 0.52, 14, '#ffc233', 'right', 700); else if (low) this.text('low', x + w, y - w * 0.56, 12.5, '#ffd84a', 'right', 700);
  }
  speedOf(o) { return Math.round(o.speed); }

  // ---- looks
  // two round dials side by side, and a third small one when there is room
  twin(w, h, o, k) {
    const wide = w > 620, r = Math.min(h / 2 - 8, (w - (wide ? 190 : 74)) / 4), gap = wide ? 34 : 52, sm = wide ? r * 0.56 : 0, all = 4 * r + gap + (sm ? sm * 2 + 26 : 0), x1 = w / 2 - all / 2 + r, y = h / 2, x2 = x1 + 2 * r + gap, mx = (x1 + x2) / 2, s = revs(o.red); if (k.green) s.green = [o.red * 0.42, o.red * 0.7];
    this.gauge(x1, y, r, o.rpm, s, k, { title: '', unit: 'rpm × 1000' }); this.gauge(x2, y, r, o.speed, speeds(o.top), k, { unit: 'km/h', big: 0.145 }); if (sm) this.side(x2 + r + 26 + sm, y, sm, o, k);
    this.num(o.gear, mx, y - r * 0.42, 36, { color: o.lit ? FLASH : k.face === '#eef1f2' || k.face === '#f2c51d' ? INK : k.ink, weight: 700 }); this.lamp(mx, y + r * 0.1, o, 0); this.lamp(mx, y + r * 0.1 + 24, o, 1); this.lamp(mx, y + r * 0.1 + 48, o, 2);
  }
  // the rev counter in the middle and larger than the rest: one drives by it
  central(w, h, o, k) {
    const r = Math.min(h / 2 - 6, w * 0.235), sm = Math.min(r * 0.74, (w / 2 - r) * 0.5 - 2), x = w / 2, y = h / 2, dx = Math.min(r + sm * 0.9, w / 2 - sm - 8), b = k.face === SKIN.yellow.face || k.face === SKIN.white.face ? SKIN.black : k;
    this.gauge(x - dx, y + r - sm - 2, sm, o.speed, speeds(o.top), b, { unit: sm > 60 ? 'km/h' : '', big: sm < 62 ? 0.22 : 0.16 }); this.side(x + dx, y + r - sm - 2, sm, o, b); this.gauge(x, y, r, o.rpm, revs(o.red), k, { big: 0.18 });
    this.box(x - r * 0.33, y + r * 0.34, r * 0.66, r * 0.42, 6, '#0b0d0f', '#00000055'); this.num(o.going ? this.speedOf(o) : o.gear, x, y + r * 0.67, r * 0.36, { color: o.lit ? FLASH : '#ffd9a0' });
    if (w > 340) { this.num(o.gear, x - dx, y - r + 30, 32, { weight: 700, color: o.lit ? FLASH : INK }); this.label('gear', x - dx, y - r + 45, 12.5); this.lamp(x + dx - 20, y - r + 16, o, 0); this.lamp(x + dx + 20, y - r + 16, o, 1); this.lamp(x + dx - 20, y - r + 39, o, 2); this.lamp(x + dx + 20, y - r + 39, o, 3); }
  }
  // a real needle between two small screens
  hybrid(w, h, o, k) {
    const r = Math.min(h / 2 - 6, w * 0.24), x = w / 2, y = h / 2, pw = Math.min(210, w / 2 - r - 18), ph = Math.min(h - 24, r * 1.7); for (const s of [-1, 1]) this.box(x + (s < 0 ? -r - 8 - pw : r + 8), y - ph / 2, pw, ph, 14, '#20272c', '#3a444b');
    this.list(x - r - pw + 2, y - ph / 2 + 10, pw - 18, ph - 16, { rows: o.rows.slice(0, 3) }, 1, 'center'); const rx = x + r + 8 + pw / 2; this.num(this.speedOf(o), rx, y - ph * 0.12, Math.min(46, pw * 0.5)); this.label('km/h', rx, y - ph * 0.12 + 17, 13); for (let i = 0; i < 4; i++) this.lamp(rx + (i % 2 ? 20 : -20), y + ph * 0.24 + (i > 1 ? 23 : 0), o, i);
    this.gauge(x, y, r, o.rpm, revs(o.red), k, { big: 0.18, hub: 0.3 }); this.num(o.gear, x, y + r * 0.13, r * 0.36, { weight: 700, color: o.lit ? FLASH : INK });
  }
  // a screen: a ring that fills up, the gear in the middle
  ring(x, y, r, o) {
    const c = this.c, A0 = 135 * RAD, A1 = 405 * RAD, W = r * 0.13, R = r - W / 2 - 1, { step, max } = revs(o.red), A = v => A0 + (A1 - A0) * clamp(v / max, 0, 1), arc = (a, b, col) => { if (b - a < 1e-3) return; c.beginPath(); c.arc(x, y, R, a, b); c.lineWidth = W; c.strokeStyle = col; c.stroke(); };
    if (this.st) { arc(A0, A(o.red), TRACK); arc(A(o.red), A1, '#6b2420'); for (let v = 0; v <= max; v += step) { const q = A(v); this.text(String(v / 1000), x + Math.cos(q) * r * 0.72, y + Math.sin(q) * r * 0.72 + r * 0.05, Math.max(12, r * 0.15), v >= o.red ? RED : INK, 'center', 600); } return; }
    arc(A0, A(Math.min(o.rpm, o.red)), o.lit ? FLASH : o.accent); arc(A(o.red), A(o.rpm), o.lit ? FLASH : RED);
    this.num(o.gear, x, y + r * 0.16, r * 0.72, { color: o.lit ? FLASH : INK, weight: 700 }); this.num(o.going ? this.speedOf(o) : Math.round(o.rpm / 10) * 10, x, y + r * 0.58, r * 0.27); this.text(o.going ? 'km/h' : 'rpm', x, y + r * 0.76, Math.max(13, r * 0.13), DIM, 'center');
  }
  screen(w, h, o) {
    const r = Math.min(h / 2 - 10, w * 0.25), x = w / 2, y = h / 2 + 2, cw = Math.min(200, w / 2 - r - 22); this.box(6, 3, w - 12, h - 6, 20, '#15191d', '#39434a'); this.ring(x, y, r, o);
    this.list(x - r - 12 - cw, y - r + 12, cw, r * 2 - 50, { rows: o.rows.slice(0, 3) }, 1, 'center'); this.list(x + r + 12, y - r + 12, cw, r * 2 - 50, { rows: o.rows.slice(3, 6) }, 1, 'center');
    for (let i = 0; i < 4; i++) this.lamp(i < 2 ? x - r - 12 - cw / 2 + (i ? 20 : -20) : x + r + 12 + cw / 2 + (i > 2 ? 20 : -20), h - 21, o, i);
  }
  // a bar that climbs at the left and runs to the right, under it the gear, the biggest thing of all
  sweep(x, y, w, h, o, frame) {
    const c = this.c, W = clamp(h * 0.12, 16, 32), rise = Math.min(h * 0.42, w * 0.16), bend = Math.min(rise * 0.9, w * 0.14), P = [], N = 90, x0 = x + W / 2, y0 = y + W / 2, curve = Math.hypot(bend, rise) * 1.13, L = w - W / 2 - bend + curve;
    for (let i = 0; i <= N; i++) { const s = i / N * L; if (s < curve) { const t = s / curve, u = 1 - t; P.push([u * u * x0 + 2 * u * t * x0 + t * t * (x0 + bend), u * u * (y0 + rise) + 2 * u * t * y0 + t * t * y0]); } else P.push([x0 + bend + s - curve, y0]); }
    const { step, max } = revs(o.red), at = f => { const q = clamp(f, 0, 1) * N, i = Math.min(N - 1, Math.floor(q)), k = q - i; return [P[i][0] + (P[i + 1][0] - P[i][0]) * k, P[i][1] + (P[i + 1][1] - P[i][1]) * k]; }, run = (a, b, col) => { if (b <= a) return; c.beginPath(); c.moveTo(...at(a)); for (let i = Math.ceil(a * N); i <= b * N; i++) c.lineTo(...P[i]); c.lineTo(...at(b)); c.lineWidth = W; c.strokeStyle = col; c.stroke(); };
    const f = clamp(o.rpm / max, 0, 1), fr = o.red / max; if (this.st) { run(0, fr, TRACK); run(fr, 1, '#6b2420'); } else { run(0, Math.min(f, fr), o.lit ? FLASH : o.accent); run(fr, f, o.lit ? FLASH : RED); }
    for (let v = step; v < max; v += step) { const [a, b] = at(v / max), [a1, b1] = at(v / max - 0.004), l = Math.hypot(a - a1, b - b1) || 1, nx = -(b - b1) / l, ny = (a - a1) / l; c.beginPath(); c.moveTo(a + nx * W / 2, b + ny * W / 2); c.lineTo(a - nx * W / 2, b - ny * W / 2); c.lineWidth = 2; c.strokeStyle = frame; c.stroke(); this.label(String(v / 1000), a + nx * (W / 2 + 11), b + ny * (W / 2 + 11) + 5, clamp(w * 0.03, 13, 17), v >= o.red ? RED : INK, 'center', 600); }
    return { top: y + W + 24, bend };
  }
  tft(w, h, o) {
    const B = '#14181c'; this.box(6, 3, w - 12, h - 6, 18, B, '#39434a'); const x = 20, W = w - 40, { top, bend } = this.sweep(x, 14, W, h - 24, o, B), H = h - 14 - top, G = Math.min(H * 0.95, W * 0.27), gx = x + bend * 0.5 + G * 0.3, base = top + H * 0.42 + G * 0.34; this.num(o.gear, gx, base, G, { color: o.lit ? FLASH : o.accent, weight: 700 });
    const mx = gx + G * 0.42, q = Math.min(H * 0.48, W * 0.155), sw = this.num(this.speedOf(o), mx, top + q * 0.9, q, { align: 'left' }); if (!this.st) { this.text('km/h', mx + sw + 6, top + q * 0.9, 14); const rw = this.num(Math.round(o.rpm / 10) * 10, mx, top + q * 1.5, q * 0.5, { align: 'left', color: DIM }); this.text('rpm', mx + rw + 6, top + q * 1.5, 13); }
    const sx = Math.max(mx + q * 2.75, x + W * 0.66), cw = x + W - sx, B2 = o.aids, tall = H > 210, fw = tall ? Math.min(W * 0.48, H * 0.62, 300) : Math.min(cw, H * 0.72, 190), two = B2 && H < 190; if (cw > 70) this.list(sx, top - 2, cw, B2 ? H - fw * 0.62 - 14 : H - 26, { rows: o.rows.slice(0, cw > 260 ? 6 : two ? 2 : 3) }, cw > 260 ? 2 : 1);
    if (!B2) { for (let i = 0; i < 4; i++) this.lamp(mx + 17 + i * 40, h - 21, o, i); return; }
    this.figure(x + W - fw, h - 17, fw, o); const end = tall ? this.chips(x, h - 64, o, { cols: 2, w: Math.min(78, (W - fw - 16) / 2 - 5) }) : this.chips(x, h - 36, o, { w: Math.min(58, (W - fw - 26) / 4 - 5) }); if (o.sign) this.text(o.sign, Math.min(mx, x + W - fw - 90), top + q * 2.15, 16, '#ffc233', 'left', 700); else if (!end) this.lamp(x + 17, h - 25, o, 3);
  }
  // the grey crystal of the first digital displays beside a round rev counter
  lcd(w, h, o, k) {
    const r = Math.min(h / 2 - 8, w * 0.27), pw = Math.min(300, w - 2 * r - 52), x0 = (w - 2 * r - 20 - pw) / 2, x = x0 + r, y = h / 2, px = x + r + 20, ph = Math.min(h - 30, r * 1.5), py = y - ph / 2, C = '#1b2420'; this.gauge(x, y, r, o.rpm, revs(o.red), k, { unit: 'rpm × 1000' }); this.box(px - 6, py - 6, pw + 12, ph + 12, 14, '#0e1113', '#4a555b'); this.box(px, py, pw, ph, 8, '#b9c7b4');
    const q = Math.min(ph * 0.46, pw * 0.34); this.num(this.speedOf(o), px + pw * 0.62, py + q * 0.98, q, { align: 'right', color: C }); this.label('km/h', px + pw * 0.62 - 2, py + q * 0.98 + 16, 13, C, 'right', 600); this.num(o.gear, px + pw * 0.83, py + q * 0.98, q * 0.95, { color: C, weight: 700 }); this.label('gear', px + pw * 0.83, py + q * 0.98 + 16, 13, C, 'center', 600);
    if (!this.st) { const two = (o.going ? o.rows.slice(1, 3) : o.rows.slice(0, 2)), fy = py + ph - 10; two.forEach(([lab, v], i) => { this.num(v, px + pw * (0.27 + i * 0.46), fy - 13, Math.min(19, pw * 0.11), { color: C }); this.text(lab, px + pw * (0.27 + i * 0.46), fy, 12, C, 'center', 600); }); } if (o.bike && ph - q * 1.3 - 30 > 46) this.figure(px + pw * 0.5 - 44, py + ph - 44, 88, o, C, '#5c6a5c'); for (let i = 0; i < 4; i++) if (h - py - ph > 34 || i < 0) this.lamp(px + pw / 2 - 60 + i * 40, py + ph + 24, o, i);
  }
  // one dial for a scooter: how fast, and nothing else to look at
  single(w, h, o, k) {
    const r = Math.min(h / 2 - 8, w * 0.3), x = w * (w > 620 ? 0.36 : 0.36), y = h / 2; this.gauge(x, y, r, o.speed, speeds(o.top), k, { unit: 'km/h', big: 0.17 }); const sx = x + r + 22, sw = Math.min(260, w - sx - 16); this.list(sx, y - r * 0.8, sw, r * 1.25, { rows: [['rpm', String(Math.round(o.rpm / 10) * 10)], ...o.rows.slice(0, 2)] }); for (let i = 0; i < 2; i++) this.lamp(sx + 17 + i * 40, y + r * 0.78, o, i);
  }
  // the display of a racing wheel: lights, gear, boxes of figures
  race(w, h, o) {
    const W = Math.min(w - 20, 760), x = (w - W) / 2, lh = clamp(h * 0.07, 10, 18), y = lh + 20, H = h - y - 8, gw = Math.min(W * 0.28, H * 0.85), bw = (W - gw - 16) / 2; this.box(x - 6, 4, W + 12, h - 8, 16, '#101316', '#39434a'); if (o.sign && !this.st) { const c = this.c, on = Math.floor(performance.now() / 160) % 2, g = 4, lw = (W - 12 - 14 * g) / 15; for (let i = 0; i < 15; i++) { c.fillStyle = i % 2 === on ? '#6fb2ff' : TRACK; c.beginPath(); c.roundRect(x + 6 + i * (lw + g), 12, lw, lh, lh / 2); c.fill(); } } else this.leds(x + 6, 12, W - 12, lh, o, 15);
    this.box(x + bw + 8, y, gw, H - 4, 10, '#1c2226'); const M = !!o.aids; this.num(o.gear, w / 2, y + H * (M ? 0.46 : 0.66), Math.min(H * (M ? 0.54 : 0.78), gw * 1.05), { color: o.lit ? FLASH : INK, weight: 700 }); if (M) { this.figure(w / 2 - gw * 0.43, y + H - 14, gw * 0.86, o); if (o.sign && H > 170) this.text(o.sign, w / 2, y + H * 0.57, 13, '#6fb2ff', 'center', 700); }
    const cell = (i, side, lab, val, col) => { const bh = (H - 4 - 12) / 3, bx = side ? x + bw + gw + 16 : x, by = y + i * (bh + 6), px = Math.min(bh * 0.55, bw * 0.24, 30); this.box(bx, by, bw, bh, 8, '#1c2226'); this.num(val, bx + bw / 2, by + bh / 2 + px * 0.2, px, { color: col || INK }); if (!this.st) this.text(lab, bx + bw / 2, by + bh - 6, Math.min(12.5, bh * 0.28), DIM, 'center'); };
    cell(0, 0, 'rpm', Math.round(o.rpm / 10) * 10, o.accent); cell(0, 1, 'km/h', this.speedOf(o), o.accent); const R = o.rows; for (let i = 0; i < (M ? 2 : 4); i++) cell(1 + (i >> 1), i % 2, R[i] ? R[i][0] : '', R[i] ? R[i][1] : '');
    if (M) { const bh = (H - 16) / 3, by = y + 2 * (bh + 6); o.aids.forEach(([name, v, lit], i) => { const k = (bw - 6) / 2, bx = x + (i > 1 ? bw + gw + 16 : 0) + (i % 2) * (k + 6), px = Math.min(bh * 0.55, 28); this.box(bx, by, k, bh, 8, '#1c2226'); if (this.st) return; if (lit) { this.c.beginPath(); this.c.roundRect(bx, by, k, bh, 8); this.c.fillStyle = '#ffc233'; this.c.fill(); } this.num(v || 'off', bx + k / 2, by + bh / 2 + px * 0.2, v ? px : px * 0.62, { color: lit ? DARK : v ? INK : '#7e8a91' }); this.text(name, bx + k / 2, by + bh - 6, Math.min(12.5, bh * 0.28), lit ? DARK : DIM, 'center', 600); }); }
    if (h > 300 && !M) this.lamps(x, h - 14, W, o);
  }
  // figures of green light, as the future looked in 1985
  segments(w, h, o) {
    const G = '#4dffb4', D = '#123a2e', c = this.c, W = Math.min(w - 24, 720), x = (w - W) / 2, n = 40, { step, max } = revs(o.red), bw = W / n, bh = (h - 30) * 0.34; this.box(x - 8, 4, W + 16, h - 8, 10, '#070c0b', '#26302d');
    for (let i = 0; i < n; i++) { const v = (i + 0.5) / n * max, on = v < o.rpm, hh = bh * (0.35 + 0.65 * Math.min(1, i / n * 1.35)), red = v > o.red; if (this.st ? true : on) { c.fillStyle = this.st ? (red ? '#3d1512' : D) : red ? RED : v > o.red * 0.85 ? '#ffc233' : G; c.fillRect(x + i * bw + 1, 16 + bh - hh, bw - 2, hh); } }
    for (let v = 0; v < max; v += step * (max / step > 9 ? 2 : 1)) this.label(String(v / 1000), x + v / max * W + 5, 16 + bh + 17, 13, G, 'center', 600); const y = 16 + bh + 24, H = h - y - 14, q = Math.min(H * 0.72, W * 0.22);
    this.num(this.speedOf(o), x + W * 0.36, y + q * 0.98, q, { align: 'right', color: G, weight: 700 }); this.label('km/h', x + W * 0.36 + 6, y + q * 0.98, 14, G, 'left'); this.num(o.gear, x + W * 0.6, y + q * 0.98, q, { color: '#ffc233', weight: 700 });
    if (!this.st) o.rows.slice(0, 2).forEach(([lab, v], i) => { this.num(v, x + W - 6, y + 18 + i * (H * 0.42), Math.min(20, H * 0.22), { align: 'right', color: G }); this.text(lab, x + W - 6, y + 32 + i * (H * 0.42), 12.5, '#35b985', 'right'); }); for (let i = 0; i < 4; i++) this.lamp(x + 22 + i * 40, h - 20, o, i);
  }
  // electric: to the left of zero the car gives back, to the right it takes
  evDial(w, h, o) {
    const c = this.c, r = Math.min(h / 2 - 10, w * 0.25), x = w / 2, y = h / 2 + 2, cw = Math.min(200, w / 2 - r - 22), A0 = 135 * RAD, A1 = 405 * RAD, Z = A0 + (A1 - A0) * 0.25, W = r * 0.13, arc = (a, b, col) => { if (b - a < 1e-3) return; c.beginPath(); c.arc(x, y, r - W / 2 - 1, a, b); c.lineWidth = W; c.strokeStyle = col; c.stroke(); }; this.box(6, 3, w - 12, h - 6, 20, '#15191d', '#39434a');
    if (this.st) { arc(A0, Z - 0.02, '#26453a'); arc(Z + 0.02, A1, TRACK); for (const v of [0, 50, 100]) { const q = Z + (A1 - Z) * v / 100; this.text(String(v), x + Math.cos(q) * r * 0.72, y + Math.sin(q) * r * 0.72 + 4, Math.max(12, r * 0.12), DIM, 'center'); } this.text('km/h', x, y + r * 0.34, Math.max(13, r * 0.14), DIM, 'center'); }
    else { const a = o.power >= 0 ? Z + (A1 - Z) * Math.min(1, o.power) : Z + (Z - A0) * Math.max(-1, o.power / 0.3); arc(Math.min(Z, a), Math.max(Z, a), a < Z ? '#38c98a' : o.accent); this.num(this.speedOf(o), x, y + r * 0.14, r * 0.56, { weight: 700 }); this.num(o.gear, x, y + r * 0.72, r * 0.26, { color: o.accent }); }
    this.list(x - r - 12 - cw, y - r + 12, cw, r * 2 - 50, { rows: o.rows.slice(0, 3) }, 1, 'center'); this.list(x + r + 12, y - r + 12, cw, r * 2 - 50, { rows: o.rows.slice(3, 6) }, 1, 'center'); for (let i = 0; i < 2; i++) this.lamp(x - r - 12 - cw / 2 + (i ? 20 : -20), h - 21, o, i);
  }
  // or a bare screen: the speed, and one line of power
  evLine(w, h, o) {
    const c = this.c, W = Math.min(w - 48, 640), x = (w - W) / 2, y = h * 0.64, z = x + W * 0.25; this.box(6, 3, w - 12, h - 6, 20, '#15191d', '#39434a'); const q = Math.min(h * 0.44, 130); this.num(this.speedOf(o), w / 2, h * 0.47, q); this.label('km/h', w / 2, h * 0.47 + 18, 14); this.num(o.gear, x + 12, h * 0.25, 34, { color: o.accent, weight: 700 });
    this.box(x, y, W, 10, 5, TRACK); if (this.st) { c.fillStyle = INK; c.fillRect(z - 1, y - 5, 2, 20); this.text('regen', x, y + 28, 13, '#38c98a'); this.text('power', x + W, y + 28, 13, DIM, 'right'); } else { const e = o.power >= 0 ? (x + W - z) * Math.min(1, o.power) : (z - x) * Math.max(-1, o.power / 0.3); c.fillStyle = e < 0 ? '#38c98a' : o.accent; c.beginPath(); c.roundRect(Math.min(z, z + e), y, Math.abs(e), 10, 5); c.fill(); }
    if (!this.st) o.rows.slice(0, 3).forEach(([lab, v], i) => { const cx = x + W * (i + 0.5) / 3; this.num(v, cx, h - 30, 19); this.text(lab, cx, h - 15, 12.5, DIM, 'center'); }); this.lamp(x + W - 17, h * 0.25 - 12, o, 0); this.lamp(x + W - 57, h * 0.25 - 12, o, 1);
  }
}

// racing colours: before sponsors, a car wore the colour of its country. The screens light up in them
const LAND = { '#ff5346': 'Ferrari Lamborghini Pagani Maserati Fiat Abarth Alfa_Romeo Lancia Autobianchi De_Tomaso Dallara Ducati Aprilia Vespa', '#d3dde3': 'Porsche Mercedes-AMG Mercedes-Benz Mercedes BMW Audi Volkswagen Opel Smart RUF Sauber-Mercedes', '#3fc481': 'McLaren Aston_Martin Jaguar Mini Lotus Land_Rover Bentley Rolls-Royce Cooper Brabham GMA Caterham Ariel BAC TVR Morgan Triumph MG Austin-Healey Reliant Williams BRM Royal_Enfield', '#5b93ff': 'Bugatti Renault Peugeot Citroën Alpine Matra', '#f6ead2': 'Lexus Toyota Nissan Honda Mazda Subaru Mitsubishi Suzuki Daihatsu Yamaha Kawasaki', '#74c6f5': 'Ford Chevrolet Dodge Jeep Shelby NASCAR Cadillac Pontiac Buick GMC Hummer Chrysler RAM Plymouth Hennessey DeLorean Harley-Davidson Tesla Lucid', '#ffd24a': 'Volvo Volvo_Trucks Koenigsegg Saab Scania', '#ffa23a': 'KTM Red_Bull SEAT Cupra' }, OF = {};
for (const k in LAND) LAND[k].split(' ').forEach(b => (OF[b.replace(/_/g, ' ')] = k));
export const accentOf = brand => OF[brand] || '#ffc76b';

// which instruments a vehicle gets, by kind and age. c: an entry of CARS, or null for an engine built from nothing
const has = (list, x) => ` ${list} `.includes(` ${String(x).replace(/ /g, '_')} `);
export function lookOf(c, simple) {
  const L = (kind, skin = 'steel') => ({ kind, skin }); if (simple.ev) return L(c && has('Tesla Polestar Lucid Smart Mini Fiat Volvo Rivian', c.brand) ? 'evLine' : 'evDial'); if (!c) return simple.bike ? L('tft') : L('screen');
  const y = c.year, id = c.id, sport = c.cls === 's' || c.cls === 'p';
  if (/vespa|scooter|tmax|sh-?\d/.test(id)) return L('single', y < 1995 ? 'chrome' : 'white'); if (c.cls === 'm') return L('race'); if (simple.bike) return y < 1995 ? L('twin', 'chrome') : y < 2015 ? L('lcd', has('Honda Yamaha Ducati', c.brand) ? 'white' : 'black') : L('tft');
  if (c.cls === 'r') return y >= 1994 ? L('race') : L('central', y < 1975 ? 'chrome' : 'black');
  if (/honda-s2000|corvette-(c4|zr1-c4)|lagonda|subaru-xt/.test(id)) return L('segments'); if (has('Scania Volvo_Trucks', c.brand) || /truck|actros|magnum/.test(id)) return L('twin', 'truck');
  if (y < 1975) return L(has('Ferrari Porsche Lamborghini Shelby', c.brand) ? 'central' : 'twin', 'chrome'); if (y < 1995) return L(has('Ferrari Porsche Lamborghini Lotus TVR McLaren Bugatti', c.brand) ? 'central' : 'twin', 'glow');
  const skin = has('Ferrari Lotus', c.brand) ? 'yellow' : has('Abarth Honda Mini Renault Lexus', c.brand) ? 'white' : has('Porsche BMW Nissan Subaru Mitsubishi', c.brand) ? 'black' : 'steel';
  if (y < 2015) return L(sport ? 'central' : 'twin', skin); if (has('Ferrari Porsche Toyota Mazda Aston_Martin Alfa_Romeo GMA Lexus Nissan', c.brand) && sport) return L('hybrid', skin); if (has('McLaren Lamborghini Ford Chevrolet Koenigsegg Pagani Cupra Hyundai', c.brand) && sport) return L('tft'); return y < 2019 && !sport ? L('twin', skin) : L('screen');
}
