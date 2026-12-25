// What's in a frame of a room: a couch, a TV, a counter, stairs… Facebook's DETR panoptic (ResNet-50, Apache-2.0, 8-bit, 44.5 MB; converted by Xenova),
// on the user's own computer, off the GPU as that's where the depth and the training run.
import { ORT, modelBytes } from './cutout.js?v=4';
const MODEL = ['/models/room-things-detr.onnx.0', '/models/room-things-detr.onnx.1']; // in two halves: Cloudflare Pages takes files up to 25 MB
const NONE = 250, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
let loading = null;
const load = () => (loading ??= (async () => { const ort = await import(`${ORT}ort.wasm.min.mjs`); ort.env.wasm.wasmPaths = ORT; ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency >> 1 || 1); const [a, b] = await Promise.all(MODEL.map(u => modelBytes(u))), all = new Uint8Array(a.length + b.length); all.set(a); all.set(b, a.length); return { ort, session: await ort.InferenceSession.create(all, { executionProviders: ['wasm'] }) }; })().catch(e => { loading = null; throw e; }));

// img: anything a canvas draws. Returns { w, h, of: which of `segs` each place of the small picture belongs to (255: none), segs: [{ k: COCO class, sure }] }
export async function whatsSeen(img, W, H, { long = 640, least = 0.6 } = {}) {
  const { ort, session } = await load(), s = long / Math.max(W, H), w = 32 * Math.round(W * s / 32), h = 32 * Math.round(H * s / 32), g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, n = w * h, x = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (px[4 * i + c] / 255 - MEAN[c]) / STD[c];
  const give = {}; for (const k of session.inputNames) give[k] = /mask/.test(k) ? new ort.Tensor('int64', new BigInt64Array(64 * 64).fill(1n), [1, 64, 64]) : new ort.Tensor('float32', x, [1, 3, h, w]);
  const out = await session.run(give), L = out.logits, M = out.pred_masks, X = out.pred_boxes.data, [, Q, K] = L.dims, mh = M.dims.at(-2), mw = M.dims.at(-1), segs = [], from = [];
  for (let q = 0; q < Q; q++) { let sum = 0, b = 0, top = -1e9; for (let k = 0; k < K; k++) { const v = L.data[q * K + k]; if (v > top) { top = v; b = k; } } for (let k = 0; k < K; k++) sum += Math.exp(L.data[q * K + k] - top); if (b !== NONE && 1 / sum > least) { segs.push({ k: b, sure: Math.round(100 / sum) / 100 }); from.push(q); } }
  // each place goes to its strongest outline, however faint (a cut-off left couches and fridges in tatters), but only inside that thing's own box, a twentieth of the picture to spare: a couch ran on over the wall
  const of = new Uint8Array(mw * mh).fill(255), best = new Float32Array(mw * mh).fill(-Infinity); from.forEach((q, j) => { const [cx, cy, bw, bh] = X.subarray(4 * q, 4 * q + 4), m = 0.05, x0 = Math.max(0, Math.floor((cx - bw / 2 - m) * mw)), x1 = Math.min(mw, Math.ceil((cx + bw / 2 + m) * mw)), y0 = Math.max(0, Math.floor((cy - bh / 2 - m) * mh)), y1 = Math.min(mh, Math.ceil((cy + bh / 2 + m) * mh)); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * mw + x, v = M.data[q * mw * mh + i]; if (v > best[i]) { best[i] = v; of[i] = j; } } });
  return { w: mw, h: mh, of, segs };
}

// The same for a room's frames, an even spread of at most `most`, two at a time in workers of their own: Map(name -> { w, h, of, segs }). What's done by `end` ms is kept; a failure leaves the rest out.
export async function seeFrames(files, { most = 140, end = 480000, log = () => {} } = {}) {
  const n = Math.min(most, files.length), todo = Array.from({ length: n }, (_, i) => files[Math.floor((i + 0.5) * files.length / n)]), out = new Map(), stop = performance.now() + end, t0 = performance.now(); let why = '';
  await Promise.all(Array.from({ length: Math.min(2, n) }, async () => {
    const w = new Worker(new URL('./seen-worker.js?v=1', import.meta.url), { type: 'module' });
    try { for (let f; !why && performance.now() < stop && (f = todo.shift());) { const b = await createImageBitmap(f); let late; const r = await new Promise(ok => { late = setTimeout(() => ok({ error: 'too slow' }), 120000); w.onmessage = e => ok(e.data); w.onerror = e => ok({ error: e.message || 'the worker failed' }); w.postMessage(b, [b]); }); clearTimeout(late); if (r.error) { why = r.error; break; } out.set(f.name, r); } } catch (e) { why = e.message; } finally { w.terminate(); }
  }));
  log(`looked at ${out.size} of ${n} frames for what's in them, ${Math.round((performance.now() - t0) / 1000)} s${why ? `: ${why}` : ''}`); return out;
}
