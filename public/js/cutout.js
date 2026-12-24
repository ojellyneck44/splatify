// Object cut-outs for isolation on computers: U2-Net-p (Apache-2.0, the U2-Net authors; this copy from rembg, MIT) finds
// the main subject in each frame, run in the browser with onnxruntime-web (MIT) on the GPU, or the CPU where the GPU
// can't. 4.6 MB, served by splatify itself (/models) and kept in the browser's cache.
// Each frame's cut-out becomes its training alpha (maskFrames' `cutouts`), intersected with the box so the model can't
// pick something else in the room.
// BiRefNet-lite (MIT, 115 MB) was tried first, 2026-12-02: Chrome on a Mac allows 10 storage buffers per shader and
// onnxruntime builds one of 11 for it; on the CPU it ran out of memory. U2-Net-p fits (0.5 s a frame on the GPU, 1 s CPU).
const ORT_VER = '1.31.1'; export const ORT = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
export const MODEL_URL = '/models/u2netp.onnx';
const SIZE = 320, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225]; // U2-Net-p's input: 320 x 320, ImageNet-normalised

// The model's bytes, from the browser's cache when it has them. onProgress(fraction) while downloading.
export async function modelBytes(url, onProgress) {
  const cache = await caches.open('splatify-models').catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const r = await fetch(url);
  if (!r.ok) throw new Error(`model download failed: ${r.status}`);
  const total = +r.headers.get('content-length') || 0, reader = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; if (total) onProgress?.(got / total); }
  const bytes = new Uint8Array(got); let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  await cache?.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
  return bytes;
}

let loading = null;
export function loadCutout({ url = MODEL_URL, onProgress, cpu = false } = {}) { // cpu: no GPU device of its own (an iPhone loses the tab with two)
  return (loading ??= (async () => {
    const ort = await import(`${ORT}ort.${cpu ? 'wasm' : 'webgpu'}.min.mjs`);
    ort.env.wasm.wasmPaths = ORT;
    // BiRefNet needs 11 storage buffers in a shader; a default WebGPU device allows 10 (the spec's minimum). Hand
    // onnxruntime a device asking for what this GPU really allows (an M-series Mac: far more).
    const adapter = cpu ? null : await navigator.gpu?.requestAdapter?.().catch(() => null);
    if (adapter) {
      const lim = adapter.limits, want = {};
      for (const k of ['maxStorageBuffersPerShaderStage', 'maxStorageBufferBindingSize', 'maxBufferSize', 'maxComputeWorkgroupStorageSize', 'maxComputeInvocationsPerWorkgroup', 'maxComputeWorkgroupSizeX']) if (lim[k]) want[k] = lim[k];
      ort.env.webgpu.device = await adapter.requestDevice({ requiredLimits: want, requiredFeatures: adapter.features.has('shader-f16') ? ['shader-f16'] : [] }).catch(() => undefined);
    }
    const bytes = await modelBytes(url, onProgress);
    let session = cpu ? null : await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] }).catch(() => null), ep = 'webgpu';
    if (session) { // a dry run, so a GPU that can't run it falls back now rather than on the first frame
      const probe = session.inputMetadata?.[0]?.type === 'float16' ? new ort.Tensor('float16', new Uint16Array(3 * SIZE * SIZE), [1, 3, SIZE, SIZE]) : new ort.Tensor('float32', new Float32Array(3 * SIZE * SIZE), [1, 3, SIZE, SIZE]);
      await session.run({ [session.inputNames[0]]: probe }).catch(() => { session = null; });
    }
    if (!session) { session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }); ep = 'wasm'; } // the CPU: slower, but it works
    const meta = session.inputMetadata?.[0], half = meta?.type === 'float16';
    return { ort, session, input: session.inputNames[0], output: session.outputNames[0], half, ep };
  })().catch(e => { loading = null; throw e; }));
}

// float32 -> float16 bits (for a model that takes half-precision input)
const f16 = (() => { const f = new Float32Array(1), u = new Uint32Array(f.buffer); return v => {
  f[0] = v; const x = u[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) return s; if (e >= 31) return s | 0x7c00; return s | (e << 10) | (m >>> 13);
}; })();
const h2f = h => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };

