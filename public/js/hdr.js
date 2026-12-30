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

// The HLG signal is not a picture to look at: it's a flat, log-like curve meant to be shown through a display's HDR
// tone mapping, and trained on as it was, splats of videos from the iPhone's own Camera app came out very low in
// contrast and washed out (the user, 2026-12-04). sdrFromHlg makes the picture an SDR screen should show (ITU-R BT.2100
// HLG with the BT.2408 reference: HLG 75% is SDR white): the signal to scene light, the OOTF (gamma 1.2 at 1000 cd/m²),
// 203 cd/m² to white, a soft knee for the highlights above, BT.2020 to BT.709, sRGB.
const B2 = [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]]; // BT.2020 -> BT.709, linear
const ioetf = v => (v <= 0.5 ? v * v / 3 : (Math.exp((v - 0.55991073) / 0.17883277) + 0.28466892) / 12);
const srgb = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
// look: per video (meterLook below), so a bright yard and a lamp-lit room come out lit alike: exp scales the light
// (only ever down), wb the colour (toward the indoor videos' warmth).
export function sdrFromHlg(r, g, b, look = NONE) { // 0-1 HLG signal -> 0-1 sRGB
  const E = [r, g, b].map(ioetf), Ys = Math.max(1e-6, 0.2627 * E[0] + 0.678 * E[1] + 0.0593 * E[2]), k = look.exp * 0.7 * Math.pow(Ys, 0.2) * 1000 / 203; // 0.7: at the reference white the sky and a light grey hoodie in sun blew out (Gabe)
  let c = B2.map((row, i) => Math.max(0, (row[0] * E[0] + row[1] * E[1] + row[2] * E[2]) * k * look.wb[i]));
  if (look.lift) { const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], u = 1 + look.lift * Math.exp(-y / 0.08); c = c.map(v => v * u); } // shadows (faces, dark clothes) given back what exp took
  const Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], K = 0.7; // highlights above 0.7 rolled off toward 1
  if (Y > K) { const Yt = K + (1 - K) * (1 - Math.exp(-(Y - K) / (1 - K))); c = c.map(v => v * Yt / Y); }
  return c.map(v => Math.min(1, srgb(Math.min(1, v))));
}

// Metering, like a camera's: HLG keeps the scene's own light, so with one fixed conversion an overcast yard came out
// about twice as bright in the middle of the picture as a lamp-lit room, cooler and flatter (you, Gabe and Nick outside
// against Gabe, Nick and Thomas inside, 2026-12-05). From the middle of a few frames (where the subject is): the light is
// scaled down to the indoor videos' level when it's brighter (TARGET, the log-average of display light there; never up:
// a dim room stays as filmed), and the colour moves halfway to their warmth (WARM, R:G:B of the light there).
export const NONE = { exp: 1, wb: [1, 1, 1] };
// The middle alone isn't enough: a black shirt filled it on a pale driveway, so the light was hardly turned down and the
// concrete came out near white (the user's Splat 7, 2026-12-12). So the brighter part of the picture below the sky has a
// ceiling too (BRIGHT, its 85th percentile), and the shadows are lifted by part of what that takes. The colour moves
// 0.3 of the way to WARM (was half, which turned the same grey concrete cream).
const TARGET = 0.13, BRIGHT = 0.5, WARM = [1.25, 1, 0.78], MIN_EXP = 0.35;
// samples: [r, g, b] HLG signal triples (0-1) from the middle of the frames
// lower: the same from the whole width below the top third, for the ceiling (the middle when not given)
export function lookFrom(samples, lower = samples) {
  if (!samples.length) return NONE;
  const lin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  let logY = 0; const ch = [0, 0, 0];
  for (const s of samples) {
    const o = sdrFromHlg(s[0], s[1], s[2]).map(lin);
    logY += Math.log(0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2] + 1e-3); for (let k = 0; k < 3; k++) ch[k] += o[k];
  }
  const Y = Math.exp(logY / samples.length), mid = Math.max(0.4, Math.min(1, TARGET / Y));
  let wb = ch.map((v, k) => (WARM[k] / Math.max(1e-6, v / ch[1])) ** 0.3);
  const keep = 0.2126 * wb[0] + 0.7152 * wb[1] + 0.0722 * wb[2]; wb = wb.map(v => v / keep); // colour only, not brightness
  const bright = e => { const a = lower.map(s => { const o = sdrFromHlg(s[0], s[1], s[2], { exp: e, wb }).map(lin); return 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2]; }).sort((x, y) => x - y); return a[Math.floor(0.85 * a.length)]; };
  let exp = mid; while (exp > MIN_EXP && bright(exp) > BRIGHT) exp *= 0.93;
  exp = Math.max(MIN_EXP, exp);
  return { exp: +exp.toFixed(3), wb: wb.map(v => +v.toFixed(3)), lift: +(0.7 * (mid / exp - 1)).toFixed(3) };
}

