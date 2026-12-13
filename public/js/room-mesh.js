// A room as a model to print: like a doll's house, its floor and walls solid with flat outsides, open at the top, with what
// stands in it. js/mesh.js makes a subject, seen from outside; a room is seen from inside, so it's made the other way round:
// a solid block the size of the room, with every place the filming cameras saw through taken out of it. What no camera saw
// (inside a cabinet, behind a sofa) stays solid, which is how a print wants it, and the result is always one closed piece.
// The walls come from the camera solve (js/room.js), since a splat's own depth of a plain wall is up to half a metre out.
import { covariances, renderView, surfaceNets, taubin, largestPiece, windsOutward } from './mesh.js?v=15';
import { wallSpots } from './room.js?v=2';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const apart = (a, o, c) => Math.max(Math.abs(a[o] - c[0]), Math.abs(a[o + 1] - c[1]), Math.abs(a[o + 2] - c[2]));
// Each filming camera's drawing of the splat, at most `size` pixels on its long side.
export function roomViews(s, cams, { size = 640, onProgress = () => {} } = {}) {
  const ids = []; for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.02) ids.push(i);
  const cov = covariances(s, ids);
  return cams.map((c, n) => { const k = size / Math.max(c.w, c.h), w = Math.round(c.w * k), m = renderView(s, ids, cov, { R: c.R, t: c.t, f: c.f * k, fy: (c.fy ?? c.f) * k, cx: c.cx * k, cy: c.cy * k, w, h: c.h * k }, w, { opaque: 0.5, maxRad: size / 3 }); onProgress((n + 1) / cams.length); return m; });
}

// shape: { ax, planes, size, points: [x, y, z, err, ...] } (view.json `shape`). res: cells along the longest side. wall: the
// walls' and floor's thickness, as a share of the room's height. Returns { positions, colors, indices, cell, outward, room }.
export function roomMesh(maps, shape, { res = 300, wall = 0.03, smooth = 3, post = null, keep = false, /* the grid too, for js/room-pieces.js */ onProgress = () => {} } = {}) {
  const { ax, planes, size } = shape, n = shape.points.length / 4, pts = Array.from({ length: n }, (_, i) => shape.points.slice(4 * i, 4 * i + 3)), err = Array.from({ length: n }, (_, i) => shape.points[4 * i + 3]);
  const guesses = [], { spots, ends, cell } = wallSpots(shape, pts, err, maps, { near: guesses }), at = (a, b) => planes.findIndex(p => p.axis === a && p.side === b);
  // the confirmed bare places, looked up by plane and cell
  const G = planes.map(p => { const [a, b] = [0, 1, 2].filter(i => i !== p.axis), na = Math.floor((ends[a][1] - ends[a][0]) / cell), nb = Math.floor((ends[b][1] - ends[b][0]) / cell); return { a, b, na, nb, on: new Array(na * nb) }; });
  for (const s of guesses.concat(spots)) G[s.plane].on[s.j * G[s.plane].na + s.i] = s;
  // 1. each view's depth, with the wall's own where the view shows bare wall
  const views = maps.map(m => {
    const C = [0, 1, 2].map(a => -(m.R[a] * m.t[0] + m.R[3 + a] * m.t[1] + m.R[6 + a] * m.t[2])), c = ax.map(a => dot(a, C)), M = ax.map(a => [dot(m.R.slice(0, 3), a), dot(m.R.slice(3, 6), a), dot(m.R.slice(6, 9), a)]), depth = m.depth.slice(), sure = new Uint8Array(depth.length); // M: camera direction -> room's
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
        if (w) { // the middle vote: an average let three views that took a table for the floor behind it outweigh thirty that saw it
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
  // things stand on the floor: from the top down, a place no view saw is empty until something solid is met, and solid under it
  for (let zi = 0; zi < NZ; zi++) for (let xi = 0; xi < NX; xi++) { let empty = true; for (let yi = NY - 1; yi >= 0; yi--) { const c = xi + yi * NX + zi * NXY; if (seen[c]) empty = field[c] <= 0 || lo[1] + yi * h > hi0[1]; else if (empty) field[c] = -Math.min(tau, room[c]); } }
  // 3. hollows no one can see into (haze inside a wall) are filled: only what opens to the top is empty
  const open = new Uint8Array(field.length), q = []; for (let i = 0; i < field.length; i++) if (((i / NX) | 0) % NY === NY - 1) { open[i] = 1; q.push(i); }
  while (q.length) { const i = q.pop(), x = i % NX, y = ((i / NX) | 0) % NY, z = (i / NXY) | 0; for (const [ok, j] of [[x > 0, i - 1], [x < NX - 1, i + 1], [y > 0, i - NX], [y < NY - 1, i + NX], [z > 0, i - NXY], [z < NZ - 1, i + NXY]]) if (ok && !open[j] && field[j] <= 0) { open[j] = 1; q.push(j); } }
  for (let i = 0; i < field.length; i++) if (!open[i] && field[i] <= 0) field[i] = 0.5 * h;
  const report = post?.({ field, NX, NY, NZ, lo, h }); // js/print.js, along the room's own directions (up is [0, 1, 0])
  const { P, T: F } = surfaceNets(field, NX, NY, NZ, lo, h, 0, () => [0, 0, 0]), piece = largestPiece({ positions: Float32Array.from(P), colors: new Float32Array(P.length), indices: Uint32Array.from(F) });
  if (smooth > 0) taubin(piece, smooth);
  piece.cell = h; piece.outward = windsOutward(piece, field, NX, NY, NZ, lo, h); if (report) piece.print = report; if (keep) piece.grid = { field, NX, NY, NZ, lo, h }; const walls = spots.filter(s => planes[s.plane].axis !== 1), mid = a => a.sort((x, y) => x - y)[a.length >> 1]; piece.room = { ax, ends, wall: T, rgb: walls.length ? [0, 1, 2].map(k => mid(walls.map(s => s.rgb[k]))) : [0.8, 0.8, 0.8] };
  // back to the splat's own directions
  const p = piece.positions; for (let i = 0; i < p.length; i += 3) { const a = p[i], b = p[i + 1], c = p[i + 2]; for (let k = 0; k < 3; k++) p[i + k] = a * ax[0][k] + b * ax[1][k] + c * ax[2][k]; }
  if (dot(ax[0], [ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1], ax[1][2] * ax[2][0] - ax[1][0] * ax[2][2], ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]]) < 0) piece.outward = !piece.outward; // a mirrored frame turns the triangles round
  onProgress(1); return piece;
}

// The triangles of the block's outside and its rim, and the colour to paint them, for js/texture.js `plain`.
export function roomOutside({ positions: p, indices: t, room: { ax, ends, wall, rgb } }) {
  const of = new Uint8Array(t.length / 3);
  for (let f = 0; f < of.length; f++) { const m = [0, 1, 2].map(k => (p[3 * t[3 * f] + k] + p[3 * t[3 * f + 1] + k] + p[3 * t[3 * f + 2] + k]) / 3), q = ax.map(a => dot(a, m)), e = 0.35 * wall; if (q[0] < ends[0][0] - e || q[0] > ends[0][1] + e || q[2] < ends[2][0] - e || q[2] > ends[2][1] + e || q[1] < ends[1][0] - e) of[f] = 1; }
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
