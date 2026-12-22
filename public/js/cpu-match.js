// A drop-in for colmap-wasm's SiftMatcher on the CPU (js/cpu-match-worker.js): iOS Safari dropped the GPU device on every
// matching command on the owner's iPhone, even one pair at a time (2026-12-21), and each loss ended in a crashed tab.
export class CpuMatcher {
  static async create({ workers = 2 } = {}) { const m = new CpuMatcher(); m.n = workers; return m; }
  async match(descriptors, pairs, { maxRatio = 0.8, maxDistance = 0.7, crossCheck = true, onProgress } = {}) {
    const D = descriptors.map(d => d.slice()), opts = { maxRatio, maxDistance, crossCheck };
    const ws = Array.from({ length: Math.min(this.n, pairs.length) }, () => new Worker(new URL('./cpu-match-worker.js?v=1', import.meta.url), { type: 'module' }));
    const out = new Array(pairs.length); let next = 0, done = 0;
    try {
      await Promise.all(ws.map(w => new Promise((res, rej) => {
        w.onerror = e => rej(new Error(e.message || 'matching worker failed'));
        w.postMessage({ descriptors: D });
        const go = () => { if (next >= pairs.length) return res(); const k = next++, [a, b] = pairs[k]; w.onmessage = ({ data }) => { out[k] = data; onProgress?.(++done, pairs.length); go(); }; w.postMessage({ a, b, opts }); };
        go();
      })));
    } finally { ws.forEach(w => w.terminate()); }
    return out;
  }
  destroy() {}
}
