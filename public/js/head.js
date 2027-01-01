// Where a person's head is, and a window round it in every frame, for full-resolution head crops: each window is cut
// from the frame at the resolution it was filmed and trained as one more camera (Splat.js crop cameras: the frame's
// pose, its principal point moved by the window's corner). Faces are what people look at first, and in a walk-around
// video the head is small (about 150 px of a 1920 px frame) before the frame is shrunk further for training.
// The head comes from the scan itself: the top of the subject (isolate.js isolationBox), no face detector.
// Poses are OpenCV world-to-camera (x_cam = R·X + t, R row-major), as Splat.js and COLMAP both give them.
import { isolationBox } from './isolate.js?v=13';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// The head as a sphere { C, r } in world units, or null. A standing person's head and hair take about the top 16% of
// their height; its middle is the middle of the subject's points up there, r covers the hair.
// sat: someone sitting (2026-12-29), who is about seven tenths as tall, so their head is more of it, and who may be as wide as tall: only where a
// face was seen in the frames (seated, below).
export function headSphere(cams, points, sat = false) {
  const box = isolationBox(cams.map(k => ({ ...k, f: k.f ?? k.fx })), points);
  if (!box) return null;
  const { c, up, r, top } = box;
  const at = points.map(P => { const v = sub(P, c), h = dot(v, up); return { P, h, side: sub(v, mul(up, h)) }; })
    .filter(p => Math.hypot(...p.side) <= r && p.h <= top);
  if (at.length < 30) return null;
  const floor = box.floor ?? median(at.map(p => p.h).sort((x, y) => x - y).slice(0, Math.max(1, at.length >> 6)));
  const H = top - floor;
  if (!(H > 0)) return null;
  // Only something standing up like a person: at least 1.5 times as tall as it is wide (Thomas, Gabe, Nick and the user
  // stand 1.8 to 2.0; a shoe 1.0, and rooms, cars and furniture are wider than tall). Everything else keeps the plain
  // training it had before head crops (2026-12-06): splatify scans anything, and the top of a shoe isn't a head.
  if (!sat && H < 1.5 * 2 * r) return null;
  const k = sat ? 1.4 : 1, head = at.filter(p => p.h >= top - k * 0.16 * H);
  if (head.length < 8) return null;
  const side = [0, 1, 2].map(k => median(head.map(p => p.side[k])));
  return { C: add(add(c, side), mul(up, top - k * 0.08 * H)), r: k * 0.09 * H, up, ...(sat ? { sat } : {}) };
}

// A window round the head in each camera's image: [{ i, x0, y0, w, h }] for the cameras that see the whole head (its
// middle inside the frame and at least 70% of the window), square, `pad` times the head's radius each side.
// cams: [{ R, t, fx, fy, cx, cy, w, h }] in the frame's pixels.
export function headWindows(cams, head, { pad = 1.4, minPx = 96 } = {}) {
  const out = [];
  cams.forEach((k, i) => {
    const X = [0, 1, 2].map(j => k.R[3 * j] * head.C[0] + k.R[3 * j + 1] * head.C[1] + k.R[3 * j + 2] * head.C[2] + k.t[j]);
    if (X[2] <= 0) return;
    const u = k.fx * X[0] / X[2] + k.cx, v = k.fy * X[1] / X[2] + k.cy, half = pad * k.fx * head.r / X[2];
    if (u < 0 || v < 0 || u >= k.w || v >= k.h || 2 * half < minPx) return;
    const x0 = Math.max(0, Math.round(u - half)), y0 = Math.max(0, Math.round(v - half));
    const x1 = Math.min(k.w, Math.round(u + half)), y1 = Math.min(k.h, Math.round(v + half));
    if ((x1 - x0) * (y1 - y0) < 0.7 * 4 * half * half) return; // the head runs off the frame: not a whole view of it
    out.push({ i, x0, y0, w: x1 - x0, h: y1 - y0 });
  });
  return out;
}

