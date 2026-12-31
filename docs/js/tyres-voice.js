// The voice of the tyres, for this page only: it is not part of the EAEngineSim engine or of its library.
// Rubber does not whistle. The blocks of the tread stick to the road, stretch and let go hundreds of times a second, never twice in the same way, so the note wanders,
// breaks and carries a lot of breath. Before the note comes a hiss, and when the wheel really spins the note drowns in a hoarse roar.
class Tyres extends AudioWorkletProcessor {
  constructor() {
    super(); this.to = { slide: 0, slip: 0, load: 1, kind: 0, on: 0 }; this.now = { slide: 0, slip: 0, load: 1, on: 0 }; this.port.onmessage = e => Object.assign(this.to, e.data);
    this.v = [0, 1, 2, 3].map(i => ({ ph: Math.random(), wan: 0, jit: 0, am: 0, brk: 1, base: [0.94, 1.03, 1.11, 0.88][i], pan: [0.2, 0.8, 0.65, 0.35][i], a: 0, b: 0, c: 0, d: 0, n: 0 })); this.h = [0, 0, 0, 0, 0, 0]; this.s = 1;
  }
  rnd() { this.s = (this.s * 1664525 + 1013904223) >>> 0; return this.s / 2147483648 - 1; }
  process(_, [out]) {
    const L = out[0], R = out[1] || out[0], sr = sampleRate, T = this.to, N = this.now, TAU = 6.2831853, kS = 1 - Math.exp(-1 / (0.035 * sr)), dry = T.kind === 0, wet = T.kind === 1, h = this.h;
    if (T.on < 0.001 && N.on < 0.0005 || (T.slide < 0.01 && N.slide < 0.003)) { N.slide += (T.slide - N.slide) * 0.2; L.fill(0); if (R !== L) R.fill(0); return true; }
    for (let i = 0; i < L.length; i++) {
      N.slide += (T.slide - N.slide) * kS; N.slip += (T.slip - N.slip) * kS; N.load += (T.load - N.load) * kS; N.on += (T.on - N.on) * kS;
      const x = N.slide, slip = N.slip, scrub = Math.min(1, Math.max(0, x - 0.55) * 1.3), squeal = dry ? Math.min(1, Math.max(0, x - 0.95) * 1.2) * (1 - 0.55 * Math.min(1, slip / 22)) : wet ? Math.min(0.12, Math.max(0, x - 1.4) * 0.1) : 0, roar = Math.min(1, slip / 16);
      let l = 0, r = 0;
      if (squeal > 0.001) for (const v of this.v) {
        // the note wanders slowly, trembles quickly, and now and then lets go for a moment
        v.wan += (this.rnd() * 26 - v.wan) * (5 / sr) * TAU; v.jit += (this.rnd() * 5 - v.jit) * (90 / sr) * TAU; v.am += (this.rnd() * 9 - v.am) * (22 / sr) * TAU; if (this.rnd() > 1 - 2.2 / sr * 2) v.brk = 0.15 + 0.4 * Math.abs(this.rnd()); v.brk += (1 - v.brk) * (14 / sr);
        const f = (690 + 9 * Math.min(slip, 20) - 90 * (N.load - 1)) * v.base * (1 + 0.05 * v.wan + 0.022 * v.jit * (1 + roar)); v.ph += f / sr; if (v.ph >= 1) { v.ph -= 1; v.n = 0.75 + 0.25 * this.rnd(); }
        // stick for most of the turn, then slip: a ramp with a rounded fall, and breath that comes out with the fall
        const p = v.ph, saw = p < 0.72 ? p / 0.36 - 1 : 1 - (p - 0.72) / 0.14, burst = p > 0.66 ? 1 : 0.22, e = (saw * v.n * (0.62 - 0.35 * roar) + this.rnd() * burst * (0.55 + 0.7 * roar)) * v.brk * Math.max(0.1, 0.75 + 0.5 * v.am);
        // the body of the tyre: two broad resonances
        const k1 = 2 * Math.sin(Math.PI * 1050 * v.base / sr), k2 = 2 * Math.sin(Math.PI * 2150 * v.base / sr); v.b += k1 * (e - v.b * 0.75 - v.a); v.a += k1 * v.b; v.d += k2 * (e - v.d * 0.9 - v.c); v.c += k2 * v.d; const y = (v.b * 0.8 + v.d * 0.35) * squeal; l += y * (1 - v.pan); r += y * v.pan;
      }
      // the hiss of rubber dragged on the road, the roar of a wheel that spins, the rattle of stones
      const w = this.rnd(), w2 = this.rnd(); h[0] += (w - h[0]) * 0.32; h[1] += (h[0] - h[1]) * 0.07; h[2] += (w2 - h[2]) * 0.32; h[3] += (h[2] - h[3]) * 0.07; h[4] += (w - h[4]) * 0.045; h[5] += (h[4] - h[5]) * 0.012;
      const g = scrub * (T.kind === 2 ? 0.5 : wet ? 0.36 : 0.16 + 0.12 * roar), low = scrub * roar * (dry ? 0.9 : 0.5); let sl = (h[0] - h[1]) * g + (h[4] - h[5]) * low, sR = (h[2] - h[3]) * g + (h[4] - h[5]) * low;
      if (T.kind === 2 && Math.abs(w) > 0.9985) { sl += w2 * scrub * 0.9; sR += w * scrub * 0.5; }
      L[i] = (l * 0.5 + sl) * N.on; if (R !== L) R[i] = (r * 0.5 + sR) * N.on;
    }
    return true;
  }
}
registerProcessor('tyres', Tyres);
