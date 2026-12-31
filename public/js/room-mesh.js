// A room as a model to print: like a doll's house, its floor and walls solid with flat outsides, open at the top, with what
// stands in it. js/mesh.js makes a subject, seen from outside; a room is seen from inside, so it's made the other way round:
// a solid block the size of the room, with every place the filming cameras saw through taken out of it. What no camera saw
// (inside a cabinet, behind a sofa) stays solid, which is how a print wants it, and the result is always one closed piece.
// The walls come from the camera solve (js/room.js), since a splat's own depth of a plain wall is up to half a metre out.
import { houseMesh, outsideHouse } from './house.js?v=61';
import { blur3, covariances, renderView, surfaceNets, taubin, largestPiece, windsOutward } from './mesh.js?v=45';
import { wellComposed } from './print.js?v=10';
import { wallSpots, standing, grids } from './room.js?v=15';
import { straighten } from './roomsolve.js?v=29';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// the solve's floor plan (js/roomsolve.js floorPlan): at(P) whether world point P stands in its open space, and the corners of that space
function openOf(p) {
  const v = new Uint8Array(p.nx * p.nz); let o = 0, cur = 0; for (const r of p.open) { v.fill(cur, o, o + r); o += r; cur = 1 - cur; }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < v.length; i++) if (v[i]) { const x = i % p.nx, z = (i - x) / p.nx; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const pt = (x, z) => [0, 1, 2].map(k => p.a[k] * (p.x0 + x * p.cell) + p.b[k] * (p.z0 + z * p.cell) + p.up[k] * p.floor), m = 6;
  return { at: P => { const x = Math.floor((dot(P, p.a) - p.x0) / p.cell), z = Math.floor((dot(P, p.b) - p.z0) / p.cell); return x < 0 || z < 0 || x >= p.nx || z >= p.nz ? 0 : v[x + z * p.nx]; },
    corners: [pt(x0 - m, z0 - m), pt(x1 + m, z0 - m), pt(x0 - m, z1 + m), pt(x1 + m, z1 + m)] };
}

const apart = (a, o, c) => Math.max(Math.abs(a[o] - c[0]), Math.abs(a[o + 1] - c[1]), Math.abs(a[o + 2] - c[2]));
// Each filming camera's drawing of the splat, at most `size` pixels on its long side.
// 240 of them held 1.1 GB, and an iPhone closed the page (2026-12-24): colours at half precision, and nothing kept that no one reads. lean: a phone's.
export const LEAN = { size: 480 }; // smaller, not fewer: with 120 views stretches of wall came out open
const Half = globalThis.Float16Array || Float32Array;
export function roomViews(s, cams, { size = 640, onProgress = () => {} } = {}) {
  const ids = []; for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.35) ids.push(i);
  const cov = covariances(s, ids);
  return cams.map((c, n) => { const k = size / Math.max(c.w, c.h), w = Math.round(c.w * k), m = renderView(s, ids, cov, { R: c.R, t: c.t, f: c.f * k, fy: (c.fy ?? c.f) * k, cx: c.cx * k, cy: c.cy * k, w, h: c.h * k }, w, { opaque: 0.5, maxRad: size / 14 }); onProgress((n + 1) / cams.length); m.rgb = Half.from(m.rgb); delete m.T; return m; });
}

// A view's depth with the places measured by matching frames (js/stereo.js, x y z ...) put in: each covers the pixels about it, the nearest
// wins, and the splat's own depth stays where there's none, or where the nearest is a different thing (a gap in what's in front).
function measured(m, cloud, size) {
  const { w, h, R, t } = m, z = new Float32Array(w * h).fill(Infinity), sum = new Float32Array(w * h), n = new Float32Array(w * h), out = m.depth.slice(), gap = cloud.cell * 0.75;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < cloud.pos.length; i += 3) { // the nearest first, then the average of what lies with it: the nearest alone stood 7 mm proud of a sofa
    const X = cloud.pos[i], Y = cloud.pos[i + 1], Z = cloud.pos[i + 2], d = R[6] * X + R[7] * Y + R[8] * Z + t[2]; if (d < 0.01 * size) continue;
    const u = m.fx * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / d + m.cx, v = m.fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / d + m.cy, r = Math.min(6, Math.max(0.5, m.fx * gap / d)); if (u < -r || v < -r || u > w + r || v > h + r) continue;
    for (let y = Math.max(0, Math.floor(v - r)); y <= Math.min(h - 1, Math.floor(v + r)); y++) for (let x = Math.max(0, Math.floor(u - r)); x <= Math.min(w - 1, Math.floor(u + r)); x++) {
      const p = y * w + x; if (!pass) { if (d < z[p]) z[p] = d; } else if (d < z[p] + 3 * cloud.cell) { const k = Math.exp(-2 * ((x + 0.5 - u) ** 2 + (y + 0.5 - v) ** 2) / (r * r)); sum[p] += k / d; n[p] += k; }
    }
  }
  for (let p = 0; p < z.length; p++) { z[p] = n[p] ? n[p] / sum[p] : 0; if (z[p] && Math.abs(z[p] - out[p]) < 0.05 * size) out[p] = z[p]; else z[p] = 0; }
  return spread(m, z, out);
}

