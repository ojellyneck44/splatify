// Object isolation: keep only the filmed object, without floor, walls or things around it. Works from the camera solve
// alone (no download, any device): the cameras circle the object, so its middle is where they look (walk.js
// lookTarget). "Up" is the phones' own up, averaged round the walk. The floor is the dense layer of sparse points just
// under the object; the object is what stands on it near the middle, and its footprint and height come from those
// points. Every splat outside that space (below the floor, beyond the footprint, above the top) is dropped.
// Poses are OpenCV world-to-camera (x_cam = R·X + t, R row-major), as Splat.js and COLMAP both give them.
import { lookTarget, center, sceneUp } from './walk.js?v=6';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// The space the object takes: { c (middle), up, floor (height of the floor below c, or null), r (footprint radius),
// top (height of its top) }, all relative to c along `up`. null when there's too little to go on.
export function isolationBox(cams, points) {
  if (cams.length < 6 || points.length < 50) return null;
  let c = lookTarget(cams, points);
  const up = sceneUp(cams); // level with the frames' sideways axes (averaging their own up leaned with the phone's tilt)
  const reach = pct(cams.map(k => { const v = sub(center(k), c), h = dot(v, up); return Math.hypot(...sub(v, up.map(u => u * h))); }), 0.5);
  const at = points.map((P, i) => { const v = sub(P, c), h = dot(v, up); return { i, h, r: Math.hypot(...sub(v, up.map(u => u * h))) }; });
  const inner = at.filter(p => p.r < 0.7 * reach); // inside the cameras' circle; walls and the room lie beyond it
  // The floor: the densest thin layer below the middle (bins of 2% of the walk's radius).
  const bin = 0.02 * reach, counts = new Map();
  for (const p of inner) if (p.h < 0) { const k = Math.floor(p.h / bin); counts.set(k, (counts.get(k) || 0) + 1); }
  let floor = null, plane = null, best = 0, peak = 0;
  for (const [k, n] of counts) { const n3 = n + (counts.get(k - 1) || 0) + (counts.get(k + 1) || 0); if (n3 > best) { best = n3; peak = k; } }
  if (best >= 15 && best >= 0.1 * inner.filter(p => p.h < 0).length) { // else no clear floor (held in the air, or a wall)
    const near = inner.filter(p => Math.abs(p.h / bin - (peak + 0.5)) <= 1.5), ring = near.filter(p => p.r > 0.25 * reach);
    const layer = (ring.length >= 15 ? ring : near).map(p => p.h); // the floor away from the object, so its bottom doesn't thicken it
    plane = pct(layer, 0.5); // the floor's own height (feet stand on it)
    floor = pct(layer, 0.5) + 2 * Math.max(pct(layer, 0.84) - pct(layer, 0.5), 0.1 * bin); // its middle, plus twice its thickness
  }
  const lift = 0, onFloor = p => floor == null || p.h > floor + lift;
  const body = inner.filter(p => onFloor(p) && p.r < 0.6 * reach);
  if (body.length < 20) return null;
  // The object is what stays in the middle of the picture all the way round; something standing nearby is in the middle
  // only from a few sides. For each point: the share of cameras (that have it in front) where it falls in the middle 40%
  // of the frame's width (height doesn't count, so a tall subject still qualifies). A portrait iPhone video is only about
  // 35° wide, so this has to come from each camera's own focal length (f, and cx = half the width), not a fixed angle.
  const cell = 0.025 * reach; // a margin round the object
  const views = cams.map(k => ({ C: center(k), f: [k.R[6], k.R[7], k.R[8]], x: [k.R[0], k.R[1], k.R[2]], tanMax: k.f && k.cx ? 0.4 * k.cx / k.f : Math.tan(10 * Math.PI / 180) }));
  const centred = p => {
    const P = points[p.i]; let seen = 0, mid = 0;
    for (const v of views) {
      const d = sub(P, v.C), z = dot(d, v.f); if (z <= 0) continue;
      seen++; if (Math.abs(dot(d, v.x)) <= v.tanMax * z) mid++;
    }
    return seen ? mid / seen : 0;
  };
  const scored = body.map(p => ({ ...p, share: centred(p) }));
  const obj0 = scored.filter(p => p.share >= 0.6), obj = obj0.length >= 20 ? obj0 : body; // nothing centred: keep the rough box
  let r = Math.min(0.6 * reach, 1.1 * pct(obj.map(p => p.r), 0.98) + cell);
  // The cameras' middle can be beside the subject: the owner's mother stood a foot off it, measured nearly as wide as tall, and so got no
  // close-ups of her head (2026-12-24). Measured from the subject's own middle instead, when that's clearly tighter.
  const e = Math.abs(up[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], x = norm(sub(e, up.map(u => u * dot(e, up)))), z = [up[1] * x[2] - up[2] * x[1], up[2] * x[0] - up[0] * x[2], up[0] * x[1] - up[1] * x[0]];
  const flat = obj.map(p => { const v = sub(points[p.i], c); return [dot(v, x), dot(v, z)]; }), mid = [0, 1].map(k => { const a = flat.map(q => q[k]); return (pct(a, 0.02) + pct(a, 0.98)) / 2; });
  const own = 1.1 * pct(flat.map(q => Math.hypot(q[0] - mid[0], q[1] - mid[1])), 0.98) + cell;
  if (own < 0.8 * r) { r = own; c = c.map((v, a) => v + mid[0] * x[a] + mid[1] * z[a]); }
  const top = pct(obj.map(p => p.h), 0.99) + cell;
  return { c, up, floor: floor == null ? null : floor + lift, plane, r, top, reach };
}

// The box to make a 3D model in: the saved one (from the camera solve's points) with its floor checked against the splat's own points,
// the lower of the two kept: the saved box once had Gabe's waist for a floor (2026-12-03). A splat isolated on its own has no
// floor in it at all, so its densest layer was a T-shirt's hem, and every isolated scan's model lost what was below (the user's
// legs, a sneaker's sole; 2026-12-14). With next to nothing round the subject, it ends where its own points do.
export function modelBox(saved, cams, points) {
  const own = isolationBox(cams, points), b = saved || own; if (!b) return null;
  const at = points.map(p => { const v = sub(p, b.c), h = dot(v, b.up); return [h, Math.hypot(...sub(v, b.up.map(u => u * h)))]; }), by = at.filter(p => p[1] < 1.6 * b.r).map(p => p[0]);
  if (by.length >= 50 && at.length - by.length < 0.03 * at.length) return { ...b, floor: pct(by, 0.001), plane: null };
  if (!saved || !own) return b;
  const put = h => (h == null ? null : h + dot(sub(own.c, b.c), b.up)); return { ...b, floor: b.floor == null || own.floor == null ? null : Math.min(b.floor, put(own.floor)), plane: put(own.plane) };
}

// The box to use when every frame has its own cut-out (js/cutout.js): the cut-out already says what's the object, so the box
// only keeps the model off other things in the room. isolationBox is cut to the solid middle, above the grass: on its own it
// took the shoes and the hands off a person whose cut-outs had both (2026-12-12). Here: down to just under the ground,
// and out to arms held wide (half the height), inside 0.6 of the walk.
export function looseBox(box) {
  const base = box.plane ?? box.floor, H = box.top - (base ?? -box.r);
  return { ...box, floor: base == null ? null : base - 0.04 * H, r: Math.max(1.1 * box.r, Math.min(0.6 * box.reach, 0.55 * H)) };
}

// Points the trainer's carving box must reach: the ends of a box (looseBox) and its sides. On its own that box is centred on
// the tracked points, which sit on the chest and head, and it stopped at the shins: Thomas's and the user's feet were
// deleted as they trained (2026-12-12).
export function boxPoints({ c, up, floor, r, top }) {
  const ax = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = norm(sub(ax, up.map(u => u * dot(ax, up)))), e2 = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]], lo = floor ?? -r;
  return [[lo, 0, 0], [top, 0, 0], ...[[r, 0], [-r, 0], [0, r], [0, -r]].map(p => [(lo + top) / 2, ...p])].map(([h, a, b]) => c.map((v, i) => v + h * up[i] + a * e1[i] + b * e2[i]));
}