// A window round the whole subject in each camera's image: [{ i, x0, y0, w, h, az }] for the cameras that see at least
// half of it. box: the subject's box (isolate.js isolationBox: c, up, r, floor, top). Its footprint holds the body, not arms
// held out, so the window reaches half the subject's height to each side (arms straight out). az: the camera's angle
// round the subject (radians), to spread photos round it. For a 3D model's texture from the frames as filmed.
export function bodyWindows(cams, box, { minPx = 256 } = {}) {
  const { c, up } = box, floor = box.plane ?? box.floor ?? box.top - 2 * box.r, H = box.top - floor, r = Math.max(box.r, 0.5 * H);
  const a0 = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], ax = (v => mul(v, 1 / Math.hypot(...v)))([up[1] * a0[2] - up[2] * a0[1], up[2] * a0[0] - up[0] * a0[2], up[0] * a0[1] - up[1] * a0[0]]);
  const ay = [up[1] * ax[2] - up[2] * ax[1], up[2] * ax[0] - up[0] * ax[2], up[0] * ax[1] - up[1] * ax[0]];
  // the box as points: two rings (feet, top) and the axis between
  const pts = [];
  for (const h of [floor, (floor + box.top) / 2, box.top]) for (let k = 0; k < 16; k++) { const t = 2 * Math.PI * k / 16; pts.push(add(add(c, mul(up, h)), add(mul(ax, r * Math.cos(t)), mul(ay, r * Math.sin(t))))); }
  const out = [];
  cams.forEach((k, i) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, behind = false;
    for (const P of pts) {
      const X = [0, 1, 2].map(j => k.R[3 * j] * P[0] + k.R[3 * j + 1] * P[1] + k.R[3 * j + 2] * P[2] + k.t[j]);
      if (X[2] <= 0) { behind = true; break; }
      const u = k.fx * X[0] / X[2] + k.cx, v = k.fy * X[1] / X[2] + k.cy;
      x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v);
    }
    if (behind) return;
    // the subject's own height in the frame (feet to top along the middle) mostly inside: a whole view of the body
    const cx = Math.max(0, Math.round(x0)), cy = Math.max(0, Math.round(y0)), cw = Math.min(k.w, Math.round(x1)) - cx, ch = Math.min(k.h, Math.round(y1)) - cy;
    // at least half the subject's height in the frame: a photo only adds detail where it sees, and filmed close indoors
    // most frames cut the feet or the head off (6 of 16 directions kept for Gabe inside at 80%, 2026-12-05)
    if (cw < minPx || ch < minPx || ch < 0.5 * (y1 - y0)) return;
    const C = [0, 1, 2].map(j => -(k.R[j] * k.t[0] + k.R[3 + j] * k.t[1] + k.R[6 + j] * k.t[2])), d = sub(C, c);
    out.push({ i, x0: cx, y0: cy, w: cw, h: ch, az: Math.atan2(dot(d, ay), dot(d, ax)) });
  });
  return out;
}

// The window's camera: the frame's pose and focal, principal point moved by the window's corner.
export const windowCamera = (k, win, name) => ({ ...k, name, cx: k.cx - win.x0, cy: k.cy - win.y0, w: win.w, h: win.h, crop: true });

// The size (longest side, px) whole frames can train at with every head close-up beside them, inside `budget` pixels in all:
// an iPhone finished 37.7 million (Splat 26, 2026-12-22). cams: [{ name, w, h }], close-ups named <frame>-head.jpg.
export function fitSize(cams, max, budget) {
  const isHead = c => /-head\.\w+$/.test(c.name), px = cams.filter(isHead).reduce((t, c) => t + c.w * c.h, 0), full = cams.filter(c => !isHead(c));
  const at1 = full.reduce((t, c) => t + (Math.min(c.w, c.h) / Math.max(c.w, c.h)), 0); // what they come to per px of longest side squared
  return at1 ? Math.max(640, Math.min(max, Math.floor(Math.sqrt(Math.max(0, budget - px) / at1)))) : max;
}

// The crops themselves (browser): { files, cams, windows } for frames `files` with solved cameras `cams` (named like the
// files, the form Session.useKnownCameras takes), or null when there's no head to find. Crops are cut at the frame's
// own resolution, so the head trains at the size it was filmed rather than shrunk with the frame. windows (plain data)
// let a run carried on cut the same crops again (cutWindows). On a person's walk: face region 21.6 -> 23.5 dB on held-
// out frames for a computer's chisel, 20.5 -> 22.6 for a phone's stamp, the whole frame no worse (2026-12-02).
export async function headCrops(files, cams, points, { maxCrops = 0 } = {}) {
  const head = headSphere(cams, points) ?? await seated(files, cams, points);
  if (!head) return null;
  let windows = headWindows(cams, head).map(w => ({ frame: cams[w.i].name, name: cams[w.i].name.replace(/\.\w+$/, '') + '-head.jpg', x0: w.x0, y0: w.y0, w: w.w, h: w.h }));
  // Drop motion-blurred head crops before training: with headMask active, even a few blurry crops smear the face.
  if (windows.length >= 8 && typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
    const byName = new Map(files.map(f => [f.name, f]));
    const scored = await Promise.all(windows.map(async w => ({ w, s: await headFocus(byName.get(w.frame), w).catch(() => 1) })));
    const med = [...scored].map(x => x.s).sort((a, b) => a - b)[scored.length >> 1];
    const sharp = scored.filter(x => x.s >= 0.82 * med).map(x => x.w);
    if (sharp.length >= 6) windows = sharp;
  }
  if (maxCrops > 0 && windows.length > maxCrops) {
    windows = Array.from({ length: maxCrops }, (_, i) => windows[Math.round(i * (windows.length - 1) / (maxCrops - 1))]);
  }
  const byName = new Map(cams.map(k => [k.name, k]));
  return { files: await cutWindows(files, windows), cams: windows.map(w => windowCamera(byName.get(w.frame), w, w.name)), windows, head };
}