// Between measured places the surface carries on, evenly, up to where the colour changes: 1 / depth of a flat thing is linear across a
// picture, so evening that out spans a gap in a cabinet's side or a cushion as it should. What's far from any keeps near to the splat's own depth.
export function spread({ w, h, rgb }, known, guess, { tie = 0.0005, edge = 0.05, rounds = 40 } = {}) {
  const L = [{ w, h, c: rgb, k: known.map(z => (z > 0 ? 1 / z : 0)), g: guess.map(z => (z > 0 ? 1 / z : 0)) }];
  while (Math.min(L.at(-1).w, L.at(-1).h) > 24) { const a = L.at(-1), W = a.w >> 1, H = a.h >> 1, b = { w: W, h: H, c: new Float32Array(3 * W * H), k: new Float32Array(W * H), g: new Float32Array(W * H) }; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * W + x; let n = 0, K = 0, m = 0, G = 0; for (const q of [2 * y * a.w + 2 * x, 2 * y * a.w + 2 * x + 1, (2 * y + 1) * a.w + 2 * x, (2 * y + 1) * a.w + 2 * x + 1]) { for (let i = 0; i < 3; i++) b.c[3 * o + i] += a.c[3 * q + i] / 4; if (a.k[q]) { n++; K += a.k[q]; } if (a.g[q]) { m++; G += a.g[q]; } } if (n) b.k[o] = K / n; if (m) b.g[o] = G / m; } L.push(b); }
  let up = null;
  for (let l = L.length - 1; l >= 0; l--) {
    const { w: W, h: H, c, k, g } = L[l], v = new Float32Array(W * H), t = tie * 4 ** l, across = new Float32Array(W * H), down = new Float32Array(W * H), near = (p, q) => Math.exp(-Math.max(Math.abs(c[3 * p] - c[3 * q]), Math.abs(c[3 * p + 1] - c[3 * q + 1]), Math.abs(c[3 * p + 2] - c[3 * q + 2])) / edge) + 1e-5;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; v[p] = k[p] || (up ? up.v[Math.min(up.h - 1, y >> 1) * up.w + Math.min(up.w - 1, x >> 1)] : g[p]); if (x < W - 1) across[p] = near(p, p + 1); if (y < H - 1) down[p] = near(p, p + W); }
    for (let r = 0; r < rounds; r++) for (let odd = 0; odd < 2; odd++) for (let y = 0; y < H; y++) for (let x = (y + odd) & 1; x < W; x += 2) { const p = y * W + x; if (k[p]) continue; let s = g[p] ? t : 0, a = s * g[p]; if (x > 0) { s += across[p - 1]; a += across[p - 1] * v[p - 1]; } if (x < W - 1) { s += across[p]; a += across[p] * v[p + 1]; } if (y > 0) { s += down[p - W]; a += down[p - W] * v[p - W]; } if (y < H - 1) { s += down[p]; a += down[p] * v[p + W]; } if (s > 0) v[p] += 1.5 * (a / s - v[p]); }
    up = { w: W, h: H, v };
  }
  return up.v.map((x, p) => (x > 0 ? 1 / x : guess[p]));
}

