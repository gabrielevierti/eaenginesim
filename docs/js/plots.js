// Canvas drawing: the rev counter, line charts with a crosshair, the pressure map.
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const probe = document.createElement('i'); probe.style.display = 'none';
export function color(v) { if (!v.startsWith('--')) return v; if (!probe.parentNode) document.body.append(probe); probe.style.color = `var(${v})`; return getComputedStyle(probe).color; }
export function fit(cv, h) { const d = Math.min(devicePixelRatio || 1, 2.5), w = cv.clientWidth, H = h || cv.clientHeight; if (h) cv.style.height = h + 'px'; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(w * d); cv.height = Math.round(H * d); } const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, H); return [c, w, H]; }

// rev counter in the manner of the instruments made in Milan in the fifties
// Each face keeps its own drawing of the fixed parts. hollow: the middle stays free for gear and speed.
export function rpmFace() {
  let face = null, was = '';
  return (c, x, y, r, d, { rpm, red, hollow }) => {
    const top = Math.ceil((red * 1.09) / 1000), step = top > 15 ? 4 : top > 10 ? 2 : 1, max = Math.ceil(top / step) * step, A0 = Math.PI * 0.76, A1 = Math.PI * 2.24, ang = v => A0 + (A1 - A0) * Math.min(Math.max(v / 1000 / max, 0), 1.02), key = [r, red, d, document.fonts?.status].join();
    if (was !== key) {
      was = key; face = document.createElement('canvas'); face.width = face.height = Math.ceil(2 * r * d); const c = face.getContext('2d'); c.scale(d, d); c.translate(r, r);
      const rim = c.createLinearGradient(-r, -r, r, r); rim.addColorStop(0, '#f4f6f5'); rim.addColorStop(0.45, '#8a9594'); rim.addColorStop(0.55, '#5b6665'); rim.addColorStop(1, '#dfe4e2'); c.fillStyle = rim; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
      c.fillStyle = '#0d1112'; c.beginPath(); c.arc(0, 0, r * 0.94, 0, 7); c.fill();
      c.lineWidth = r * 0.07; c.strokeStyle = '#c22c1f'; c.beginPath(); c.arc(0, 0, r * 0.85, ang(red), A1); c.stroke();
      for (let v = 0; v <= max + 1e-6; v += step / 4) { const a = ang(v * 1000), big = Math.abs(v / step - Math.round(v / step)) < 1e-6, l = big ? 0.15 : 0.07; c.strokeStyle = '#f1ead9'; c.lineWidth = big ? r * 0.032 : r * 0.014; c.beginPath(); c.moveTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88); c.lineTo(Math.cos(a) * r * (0.88 - l), Math.sin(a) * r * (0.88 - l)); c.stroke(); }
      { c.fillStyle = '#f1ead9'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${r * (hollow ? 0.125 : max / step > 11 ? 0.145 : 0.175)}px Michroma, sans-serif`; const q = hollow ? 0.625 : 0.59; for (let v = 0; v <= max; v += step) { const a = ang(v * 1000); c.fillText(v, Math.cos(a) * r * q, Math.sin(a) * r * q); } }
    }
    c.drawImage(face, x - r, y - r, 2 * r, 2 * r); c.save(); c.translate(x, y); c.textAlign = 'center'; c.textBaseline = 'middle';
    if (!hollow) { c.fillStyle = '#f1ead9'; c.font = `${r * 0.2}px Michroma, sans-serif`; c.fillText(Math.round(rpm / 10) * 10, 0, r * 0.62); }
    c.rotate(ang(rpm)); c.fillStyle = '#f0532d'; c.beginPath(); const t = hollow ? 0.46 : -0.2; c.moveTo(r * t, -r * 0.035); c.lineTo(r * 0.8, -r * 0.012); c.lineTo(r * 0.8, r * 0.012); c.lineTo(r * t, r * 0.035); c.fill();
    if (!hollow) { c.fillStyle = '#2a3133'; c.beginPath(); c.arc(0, 0, r * 0.13, 0, 7); c.fill(); c.strokeStyle = '#6d7877'; c.lineWidth = 1; c.stroke(); }
    c.restore();
  };
}
const nice = (lo, hi, n) => { const raw = (hi - lo) / n || 1, m = Math.pow(10, Math.floor(Math.log10(raw))), s = [1, 2, 2.5, 5, 10].find(k => k * m >= raw) * m, out = []; for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + s * 1e-6; v += s) out.push(+v.toFixed(10)); return out; };
// o: {series:[{x,y,color,width,dash,name,fmt,quiet}], x:[lo,hi], y:[lo,hi], xt: ticks, fx, fy, xl, h, zones:[[a,b,color]], vline, log}
export function lines(cv, o) {
  const [c, w, h] = fit(cv, o.h || 200), F = '13px Titillium, sans-serif'; c.font = F; const ink = color('--soft'), grid = color('--line');
  const lx = o.log ? v => Math.log10(Math.max(v, 1e-6)) : v => v, ys = o.log ? [] : nice(o.y[0], o.y[1], h < 150 ? 3 : 4); if (o.log) for (let e = Math.ceil(lx(o.y[0])); e <= lx(o.y[1]); e++) ys.push(10 ** e);
  const fy = o.fy || (v => String(v)), fx = o.fx || (v => String(v)), L = Math.max(26, ...ys.map(v => c.measureText(fy(v)).width)) + 8, Rr = 8, Tt = 8, Bb = 24, X = v => L + (v - o.x[0]) / (o.x[1] - o.x[0]) * (w - L - Rr), Y = v => h - Bb - (lx(v) - lx(o.y[0])) / (lx(o.y[1]) - lx(o.y[0])) * (h - Bb - Tt);
  (o.zones || []).forEach(([a, b, col]) => { c.fillStyle = col; c.globalAlpha = 0.13; c.fillRect(X(a), Tt, X(b) - X(a), h - Bb - Tt); c.globalAlpha = 1; });
  c.strokeStyle = grid; c.lineWidth = 1; c.fillStyle = ink; c.textBaseline = 'middle'; c.textAlign = 'right'; ys.forEach(v => { const y = Math.round(Y(v)) + 0.5; c.beginPath(); c.moveTo(L, y); c.lineTo(w - Rr, y); c.stroke(); c.fillText(fy(v), L - 7, y); });
  c.textBaseline = 'alphabetic'; const xs = o.xt || nice(o.x[0], o.x[1], w < 420 ? 4 : 8); xs.forEach((v, i) => { const t = fx(v), tw = c.measureText(t).width; c.textAlign = 'center'; c.fillText(t, Math.min(Math.max(X(v), L + tw / 2 - 6), w - tw / 2 - 1), h - 6); });
  c.save(); c.beginPath(); c.rect(L, 0, w - L, h - Bb + 1); c.clip(); c.lineJoin = 'round'; c.lineCap = 'round';
  for (const s of o.series) { c.strokeStyle = color(s.color); c.lineWidth = s.width || 2; c.setLineDash(s.dash || []); c.beginPath(); let on = false; for (let i = 0; i < s.x.length; i++) { const v = s.y[i]; if (v == null || Number.isNaN(v)) { on = false; continue; } on ? c.lineTo(X(s.x[i]), Y(v)) : c.moveTo(X(s.x[i]), Y(v)); on = true; } if (s.close) c.closePath(); c.stroke(); c.setLineDash([]); if (s.mark != null && s.y[s.mark] != null) { c.fillStyle = color('--paper'); c.beginPath(); c.arc(X(s.x[s.mark]), Y(s.y[s.mark]), 6, 0, 7); c.fill(); c.fillStyle = color(s.color); c.beginPath(); c.arc(X(s.x[s.mark]), Y(s.y[s.mark]), 4.5, 0, 7); c.fill(); } }
  if (o.vline != null && o.vline >= o.x[0]) { c.strokeStyle = color('--ink'); c.lineWidth = 1.5; c.beginPath(); c.moveTo(X(o.vline), Tt); c.lineTo(X(o.vline), h - Bb); c.stroke(); }
  if (cv._hx != null && !o.nohover) { const v = o.x[0] + (cv._hx - L) / (w - L - Rr) * (o.x[1] - o.x[0]); if (v >= o.x[0] && v <= o.x[1]) { c.strokeStyle = ink; c.lineWidth = 1; c.beginPath(); c.moveTo(cv._hx, Tt); c.lineTo(cv._hx, h - Bb); c.stroke(); } }
  c.restore(); cv._o = o; cv._map = { L, Rr, w, h };
  if (!cv._wired && !o.nohover) {
    cv._wired = true; const tt = document.createElement('div'); tt.className = 'tt'; tt.hidden = true; cv.after(tt);
    const mv = e => { const b = cv.getBoundingClientRect(), O = cv._o, M = cv._map; cv._hx = e.clientX - b.left; const v = O.x[0] + (cv._hx - M.L) / (M.w - M.L - M.Rr) * (O.x[1] - O.x[0]); lines(cv, O); if (v < O.x[0] || v > O.x[1]) { tt.hidden = true; return; }
      const rows = O.series.filter(s => s.name).map(s => { let k = 0, best = 1e18; for (let i = 0; i < s.x.length; i++) { const q = Math.abs(s.x[i] - v); if (q < best && s.y[i] != null) { best = q; k = i; } } return [s, k]; }); if (!rows.length) return;
      tt.replaceChildren(...[(O.fxt || O.fx || String)(rows[0][0].x[rows[0][1]]), ...rows.map(([s, k]) => s.name + ' ' + (s.fmt || O.fy || String)(s.y[k]))].map(t => { const q = document.createElement('div'); q.textContent = t; return q; })); tt.hidden = false; const tw = tt.offsetWidth; tt.style.left = Math.min(Math.max(cv._hx - tw / 2, 0), M.w - tw) + 'px'; tt.style.top = cv.offsetTop + 4 + 'px'; };
    cv.addEventListener('pointermove', mv); cv.addEventListener('pointerdown', mv); const out = () => { cv._hx = null; tt.hidden = true; lines(cv, cv._o); }; cv.addEventListener('pointerleave', out);
  }
}

// pressure along a pipe (vertical) against crank angle (horizontal)
export function waveMap(cv, m, o) {                    // m: 120 rows (angle) of n values
  const [c, w, h] = fit(cv, o.h || 170), L = 8, Bb = 24, n = m[0].length, dark = matchMedia('(prefers-color-scheme: dark)').matches ? document.documentElement.dataset.theme !== 'light' : document.documentElement.dataset.theme === 'dark';
  let mean = 0, q = 0; m.forEach(r => r.forEach(v => (mean += v))); mean /= 120 * n; m.forEach(r => r.forEach(v => (q += (v - mean) ** 2))); const A = Math.max(Math.sqrt(q / (120 * n)) * 2.2, 0.01), mid = dark ? [44, 58, 52] : [236, 238, 234], hot = dark ? [240, 96, 78] : [176, 30, 20], cold = dark ? [92, 168, 232] : [22, 84, 146];
  const im = new ImageData(120, n); for (let x = 0; x < 120; x++) for (let y = 0; y < n; y++) { const k = Math.max(-1, Math.min(1, (m[x][y] - mean) / A)), t = Math.abs(k), to = k > 0 ? hot : cold, i = ((n - 1 - y) * 120 + x) * 4; for (let j = 0; j < 3; j++) im.data[i + j] = mid[j] + (to[j] - mid[j]) * t; im.data[i + 3] = 255; }
  const t = document.createElement('canvas'); t.width = 120; t.height = n; t.getContext('2d').putImageData(im, 0, 0); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(t, L, 0, w - 2 * L, h - Bb);
  c.fillStyle = color('--soft'); c.font = '13px Titillium, sans-serif'; [0, 180, 360, 540, 720].forEach((a, i) => { c.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center'; c.fillText(a + '°', L + a / 720 * (w - 2 * L), h - 6); });
  c.strokeStyle = color('--ink'); c.lineWidth = 3; (o.open || []).forEach(([a, b]) => { const p = v => L + (((v % 720) + 720) % 720) / 720 * (w - 2 * L), y = o.top ? 1.5 : h - Bb - 1.5; const x0 = p(a), x1 = p(b); c.beginPath(); if (x1 > x0) { c.moveTo(x0, y); c.lineTo(x1, y); } else { c.moveTo(x0, y); c.lineTo(w - L, y); c.moveTo(L, y); c.lineTo(x1, y); } c.stroke(); });
  return { mean, A };
}

// firing order as a ring of one full cycle
export function ring(cv, cyl, o) {
  const [c, w, h] = fit(cv, 230), R = Math.min(w, h) / 2 - 26, cx = w / 2, cy = h / 2, P = (a, r) => [cx + Math.sin(a / 720 * 2 * Math.PI) * r, cy - Math.cos(a / 720 * 2 * Math.PI) * r]; c.strokeStyle = color('--line'); c.lineWidth = 10; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
  const s = cyl.map((q, i) => ({ f: q.fire, i, l: q.line })).sort((a, b) => a.f - b.f); c.font = '600 14px Titillium, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  s.forEach((q, k) => { const [x, y] = P(q.f, R), [tx, ty] = P(q.f, R + 17); c.fillStyle = color(q.l ? '--s2' : '--s1'); c.beginPath(); c.arc(x, y, 8, 0, 7); c.fill(); c.fillStyle = color('--ink'); c.fillText(q.i + 1, tx, ty); if (s.length > 1 && s.length < 9) { const nx = k + 1 < s.length ? s[k + 1].f : s[0].f + 720; const [mx, my] = P((q.f + nx) / 2, R - 22); c.fillStyle = color('--soft'); c.font = '13px Titillium, sans-serif'; c.fillText(nx - q.f + '°', mx, my); c.font = '600 14px Titillium, sans-serif'; } });
  if (o && o.angle != null) { const [x, y] = P(((o.angle % 720) + 720) % 720, R - 9), [x2, y2] = P(((o.angle % 720) + 720) % 720, R + 9); c.strokeStyle = color('--ink'); c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke(); }
}
