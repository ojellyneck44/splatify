// Dense starting points from estimated depth. The camera solve only finds 3D points where a surface has texture, so a
// plain white wall behind a person gets none, the trainer starts with nothing there and paints the wall wherever it
// can, some of it as haze in the air round the head (Thomas, 2026-12-03). Depth Anything V2 Small (Apache-2.0,
// onnxruntime-web on the GPU) estimates depth for a few frames; each map is scaled to the solve's own points seen in
// that frame (its output is relative: inverse depth up to a scale and an offset), and every few pixels become a point.
import { modelBytes } from './cutout.js?v=4';
const ORT_VER = '1.31.1', ORT = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
export const DEPTH_MODEL = '/models/depth-anything-v2-small-q4f16.onnx';
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225], SHORT = 518; // the model's own preprocessing; sides a multiple of 14

// 'metric': Depth Anything V2 Metric Indoor Small (Apache-2.0), exported to ONNX with 4-bit weights (MatMulNBits, median
// 1.3% from full precision): distances in metres for rooms (js/roomsolve.js). In two pieces: Pages serves files under 25 MB.
export const METRIC_MODEL = ['/models/da2-metric-indoor-small-q4.onnx.0', '/models/da2-metric-indoor-small-q4.onnx.1'];
const loading = new Map();
const fetchBytes = async urls => { const parts = await Promise.all([].concat(urls).map(u => modelBytes(u))) /* kept in the browser: 27.5 MB came down again on every room */, out = new Uint8Array(parts.reduce((s, p) => s + p.byteLength, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.byteLength; } return out; };
export function loadDepth(url = DEPTH_MODEL) {
  if (url === 'metric') url = METRIC_MODEL;
  const key = [].concat(url).join();
  if (!loading.has(key)) loading.set(key, (async () => {
    const ort = await import(`${ORT}ort.webgpu.min.mjs`);
    ort.env.wasm.wasmPaths = ORT;
    const bytes = await fetchBytes(url);
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu', 'wasm'] });
    return { ort, session, input: session.inputNames[0], output: session.outputNames[0] };
  })().catch(e => { loading.delete(key); throw e; }));
  return loading.get(key);
}

// The metric model's output is metres, through the same steps.
export const estimateMetric = (...a) => estimateDepth(...a);
// Relative inverse depth for one image: { d (Float32, w x h), w, h } at the model's size (short side 518).
export async function estimateDepth(model, bmp) {
  const { ort, session, input, output } = model, k = SHORT / Math.min(bmp.width, bmp.height);
  const w = Math.round(bmp.width * k / 14) * 14, h = Math.round(bmp.height * k / 14) * 14, n = w * h;
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let ch = 0; ch < 3; ch++) data[ch * n + i] = (px[4 * i + ch] / 255 - MEAN[ch]) / STD[ch];
  const out = (await session.run({ [input]: new ort.Tensor('float32', data, [1, 3, h, w]) }))[output];
  const od = out.data, oh = out.dims.at(-2), ow = out.dims.at(-1), d = new Float32Array(ow * oh);
  for (let i = 0; i < d.length; i++) d[i] = Number(od[i]);
  return { d, w: ow, h: oh, rgb: ow === w && oh === h ? px : g.getImageData(0, 0, ow, oh).data };
}

// Fit 1/z = a * d + b to the solve's points seen in this frame (least squares, then again without the worst third).
function fitScale(samples) {
  let s = samples;
  for (let it = 0; it < 3; it++) {
    const n = s.length; if (n < 20) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const [x, y] of s) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const a = (n * sxy - sx * sy) / (n * sxx - sx * sx), b = (sy - a * sx) / n;
    if (!(a > 0)) return null;
    if (it === 2) return { a, b, n };
    const r = s.map(([x, y]) => Math.abs(a * x + b - y)), cut = [...r].sort((p, q) => p - q)[Math.floor(0.66 * n)];
    s = s.filter((_, i) => r[i] <= cut);
  }
}

