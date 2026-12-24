// The ground, planted before training (2026-12-12). Bare concrete, grass or boards give COLMAP few points, and where it
// gave none, training left nothing: a black ring in the driveway under the filming path, plain to see from above (the
// user's Splat 7). The ground is one plane near the subject, so it's fitted to the points there are, and where it's bare
// it gets points of its own, each coloured by the frames that saw that spot. A spot the frames disagree about (a sofa or
// a car stands on it, a table's edge) gets none: only ground that was really filmed is added.
import { isolationBox } from './isolate.js?v=12';
import { center } from './walk.js?v=6';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, add = (a, b, k) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const middle = a => a.sort((x, y) => x - y)[a.length >> 1];

// cams: { R, t }, points: [x, y, z]. The plane { n (unit, up), d (n·x = d), c, reach, inliers } or null.
export function fitGround(cams, points) {
  const box = isolationBox(cams, points); if (!box || box.plane == null) return null;
  const { c, up, plane, reach } = box, near = points.filter(p => { const v = sub(p, c), h = dot(v, up), r = Math.hypot(...add(v, up, -h)); return r < 2.2 * reach && Math.abs(h - plane) < 0.05 * reach + 0.12 * r; });
  if (near.length < 60) return null;
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, tol = 0.015 * reach; let best = null;
  const inl = (n, d) => near.filter(p => Math.abs(dot(n, p) - d) < tol);
  for (let k = 0; k < 500; k++) {
    const [a, b, e] = [0, 0, 0].map(() => near[(rnd() * near.length) | 0]); let n = cross(sub(b, a), sub(e, a)); if (Math.hypot(...n) < 1e-9) continue;
    n = unit(n); if (dot(n, up) < 0) n = n.map(v => -v); if (dot(n, up) < 0.97) continue; // within 14° of level: a sloping drive, not a wall
    const d = dot(n, a); let m = 0; for (const p of near) if (Math.abs(dot(n, p) - d) < tol) m++;
    if (!best || m > best.m) best = { n, d, m };
  }
  if (!best || best.m < 50) return null;
  // least squares over its points: height above the plane as a slope in two ground directions
  let { n, d } = best;
  for (let it = 0; it < 3; it++) {
    const P = inl(n, d), u = unit(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), w = cross(n, u), m = [0, 1, 2].map(a => P.reduce((s, p) => s + p[a], 0) / P.length);
    let uu = 0, uw = 0, ww = 0, uh = 0, wh = 0; for (const p of P) { const v = sub(p, m), a = dot(v, u), b = dot(v, w), h = dot(v, n); uu += a * a; uw += a * b; ww += b * b; uh += a * h; wh += b * h; }
    const D = uu * ww - uw * uw; if (!(D > 1e-12)) break; const a = (uh * ww - wh * uw) / D, b = (wh * uu - uh * uw) / D; n = unit(add(add(n, u, -a), w, -b)); d = dot(n, m);
  }
  if (dot(n, up) < 0.96) return null;
  return { n, d, c, up, reach, box, inliers: inl(n, d) };
}