// Whether to keep each of n splats, given their positions (xyz at offset `o` of every `stride` floats).
export function insideBox(box, xyz, n, stride = 3, o = 0) {
  const keep = new Uint8Array(n), { c, up, floor, r, top } = box;
  for (let i = 0; i < n; i++) {
    const b = i * stride + o, v = [xyz[b] - c[0], xyz[b + 1] - c[1], xyz[b + 2] - c[2]], h = dot(v, up);
    const rr = Math.hypot(v[0] - up[0] * h, v[1] - up[1] * h, v[2] - up[2] * h);
    keep[i] = rr <= r && h <= top && (floor == null || h >= floor) ? 1 : 0;
  }
  return keep;
}

// A float-only binary .ply (as Splat.js exports it) with only the splats inside the box.
export const isolatePly = (blob, box) => filterPly(blob, (data, n, stride, o) => insideBox(box, data, n, stride, o));

// Stray splats: far out (beyond `far` x the walk's radius R from its middle c) and nearly alone (fewer than `min` splats
// in the 3 x 3 x 3 cells of `cell` x R round them). Training leaves a few of these floating in empty space, specks seen
// far off round a room from above (Gabe inside, 2026-12-05); distant houses and walls are dense and stay.
export function strayKeep(xyz, n, stride, o, c, R, { far = 1.5, cell = 0.1, min = 8, out = Infinity } = {}) {
  const h = cell * R, key = (x, y, z) => `${Math.floor(x / h)},${Math.floor(y / h)},${Math.floor(z / h)}`, grid = new Map(), keep = new Uint8Array(n).fill(1);
  for (let i = 0; i < n; i++) { const b = i * stride + o, k = key(xyz[b], xyz[b + 1], xyz[b + 2]); grid.set(k, (grid.get(k) || 0) + 1); }
  for (let i = 0; i < n; i++) {
    const b = i * stride + o, x = xyz[b], y = xyz[b + 1], z = xyz[b + 2];
    const off = Math.hypot(x - c[0], y - c[1], z - c[2]); if (off <= far * R || off > 0.8 * (out || Infinity)) continue; // out: how far the backdrop hangs (js/backdrop.js)
    const gx = Math.floor(x / h), gy = Math.floor(y / h), gz = Math.floor(z / h); let m = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) m += grid.get(`${gx + dx},${gy + dy},${gz + dz}`) || 0;
    if (m - 1 < min) keep[i] = 0;
  }
  return keep;
}
export const dropStrays = (blob, c, R, opts) => filterPly(blob, (data, n, stride, o) => strayKeep(data, n, stride, o, c, R, opts));