// shape: { ax, planes, size, points: [x, y, z, err, ...], cloud? } (view.json `shape`; cloud: { pos, cell }, js/stereo.js, points.bin). res: cells along the longest side. wall: the
// walls' and floor's thickness, as a share of the room's height. Returns { positions, colors, indices, cell, outward, room }.
export function roomMesh(maps, shape, { res = 300, wall = 0.03, smooth = 3, even = 1.3, floorPlan = false, massing = false, post = null, keep = false, /* the grid too, for js/room-pieces.js */ onProgress = () => {} } = {}) {
  if (shape.house) return houseMesh(shape, { surfaceNets, windsOutward }, { res, wall, floorPlan, massing, post, keep, onProgress });
  let { cloud } = shape; const { ax, planes, size } = shape, n = shape.points.length / 4, pts = Array.from({ length: n }, (_, i) => shape.points.slice(4 * i, 4 * i + 3)), err = Array.from({ length: n }, (_, i) => shape.points[4 * i + 3]);
  const guesses = [], { spots, ends, cell } = wallSpots(shape, pts, err, maps, { near: guesses }), at = (a, b) => planes.findIndex(p => p.axis === a && p.side === b);
  // the confirmed bare places, looked up by plane and cell
  const G = grids(planes, ends, cell);
  for (const s of guesses.concat(spots)) G[s.plane].on[s.j * G[s.plane].na + s.i] = s;
  if (cloud) { // a rug is no bare floor: spots standing in front of it, six or more together
    standing(planes, G, ends, cell, ax, cloud, size).forEach((on, k) => { const up = new Set([...on].filter(([, d]) => d > 0.0022 * size).map(v => v[0])), na = G[k].na; for (const o of up) { const q = [o]; up.delete(o); for (let i = 0; i < q.length; i++) for (const j of [q[i] - 1, q[i] + 1, q[i] - na, q[i] + na]) if (up.delete(j)) q.push(j); if (q.length >= 6) for (const j of q) G[k].on[j] = undefined; } });
    const pos = cloud.pos.slice(); // and what was measured on a bare place a little out (a plain wall is hard to match) is put on it
    for (let i = 0; i < pos.length; i += 3) { const q = ax.map(a => a[0] * pos[i] + a[1] * pos[i + 1] + a[2] * pos[i + 2]); planes.forEach((p, k) => { const d = p.side * (p.at - q[p.axis]), g = G[k]; if (Math.abs(d) > 0.01 * size) return; const x = Math.floor((q[g.a] - ends[g.a][0]) / cell), y = Math.floor((q[g.b] - ends[g.b][0]) / cell), s = x >= 0 && y >= 0 && x < g.na && y < g.nb && g.on[y * g.na + x]; if (s && !s.guess) for (let c = 0; c < 3; c++) pos[i + c] += p.side * d * ax[p.axis][c]; }); }
    cloud = { ...cloud, pos };
  }
  // 1. each view's depth, with the wall's own where the view shows bare wall
  let views = maps.map(m => {
    const C = [0, 1, 2].map(a => -(m.R[a] * m.t[0] + m.R[3 + a] * m.t[1] + m.R[6 + a] * m.t[2])), c = ax.map(a => dot(a, C)), M = ax.map(a => [dot(m.R.slice(0, 3), a), dot(m.R.slice(3, 6), a), dot(m.R.slice(6, 9), a)]), depth = m.depth.slice(), sure = new Uint8Array(depth.length); // M: camera direction -> room's
    if (cloud) { const md = measured(m, cloud, size); for (let o = 0; o < depth.length; o++) if (md[o] > 0) depth[o] = md[o]; }
    const b = m.w / 24, near = new Float32Array(24 * Math.ceil(m.h / b)).fill(Infinity); for (let i = 0; i < n; i++) { if (err[i] > 0.008 * size) continue; const X = pts[i], z = m.R[6] * X[0] + m.R[7] * X[1] + m.R[8] * X[2] + m.t[2]; if (z <= 0) continue; const u = Math.floor((m.fx * (m.R[0] * X[0] + m.R[1] * X[1] + m.R[2] * X[2] + m.t[0]) / z + m.cx) / b), v = Math.floor((m.fy * (m.R[3] * X[0] + m.R[4] * X[1] + m.R[5] * X[2] + m.t[1]) / z + m.cy) / b); if (u >= 0 && u < 24 && v >= 0 && 24 * v + u < near.length) near[24 * v + u] = Math.min(near[24 * v + u], z); }
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const d = [(x + 0.5 - m.cx) / m.fx, (y + 0.5 - m.cy) / m.fy, 1], r = M.map(q => q[0] * d[0] + q[1] * d[1] + q[2]); let z = Infinity, k = -1;
      planes.forEach((p, i) => { if (p.side * r[p.axis] > 1e-6) { const t = (p.at - c[p.axis]) / r[p.axis]; if (t > 0 && t < z) { z = t; k = i; } } }); if (k < 0) continue;
      const g = G[k], i = Math.floor((c[g.a] + z * r[g.a] - ends[g.a][0]) / cell), j = Math.floor((c[g.b] + z * r[g.b] - ends[g.b][0]) / cell); if (i < 0 || j < 0 || i >= g.na || j >= g.nb) continue;
      const s = g.on[j * g.na + i], o = y * m.w + x; if (!s || Math.max(Math.abs(m.rgb[3 * o] - s.rgb[0]), Math.abs(m.rgb[3 * o + 1] - s.rgb[1]), Math.abs(m.rgb[3 * o + 2] - s.rgb[2])) > 0.09) continue;
      if (s.guess && (apart(m.rgb, 3 * o, s.rgb) > 0.06 || !m.depth[o] || z - m.depth[o] > 0.06 * size)) continue;
      if (near[24 * Math.floor(y / b) + Math.floor(x / b)] < z - 0.04 * size) continue; depth[o] = z; sure[o] = 1;
    }
    return { ...m, depth, sure, c, M };
  });
  onProgress(0.2);
  // a floor plan reaches past the six planes' box to every place filmed from (and a margin to see from there): the planes of a whole house
  // walk often stand inside it, and the plan was cut off straight where they did
  // With the solve's own plan (js/roomsolve.js floorPlan, made from depth, so walls the splat sees through still stop it), the box covers it.
  const plan = floorPlan && shape.plan ? openOf(shape.plan) : null;
  if (plan) for (const a of [0, 2]) { const c = plan.corners.map(p => dot(ax[a], p)); ends[a] = [Math.min(ends[a][0], Math.min(...c)), Math.max(ends[a][1], Math.max(...c))]; }
  else if (floorPlan) for (const a of [0, 2]) { const c = views.map(v => v.c[a]); ends[a] = [Math.min(ends[a][0], Math.min(...c) - 0.15 * size), Math.max(ends[a][1], Math.max(...c) + 0.15 * size)]; }
  // 2. the block, along the room's own directions, and how far each place in it is from the surface the views saw
  const T = wall * (ends[1][1] - ends[1][0]), lo0 = [ends[0][0] - T, ends[1][0] - T, ends[2][0] - T], top = ends[1][1] - 0.028 * size, // below the ceiling by enough that none of it hangs on at the rim
     hi0 = [ends[0][1] + T, top, ends[2][1] + T], h = Math.max(...hi0.map((v, a) => v - lo0[a])) / res, lo = lo0.map(v => v - 2.5 * h), [NX, NY, NZ] = hi0.map((v, a) => Math.ceil((v - lo[a]) / h) + 3), NXY = NX * NY, tau = 3 * h, deep = Math.max(tau, 0.02 * size), vote = new Float32Array(views.length), field = new Float32Array(NXY * NZ), seen = new Uint8Array(NXY * NZ), room = new Float32Array(NXY * NZ);
  for (let zi = 0; zi < NZ; zi++) {
    for (let yi = 0; yi < NY; yi++) for (let xi = 0; xi < NX; xi++) {
      const X = lo[0] + xi * h, Y = lo[1] + yi * h, Z = lo[2] + zi * h, box = Math.min(X - lo0[0], hi0[0] - X, Y - lo0[1], hi0[1] - Y, Z - lo0[2], hi0[2] - Z); // how deep in the block
      let f = tau, known = 0; const R3 = [X, Y, Z], into = Math.min(...[0, 1, 2].map(k => Math.min(R3[k] - ends[k][0], k === 1 ? Infinity : ends[k][1] - R3[k]))); // how far into the room, under 0 in its walls and floor
      if (box > -h && into > -2 * h) { let w = 0;
        for (const v of views) {
          const dx = X - v.c[0], dy = Y - v.c[1], dz = Z - v.c[2], z = v.M[0][2] * dx + v.M[1][2] * dy + v.M[2][2] * dz; if (z < 1e-3) continue;
          const u = v.fx * (v.M[0][0] * dx + v.M[1][0] * dy + v.M[2][0] * dz) / z + v.cx, q = v.fy * (v.M[0][1] * dx + v.M[1][1] * dy + v.M[2][1] * dz) / z + v.cy; if (u < 0 || q < 0 || u >= v.w || q >= v.h) continue;
          const o = (q | 0) * v.w + (u | 0), d = v.depth[o]; if (!d) continue; const e = d - z; if (e < -deep) continue; // well behind what this view sees: it can't tell
          vote[w++] = Math.max(-tau, Math.min(e, tau));
        }
        if (w >= 3) { // three at least, or lumps are left where one or two looked past something; the middle vote: an average let three views that took a table for the floor behind it outweigh thirty that saw it
          const V = vote.subarray(0, w).sort(); f = -(V[(w - 1) >> 1] + V[w >> 1]) / 2; known = 1; }
        // by a bare wall, the wall itself: a cell that the fused depths put in the open or at the wall takes its distance to it
        if (Math.abs(into) < 2.5 * h && f < 1.5 * h) planes.forEach((pl, k) => { const dd = pl.side * (pl.at - R3[pl.axis]); if (Math.abs(dd) > 2.5 * h) return; const g = G[k], s = g.on[Math.floor((R3[g.b] - ends[g.b][0]) / cell) * g.na + Math.floor((R3[g.a] - ends[g.a][0]) / cell)]; if (s && R3[g.a] >= ends[g.a][0] && R3[g.a] < ends[g.a][1]) { f = -dd; known = 1; } });
      }
      // what's beyond the walls is wall, and the room ends there: a window or a doorway prints as a panel in it
      f = into < 0 ? Math.max(f, -into) : f;
      const c = xi + yi * NX + zi * NXY; field[c] = Math.min(f, box); seen[c] = known || into <= 0 ? 1 : 0; room[c] = into;
    }
    onProgress(0.2 + 0.6 * (zi + 1) / NZ);
  }
  if (!floorPlan) views = null; // hundreds of MB, not needed again
  // strip isolated mid-air floater blobs before extruding things down to the floor (otherwise a floating cloud becomes a floor-to-ceiling pillar)
  joinUp({ field, NX, NY, NZ, h }, 1.2e-4 * field.length, 0, 0);
  // things stand on the floor: from the top down, a place no view saw is empty until something solid is met, and solid under it
  for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) { let empty = true; for (let yi = NY - 1; yi >= 0; yi--) { const c = xi + yi * NX + zi * NXY; if (seen[c]) empty = field[c] <= 0 || lo[1] + yi * h > hi0[1]; else if (empty) field[c] = -Math.min(tau, room[c]); } }
  // Massing (2026-12-21): what stands in the room as solid blocks on the floor, for a one-colour print. Carved from the views, a sofa
  // or a cabinet came out as a thin shell with holes and spikes (the owner's living-room loop): each column inside the walls instead
  // takes the top of what stands there (up to three quarters of the room's height), a 5x5 median of those tops (no spikes), nothing
  // under 4 cm or smaller than ~0.04 m² of floor, and is solid from the floor to it. Walls and floor stay as carved.
  let things = null;
  if (massing && !floorPlan) {
    const floorY = ends[1][0], roomH = hi0[1] - floorY, yMax = floorY + 0.75 * roomH, NXZ = NX * NZ, top = new Float32Array(NXZ), inside = new Uint8Array(NXZ), rim = []; // rim: right at a wall, too near it to tell a thing from the wall's own roughness
    for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) {
      const c2 = xi + zi * NX, mid = xi + Math.min(NY - 1, Math.max(0, Math.round((floorY + 0.5 * roomH - lo[1]) / h))) * NX + zi * NXY; if (!(room[mid] > 2 * h)) { if (room[mid] > 0) rim.push(c2); continue; } inside[c2] = 1;
      for (let yi = Math.min(NY - 1, Math.floor((yMax - lo[1]) / h)); yi >= 0; yi--) { const Y = lo[1] + yi * h; if (Y <= floorY) break; if (field[xi + yi * NX + zi * NXY] > 0) { top[c2] = Y - floorY; break; } }
    }
    let med = top; const win = [];
    for (let pass = 0; pass < (massing.passes ?? 2); pass++) { const src = med, out = new Float32Array(NXZ); for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) { const c2 = xi + zi * NX; if (!inside[c2]) continue; win.length = 0; for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const x = xi + dx, z = zi + dz; if (x >= 0 && z >= 0 && x < NX && z < NZ && inside[x + z * NX]) win.push(src[x + z * NX]); } win.sort((a, b) => a - b); out[c2] = win[win.length >> 1]; } med = out; }
    const found = furniture(med, NX, NZ, h * 2.5 / roomH, roomH / 2.5), choice = massing.things || {}, how = t => picked.get(t.id) ?? (t.wall ? 'in' : choice.all ?? 'in'), picked = new Map(); // a choice goes with its place: another print size has other cells, and the numbers move
    for (let k = 0, left = rim; k < 6 && left.length; k++) { const now = []; left = left.filter(c => { const j = [c + 1, c - 1, c + NX, c - NX].find(j => inside[j]); if (j == null) return true; now.push([c, j]); return false; }); for (const [c, j] of now) { found.of[c] = found.of[j]; med[c] = med[j]; } for (const [c] of now) inside[c] = 1; } // it goes with what stands beside it: a sofa taken out left a paper-thin rind on the wall
    things = found.list.map(t => ({ ...t, x: lo[0] + t.x * h, z: lo[2] + t.z * h }));
    for (const c of choice.at || []) { const [d, t] = things.map(t => [Math.hypot(c.x - t.x, c.z - t.z), t]).sort((a, b) => a[0] - b[0])[0] || []; if (d < 0.12 * roomH) picked.set(t.id, c.how); }
    for (const t of things) t.how = how(t); const stays = new Uint8Array(found.list.length + 1); for (const t of things) stays[t.id] = t.how === 'in' ? 1 : 0;
    // a wall goes on up to the block's top, where it does in the room: three quarters up is only where things are told from haze
    // only patches as thick as a wall, their gaps closed: one place at a time it left needles
    let up = new Uint8Array(NXZ); const isWall = c2 => found.of[c2] && things[found.of[c2] - 1].wall;
    for (let c2 = 0; c2 < NXZ; c2++) { if (!isWall(c2) || med[c2] < 0.68 * roomH) continue; const x = c2 % NX, z = (c2 - x) / NX; let solid = 0; for (let yi = NY - 1; yi >= 0; yi--) { const Y = lo[1] + yi * h; if (Y > floorY + 0.95 * roomH) continue; if (Y < yMax) break; if (field[x + yi * NX + z * NXY] > 0) solid++; } if (solid * h > 0.6 * 0.2 * roomH) up[c2] = 1; }
    up = widen(widen(up, 2, NX, NZ), -2, NX, NZ); up = widen(widen(up, -1, NX, NZ), 1, NX, NZ); for (let c2 = 0; c2 < NXZ; c2++) if (up[c2] && isWall(c2)) med[c2] = 1.1 * roomH;
    for (const t of things) if (t.how === 'apart') t.mesh = blockOf(found.of, t.id, med, { NX, NZ, lo, h, floorY });
    Object.assign(things, { of: found.of, top: med, NX, NZ, lo, h, floorY });
    for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) { const c2 = xi + zi * NX; if (!inside[c2]) continue; const t = stays[found.of[c2]] ? med[c2] : 0;
      for (let yi = 0; yi < NY; yi++) { const Y = lo[1] + yi * h; if (Y <= floorY + 0.5 * h) continue; const c = xi + yi * NX + zi * NXY; if (room[c] <= 0) continue; field[c] = Math.max(-tau, Math.min(tau, floorY + t - Y, hi0[1] - Y)); } }
  }
  if (floorPlan) {
    // Architectural floor plan: keep only the flat floor slab and full-height vertical walls (columns solid through the upper
    // 58%-88% band above couches/tables/islands, below the ceiling), cleaned & extruded straight vertically so interior walls,
    // hallways, alcoves and doorway partitions show up crisply without furniture clutter.
    // The house's own shape (2026-12-19): the open space the cameras looked through, at waist to head height (above tables and
    // sofas, under the ceiling), carved top-down from every view's depth; where those looks end is wall. The plan is the open
    // space reachable from where the filming walked, and its walls a band round it. (It was solid wherever the six planes'
    // box had no wall seen, so an open-plan house printed as a rectangle.)
    const yLo = ends[1][0] + 0.3 * (hi0[1] - ends[1][0]), yHi = ends[1][0] + 0.85 * (hi0[1] - ends[1][0]), NXZ = NX * NZ, free = new Float32Array(NXZ), hit = new Float32Array(NXZ);
    const cellOf = (X, Z) => { const xi = Math.floor((X - lo[0]) / h), zi = Math.floor((Z - lo[2]) / h); return xi < 0 || zi < 0 || xi >= NX || zi >= NZ ? -1 : xi + zi * NX; }, starts = [];
    if (!plan) for (const v of views) {
      const c0 = cellOf(v.c[0], v.c[2]); if (c0 >= 0) starts.push(c0);
      const step = Math.max(2, Math.round(v.w / 90));
      for (let y = 0; y < v.h; y += step) for (let x = 0; x < v.w; x += step) {
        const z = v.depth[y * v.w + x]; if (!z) continue;
        const d = [(x + 0.5 - v.cx) / v.fx, (y + 0.5 - v.cy) / v.fy, 1], P = v.M.map((q, a) => v.c[a] + z * (q[0] * d[0] + q[1] * d[1] + q[2]));
        if (P[1] < yLo || P[1] > yHi) continue;
        const c1 = cellOf(P[0], P[2]); if (c1 < 0) continue; hit[c1]++;
        const x0 = (v.c[0] - lo[0]) / h, z0 = (v.c[2] - lo[2]) / h, x1 = (P[0] - lo[0]) / h, z1 = (P[2] - lo[2]) / h, m = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)));
        for (let k = 0; k < m - 1; k++) { const c = cellOf(lo[0] + (x0 + (x1 - x0) * k / m) * h, lo[2] + (z0 + (z1 - z0) * k / m) * h); if (c >= 0) free[c]++; }
      }
    }
    const isWall = c => hit[c] >= 3 && hit[c] > 0.6 * free[c], open = new Uint8Array(NXZ), q = [];
    if (plan) { const yF = ends[1][0] + 0.5 * h; for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) { const X = lo[0] + (xi + 0.5) * h, Z = lo[2] + (zi + 0.5) * h, P = [0, 1, 2].map(k => ax[0][k] * X + ax[1][k] * yF + ax[2][k] * Z); open[xi + zi * NX] = plan.at(P); } }
    else {
    for (const c of starts) if (!open[c]) { open[c] = 1; q.push(c); }
    for (let i = 0; i < q.length; i++) { const c = q[i], xi = c % NX, zi = (c - xi) / NX; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = xi + dx, z = zi + dz; if (x < 0 || z < 0 || x >= NX || z >= NZ) continue; const o = x + z * NX; if (!open[o] && free[o] >= 2 && !isWall(o)) { open[o] = 1; q.push(o); } } }
    }
    const grow = (src, r) => { let a = src; for (let k = 0; k < r; k++) { const b = a.slice(); for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) { const c = xi + zi * NX; if (a[c]) continue; if ((xi && a[c - 1]) || (xi < NX - 1 && a[c + 1]) || (zi && a[c - NX]) || (zi < NZ - 1 && a[c + NX])) b[c] = 1; } a = b; } return a; };
    const shrink = (src, r) => grow(src.map(v => 1 - v), r).map(v => 1 - v);
    let room2 = shrink(grow(open, 2), 2); const Tc = Math.max(4, Math.round(T / h));
    // straight walls (2026-12-21): the open space's outline traced, simplified and snapped to the room's two directions, as the depth
    // solve's own plans are (roomsolve.js straighten); a whole floor COLMAP placed printed with jagged, ragged walls
    if (!plan) { const st = straighten(room2, NX, NZ, Math.max(1.5, 0.3 * ((ends[1][1] - ends[1][0]) / 2.5) / h) /* 30 cm (12 left it zigzagging), floor to ceiling taken as 2.5 m */, 45); /* every edge square: slanted ones left gaps in the wall band */ if (st) room2 = st; }
    const foot = grow(room2, Tc);
    const cleaned = foot.map((v, c) => (v && !room2[c] ? 1 : 0)); // walls: the band round the open space
    var footprint = foot;
    // Smooth the 2D wall field so edges are straight & clean (CAD-like floorplan) instead of wavy/stair-stepped
    let wf = Float32Array.from(cleaned, v => v ? tau : -tau);
    for (let pass = 0; pass < 2; pass++) {
      const next = wf.slice();
      for (let zi = 1; zi < NZ - 1; zi++) for (let xi = 1; xi < NX - 1; xi++) {
        const i = xi + zi * NX;
        next[i] = 0.4 * wf[i] + 0.15 * (wf[i - 1] + wf[i + 1] + wf[i - NX] + wf[i + NX]);
      }
      wf = next;
    }
    for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) {
      const X = lo[0] + xi * h, Z = lo[2] + zi * h, wv = wf[xi + zi * NX];
      const boxXZ = Math.min(X - lo0[0], hi0[0] - X, Z - lo0[2], hi0[2] - Z);
      for (let yi = 0; yi < NY; yi++) {
        const Y = lo[1] + yi * h, box = Math.min(boxXZ, Y - lo0[1], hi0[1] - Y);
        const f = Y <= ends[1][0] ? Math.min(box, footprint[xi + zi * NX] ? tau : -tau) : Math.min(box, wv);
        field[xi + yi * NX + zi * NXY] = f;
      }
    }
  }
  // what stands in the room, evened out: the depth of plain things wavers by a centimetre or two, which a print of one colour shows
  // as lumps. Not the walls and floor, which are exact; and what's only two or three cells thick (a table leg) keeps its core.
  if (even > 0) { const soft = field.slice(); blur3(soft, NX, NY, NZ, even); for (let c = 0; c < field.length; c++) { const w = Math.min(1, Math.max(0, room[c] / h - 1.5)); if (w > 0) field[c] += w * (Math.max(soft[c], field[c] - 1.1 * h) - field[c]); } }
  joinUp({ field, NX, NY, NZ, h }, 7.5e-5 * field.length, Math.round(0.027 * size / h), Math.round(0.09 * size / h));
  // 3. hollows no one can see into (haze inside a wall) are filled: only what opens to the top is empty
  const open = new Uint8Array(field.length), q = []; for (let i = 0; i < field.length; i++) if (((i / NX) | 0) % NY === NY - 1) { open[i] = 1; q.push(i); }
  while (q.length) { const i = q.pop(), x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0; for (const [ok, j] of [[x > 0, i - 1], [x < NX - 1, i + 1], [y > 0, i - NX], [y < NY - 1, i + NX], [z > 0, i - NXY], [z < NZ - 1, i + NXY]]) if (ok && !open[j] && field[j] <= 0) { open[j] = 1; q.push(j); } }
  for (let i = 0; i < field.length; i++) if (!open[i] && field[i] <= 0) field[i] = 0.5 * h;
  const report = post?.({ field, NX, NY, NZ, lo, h }); // js/print.js, along the room's own directions (up is [0, 1, 0])
  const { P, T: F } = surfaceNets(field, NX, NY, NZ, lo, h, 0, () => [0, 0, 0]), piece = largestPiece({ positions: Float32Array.from(P), colors: new Float32Array(P.length), indices: Uint32Array.from(F) });
  if (smooth > 0) taubin(piece, smooth);
  piece.cell = h; piece.outward = windsOutward(piece, field, NX, NY, NZ, lo, h); if (report) piece.print = report; if (keep) piece.grid = { field, NX, NY, NZ, lo, h }; const walls = spots.filter(s => planes[s.plane].axis !== 1), mid = a => a.sort((x, y) => x - y)[a.length >> 1]; piece.room = { ax, ends, wall: T, top, rgb: walls.length ? [0, 1, 2].map(k => mid(walls.map(s => s.rgb[k]))) : [0.8, 0.8, 0.8] };
  // back to the splat's own directions
  const back = p => { for (let i = 0; i < p.length; i += 3) { const a = p[i], b = p[i + 1], c = p[i + 2]; for (let k = 0; k < 3; k++) p[i + k] = a * ax[0][k] + b * ax[1][k] + c * ax[2][k]; } };
  back(piece.positions);
  if (dot(ax[0], [ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1], ax[1][2] * ax[2][0] - ax[1][0] * ax[2][2], ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]]) < 0) { piece.outward = !piece.outward; for (const t of things || []) if (t.mesh) t.mesh.outward = !t.mesh.outward; } // a mirrored frame turns the triangles round
  if (things) { for (const t of things) if (t.mesh) { back(t.mesh.positions); t.mesh.room = piece.room; } piece.things = things; }
  onProgress(1); return piece;
}

