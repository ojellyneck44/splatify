// A splat's picture in the lists, drawn from the splat itself (the owner, 2026-12-22): a row of scans of one person all showed
// the same first frame of the same video. A person's shows the head and shoulders from the front, so the faces can be told apart; anything
// else is shown whole. Runs in the page (phone.js, once the splat is made) and in Node (scripts/dev/thumbs.mjs, for older splats).
import { covariances, renderView } from './mesh.js?v=26';
import { roomStart } from './viewer-controls.js?v=22';
import { lookAt } from './texture.js?v=46';

const W = 480, H = 360;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const eye = k => [0, 1, 2].map(a => -(k.R[a] * k.t[0] + k.R[3 + a] * k.t[1] + k.R[6 + a] * k.t[2]));
const see = (k, P) => { const x = [0, 1, 2].map(r => k.R[3 * r] * P[0] + k.R[3 * r + 1] * P[1] + k.R[3 * r + 2] * P[2] + k.t[r]); return { u: k.f * x[0] / x[2] + k.cx, v: (k.fy ?? k.f) * x[1] / x[2] + k.cy, z: x[2] }; };

// Where the head is, from the head photos kept with the splat: the point nearest the rays through their middles, and its size
// (head.js cuts each photo 1.4 times the head's radius to a side).
export function headOf(faces) {
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0];
  for (const k of faces) {
    const p = [(k.w / 2 - k.cx) / k.f, (k.h / 2 - k.cy) / (k.fy ?? k.f), 1], l = Math.hypot(...p), d = [0, 1, 2].map(a => (k.R[a] * p[0] + k.R[3 + a] * p[1] + k.R[6 + a] * p[2]) / l), C = eye(k);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const m = (r === c ? 1 : 0) - d[r] * d[c]; A[3 * r + c] += m; b[r] += m * C[c]; }
  }
  const [a, d, e, , f, g, , , i] = A, c0 = f * i - g * g, c1 = e * g - d * i, c2 = d * g - e * f, det = a * c0 + d * c1 + e * c2;
  if (!(Math.abs(det) > 1e-9)) return null;
  const c = [(c0 * b[0] + c1 * b[1] + c2 * b[2]) / det, (c1 * b[0] + (a * i - e * e) * b[1] + (d * e - a * g) * b[2]) / det, (c2 * b[0] + (d * e - a * g) * b[1] + (a * f - d * d) * b[2]) / det];
  const rs = faces.map(k => Math.max(k.w, k.h) / 2 * see(k, c).z / (1.4 * k.f)).sort((p, q) => p - q);
  return { c, r: rs[rs.length >> 1] };
}

// a camera kept where it is, its picture narrowed to W x H round (u, v), `half` of its pixels up and down
const frame = (k, u, v, half) => ({ ...k, cx: k.cx - u + half * W / H, cy: k.cy - v + half, w: 2 * half * W / H, h: 2 * half });
// how much a picture of a head looks like its front: the colour of its middle (eyes to mouth) against its top's, and how much of it has
// the colour of skin. From behind both are hair; the difference works for any shade of skin.
function facing({ rgb, w, h, T }) {
  const mean = (x0, x1, y0, y1) => { const m = [0, 0, 0]; let n = 0, skin = 0; for (let y = Math.floor(y0 * h); y < y1 * h; y++) for (let x = Math.floor(x0 * w); x < x1 * w; x++) { const p = y * w + x; if (T[p] > 0.5) continue; const [r, g, b] = [0, 1, 2].map(c => 255 * rgb[3 * p + c]), cb = 128 - 0.169 * r - 0.331 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.419 * g - 0.081 * b; n++; m[0] += r; m[1] += g; m[2] += b; if (cr > 135 && cr < 175 && cb > 80 && cb < 125) skin++; } return n < 12 ? null : { m: m.map(v => v / n), skin: skin / n }; };
  const face = mean(0.42, 0.58, 0.42, 0.62), top = mean(0.42, 0.58, 0.12, 0.3); if (!face) return 0;
  return 0.4 * face.skin + (top ? Math.min(1, Math.hypot(...face.m.map((v, c) => v - top.m[c])) / 150) : 0);
}