// Faint, stretched wisps: low-opacity splats (alpha < 0.10, or alpha < 0.22 with aspect ratio > 3.5) that stack up
// into a fuzzy halo or floating SH ghost shells around silhouettes on soft/noisy footage (e.g. VHS camcorders).
export function wispKeep(data, n, stride, names, { minAlpha = 0.10, wispAlpha = 0.22, maxRatio = 3.5 } = {}) {
  const op = names.indexOf('opacity'), s0 = names.indexOf('scale_0'), s1 = names.indexOf('scale_1'), s2 = names.indexOf('scale_2');
  const keep = new Uint8Array(n).fill(1);
  if (op < 0 || s0 < 0 || s1 < 0 || s2 < 0) return keep;
  for (let i = 0; i < n; i++) {
    const b = i * stride, a = 1 / (1 + Math.exp(-data[b + op]));
    if (a < minAlpha) { keep[i] = 0; continue; }
    if (a < wispAlpha) {
      const a0 = data[b + s0], a1 = data[b + s1], a2 = data[b + s2];
      const rat = Math.exp(Math.max(a0, a1, a2) - Math.min(a0, a1, a2));
      if (rat > maxRatio) keep[i] = 0;
    }
  }
  return keep;
}
export const dropWisps = (blob, opts) => filterPly(blob, (data, n, stride, o, names) => wispKeep(data, n, stride, names, opts));