// One cut-out: rgb (Float32, tw x th x 3, 0..1; a negative red marks a no-loss pixel) -> alpha (Uint8, tw x th).
export async function cutout(model, rgb, tw, th) {
  const { ort, session, input, output, half } = model, n = SIZE * SIZE;
  const data = half ? new Uint16Array(3 * n) : new Float32Array(3 * n);
  for (let y = 0; y < SIZE; y++) {
    const sy = Math.min(th - 1, Math.floor((y + 0.5) * th / SIZE));
    for (let x = 0; x < SIZE; x++) {
      const sx = Math.min(tw - 1, Math.floor((x + 0.5) * tw / SIZE)), i = (sy * tw + sx) * 3;
      for (let c = 0; c < 3; c++) { const v = (Math.max(0, rgb[i + c]) - MEAN[c]) / STD[c]; data[c * n + y * SIZE + x] = half ? f16(v) : v; }
    }
  }
  const res = await session.run({ [input]: new ort.Tensor(half ? 'float16' : 'float32', data, [1, 3, SIZE, SIZE]) });
  const out = res[output], od = out.data, oh = out.dims.at(-2), ow = out.dims.at(-1), alpha = new Uint8Array(tw * th);
  const val = out.type === 'float16' ? i => h2f(od[i]) : i => od[i];
  // U2-Net gives a 0..1 map; stretched to its own min..max as rembg does, then sampled bilinearly up to the frame
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < oh * ow; i++) { const v = val(i); if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = hi > lo ? 255 / (hi - lo) : 0;
  for (let y = 0; y < th; y++) {
    const fy = Math.max(0, Math.min(oh - 1, (y + 0.5) * oh / th - 0.5)), y0 = Math.floor(fy), y1 = Math.min(oh - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < tw; x++) {
      const fx = Math.max(0, Math.min(ow - 1, (x + 0.5) * ow / tw - 0.5)), x0 = Math.floor(fx), x1 = Math.min(ow - 1, x0 + 1), wx = fx - x0;
      const v = (val(y0 * ow + x0) * (1 - wx) + val(y0 * ow + x1) * wx) * (1 - wy) + (val(y1 * ow + x0) * (1 - wx) + val(y1 * ow + x1) * wx) * wy;
      alpha[y * tw + x] = Math.max(0, Math.min(255, Math.round((v - lo) * k)));
    }
  }
  out.dispose?.();
  return alpha;
}

// A head crop's cut-out with what its whole frame's cut-out has there too: seen from the side the model takes the head alone
// for the subject and leaves out the shirt, which tore a gap round the collar (2026-12-12). im, k: the crop's frame and
// camera; pim, pk, pa: its whole frame's, with its cut-out.
export function withWhole(a, im, k, pim, pk, pa) {
  const fy = k.fy ?? k.f, pfy = pk.fy ?? pk.f;
  for (let y = 0; y < im.th; y++) {
    const v = Math.floor((((y + 0.5) * im.fh / im.th - k.cy) / fy * pfy + pk.cy) * pim.th / pim.fh); if (v < 0 || v >= pim.th) continue;
    for (let x = 0; x < im.tw; x++) {
      const u = Math.floor((((x + 0.5) * im.fw / im.tw - k.cx) / k.f * pk.f + pk.cx) * pim.tw / pim.fw); if (u < 0 || u >= pim.tw) continue;
      const i = y * im.tw + x, w = pa[v * pim.tw + u]; if (w > a[i]) a[i] = w;
    }
  }
  return a;
}

// Cut-outs for every placed frame, each kept only inside the box's outline (alpha = min of the two).
// Returns { cutouts: alpha per frame index, seconds }. onProgress(done, total).
export async function cutoutFrames(frames, cams, boxAlpha, { url, onProgress, onDownload, cpu } = {}) {
  const model = await loadCutout({ url, onProgress: onDownload, cpu }), t0 = performance.now(), cutouts = [], whole = new Map();
  const CROP = /-head(?=\.\w+$)/, stem = n => (n || '').replace(CROP, '').replace(/\.\w+$/, ''), isCrop = c => CROP.test(frames[c.imgIdx]?.name || '');
  let done = 0;
  for (const c of [...cams.filter(c => !isCrop(c)), ...cams.filter(isCrop)]) { // whole frames first: their crops use them
    const im = frames[c.imgIdx]; if (!im?.rgb) continue;
    const a = await cutout(model, im.rgb, im.tw, im.th), b = boxAlpha?.[c.imgIdx];
    if (b) for (let i = 0; i < a.length; i++) if (b[i] < a[i]) a[i] = b[i];
    if (isCrop(c)) { const p = whole.get(stem(im.name)); if (p) withWhole(a, im, c, frames[p.imgIdx], p, cutouts[p.imgIdx]); } else whole.set(stem(im.name), c);
    cutouts[c.imgIdx] = a;
    onProgress?.(++done, cams.length);
  }
  return { cutouts, seconds: (performance.now() - t0) / 1000, ep: model.ep };
}

// The same for phones: { imgIdx: alpha } for these frames, from js/cutout-worker.js. Gives what it has after `most` ms.
export async function cutoutsApart(frames, cams, { most = 90000, onProgress } = {}) {
  const w = new Worker(new URL('./cutout-worker.js?v=2', import.meta.url), { type: 'module' }), out = {}, end = performance.now() + most; let late, why = null;
  try {
    for (const [n, c] of cams.entries()) {
      const im = frames[c.imgIdx]; if (!im?.rgb) continue;
      const r = await new Promise(ok => { w.onmessage = e => ok(e.data); w.onerror = e => ok({ error: e.message || 'the worker failed' }); late = setTimeout(() => ok({ error: 'too slow' }), Math.max(0, end - performance.now())); w.postMessage({ rgb: im.rgb, tw: im.tw, th: im.th }); });
      clearTimeout(late); if (r.error) { why = r.error; break; }
      out[c.imgIdx] = r.alpha; onProgress?.(n + 1, cams.length);
    }
  } finally { w.terminate(); }
  return { cutouts: out, why };
}