// { w, h, rgba } of the splat `s` (mesh.js readSplats) with its view.json, or null when it can't be placed
export function drawThumb(s, view) {
  const cams = view?.cams || [], faces = view?.faces || [];
  if (!cams.length && !(view?.eye && view.target)) return null;
  const ids = []; for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.05) ids.push(i);
  // no head photos kept (older splats): a standing person's box, 1.5 times as tall as it is wide or more (head.js headSphere's rule), has the head at its top
  const b = cams.length && !view.room && view.box, lo = b && (b.floor ?? -b.r), tall = b && b.top - lo, some = Math.max(1, Math.ceil(cams.length / 24));
  const photos = !view.room && faces.length >= 6, head = photos ? headOf(faces) : b && tall >= 3 * b.r ? { c: b.c.map((v, a) => v + b.up[a] * (b.top - 0.08 * tall)), r: 0.11 * tall } : null; let cam;
  if (head) {
    const from = photos ? faces : cams.filter((_, i) => i % some === 0);
    const near = ids.filter(i => Math.hypot(s.pos[3 * i] - head.c[0], s.pos[3 * i + 1] - head.c[1], s.pos[3 * i + 2] - head.c[2]) < 2.5 * head.r), cv = covariances(s, near);
    const at = (k, m) => { const o = see(k, head.c); return frame(k, o.u, o.v, m * k.f * head.r / o.z); };
    // the side that looks most like a front, averaged with its neighbours (a front has it both ways round); ties go to where the filming began
    const E = from.map(k => { const d = eye(k).map((v, a) => v - head.c[a]), l = Math.hypot(...d); return d.map(v => v / l); }), S = from.map(k => facing(renderView(s, near, cv, at(k, 1.15), 96)));
    const up = (u => { const l = Math.hypot(...u); return u.map(v => v / l); })(view.box?.up || view.up || [0, -1, 0]), first = eye(cams[0]).map((v, a) => v - head.c[a]), fl = Math.hypot(...first);
    const level = E.map(e => 1.5 * Math.max(0, Math.abs(dot(e, up)) - 0.3)); // not from high overhead or far below
    const near2 = (q, k) => { let a = 0, w = 0; from.forEach((_, j) => { const g = Math.exp((dot(q, E[j]) - 1) / k); a += g * S[j]; w += g; }); return a / w; }, side = first.map(v => v / fl), sc = from.map((_, i) => near2(E[i], 0.3) - level[i]);
    if (near2(side, 0.12) > 0.45 * Math.max(...from.map((_, i) => near2(E[i], 0.12)))) from.forEach((_, i) => { sc[i] = dot(E[i], side) - level[i]; }); // filming nearly always starts at the face: that side, unless it looks like the back of a head (measured against the best side: 0.34-0.39 from behind, 0.5 and up from the front)
    cam = at(from[sc.indexOf(Math.max(...sc))], 2.1);
  } else if (b) {
    const mid = b.c.map((v, a) => v + b.up[a] * (lo + b.top) / 2), R = Math.max((b.top - lo) / 2, 0.8 * b.r), k = cams[0], o = see(k, mid);
    cam = o.z > 0 ? frame(k, o.u, o.v, 1.25 * k.f * R / o.z) : k;
  } else if (!cams.length) cam = lookAt(view.eye, view.target, view.up || [0, -1, 0], { w: W, h: H, f: 0.9 * W }); // splats from before the cameras were kept: as the viewer opens them
  else if (view.room && roomStart(view)) { const o = roomStart(view); cam = lookAt(o.eye, o.target, view.up, { w: W, h: H, f: 0.75 * W }); // a room as it opens
  } else { const k = cams[0], half = Math.min(k.h / 2, k.w / 2 * H / W); cam = frame(k, k.w / 2, k.h / 2, half); }
  const r = renderView(s, ids, covariances(s, ids), cam, W, { maxRad: 240 }), rgba = new Uint8ClampedArray(4 * r.w * r.h), bg = [23, 21, 19]; // the list's own dark, where the splat has nothing
  for (let p = 0; p < r.w * r.h; p++) { const a = 1 - r.T[p]; for (let c = 0; c < 3; c++) rgba[4 * p + c] = 255 * a * r.rgb[3 * p + c] + (1 - a) * bg[c]; rgba[4 * p + 3] = 255; }
  return { w: r.w, h: r.h, rgba };
}