// Someone sitting is no taller than wide, as things are, so a face is what tells: seen plainly where the head would be in 3 of up to 16 frames
// from all round (a third of them see the face of whoever sits there).
async function seated(files, cams, points) {
  const head = headSphere(cams, points, true); if (!head || typeof OffscreenCanvas === 'undefined') return null;
  const all = headWindows(cams, head), n = Math.min(16, all.length), byName = new Map(files.map(f => [f.name, f])), jobs = [];
  for (let i = 0; i < n; i++) { const w = all[Math.floor((i + 0.5) * all.length / n)], W = 320, H = Math.round(W * w.h / w.w); jobs.push({ w: W, h: H, rgba: (await cropOf(byName.get(cams[w.i].name), w, W, H)).getContext('2d').getImageData(0, 0, W, H).data }); }
  const { hands } = await import('./hands.js?v=28'), crew = hands(1); // in a worker, gone again after: its memory with it
  try { const L = await crew.all({ fn: 'marks', jobs }); return L.filter((f, i) => faceIn(f, jobs[i].w, jobs[i].h)).length >= 3 ? head : null; } finally { crew.end(); }
}
// a face of the size a head there would have, in the middle of the window
export function faceIn(f, W, H) {
  if (!f || f.sure < 0.9) return false; const xs = f.points.map(p => p[0]), ys = f.points.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), tall = (y1 - y0) / H;
  return tall > 0.2 && tall < 0.75 && Math.abs((x0 + x1) / 2 / W - 0.5) < 0.25 && Math.abs((y0 + y1) / 2 / H - 0.5) < 0.3;
}

// How sharp a window of a frame is (browser): the mean squared Laplacian of its luminance, drawn 320 px wide. Higher is
// sharper; only for comparing windows of one video.
// How sharp the head in a close-up is, whatever stands behind it and however dark it is: its finest detail against its own coarser
// detail, in the middle of the picture. sharpness() over the whole close-up took a head against plain sky for a blurred one: 27 of
// Matthew's 68 were dropped, nearly his whole low lap, where 3 were blurred (2026-12-24).
export function focusOf(L, W, H) {
  const soften = (A, n) => { for (; n--;) { const B = A.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; B[i] = (4 * A[i] + 2 * (A[i - 1] + A[i + 1] + A[i - W] + A[i + W]) + A[i - W - 1] + A[i - W + 1] + A[i + W - 1] + A[i + W + 1]) / 16; } A = B; } return A; };
  const a = soften(L, 2), b = soften(a, 6), r2 = (0.27 * W) ** 2; let fine = 0, mid = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - W / 2) ** 2 + (y - H / 2) ** 2 < r2) { const i = y * W + x; fine += (L[i] - a[i]) ** 2; mid += (a[i] - b[i]) ** 2; }
  return mid > 0 ? Math.sqrt(fine / mid) : 0;
}
async function headFocus(file, w) {
  const W = 320, H = Math.max(8, Math.round(320 * w.h / w.w)), d = (await cropOf(file, w, W, H)).getContext('2d').getImageData(0, 0, W, H).data, L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  return focusOf(L, W, H);
}

export async function sharpness(file, w) {
  const W = 320, H = Math.max(8, Math.round(320 * w.h / w.w)), c = await cropOf(file, w, W, H), g = c.getContext('2d');
  const d = g.getImageData(0, 0, W, H).data, L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  let s = 0; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, l = 4 * L[i] - L[i - 1] - L[i + 1] - L[i - W] - L[i + W]; s += l * l; }
  return s / ((W - 2) * (H - 2));
}

// A window of a frame drawn at outW x outH: the whole frame decoded, then the window drawn from it (outside the frame stays
// black). createImageBitmap(file, x, y, w, h, resize) does it in one step on Chrome, but iPhone Safari's crops came out
// wrong, and with the head left out of whole frames for its crops (Splat.js headMask) the owner's iPhone splats had no face
// and a blur round the head in every view (Splat 20, Splat 21, 2026-12-22).
async function cropOf(file, w, outW, outH) {
  const bmp = await createImageBitmap(file), c = new OffscreenCanvas(outW, outH), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, outW, outH);
  const sx = Math.max(0, w.x0), sy = Math.max(0, w.y0), ex = Math.min(bmp.width, w.x0 + w.w), ey = Math.min(bmp.height, w.y0 + w.h), k = outW / w.w;
  if (ex > sx && ey > sy) g.drawImage(bmp, sx, sy, ex - sx, ey - sy, (sx - w.x0) * k, (sy - w.y0) * k, (ex - sx) * k, (ey - sy) * (outH / w.h));
  bmp.close(); return c;
}

export async function cutWindows(files, windows) {
  const byName = new Map(files.map(f => [f.name, f])), out = [];
  for (const w of windows) {
    const c = await cropOf(byName.get(w.frame), w, w.w, w.h);
    out.push(new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], w.name, { type: 'image/jpeg' }));
  }
  return out;
}