// A flat mask made r places wider all round, or narrower (r under 0).
function widen(a, r, NX, NZ) {
  const v = r > 0 ? 1 : 0; for (let k = 0; k < Math.abs(r); k++) { const b = a.slice(); for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) { const c = x + z * NX; if (a[c] !== v && ((x && a[c - 1] === v) || (x < NX - 1 && a[c + 1] === v) || (z && a[c - NX] === v) || (z < NZ - 1 && a[c + NX] === v))) b[c] = v; } a = b; }
  return a;
}
// Floor seen through a glass table, or in a gap nothing gets into: small places under `low` shut in by things all round take the height of what's round them.
function closeHoles(top, NX, NZ, low, most) {
  const seen = new Uint8Array(NX * NZ); for (let i = 0; i < top.length; i++) { if (seen[i] || top[i] >= low) continue; const q = [i], rim = []; let shut = true; seen[i] = 1; for (let k = 0; k < q.length; k++) { const c = q[k], x = c % NX, z = (c - x) / NX; if (!x || !z || x === NX - 1 || z === NZ - 1) { shut = false; continue; } for (const j of [c + 1, c - 1, c + NX, c - NX]) if (top[j] >= low) rim.push(top[j]); else if (!seen[j]) { seen[j] = 1; q.push(j); } } if (shut && q.length <= most) { rim.sort((a, b) => a - b); for (const c of q) top[c] = rim[Math.floor(0.9 * (rim.length - 1))]; } }
}
// What stands on the floor, one thing at a time, from the height of what's over each place of it (metres; NX x NZ places, `cell` metres
// across). Things that only touch, or that a rug or a low clutter joins, come apart: what's left of each when 9 cm is taken off all round
// is one thing, and every place then goes to the thing nearest it. Tall and over 1.5 m long is a wall
// (or a wall of cupboards), and what stands against it is a thing of its own. Biggest first, so the numbers are the same each time. (`top` comes back with its small holes closed.) { of: thing's number per place, 0 none; list: [{ id, wall, x, z (its middle, in places), w, d, tall, area }] }
export function furniture(top, NX, NZ, cell, unit = 1) {
  const n = NX * NZ; for (const low of [0.15, 0.25, 0.35, 0.5]) closeHoles(top, NX, NZ, low * unit, 0.6 / (cell * cell)); /* down to the floor or to a shelf under the glass; a sink is higher than that and stays */
  const tall = Float32Array.from(top, v => v / unit), on = Uint8Array.from(tall, v => (v >= 0.04 ? 1 : 0)), high = tall.reduce((m, v) => Math.max(m, v), 0), side = [1, -1, NX, -NX], edge = i => i % NX === 0 || i % NX === NX - 1 || i < NX || i >= n - NX;
  const groups = (ok, id = new Int32Array(n)) => { const list = []; for (let i = 0; i < n; i++) { if (!ok(i) || id[i]) continue; const q = [i]; id[i] = list.length + 1; for (let k = 0; k < q.length; k++) if (!edge(q[k])) for (const d of side) { const j = q[k] + d; if (ok(j) && !id[j]) { id[j] = list.length + 1; q.push(j); } } list.push(q); } return { id, list }; };
  const inside = ok => { const D = new Float32Array(n); let q = []; for (let i = 0; i < n; i++) if (ok(i) && (edge(i) || side.some(d => !ok(i + d)))) { D[i] = 1; q.push(i); } for (let r = 2; q.length; r++) { const next = []; for (const i of q) if (!edge(i)) for (const d of side) if (ok(i + d) && !D[i + d]) { D[i + d] = r; next.push(i + d); } q = next; } return D; }; // how many places in from its edge
  const least = 0.04 / (cell * cell), mark = new Int32Array(n), wall = [0]; let count = 0;
  for (const q of groups(i => high > 1.6 && tall[i] >= 0.75 * high).list) { let a = [1e9, 1e9], b = [0, 0]; for (const i of q) { const x = i % NX, z = (i - x) / NX; a = [Math.min(a[0], x), Math.min(a[1], z)]; b = [Math.max(b[0], x), Math.max(b[1], z)]; } if (Math.max(b[0] - a[0], b[1] - a[1]) * cell < 1.5) continue; count++; wall[count] = 1; for (const i of q) mark[i] = count; }
  const D = inside(i => on[i] === 1 && !mark[i] && tall[i] >= 0.15), core = { list: [] };
  const split = (q, deep) => { const id = new Uint8Array(n); for (const i of q) id[i] = 1; for (let k = deep; k <= 0.24; k += 0.03) { const parts = groups(i => id[i] === 1 && D[i] * cell > k).list.filter(p => p.length * cell * cell > 0.12); if (parts.length > 1) { for (const p of parts) split(p, k + 0.03); return; } } core.list.push(q); }; // two things a neck joins
  for (const q of groups(i => D[i] * cell > 0.09).list) split(q, 0.12);
  for (const q of core.list) { if (q.length < least / 2) continue; count++; wall[count] = 0; for (const i of q) mark[i] = count; }
  let q = []; for (let i = 0; i < n; i++) if (mark[i]) q.push(i); while (q.length) { const next = []; for (const i of q) if (!edge(i)) for (const d of side) if (on[i + d] && !mark[i + d]) { mark[i + d] = mark[i]; next.push(i + d); } q = next; }
  for (const g of groups(i => on[i] === 1 && !mark[i]).list) if (g.length >= least) { count++; wall[count] = 0; for (const i of g) mark[i] = count; } // low or thin things by themselves
  const all = Array.from({ length: count }, (_, k) => ({ k: k + 1, n: 0, x: 0, z: 0, a: [1e9, 1e9], b: [-1, -1], t: [] })); for (let i = 0; i < n; i++) if (mark[i]) { const t = all[mark[i] - 1], x = i % NX, z = (i - x) / NX; t.n++; t.x += x; t.z += z; t.a = [Math.min(t.a[0], x), Math.min(t.a[1], z)]; t.b = [Math.max(t.b[0], x), Math.max(t.b[1], z)]; t.t.push(tall[i]); }
  const kept = all.filter(t => t.n >= least).sort((a, b) => b.n - a.n), to = new Int32Array(count + 1); kept.forEach((t, i) => { to[t.k] = i + 1; });
  return { of: mark.map(m => to[m]), list: kept.map((t, i) => { t.t.sort((a, b) => a - b); return { id: i + 1, wall: !!wall[t.k], x: t.x / t.n, z: t.z / t.n, w: (t.b[0] - t.a[0] + 1) * cell, d: (t.b[1] - t.a[1] + 1) * cell, tall: t.t[Math.floor(0.95 * (t.n - 1))], area: t.n * cell * cell }; }) };
}
// One thing as a solid of its own: flat underneath, its sides straight up, its top as high as what was seen there. In the room's directions.
function blockOf(of, id, top, { NX, NZ, lo, h, floorY }) {
  let a = [1e9, 1e9], b = [-1, -1], high = 0; for (let i = 0; i < of.length; i++) if (of[i] === id) { const x = i % NX, z = (i - x) / NX; a = [Math.min(a[0], x), Math.min(a[1], z)]; b = [Math.max(b[0], x), Math.max(b[1], z)]; high = Math.max(high, top[i]); }
  const pad = 5, nx = b[0] - a[0] + 1 + 2 * pad, nz = b[1] - a[1] + 1 + 2 * pad, ny = Math.ceil(high / h) + 2 * pad, m = new Float32Array(nx * nz), t = new Float32Array(nx * nz);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const X = a[0] - pad + x, Z = a[1] - pad + z, i = X + Z * NX; if (X >= 0 && Z >= 0 && X < NX && Z < NZ && of[i] === id) { m[x + z * nx] = 1; t[x + z * nx] = top[i]; } }
  const soft = src => { for (let k = 0; k < 2; k++) { const o = src.slice(); for (let z = 1; z < nz - 1; z++) for (let x = 1; x < nx - 1; x++) { const i = x + z * nx; src[i] = (4 * o[i] + 2 * (o[i - 1] + o[i + 1] + o[i - nx] + o[i + nx]) + o[i - nx - 1] + o[i - nx + 1] + o[i + nx - 1] + o[i + nx + 1]) / 16; } } return src; }; soft(m); soft(t); // the top's height carried a little past the edge, weighted by how much of it is there
  const field = new Float32Array(nx * ny * nz), y0 = floorY - (pad - 0.5) * h; for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const i = x + z * nx, H = m[i] > 0.02 ? t[i] / m[i] : 0; for (let y = 0; y < ny; y++) { const up = y0 + y * h - floorY; field[x + y * nx + z * nx * ny] = Math.max(-3 * h, Math.min(3 * h, 4 * h * (m[i] - 0.5), H - up, up)); } }
  const S = Uint8Array.from(field, v => (v > 0 ? 1 : 0)); wellComposed(S, nx, ny, nz); for (let i = 0; i < S.length; i++) if (S[i] && field[i] <= 0) field[i] = 0.25 * h; // cells that meet only along an edge would pinch
  const at = [lo[0] + (a[0] - pad) * h, y0, lo[2] + (a[1] - pad) * h], { P, T } = surfaceNets(field, nx, ny, nz, at, h, 0, () => [0, 0, 0]), mesh = largestPiece({ positions: Float32Array.from(P), colors: new Float32Array(P.length), indices: Uint32Array.from(T) }); mesh.cell = h; mesh.outward = windsOutward(mesh, field, nx, ny, nz, at, h); return mesh;
}

