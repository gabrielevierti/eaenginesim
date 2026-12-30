// The instruments: rev counter with gear and speed, shift lights, warning lamps, a few figures. They are drawn again only when
// something changes, so an engine that stands still costs nothing and the device keeps its power for the sound.
import { rpmFace, color } from './plots.js';

const TAU = Math.PI * 2, clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Panel {
  constructor(canvas) { this.cv = canvas; this.face = rpmFace(); this.ink = {}; this.inkT = -1e9; this.was = ''; }
  // o: rpm, red, gear ('N', 1, 2, 'D'), sub: [value, unit], running, limit, lamps: [[name, on, colour]], rows: [[label, value]]
  draw(o) {
    const cv = this.cv, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; const d = Math.min(devicePixelRatio || 1, 2.5), now = performance.now();
    if (now - this.inkT > 1000) { this.inkT = now; for (const k of ['--ink', '--soft', '--enamel2']) this.ink[k] = color(k); }
    const flash = o.running && (o.rpm > o.red * 0.972 || o.limit), leds = !o.running ? 0 : flash ? (now % 130 < 75 ? 11 : 0) : Math.ceil(clamp((o.rpm / o.red - 0.68) / 0.29, 0, 1) * 10);
    const key = [w, h, d, Math.round(o.rpm / o.red * 700), o.red, o.gear, o.sub, leds, o.lamps.map(l => +l[1]), o.rows, Object.values(this.ink), document.fonts?.status].join('|'); if (key === this.was) return; this.was = key;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    if (w > 700) {                                      // wide: dyno figures (in the page), dial, everything else
      const D = Math.min(h - 20, w * 0.36), x = Math.max(w > 900 ? 270 : 190, w * 0.28); this.dial(c, x + D / 2, h / 2, D / 2, d, o); const sx = x + D + 34, sw = Math.min(380, w - sx - 20); this.side(c, sx, h / 2 - D * 0.42, sw, D * 0.86, o, leds, sw > 300 ? 2 : 1);
    } else {
      const top = 46, D = Math.min(h - top - 12, w * 0.54); this.dial(c, 16 + D / 2, top + D / 2, D / 2, d, o); this.side(c, D + 32, top, w - D - 48, D, o, leds, 1);
    }
  }
  dial(c, x, y, r, d, o) {
    const say = (t, dy, k, col = '#f1ead9', f = 'Michroma, sans-serif') => { c.fillStyle = col; c.font = `${r * k}px ${f}`; c.fillText(t, x, y + r * dy); };
    this.face(c, x, y, r, d, { rpm: o.rpm, red: o.red, hollow: true }); c.textAlign = 'center'; c.textBaseline = 'middle'; const [v, u] = o.sub;
    say(o.gear, -0.06, 0.46); say(v, 0.5, String(v).length > 3 ? 0.155 : String(v).length > 2 ? 0.185 : 0.24); say(u, 0.7, 0.115, '#b9c2bd', 'Titillium, sans-serif');
  }
  side(c, x, y, w, h, o, leds, cols) {
    const n = 10, lw = Math.min(24, (w - 9 * 3) / n), I = this.ink;
    for (let i = 0; i < n; i++) { c.fillStyle = leds > 10 ? '#4aa3ff' : i < leds ? (i < 4 ? '#35a853' : i < 7 ? '#e8a915' : '#e0402c') : I['--enamel2']; c.beginPath(); c.roundRect(x + i * (lw + 3), y, lw, 9, 3); c.fill(); }
    c.textBaseline = 'middle'; c.textAlign = 'left'; c.font = '600 13px Titillium, sans-serif'; const L = o.lamps, tw = L.map(q => c.measureText(q[0]).width + 16), gap = Math.min(20, (w - tw.reduce((a, b) => a + b, 0)) / (L.length - 1)); let at = x;
    L.forEach(([name, lit, col], i) => { const lx = at + 6; at += tw[i] + gap; c.beginPath(); c.arc(lx, y + 27, 5.5, 0, TAU); c.fillStyle = lit ? col : I['--enamel2']; c.fill(); if (lit) { c.globalAlpha = 0.28; c.beginPath(); c.arc(lx, y + 27, 10, 0, TAU); c.fill(); c.globalAlpha = 1; } c.fillStyle = lit ? I['--ink'] : I['--soft']; c.fillText(name, lx + 9, y + 27.5); });
    const lines = Math.max(1, Math.floor((h - 40) / 34)), rows = o.rows.slice(0, lines * cols), per = Math.ceil(rows.length / cols), rh = Math.min(56, (h - 42) / per);
    rows.forEach(([lab, val], i) => { const cx = x + Math.floor(i / per) * (w / cols), ry = y + 46 + (i % per) * rh; c.fillStyle = I['--ink']; c.font = `${Math.min(20, rh * 0.42)}px Michroma, sans-serif`; c.fillText(val, cx, ry + rh * 0.3); c.fillStyle = I['--soft']; c.font = '13px Titillium, sans-serif'; c.fillText(lab, cx, ry + rh * 0.3 + Math.min(19, rh * 0.42)); });
  }
}
