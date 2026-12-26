// One of the helpers of js/hands.js
import { FNS } from './hands.js?v=10';
const shared = new Map(), buffers = (o, out = new Set()) => { if (ArrayBuffer.isView(o)) { if (o.length > 1000) out.add(o.buffer); } else if (o && typeof o === 'object') for (const k in o) buffers(o[k], out); return out; };
onmessage = async ({ data: { id, group, fn, shared: s, job, drop } }) => {
  if (drop) { shared.delete(drop); return; }
  if (s) shared.set(group, s);
  try { const f = fn === 'marks' ? (await import('./landmarks.js?v=1')).faceLandmarks : null, out = f ? await f(job).then(r => r && { points: r.points }) : FNS[fn](shared.get(group), job); postMessage({ id, out }, [...buffers(out)]); } catch (e) { postMessage({ id, error: e.message || String(e) }); }
};
