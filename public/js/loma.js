// Places filmed twice, found by LoMa (ECCV 2026, MIT; matcher Apache-2.0): a detector, a descriptor and a matcher that looks at both pictures at once, so a kitchen seen from the
// other side is still the same kitchen. SIFT (js/colmap.js) finds none there: house 2's frames 360-400 agreed with the other passes in 4% of places, 28% with these (2026-12-26).
// On the GPU with onnxruntime-web; every `every`-th frame only. Own points, as it finds more on them than on SIFT's.
import { modelBytes, ORT } from './cutout.js?v=4';
const DIR = '/models/loma/', MODELS = { detector: 2, descriptor: 3, matcher: 3 }; // in pieces: Pages serves files under 25 MB
const POINTS = 2048, SCREEN = 512, SURE = 0.1;

// files: the frames, as filmed (w x h). Returns { points: Map(frame -> Float32Array x, y, ... in px), colors, pairs: [{ a, b, ia, ib }] } with ia, ib into those points
export async function seenByLoma(files, w, h, { every = 6, gap = 60, near = 18, enough = 60, most = 10, log = () => {}, onProgress = () => {} } = {}) {
  const ort = await import(`${ORT}ort.webgpu.min.mjs`); ort.env.wasm.wasmPaths = ORT;
  const load = async name => { const P = await Promise.all(Array.from({ length: MODELS[name] }, (_, k) => modelBytes(`${DIR}${name}.onnx.${k}`))), b = new Uint8Array(P.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of P) { b.set(p, o); o += p.length; } return ort.InferenceSession.create(b, { executionProviders: ['webgpu'] }); };
  const T = (d, s) => new ort.Tensor('float32', d, s), cv = new OffscreenCanvas(16, 16), g = cv.getContext('2d', { willReadFrequently: true });
  const picture = (b, n) => { cv.width = cv.height = n; g.drawImage(b, 0, 0, n, n); const d = g.getImageData(0, 0, n, n).data, f = new Float32Array(3 * n * n); for (let i = 0; i < n * n; i++) for (let k = 0; k < 3; k++) f[k * n * n + i] = d[4 * i + k] / 255; return T(f, [1, 3, n, n]); };
  const t0 = performance.now(), fr = []; for (let i = 0; i < files.length; i += every) fr.push(i);
  const F = new Map(), colors = new Map(), det = await load('detector'), des = await load('descriptor'); let matcher;
  try {
    for (const [k, i] of fr.entries()) {
      const b = await createImageBitmap(files[i]), o = await det.run({ image: picture(b, 1024), num_keypoints: new ort.Tensor('int64', new BigInt64Array([BigInt(POINTS)]), [1]) }), kp = new Float32Array(o.keypoints.data), n = kp.length / 2;
      F.set(i, { n, kp, d: new Float32Array((await des.run({ image: picture(b, 784), keypoints: T(kp, [1, n, 2]) })).descriptions.data) });
      cv.width = cv.height = 512; g.drawImage(b, 0, 0, 512, 512); const px = g.getImageData(0, 0, 512, 512).data, co = new Uint8Array(3 * n); for (let j = 0; j < n; j++) { const at = v => Math.max(0, Math.min(511, Math.floor((v + 1) * 256))), q = 4 * (512 * at(kp[2 * j + 1]) + at(kp[2 * j])); co.set([px[q], px[q + 1], px[q + 2]], 3 * j); } colors.set(i, co); b.close(); onProgress(0.3 * (k + 1) / fr.length);
    }
  } finally { await det.release(); await des.release(); }
  try {
    matcher = await load('matcher');
    const match = async (A, B, m = POINTS) => { const n = Math.min(m, A.n), q = Math.min(m, B.n), r = await matcher.run({ kpts0: T(A.kp.slice(0, 2 * n), [1, n, 2]), kpts1: T(B.kp.slice(0, 2 * q), [1, q, 2]), desc0: T(A.d.slice(0, 128 * n), [1, n, 128]), desc1: T(B.d.slice(0, 128 * q), [1, q, 128]) }), to = r.m0.data, sure = r.mscores0.data, ia = [], ib = []; for (let k = 0; k < n; k++) { const j = Number(to[k]); if (j >= 0 && sure[k] > SURE) { ia.push(k); ib.push(j); } } return { ia: Uint32Array.from(ia), ib: Uint32Array.from(ib) }; };
    // every pair far apart in time on its 512 best points first (0.03 s); in full, each frame's 10 most alike and its neighbours in time
    const todo = [], alike = new Map(); let cand = 0; const all = []; for (const a of fr) for (const b of fr) if (b > a) { if (b - a >= gap) all.push([a, b]); else if (b - a <= near) todo.push([a, b]); }
    for (const [a, b] of all) { const n = (await match(F.get(a), F.get(b), SCREEN)).ia.length; if (n >= enough) for (const f of [a, b]) { if (!alike.has(f)) alike.set(f, []); alike.get(f).push([a, b, n]); } if (++cand % 200 === 0) onProgress(0.3 + 0.4 * cand / all.length); }
    const keep = new Set(); for (const l of alike.values()) for (const p of l.sort((x, y) => y[2] - x[2]).slice(0, most)) keep.add(`${p[0]} ${p[1]}`); todo.push(...[...keep].map(k => k.split(' ').map(Number)));
    const pairs = []; for (const [k, [a, b]] of todo.entries()) { const m = await match(F.get(a), F.get(b)); if (m.ia.length >= 20) pairs.push({ a, b, ...m }); if (k % 20 === 0) onProgress(0.7 + 0.3 * k / todo.length); }
    const points = new Map([...F].map(([i, { kp }]) => [i, Float32Array.from(kp, (v, k) => (v + 1) / 2 * (k & 1 ? h : w))]));
    log(`places seen twice, by LoMa: ${fr.length} frames, ${all.length} pairs looked at, ${todo.length} matched in full, ${pairs.length} have something in common (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
    return { points, colors, pairs };
  } finally { await matcher?.release(); }
}

// Its points after each frame's own (always all of them, so an index means the same to COLMAP and to js/roomsolve.js), its pairs with the matches. Both lists are changed in place.
export function join(features, matches, { points, colors, pairs }) {
  const own = features.map(x => x.keypoints.length / 6), n = features.length, at = new Map(matches.map((m, k) => [m.a * n + m.b, k]));
  const more = (T, a, b) => { const o = new T(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  for (const [i, p] of points) { const x = features[i], m = p.length / 2, K = new Float32Array(6 * m); for (let k = 0; k < m; k++) K.set([p[2 * k], p[2 * k + 1], 4, 0, 0, 4], 6 * k); features[i] = { ...x, keypoints: more(Float32Array, x.keypoints, K), descriptors: more(Uint8Array, x.descriptors, new Uint8Array(128 * m)), ...(x.colors ? { colors: more(Uint8Array, x.colors, colors.get(i)) } : {}) }; }
  for (const p of pairs) { const ia = p.ia.map(k => k + own[p.a]), ib = p.ib.map(k => k + own[p.b]), k = at.get(p.a * n + p.b); if (k == null) matches.push({ a: p.a, b: p.b, ia, ib }); else matches[k] = { ...matches[k], ia: more(Uint32Array, matches[k].ia, ia), ib: more(Uint32Array, matches[k].ib, ib) }; }
}
// the same for every `step`-th frame only, renumbered
export const thinned = (L, step) => { const on = i => i % step === 0, M = m => new Map([...m].filter(([i]) => on(i)).map(([i, v]) => [i / step, v])); return { points: M(L.points), colors: M(L.colors), pairs: L.pairs.filter(p => on(p.a) && on(p.b)).map(p => ({ ...p, a: p.a / step, b: p.b / step })) }; };