// files: the frames (as placed: straightened); cams: their cameras ({ name, R, t, f, fy?, cx, cy } in the files' pixels);
// points: the solve's [{ X }]. Returns [{ X, rgb }], one per small cube of space, at most `max`.
// away: a test (x, y, z) => true for where points may go (the background, away from the subject: estimated depth is
// worst at a person's outline, and points there hazed Thomas's head, 2026-12-03); everywhere when absent.
export async function depthPoints(files, cams, points, { frames = 16, stride = 4, max = 60000, away = null, gaps = 0, behind = false, log = () => {}, onProgress = () => {} } = {}) {
  const model = await loadDepth(), byName = new Map(files.map(f => [f.name, f]));
  const usable = cams.filter(c => byName.has(c.name) && !/-head\.jpg$/.test(c.name));
  const pick = usable.length <= frames ? usable : Array.from({ length: frames }, (_, k) => usable[Math.round(k * (usable.length - 1) / (frames - 1))]);
  const out = []; let used = 0;
  for (const [k, cam] of pick.entries()) {
    const bmp = await createImageBitmap(byName.get(cam.name)), W = bmp.width, H = bmp.height;
    const est = await estimateDepth(model, bmp); bmp.close();
    const sx = est.w / W, sy = est.h / H, R = cam.R, t = cam.t, fx = cam.f ?? cam.fx, fy = cam.fy ?? fx; // Splat.js cameras (parseCameras) say fx
    const at = (u, v) => est.d[Math.min(est.h - 1, Math.max(0, Math.round(v * sy - 0.5))) * est.w + Math.min(est.w - 1, Math.max(0, Math.round(u * sx - 0.5)))];
    const samples = []; let zmax = 0;
    // gaps > 0: depth points only where the solve has none, in cells of `gaps` model pixels (a blank wall), so the
    // subject, which the solve covers, keeps the solve's own points (v1 put depth points everywhere and hazed Thomas's head)
    const G = gaps > 0 ? gaps : 0, gw = G ? Math.ceil(est.w / G) : 0, hit = G ? new Uint8Array(gw * Math.ceil(est.h / G)) : null;
    for (const p of points) {
      const [X, Y, Z] = p.X, z = R[6] * X + R[7] * Y + R[8] * Z + t[2]; if (z <= 1e-3) continue;
      const u = fx * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / z + cam.cx, v = fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / z + cam.cy;
      if (u < 0 || v < 0 || u >= W || v >= H) continue;
      samples.push([at(u, v), 1 / z]); if (z > zmax) zmax = z;
      if (G) hit[Math.floor(v * sy / G) * gw + Math.floor(u * sx / G)] = 1;
    }
    const fit = fitScale(samples); onProgress((k + 1) / pick.length);
    // behind: only points farther than half of what the solve saw in this frame (the subject), so a badly scaled blank
    // wall can't land between the camera and the subject (white blobs in front of Thomas, 2026-12-03)
    const zmin = behind && samples.length ? 1 / [...samples.map(x => x[1])].sort((p, q) => p - q)[Math.floor(0.5 * samples.length)] : 0;
    if (!fit) { log(`depth: ${cam.name} skipped (${samples.length} solve points in view)`); continue; }
    used++;
    const C = [0, 1, 2].map(i => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2]));
    for (let y = stride; y < est.h - stride; y += stride) for (let x = stride; x < est.w - stride; x += stride) {
      if (G && hit[Math.floor(y / G) * gw + Math.floor(x / G)]) continue;
      const i = y * est.w + x, dv = est.d[i];
      // an edge (the depth jumps): estimates there smear between near and far, so no point
      const g = Math.max(Math.abs(est.d[i + stride] - est.d[i - stride]), Math.abs(est.d[i + stride * est.w] - est.d[i - stride * est.w]));
      if (g > 0.08 * Math.abs(dv) + 1e-6) continue;
      const inv = fit.a * dv + fit.b; if (!(inv > 0)) continue;
      const z = 1 / inv; if (z > 2 * zmax || z < zmin) continue;
      const u = (x + 0.5) / sx, v = (y + 0.5) / sy, rx = (u - cam.cx) / fx * z, ry = (v - cam.cy) / fy * z;
      const X = [0, 1, 2].map(j => C[j] + R[j] * rx + R[3 + j] * ry + R[6 + j] * z); if (away && !away(X[0], X[1], X[2])) continue;
      out.push({ X, rgb: [est.rgb[4 * i] / 255, est.rgb[4 * i + 1] / 255, est.rgb[4 * i + 2] / 255] });
    }
  }
  // one point per cube, the cube sized so at most `max` remain
  let cell = 0.002; for (const p of points) for (const v of p.X) cell = Math.max(cell, Math.abs(v) / 2000);
  let kept;
  for (;;) {
    const seen = new Map(); kept = [];
    for (const p of out) { const key = p.X.map(v => Math.floor(v / cell)).join(','); if (!seen.has(key)) { seen.set(key, 1); kept.push(p); } }
    if (kept.length <= max) break; cell *= 1.3;
  }
  log(`depth: ${used} of ${pick.length} frames scaled to the solve; ${out.length} points, ${kept.length} after thinning`);
  return kept;
}