// iPhone videos picked from Photos arrive already made SDR by iOS (H.264, BT.709: no HLG left to convert), cooler than our own
// conversion on a computer, and with colour left in the blacks: a black shirt came out (0,12,37), dark navy, and a model of it
// blue (the owner's Splat 20, 2026-12-21). sdrLookFrom meters them with the HDR path's colour rule (0.3 of the way to WARM,
// brightness unchanged; exposure left as iOS made it); sdrPixel applies it and takes most of the colour out of near-blacks
// (fully grey by linear Y 0.003 kept 35%, untouched by 0.025: Gabe's navy jeans, Y 0.013, stay navy). On Gabe's yard, Apple's own
// conversion against ours: grass red/blue 1.08 against 1.21; with this 1.19.
const linS = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export function sdrLookFrom(samples) {
  if (!samples.length) return { ...NONE, sdr: true };
  const ch = [0, 0, 0]; for (const v of samples) for (let k = 0; k < 3; k++) ch[k] += linS(v[k]);
  let wb = ch.map((v, k) => (WARM[k] / Math.max(1e-6, v / ch[1])) ** 0.3);
  const keep = 0.2126 * wb[0] + 0.7152 * wb[1] + 0.0722 * wb[2]; wb = wb.map(v => v / keep);
  return { exp: 1, wb: wb.map(v => +v.toFixed(3)), sdr: true };
}
export function sdrPixel(r, g, b, look = NONE) { // 0-1 sRGB -> 0-1 sRGB
  let c = [linS(r), linS(g), linS(b)].map((v, i) => v * look.wb[i]);
  const Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], t = Math.min(1, Math.max(0, (Y - 0.003) / 0.022)), kc = 0.35 + 0.65 * t * t * (3 - 2 * t);
  c = c.map(v => Y + kc * (v - Y));
  return c.map(v => Math.min(1, srgb(Math.min(1, Math.max(0, v)))));
}

// The middle of a few frames (JPEGs as this browser drew them) -> the video's look.
export async function meterLook(jpegs, kind = tonemapsHlg() ? 'chrome' : 'signal') {
  const samples = [], lower = [];
  for (const j of jpegs) {
    const bmp = await createImageBitmap(j), W = 64, H = Math.max(1, Math.round(64 * bmp.height / bmp.width)), c = new OffscreenCanvas(W, H), g = c.getContext('2d');
    g.drawImage(bmp, 0, 0, W, H); bmp.close();
    const d = g.getImageData(0, 0, W, H).data;
    for (let y = Math.floor(H * 0.2); y < H; y++) for (let x = 0; x < W; x++) {
      const p = 4 * (y * W + x), v = [d[p] / 255, d[p + 1] / 255, d[p + 2] / 255];
      const s = kind === 'chrome' ? plainHlg(...v) : v;
      if (y < H * 0.8 && x >= W * 0.25 && x < W * 0.75) samples.push(s);
      if (y > H * 0.35 && (x + y) % 2) lower.push(s);
    }
  }
  return kind === 'sdr' ? sdrLookFrom(samples) : lookFrom(samples, lower);
}

const luts = new Map(); // per kind and look: N^3 grids, 0-255, read with trilinear interpolation: 'chrome' (Chrome's frame -> SDR), 'signal' (HLG signal -> SDR)
function table(kind, look = NONE) {
  const key = `${kind} ${look.exp} ${look.wb} ${look.lift || 0}`;
  if (luts.has(key)) return luts.get(key);
  const lut = new Float32Array(N * N * N * 3);
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const x = [r / (N - 1), g / (N - 1), b / (N - 1)], o = kind === 'sdr' ? sdrPixel(...x, look) : sdrFromHlg(...(kind === 'chrome' ? plainHlg(...x) : x), look), i = 3 * (r + N * (g + N * b));
    lut[i] = 255 * o[0]; lut[i + 1] = 255 * o[1]; lut[i + 2] = 255 * o[2];
  }
  luts.set(key, lut); return lut;
}

// RGBA bytes, in place: a frame of HLG video as Chrome drew it ('chrome') or as the plain signal (Safari) -> SDR
export function undoPixels(d, kind = 'chrome', look = NONE) {
  const t = table(kind, look), f = (N - 1) / 255;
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

export async function isHlg(file) { return (await videoTransfer(file)) === 'hlg'; }
// Whether iOS wrote this file: a video sent from an iPhone and scanned on a computer has the same colours as one picked on the phone, blue
// blacks with them (a black hoverboard was (6,15,40), and trousers came out navy, 2026-12-29). Its tracks are named "Core Media Video"; one
// recorded in the browser (brand iso5) is drawn from the camera itself and hasn't that cast.
export async function madeByIos(file) {
  try {
    const text = async (a, b) => new TextDecoder('latin1').decode(await file.slice(Math.max(0, a), b).arrayBuffer()), head = await text(0, 2e6), brand = head.slice(4, 8) === 'ftyp' ? head.slice(8, 12) : '';
    return /^(mp42|qt {2})$/.test(brand) && (head.includes('Core Media Video') || (await text(file.size - 4e6, file.size)).includes('Core Media Video'));
  } catch { return false; }
}
// The video's transfer curve ('hlg', 'pq', 'bt709', …) or null. Android phones that film HDR mostly use PQ (HDR10), which
// browsers tone-map themselves when drawing it: it's logged with the run, not converted here.
export async function videoTransfer(file) {
  try {
    const MB = await import('/vendor/splatjs-a84620c/vendor/mediabunny.min.mjs');
    const track = await new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) }).getPrimaryVideoTrack();
    return (await track?.getColorSpace())?.transfer ?? null;
  } catch { return null; }
}

// A JPEG of a frame of HLG video (as this browser drew it) -> the SDR picture it shows.
export async function undoChromeHlg(jpeg, quality = 0.92, look = NONE, kind = tonemapsHlg() ? 'chrome' : 'signal') {
  const bmp = await createImageBitmap(jpeg), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d');
  g.drawImage(bmp, 0, 0); bmp.close();
  const img = g.getImageData(0, 0, c.width, c.height);
  undoPixels(img.data, kind, look); g.putImageData(img, 0, 0);
  return c.convertToBlob({ type: 'image/jpeg', quality });
}
