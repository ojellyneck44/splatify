// A person filmed in the shade or on an overcast evening came out pale and blue, in navy clothes that are black (the owner, 2026-12-29): the
// phone had balanced its colours for something else. Skin tells: in good light it has clearly less blue than green, whoever's it is (linear
// light, cheeks and brow: 0.65 to 0.94 on five people in good light; 1.07 to 1.14 on the three scans that look cold). A scan whose skin is bluer is
// warmed until it isn't, brightness kept, and what blue was left in its near-blacks goes. Other scans aren't touched.
const COLD = 0.95, GOOD = 0.84, lin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), srgb = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mid = A => A.sort((a, b) => a - b)[A.length >> 1];
const SPOTS = [50, 280, 151, 107, 336, 205, 425]; // cheeks and brow in the 478 points of js/landmarks.js

// The skin's colour (0-255) in one photo: { w, h, rgba }, points from faceLandmarks
export function skinIn({ w, h, rgba }, points) {
  const r = Math.max(2, Math.round(Math.hypot(points[33][0] - points[263][0], points[33][1] - points[263][1]) / 10)), px = [];
  for (const i of SPOTS) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const X = Math.round(points[i][0]) + x, Y = Math.round(points[i][1]) + y; if (X >= 0 && Y >= 0 && X < w && Y < h) px.push(4 * (Y * w + X)); }
  return px.length ? [0, 1, 2].map(k => mid(px.map(o => rgba[o + k]))) : null;
}
// skins: skinIn of several photos -> null when the colour is fine, else { gain: red, green, blue in linear light, black: 0..1, how much of the near-blacks' colour goes }
export function castOf(skins) {
  if (skins.length < 4) return null; const l = [0, 1, 2].map(k => lin(mid(skins.map(s => s[k])) / 255)), bg = l[2] / l[1], rg = l[0] / l[1]; if (!(bg > COLD) || rg < 1.15) return null; // rg: not skin at all
  const t = clamp((bg - COLD) / 0.17, 0, 1), b = Math.max(0.68, (bg - t * (bg - GOOD)) / bg) /* a little cold, a little warmer: all the way turned a grey sky green (Hank, 1.02) */, g = [clamp(1 + t * (1.88 / rg - 1), 1, b ** -0.55), 1, b], y = 0.2126 * g[0] * l[0] + 0.7152 * l[1] + 0.0722 * g[2] * l[2], keep = (0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]) / y;
  return { gain: g.map(v => v * keep), black: 0.7 * clamp((bg - COLD) / 0.1, 0, 1), was: +bg.toFixed(2) };
}
// one colour as shown, 0-1, in place in a at o
// lift (0..1): black cloth raised from 1-3% of white to 5-10%, still black to the eye, so a printer keeps its folds. Off for scans (scripts/dev/warmjob.mjs)
export function warm(a, o, { gain, black, lift = 0 }) {
  let r = lin(clamp(a[o], 0, 1)) * gain[0], g = lin(clamp(a[o + 1], 0, 1)) * gain[1], b = lin(clamp(a[o + 2], 0, 1)) * gain[2]; const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, t = clamp((Y - 0.004) / (0.026 + 0.16 * lift), 0, 1), k = 1 - (lift ? 0.95 : black) * (1 - t * t * (3 - 2 * t)) * clamp((b - r) / (0.15 * Y + 1e-5), 0, 1); // only what's bluish: dark brown hair keeps its brown
  a[o] = srgb(Math.min(1, Y + k * (r - Y))); a[o + 1] = srgb(Math.min(1, Y + k * (g - Y))); a[o + 2] = srgb(Math.min(1, Y + k * (b - Y))); if (lift) { const y = srgb(Math.min(1, Y)), m = 1 + lift * 0.8 * Math.exp(-y / 0.12), add = lift * 0.02 * (1 - y) ** 3; for (let c = 0; c < 3; c++) a[o + c] = Math.min(1, a[o + c] * m + add); }
}
export function warmPixels(d, cast) { // RGBA bytes, in place
  const N = 33, T = new Float32Array(3 * N ** 3), c = [0, 0, 0], q = v => (v / 255) ** 0.5 * (N - 1); // finer steps in the dark
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i += 3) { c[0] = (x / (N - 1)) ** 2; c[1] = (y / (N - 1)) ** 2; c[2] = (z / (N - 1)) ** 2; warm(c, 0, cast); T[i] = 255 * c[0]; T[i + 1] = 255 * c[1]; T[i + 2] = 255 * c[2]; }
  const Q = Float32Array.from({ length: 256 }, (_, v) => q(v)), dx = 3, dy = 3 * N, dz = 3 * N * N;
  for (let p = 0; p < d.length; p += 4) { const x = Q[d[p]], y = Q[d[p + 1]], z = Q[d[p + 2]], X = Math.min(N - 2, x | 0), Y = Math.min(N - 2, y | 0), Z = Math.min(N - 2, z | 0), u = x - X, v = y - Y, w = z - Z, i = X * dx + Y * dy + Z * dz;
    for (let k = 0; k < 3; k++) { const j = i + k, e = (a, b, t) => a + t * (b - a); d[p + k] = e(e(e(T[j], T[j + dx], u), e(T[j + dy], T[j + dy + dx], u), v), e(e(T[j + dz], T[j + dz + dx], u), e(T[j + dz + dy], T[j + dz + dy + dx], u), v), w); } }
}
// a splat's own numbers (isolate.js filterPly), in place: its colour as above, what it changes with the angle by as much
const C0 = 0.28209479177387814;
export function warmSplats(d, n, st, names, cast) {
  const o = [0, 1, 2].map(k => names.indexOf(`f_dc_${k}`)), rest = names.filter(s => /^f_rest_/.test(s)).length / 3, r0 = names.indexOf('f_rest_0'), g = cast.gain.map(v => v ** (1 / 2.4)), c = [0, 0, 0];
  for (let i = 0; i < n; i++) { const p = i * st; for (let k = 0; k < 3; k++) c[k] = 0.5 + C0 * d[p + o[k]]; if (c.some(v => v < 0 || v > 1)) { for (let k = 0; k < 3; k++) d[p + o[k]] = (c[k] * g[k] - 0.5) / C0; } else { warm(c, 0, cast); for (let k = 0; k < 3; k++) d[p + o[k]] = (c[k] - 0.5) / C0; }
    for (let k = 0; k < 3; k++) for (let j = 0; j < rest; j++) d[p + r0 + k * rest + j] *= g[k]; }
}
const pixels = async blob => { const b = await createImageBitmap(blob), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close(); return { c, g, img: g.getImageData(0, 0, c.width, c.height) }; };
// faces: [{ file }] JPEGs of the head -> the cast, or null
export async function castIn(faces) {
  const { faceLandmarks } = await import('./landmarks.js?v=1'), skins = [];
  for (const f of faces) { const { img } = await pixels(f), p = { w: img.width, h: img.height, rgba: img.data }, l = await faceLandmarks(p), s = l && skinIn(p, l.points); if (s) skins.push(s); }
  return castOf(skins);
}
export async function warmJpeg(blob, cast) { const { c, g, img } = await pixels(blob); warmPixels(img.data, cast); g.putImageData(img, 0, 0); return c.convertToBlob({ type: 'image/jpeg', quality: 0.93 }); }
