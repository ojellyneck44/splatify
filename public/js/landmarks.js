// Where the eyes, nose and mouth are in a photo of a face, glasses or not: Google's Face Mesh V2 (MediaPipe, Apache-2.0, converted to ONNX by
// fernandotonon/QtMeshEditor-facemesh-onnx; 4.9 MB, served by splatify), run on the CPU of the user's own device.
import { ORT, modelBytes } from './cutout.js?v=4';
export const FACE_URL = '/models/face-landmarks.onnx';
const N = 256;
let loading = null;
const load = () => (loading ??= (async () => {
  const ort = await import(`${ORT}ort.wasm.min.mjs`); ort.env.wasm.wasmPaths = ORT;
  const session = await ort.InferenceSession.create(await modelBytes(FACE_URL), { executionProviders: ['wasm'] });
  return { ort, session };
})().catch(e => { loading = null; throw e; }));

// img: { w, h, rgba } -> { points: 478 [x, y] in its pixels, sure: 0..1 }, or null when no face is seen in it
export async function faceLandmarks(img) {
  const { ort, session } = await load();
  const look = async ({ x, y, size, turn }) => { // a square of the photo, turned, as the model wants it: 256 x 256 RGB 0..1
    const data = new Float32Array(3 * N * N), c = Math.cos(turn) * size / N, s = Math.sin(turn) * size / N, { w, h, rgba } = img;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = i + 0.5 - N / 2, v = j + 0.5 - N / 2, px = Math.max(0, Math.min(w - 1.001, x + c * u - s * v - 0.5)), py = Math.max(0, Math.min(h - 1.001, y + s * u + c * v - 0.5)), a = Math.floor(px), b = Math.floor(py), fx = px - a, fy = py - b, o = 4 * (b * w + a);
      for (let k = 0; k < 3; k++) data[3 * (j * N + i) + k] = ((rgba[o + k] * (1 - fx) + rgba[o + 4 + k] * fx) * (1 - fy) + (rgba[o + 4 * w + k] * (1 - fx) + rgba[o + 4 * w + 4 + k] * fx) * fy) / 255;
    }
    const out = Object.values(await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, [1, N, N, 3]) })).map(t => t.data), P = out.find(d => d.length === 1434), f = out.filter(d => d.length === 1).map(d => d[0]);
    const points = Array.from({ length: 478 }, (_, i) => { const u = P[3 * i] - N / 2, v = P[3 * i + 1] - N / 2; return [x + c * u - s * v, y + s * u + c * v]; });
    return { points, sure: f[0] < 0 || f[0] > 1 ? 1 / (1 + Math.exp(-f[0])) : f[0] };
  };
  // the head fills the photo (js/head.js's close-ups), its face a little under the middle or over it: the surest of a few squares, then twice more round the face found
  let best = null; for (const size of [0.45, 0.65]) for (const y of [0.35, 0.5, 0.65]) { const r = await look({ x: img.w / 2, y: y * img.h, size: size * img.h, turn: 0 }); if (!best || r.sure > best.sure) best = r; }
  for (let k = 0; k < 2; k++) {
    const p = best.points, xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    best = await look({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: 1.5 * Math.max(x1 - x0, y1 - y0), turn: Math.atan2(p[263][1] - p[33][1], p[263][0] - p[33][0]) });
  }
  return best.sure > 0.5 ? best : null;
}
