// Where a person's head is, and a window round it in every frame, for full-resolution head crops: each window is cut
// from the frame at the resolution it was filmed and trained as one more camera (Splat.js crop cameras: the frame's
// pose, its principal point moved by the window's corner). Faces are what people look at first, and in a walk-around
// video the head is small (about 150 px of a 1920 px frame) before the frame is shrunk further for training.
// The head comes from the scan itself: the top of the subject (isolate.js isolationBox), no face detector.
// Poses are OpenCV world-to-camera (x_cam = R·X + t, R row-major), as Splat.js and COLMAP both give them.
import { isolationBox } from './isolate.js?v=3';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// The head as a sphere { C, r } in world units, or null. A standing person's head and hair take about the top 16% of
// their height; its middle is the middle of the subject's points up there, r covers the hair.
export function headSphere(cams, points) {
  const box = isolationBox(cams.map(k => ({ ...k, f: k.f ?? k.fx })), points);
  if (!box) return null;
  const { c, up, r, top } = box;
  const at = points.map(P => { const v = sub(P, c), h = dot(v, up); return { P, h, side: sub(v, mul(up, h)) }; })
    .filter(p => Math.hypot(...p.side) <= r && p.h <= top);
  if (at.length < 30) return null;
  const floor = box.floor ?? median(at.map(p => p.h).sort((x, y) => x - y).slice(0, Math.max(1, at.length >> 6)));
  const H = top - floor;
  if (!(H > 0)) return null;
  const head = at.filter(p => p.h >= top - 0.16 * H);
  if (head.length < 8) return null;
  const side = [0, 1, 2].map(k => median(head.map(p => p.side[k])));
  return { C: add(add(c, side), mul(up, top - 0.08 * H)), r: 0.09 * H, up };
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

// The window's camera: the frame's pose and focal, principal point moved by the window's corner.
export const windowCamera = (k, win, name) => ({ ...k, name, cx: k.cx - win.x0, cy: k.cy - win.y0, w: win.w, h: win.h, crop: true });

// The crops themselves (browser): { files, cams, windows } for frames `files` with solved cameras `cams` (named like the
// files, the form Session.useKnownCameras takes), or null when there's no head to find. Crops are cut at the frame's
// own resolution, so the head trains at the size it was filmed rather than shrunk with the frame. windows (plain data)
// let a run carried on cut the same crops again (cutWindows). On a person's walk: face region 21.6 -> 23.5 dB on held-
// out frames for a computer's chisel, 20.5 -> 22.6 for a phone's stamp, the whole frame no worse (2026-12-02).
export async function headCrops(files, cams, points) {
  const head = headSphere(cams, points);
  if (!head) return null;
  const windows = headWindows(cams, head).map(w => ({ frame: cams[w.i].name, name: cams[w.i].name.replace(/\.\w+$/, '') + '-head.jpg', x0: w.x0, y0: w.y0, w: w.w, h: w.h }));
  const byName = new Map(cams.map(k => [k.name, k]));
  return { files: await cutWindows(files, windows), cams: windows.map(w => windowCamera(byName.get(w.frame), w, w.name)), windows };
}

export async function cutWindows(files, windows) {
  const byName = new Map(files.map(f => [f.name, f])), out = [];
  for (const w of windows) {
    const bmp = await createImageBitmap(byName.get(w.frame), w.x0, w.y0, w.w, w.h), c = new OffscreenCanvas(w.w, w.h);
    c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
    out.push(new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], w.name, { type: 'image/jpeg' }));
  }
  return out;
}