// Things the views left hanging just off the rest are joined to it, or the one piece a print has to be would leave them out: what
// ends a little over the floor or whatever is under it (a table whose thin legs stop 4 cm short) is carried straight down to it,
// and what still hangs free (a lamp on an arc with a gap in it) gets a rod across the shortest gap. Smaller than `least` cells is haze.
export function joinUp({ field, NX, NY, NZ, h }, least, drop, gap) {
  const NXY = NX * NY, parts = () => { const id = new Int32Array(field.length), list = []; for (let i = 0; i < field.length; i++) { if (id[i] || field[i] <= 0) continue; const n = list.length + 1, q = [i]; id[i] = n; for (let k = 0; k < q.length; k++) { const c = q[k], x = c % NX, y = ((c / NX) | 0) % NY, z = (c / NXY) | 0; for (const [ok, j] of [[x > 0, c - 1], [x < NX - 1, c + 1], [y > 0, c - NX], [y < NY - 1, c + NX], [z > 0, c - NXY], [z < NZ - 1, c + NXY]]) if (ok && !id[j] && field[j] > 0) { id[j] = n; q.push(j); } } list.push(q); } const main = list.reduce((b, q, i) => (q.length > list[b].length ? i : b), 0); return { id, list, main }; };
  let P = parts(), joined = 0; if (P.list.length < 2) return 0;
  P.list.forEach((q, n) => { if (n === P.main || q.length < least) return; for (const c of q) { if (P.id[c - NX] === n + 1) continue; let k = 1; while (k <= drop && ((c / NX) | 0) % NY - k > 0 && field[c - k * NX] <= 0) k++; if (k > drop || k < 2 || P.id[c - k * NX] === n + 1) continue; for (let j = 1; j < k; j++) field[c - j * NX] = 0.6 * h; joined++; } });
  P = parts(); const order = P.list.map((q, i) => i).filter(i => i !== P.main && P.list[i].length >= least).sort((a, b) => P.list[b].length - P.list[a].length);
  for (const n of order) { // the nearest place that belongs to the rest, looked for outward from its own surface
    const from = new Int32Array(field.length).fill(-1); let q = [], hit = -1; for (const c of P.list[n]) { from[c] = c; q.push(c); } for (let r = 0; r < gap && hit < 0 && q.length; r++) { const next = []; for (const c of q) { const x = c % NX, y = ((c / NX) | 0) % NY, z = (c / NXY) | 0; for (const [ok, j] of [[x > 0, c - 1], [x < NX - 1, c + 1], [y > 0, c - NX], [y < NY - 1, c + NX], [z > 0, c - NXY], [z < NZ - 1, c + NXY]]) { if (!ok || from[j] >= 0) continue; from[j] = from[c]; if (field[j] > 0 && P.id[j] === P.main + 1) { hit = j; break; } next.push(j); } if (hit >= 0) break; } q = next; }
    if (hit < 0) continue; const at = c => [c % NX, ((c / NX) | 0) % NY, (c / NXY) | 0], a = at(from[hit]), b = at(hit), L = Math.hypot(...a.map((v, i) => v - b[i])); for (let t = 0; t <= Math.ceil(2 * L); t++) { const p = a.map((v, i) => v + (b[i] - v) * t / Math.ceil(2 * L)); for (let z = -2; z <= 2; z++) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const [X, Y, Z] = [Math.round(p[0]) + x, Math.round(p[1]) + y, Math.round(p[2]) + z]; if (X < 1 || Y < 1 || Z < 1 || X > NX - 2 || Y > NY - 2 || Z > NZ - 2) continue; const c = X + Y * NX + Z * NXY; field[c] = Math.max(field[c], (1.6 - Math.hypot(X - p[0], Y - p[1], Z - p[2])) * h); } } joined++; for (const c of P.list[n]) P.id[c] = P.main + 1;
  }
  return joined;
}

