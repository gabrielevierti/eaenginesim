// The ends of a handlebar as the rider sees them: a rubber grip that rolls, a lever in front of it that is squeezed, the clamp that holds both.
// One for each hand. Drawn for this project; no maker's part is copied.
export class Bar {
  constructor(box, side) { this.box = box; this.side = side; this.c = box.querySelector('canvas'); this.v = -1; if (globalThis.ResizeObserver) new ResizeObserver(() => this.draw(this.v, true)).observe(box); }
  // v: how far the grip is rolled (right hand) or the lever pulled (left hand), 0 to 1
  draw(v, again) {
    const w = this.box.clientWidth, all = this.box.clientHeight - 26, h = Math.min(all, w * 1.7); if (!w || h < 30 || v < 0 || (!again && Math.abs(v - this.v) < 0.004)) return; this.v = v;
    const d = Math.min(3, devicePixelRatio || 1), c = this.c, W = w + 22, g = c.getContext('2d'); if (c.width !== Math.round(W * d) || c.height !== Math.round(h * d)) { c.width = Math.round(W * d); c.height = Math.round(h * d); c.style.width = W + 'px'; c.style.height = h + 'px'; } c.style.top = all - h + 'px';
    // everything is drawn for the right hand, and mirrored for the left: x grows outwards, away from the middle of the bike
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, h); if (this.side < 0) { g.translate(W, 0); g.scale(-1, 1); c.style.left = '0'; } else c.style.left = '-22px';
    const r = h * 0.17, y = h * 0.66, x0 = 30, x1 = W - 9, tube = (a, b, y, r, dark, light) => { const q = g.createLinearGradient(0, y - r, 0, y + r); q.addColorStop(0, dark); q.addColorStop(0.3, light); q.addColorStop(0.55, dark); q.addColorStop(1, '#0c0f11'); g.fillStyle = q; g.beginPath(); g.roundRect(a, y - r, b - a, 2 * r, Math.min(4, r * 0.4)); g.fill(); };
    tube(0, x0 + 8, y, r * 0.52, '#59656d', '#c3ced3');
    // the grip: ribs that go round with the hand, closer together towards the edges, as on any cylinder
    tube(x0, x1, y, r, '#23292d', '#5d6a72'); const roll = this.side > 0 ? v * 1.15 : 0; g.save(); g.beginPath(); g.roundRect(x0 + 9, y - r, x1 - x0 - 15, 2 * r, 4); g.clip();
    for (let i = -7; i < 14; i++) { const a = -Math.PI / 2 + i * 0.3 + roll, b = a + 0.15; if (b < -Math.PI / 2 || a > Math.PI / 2) continue; const p = Math.sin(Math.max(a, -Math.PI / 2)) * r, q = Math.sin(Math.min(b, Math.PI / 2)) * r; g.fillStyle = `rgba(8,11,13,${0.35 + 0.35 * Math.cos(a)})`; g.fillRect(x0 + 9, y + p, x1 - x0 - 15, q - p); }
    g.restore(); tube(x0 - 2, x0 + 8, y, r * 1.2, '#1b2024', '#6d7a82'); tube(x1 - 7, x1, y, r * 1.02, '#3b454b', '#9aa7ae'); tube(x1 - 1, x1 + 7, y, r * 0.74, '#6e7b83', '#dfe7ea');
    // the lever, in front of the grip: it turns around its pin and comes to the fingers
    const px = x0 - 4, py = h * 0.2, turn = this.side < 0 ? v * 0.2 : 0; g.save(); g.translate(px, py); g.rotate(turn); const L = x1 - px - 2, m = g.createLinearGradient(0, -7, 0, 9); m.addColorStop(0, '#f2f6f8'); m.addColorStop(0.5, '#a9b6bd'); m.addColorStop(1, '#56636b');
    g.beginPath(); g.moveTo(-4, -6); g.quadraticCurveTo(L * 0.3, -9, L * 0.5, -3); g.quadraticCurveTo(L * 0.78, 3, L - 4, 1); g.arc(L - 1, 5, 5.5, -Math.PI / 2, Math.PI / 2); g.quadraticCurveTo(L * 0.76, 12, L * 0.48, 7); g.quadraticCurveTo(L * 0.28, 3, -4, 8); g.closePath(); g.fillStyle = m; g.fill(); g.strokeStyle = '#0c0f1188'; g.lineWidth = 1; g.stroke(); g.restore();
    // the clamp and the pin
    g.beginPath(); g.roundRect(px - 13, py - 11, 24, y - py + r * 0.75, 7); const q = g.createLinearGradient(px - 13, 0, px + 11, 0); q.addColorStop(0, '#2c3439'); q.addColorStop(0.5, '#56636b'); q.addColorStop(1, '#22292d'); g.fillStyle = q; g.fill(); g.strokeStyle = '#0c0f11'; g.stroke();
    for (const [a, b, s] of [[px, py, 5], [px - 1, y - r * 0.2, 3.4]]) { g.beginPath(); g.arc(a, b, s, 0, 7); g.fillStyle = '#c9d3d8'; g.fill(); g.beginPath(); g.arc(a, b, s * 0.45, 0, 7); g.fillStyle = '#20272b'; g.fill(); }
  }
}