// A float-only binary .ply with only the splats mask(data, n, stride, xOffset, names) keeps.
export async function filterPly(blob, mask) {
  const buf = await blob.arrayBuffer(), bytes = new Uint8Array(buf), end = new TextDecoder().decode(bytes.subarray(0, 4096)).indexOf('end_header\n') + 11;
  const header = new TextDecoder().decode(bytes.subarray(0, end)), props = header.split('\n').filter(l => l.startsWith('property'));
  if (!props.every(l => l.startsWith('property float '))) throw new Error('filterPly expects a float-only .ply');
  const n = +header.match(/element vertex (\d+)/)[1], stride = props.length, names = props.map(l => l.split(' ').pop());
  const data = new Float32Array(buf.slice(end, end + n * stride * 4)), keep = mask(data, n, stride, names.indexOf('x'), names);
  const kept = keep.reduce((a, b) => a + b, 0), out = new Float32Array(kept * stride);
  for (let i = 0, w = 0; i < n; i++) if (keep[i]) out.set(data.subarray(i * stride, (i + 1) * stride), w++ * stride);
  return { blob: new Blob([header.replace(/element vertex \d+/, `element vertex ${kept}`), out.buffer], { type: 'application/octet-stream' }), kept, of: n };
}

// Masks for training (Splat.js's subject recipe): each placed frame gets the box's outline as its alpha, so the
// trainer treats everything outside as empty (trained transparent against a random background), seeds only from
// points inside, carves a hull from the outlines and kills splats that grow outside it. Call after the cameras are
// placed (and the frames undistorted), before seeding. A computer can pass a model's cut-outs instead (`cutouts`,
// one alpha per frame), which also hides what's behind the object inside the box.
// frames: session.frames (tw x th training pixels, fw x fh feature pixels); cams: recon.cams (f, cx, cy in feature pixels).
// The box's outline in each placed frame: alpha (Uint8, tw x th, 255 inside) per frame index.
export function boxAlphas(frames, cams, box) {
  const { c, up, floor, r, top } = box, bottom = floor ?? -r;
  // two rings (bottom and top) of a cylinder round the up axis
  const ax = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = norm(sub(ax, up.map(u => u * dot(ax, up)))), e2 = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]];
  const ring = [];
  for (const h of [bottom, top]) for (let k = 0; k < 48; k++) {
    const a = k / 48 * 2 * Math.PI, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
    ring.push([0, 1, 2].map(d => c[d] + up[d] * h + e1[d] * ca + e2[d] * sa));
  }
  const out = [];
  for (const cam of cams) {
    const im = frames[cam.imgIdx]; if (!im) continue;
    const { tw, th } = im, sx = tw / im.fw, sy = th / im.fh, { R, t } = cam, fy = cam.fy ?? cam.f, pts = [];
    for (const X of ring) {
      const z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2];
      if (z <= 1e-6) continue;
      pts.push([(cam.f * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0]) / z + cam.cx) * sx, (fy * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1]) / z + cam.cy) * sy]);
    }
    if (pts.length >= 3) out[cam.imgIdx] = fillPolygon(convexHull(pts), tw, th);
  }
  return out;
}

export function maskFrames(frames, cams, box, { guard = 3, cutouts = null } = {}) {
  const alphas = cutouts || boxAlphas(frames, cams, box);
  let done = 0;
  for (const cam of cams) {
    const im = frames[cam.imgIdx], alpha = alphas[cam.imgIdx]; if (!im || !im.rgb || !alpha) continue;
    const { tw, th } = im;
    // guard ring: empty pixels just outside the outline get no loss either way (Splat.js's maskGuard, 3 px)
    let empty = 0;
    for (let i = 0; i < tw * th; i++) if (alpha[i] <= 64) empty++;
    if (guard > 0) for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const i = y * tw + x; if (alpha[i] > 64) continue;
      let near = false;
      for (let dy = -guard; dy <= guard && !near; dy++) for (let dx = -guard; dx <= guard && !near; dx++) {
        const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < tw && yy < th && alpha[yy * tw + xx] > 64) near = true;
      }
      if (near) im.rgb[i * 3] = -1; // the trainer's "no loss" sentinel
    }
    im.alpha = alpha; im.emptyFrac = empty / (tw * th); im.maskedFrac = 0;
    done++;
  }
  return done;
}

// Andrew's monotone chain; points [[x, y]] -> hull in order.
function convexHull(p) {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of s) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of s.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
// A convex polygon filled into a w x h alpha (255 inside).
function fillPolygon(poly, w, h) {
  const a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5; let x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [ax_, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) { const x = ax_ + (yc - ay) / (by - ay) * (bx - ax_); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
    }
    for (let x = Math.max(0, Math.ceil(x0 - 0.5)); x <= Math.min(w - 1, Math.floor(x1 - 0.5)); x++) a[y * w + x] = 255;
  }
  return a;
}