// The triangles of the block's outside and its rim, and the colour to paint them, for js/texture.js `plain`.
export function roomOutside({ positions: p, indices: t, room }) {
  const { ax, ends, wall, rgb } = room;
  const of = new Uint8Array(t.length / 3);
  for (let f = 0; f < of.length; f++) { const m = [0, 1, 2].map(k => (p[3 * t[3 * f] + k] + p[3 * t[3 * f + 1] + k] + p[3 * t[3 * f + 2] + k]) / 3), q = ax.map(a => dot(a, m)), e = 0.35 * wall; if (room.house ? outsideHouse(room, q) : q[0] < ends[0][0] - e || q[0] > ends[0][1] + e || q[2] < ends[2][0] - e || q[2] > ends[2][1] + e || q[1] < ends[1][0] - e) of[f] = 1; }
  return { of: f => of[f] === 1, rgb };
}

// What colour the views show at a place in the room (its own directions), or null where none sees it: (x, y, z) => [r, g, b].
export function roomColour(maps, { ax }, h) {
  const V = maps.map(m => ({ ...m, c: ax.map(a => dot(a, [0, 1, 2].map(i => -(m.R[i] * m.t[0] + m.R[3 + i] * m.t[1] + m.R[6 + i] * m.t[2])))), M: ax.map(a => [dot(m.R.slice(0, 3), a), dot(m.R.slice(3, 6), a), dot(m.R.slice(6, 9), a)]) })), mid = a => a.sort((x, y) => x - y)[a.length >> 1];
  return (X, Y, Z) => {
    const r = [], g = [], b = [];
    for (const v of V) { const d = [X - v.c[0], Y - v.c[1], Z - v.c[2]], q = [0, 1, 2].map(k => v.M[0][k] * d[0] + v.M[1][k] * d[1] + v.M[2][k] * d[2]); if (q[2] < 1e-3) continue; const x = (v.fx * q[0] / q[2] + v.cx) | 0, y = (v.fy * q[1] / q[2] + v.cy) | 0; if (x < 0 || y < 0 || x >= v.w || y >= v.h) continue; const o = y * v.w + x; if (v.depth[o] && v.depth[o] < q[2] - 10 * h) continue; r.push(v.rgb[3 * o]); g.push(v.rgb[3 * o + 1]); b.push(v.rgb[3 * o + 2]); }
    return r.length ? [mid(r), mid(g), mid(b)] : null;
  };
}
