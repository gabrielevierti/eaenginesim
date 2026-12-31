// Squealing tyres, for this page only. The engine library knows nothing about them: a game has its own.
// It is a real recording (see tyres.data.js for author and licence), played by two wheels that never do the same thing: volume, pitch and brightness follow how much the tyres slide.
import { SQUEAL } from './tyres.data.js';
const DRY = { asphalt: 1, wet: 0.12 }, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export class Tyres {
  constructor() { this.level = 0.5; this.wheels = null; this.told = 0; }
  async attach(audio) {
    if (this.wheels || this.busy || !audio.ctx) return; this.busy = true; const ctx = audio.ctx;
    try {
      const s = atob(SQUEAL), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i);
      const raw = await new Promise((ok, no) => ctx.decodeAudioData(b.buffer, ok, no)), sr = raw.sampleRate, d = raw.getChannelData(0), from = Math.floor(0.08 * sr), over = Math.floor(0.35 * sr), n = d.length - from * 2 - over;
      // the end melts into the beginning, so that nobody hears it start again
      const loop = ctx.createBuffer(1, n, sr), o = loop.getChannelData(0); for (let i = 0; i < n; i++) { const k = i / over; o[i] = i < over ? d[from + i] * Math.sin(k * Math.PI / 2) + d[from + n + i] * Math.cos(k * Math.PI / 2) : d[from + i]; }
      this.wheels = [0, 1].map(i => {
        const src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), vol = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(); src.buffer = loop; src.loop = true; low.type = 'lowpass'; low.Q.value = 0.3; vol.gain.value = 0; if (pan.pan) pan.pan.value = i ? 0.45 : -0.45;
        src.connect(low); low.connect(vol); vol.connect(pan); pan.connect(audio.bus); src.start(0, i * loop.duration * 0.43); return { src, low, vol, drift: 0, sway: 0, own: i ? 1.035 : 0.965 };
      }); this.ctx = ctx;
    } catch (e) { console.warn('No tyre sound', e); }
  }
  // how far past their best grip the tyres are: the driven wheels when they spin, all of them under hard braking
  update(car, brake, surface) {
    if (!this.wheels) return; const best = 0.55 + 0.085 * car.speed, spin = Math.abs(car.slip) / best, stop = brake > 0.8 && car.speed > 5 ? 0.9 + (brake - 0.8) * 2.5 : 0, slide = car.start === 1 ? 0 : Math.max(spin, stop), dry = DRY[surface] || 0;
    const x = clamp((slide - 1.05) / 1.1, 0, 1), loud = this.level * dry * x * x * (3 - 2 * x), fast = clamp(Math.abs(car.slip) / 18, 0, 1); if (loud < 0.002 && this.told < 0.002) return; this.told = loud;
    const t = this.ctx.currentTime;
    for (const w of this.wheels) {
      w.drift += (Math.random() * 2 - 1 - w.drift) * 0.05; w.sway += (Math.random() * 2 - 1 - w.sway) * 0.12;
      w.src.playbackRate.setTargetAtTime(w.own * (0.86 + 0.13 * x + 0.10 * fast - 0.05 * ((car.load || 1) - 1) + 0.16 * w.drift), t, 0.07);
      w.low.frequency.setTargetAtTime(1500 + 5500 * x, t, 0.05); w.vol.gain.setTargetAtTime(loud * 0.62 * (1 + 1.1 * w.sway), t, loud > w.vol.gain.value ? 0.045 : 0.09);
    }
  }
}
