// iPhones film HDR video (HLG, BT.2020). iPhone Safari's <video> draws those frames as the plain HLG signal, which is
// what the Mac pipeline trained on, while Chrome (desktop and Android) tone-maps them darker and warmer: on the person
// video Chrome's frames were 18.9 levels off the iPhone's on average, and splats scored 3.6 dB lower on the Mac's
// held-out frames (2026-12-02). undoChromeHlg turns Chrome's frame back into the plain signal (4.4 levels off, the
// same two numbers fitted on frames at 3 s and 12 s): sRGB to linear, BT.709 to BT.2020, scale by S, undo an HLG
// OOTF of gamma G, then the HLG curve.
const S = 0.466, G = 1.15, N = 33;
const A = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0114], [0.0164, 0.0880, 0.8956]]; // BT.709 -> BT.2020, linear
const lin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const oetf = e => (e <= 1 / 12 ? Math.sqrt(3 * Math.max(0, e)) : 0.17883277 * Math.log(12 * e - 0.28466892) + 0.55991073);

export function plainHlg(r, g, b) { // 0-1 Chrome colour -> 0-1 HLG signal
  r = lin(r); g = lin(g); b = lin(b);
  const R = A[0][0] * r + A[0][1] * g + A[0][2] * b, Gc = A[1][0] * r + A[1][1] * g + A[1][2] * b, B = A[2][0] * r + A[2][1] * g + A[2][2] * b;
  const Y = Math.max(1e-6, (0.2627 * R + 0.678 * Gc + 0.0593 * B) * S), k = S * Math.pow(Y, (1 - G) / G);
  return [R, Gc, B].map(v => Math.min(1, oetf(v * k)));
}

let lut = null; // N^3 grid of plainHlg, 0-255, read with trilinear interpolation
function table() {
  if (lut) return lut;
  lut = new Float32Array(N * N * N * 3);
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const o = plainHlg(r / (N - 1), g / (N - 1), b / (N - 1)), i = 3 * (r + N * (g + N * b));
    lut[i] = 255 * o[0]; lut[i + 1] = 255 * o[1]; lut[i + 2] = 255 * o[2];
  }
  return lut;
}

export function undoPixels(d) { // RGBA bytes, in place
  const t = table(), f = (N - 1) / 255;
  for (let p = 0; p < d.length; p += 4) {
    const x = d[p] * f, y = d[p + 1] * f, z = d[p + 2] * f;
    const x0 = Math.min(N - 2, x | 0), y0 = Math.min(N - 2, y | 0), z0 = Math.min(N - 2, z | 0), u = x - x0, v = y - y0, w = z - z0;
    const i = 3 * (x0 + N * (y0 + N * z0)), dx = 3, dy = 3 * N, dz = 3 * N * N;
    for (let c = 0; c < 3; c++) {
      const j = i + c;
      const a = t[j] + u * (t[j + dx] - t[j]), b = t[j + dy] + u * (t[j + dy + dx] - t[j + dy]);
      const e = t[j + dz] + u * (t[j + dz + dx] - t[j + dz]), h = t[j + dz + dy] + u * (t[j + dz + dy + dx] - t[j + dz + dy]);
      const lo = a + v * (b - a), hi = e + v * (h - e);
      d[p + c] = lo + w * (hi - lo);
    }
  }
}

// Chromium only (userAgentData is a Chromium API, so it holds when a test poses as an iPhone); Safari needs nothing.
export const tonemapsHlg = () => typeof navigator !== 'undefined' && !!navigator.userAgentData;

export async function isHlg(file) {
  try {
    const MB = await import('/vendor/splatjs-a84620c/vendor/mediabunny.min.mjs');
    const track = await new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) }).getPrimaryVideoTrack();
    return (await track?.getColorSpace())?.transfer === 'hlg';
  } catch { return false; }
}

// A JPEG drawn by Chrome from an HLG video -> the JPEG an iPhone would have made.
export async function undoChromeHlg(jpeg, quality = 0.92) {
  const bmp = await createImageBitmap(jpeg), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d');
  g.drawImage(bmp, 0, 0); bmp.close();
  const img = g.getImageData(0, 0, c.width, c.height);
  undoPixels(img.data); g.putImageData(img, 0, 0);
  return c.convertToBlob({ type: 'image/jpeg', quality });
}
