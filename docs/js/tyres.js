// Squealing tyres for the page. The engine knows nothing about them: a game has its own.
const KIND = { asphalt: 0, wet: 1, gravel: 2, grass: 3, snow: 3 };
export class Tyres {
  constructor() { this.level = 0.5; this.node = null; this.told = 0; }
  async attach(audio) {
    if (this.node || this.busy || !audio.ctx || audio.fallback) return; this.busy = true;
    try { await audio.ctx.audioWorklet.addModule(new URL('./tyres-voice.js', import.meta.url)); this.node = new AudioWorkletNode(audio.ctx, 'tyres', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }); this.node.connect(audio.bus); } catch (e) { console.warn('No tyre sound', e); }
  }
  // how far past their best grip the tyres are: the driven wheels when they spin, all of them under hard braking
  update(car, brake, surface) {
    if (!this.node) return; const best = 0.55 + 0.085 * car.speed, spin = Math.abs(car.slip) / best, stop = brake > 0.75 && car.speed > 4 ? 0.75 + (brake - 0.75) * 1.5 : 0, slide = car.start === 1 ? 0 : Math.max(spin, stop);
    if (slide < 0.3 && this.told < 0.3) return; this.told = slide; this.node.port.postMessage({ slide: Math.min(slide, 4), slip: Math.min(Math.abs(car.slip), 40), load: car.load || 1, kind: KIND[surface] ?? 0, on: this.level * 2.2 });
  }
}
