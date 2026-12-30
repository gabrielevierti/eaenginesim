// Measures engines away from the audio thread, faster than real time.
import { Sim } from './sim.js';
let bytes = null, job = 0;
const pause = () => new Promise(r => setTimeout(r));
onmessage = async e => {
  const m = e.data;
  if (m.t === 'init') { bytes = await WebAssembly.compile(m.wasm); return; }
  const id = (job = m.id);
  while (!bytes) await pause();
  if (m.t === 'dyno') {
    const s = new Sim(bytes, 48000); s.load({ ...m.spec, params: { ...m.spec.params, cellMm: m.fine ? 32 : 40 } });
    let first = true;
    for (const [i, rpm] of m.points) {
      const p = s.measure(rpm, { first, settle: 9, avg: 5 }); first = false;
      postMessage({ t: 'point', id, i, p });
      if (i === m.snap && p) { const q = s.pipes(); postMessage({ t: 'snap', id, info: q.info, temp: q.temp, cells: q.cells, waves: s.waves(q.cells), scope: s.scope.slice() }); }
      await pause(); if (job !== id) return;
      if (!p) s.load({ ...m.spec, params: { ...m.spec.params, cellMm: m.fine ? 32 : 40 } });
    }
    postMessage({ t: 'done', id });
  }
  if (m.t === 'spec') { const s = new Sim(bytes, 24000); postMessage({ t: 'spec', id, r: s.spec(m.data, m.layout) }); return; }      // an engine from its data sheet
  if (m.t === 'match') { const s = new Sim(bytes, 24000); postMessage({ t: 'match', id, r: s.match(m.spec, m.data) }); return; }
  if (m.t === 'loops') {                              // steady recordings that repeat without a click
    const sr = 44100, s = new Sim(bytes, sr); s.load(m.spec); let k = 0;
    const sk = 1 - Math.exp(-2 * Math.PI * 900 / sr);          // the same brightness you hear on the page
    for (const rpm of m.rpms) for (const thr of [1, 0]) {
      s.measure(rpm, { throttle: thr ? 1 : 0.02, settle: 14, avg: 1 });
      const cyc = 120 / rpm * sr, n = Math.round(Math.max(1, Math.round(1.6 * sr / cyc)) * cyc), fade = Math.min(2048, n >> 2), len = n + fade, d = new Float32Array(len * 2);
      for (let i = 0; i < len;) { const c = Math.min(256, len - i); s.run(c); for (let j = 0; j < c; j++, i++) { const q = s.out[2][j] * m.mix.in + s.out[3][j] * m.mix.me; d[2 * i] = s.out[0][j] * m.mix.ex + q; d[2 * i + 1] = s.out[1][j] * m.mix.ex + q; } }
      for (let c = 0; c < 2; c++) { let lp = 0; for (let i = c; i < d.length; i += 2) { lp += (d[i] - lp) * sk; d[i] += 0.35 * (d[i] - lp); } }
      const o = d.slice(0, n * 2);
      for (let i = 0; i < fade; i++) { const a = Math.sin(i / fade * Math.PI / 2), b = Math.cos(i / fade * Math.PI / 2); for (let c = 0; c < 2; c++) o[2 * i + c] = d[2 * i + c] * a + d[2 * (n + i) + c] * b; }
      postMessage({ t: 'loop', id, rpm, thr, data: o, sr, k: ++k, of: m.rpms.length * 2 }, [o.buffer]); await pause(); if (job !== id) return;
    }
    postMessage({ t: 'loopsDone', id });
  }
};