// The bare spots on it: a grid out to `out` times the walk's radius, without those that have a point close by.
export function bareSpots(g, { out = 1.7, step = 1 / 55 } = {}) {
  const s = step * g.reach, u = unit(cross(g.n, Math.abs(g.n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), w = cross(g.n, u), o = add(g.c, g.n, g.d - dot(g.n, g.c)), m = Math.ceil(out * g.reach / s), have = new Set(), spots = [];
  for (const p of g.inliers) { const v = sub(p, o), a = Math.round(dot(v, u) / s), b = Math.round(dot(v, w) / s); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) have.add((a + i) * 4096 + b + j); }
  for (let a = -m; a <= m; a++) for (let b = -m; b <= m; b++) if (a * a + b * b <= m * m && !have.has(a * 4096 + b)) spots.push(add(add(o, u, a * s), w, b * s));
  return spots;
}

// Each spot's colour: what the frames saw there, the subject in the way left out. views: [{ R, t, f, cx, cy, w, h, data (RGBA) }]
// with f, cx, cy in that picture's pixels. Returns [{ X, rgb }].
export function colourSpots(g, spots, views, why = {}) {
  const { box } = g, out = [], body = { c: box.c, up: box.up, r: 1.15 * box.r, lo: box.plane, hi: box.top }, V = views.map(v => ({ ...v, C: center(v) }));
  const blocked = (C, X) => { // the line from the camera to the spot goes through the subject's upright cylinder
    const a = sub(C, body.c), dd = sub(X, C), ah = dot(a, body.up), dh = dot(dd, body.up), p = add(a, body.up, -ah), q = add(dd, body.up, -dh), A = dot(q, q), B = dot(p, q), D = B * B - A * (dot(p, p) - body.r ** 2);
    if (D <= 0 || A < 1e-12) return false; const e = Math.sqrt(D), t0 = Math.max(0, (-B - e) / A), t1 = Math.min(1, (-B + e) / A); if (t0 >= t1) return false;
    const h0 = ah + t0 * dh, h1 = ah + t1 * dh; return Math.max(h0, h1) > body.lo && Math.min(h0, h1) < body.hi;
  };
  for (const X of spots) {
    const r = [], gr = [], b = [];
    for (const v of V) {
      const x = v.R[0] * X[0] + v.R[1] * X[1] + v.R[2] * X[2] + v.t[0], y = v.R[3] * X[0] + v.R[4] * X[1] + v.R[5] * X[2] + v.t[1], z = v.R[6] * X[0] + v.R[7] * X[1] + v.R[8] * X[2] + v.t[2]; if (z <= 0.02 * g.reach) continue;
      const px = v.f * x / z + v.cx, py = v.f * y / z + v.cy; if (px < 2 || py < 2 || px >= v.w - 2 || py >= v.h - 2) continue;
      const e = sub(v.C, X); if (dot(e, g.n) / Math.hypot(...e) < 0.1 || blocked(v.C, X)) continue; // under 6° to the ground: smeared
      const i = 4 * ((py | 0) * v.w + (px | 0)); r.push(v.data[i]); gr.push(v.data[i + 1]); b.push(v.data[i + 2]);
    }
    if (r.length < 2) { why.unseen = (why.unseen || 0) + 1; continue; } // was 4: under the filming path few frames look down, and those spots stayed dark
    const Y = r.map((v, i) => 0.3 * v + 0.6 * gr[i] + 0.1 * b[i]), q = [...Y].sort((x, y) => x - y); if (q[Math.floor(0.8 * q.length)] - q[Math.floor(0.2 * q.length)] > 45) { why.mixed = (why.mixed || 0) + 1; continue; }
    out.push({ X, rgb: [middle(r) / 255, middle(gr) / 255, middle(b) / 255] });
  }
  return out;
}

// files: the frames the cameras are of (by name), straightened. Returns points to add to the solve's, perhaps none.
// Up to 80 of the placed frames, 320 px wide, with their cameras
export async function smallViews(files, cams) {
  const by = new Map(files.map(f => [f.name, f])), views = [], every = Math.max(1, Math.ceil(cams.length / 80));
  for (let i = 0; i < cams.length; i += every) {
    const k = cams[i], f = by.get(k.name); if (!f || /-head\.\w+$/.test(k.name)) continue;
    const bmp = await createImageBitmap(f), w = 320, h = Math.round(320 * bmp.height / bmp.width), q = w / bmp.width, c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h);
    views.push({ R: k.R, t: k.t, f: (k.f ?? k.fx) * q, cx: (k.cx ?? bmp.width / 2) * q, cy: (k.cy ?? bmp.height / 2) * q, w, h, data: x.getImageData(0, 0, w, h).data }); bmp.close();
  }
  return views;
}
export async function plantGround(views, cams, points, log = () => {}) {
  const pts = points.map(p => p.X), g = fitGround(cams, pts); if (!g) { log('ground: no plane found, nothing planted'); return []; }
  const spots = bareSpots(g);
  const why = {}, add = colourSpots(g, spots, views, why);
  log(`ground: ${(Math.acos(Math.min(1, dot(g.n, g.up))) * 180 / Math.PI).toFixed(1)}° off level, ${g.inliers.length} points on it; planted ${add.length} of ${spots.length} bare spots (${why.unseen || 0} not filmed, ${why.mixed || 0} with something on them)`);
  return add;
}
