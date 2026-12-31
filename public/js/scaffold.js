// Views nobody filmed, drawn from a house's own 3D model (2026-12-29), for its splat to learn beside the video. Seen from where it was filmed a splat was right and a step aside it fell apart: stairs filmed for five seconds
// hung behind fog, a TV was seen through, a table top stood at two heights, as nothing says what a place looks like from anywhere else. The model (house.js) is solid, and painted from the same frames (housepaint.js).
// What the model only stands in for (chairs, sofas, beds) and what it doesn't have (the ceiling) teaches nothing: depth -1, which the trainer leaves out.
import { paintHouse } from './housepaint.js?v=19'; import { roomMesh, roomOutside } from './room-mesh.js?v=101'; import { roomSpans } from './room.js?v=15'; import { floorAt } from './houseair.js?v=3';
const SOFT = /chair|stool|sofa|couch|bed|bean|plant|tree|lamp|suitcase|toilet/i, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const random = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Where one can stand: on the floor of a room, clear of its walls and of what reaches to the chest. x, z in the house's own directions.
export function standing({ cells, edges, inner = [], things, u, closed = [] }, x, z, clear = 0.3) {
  if (closed.some(([a, b, c, d]) => x > a && x < c && z > b && z < d)) return false; // a room nobody filmed
  const off = ([ax, az, bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - ax - t * dx, z - az - t * dz); };
  const inside = cells.some(P => { let q = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > z) !== (P[b][1] > z) && x < (P[b][0] - P[a][0]) * (z - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) q = !q; return q; });
  return inside && ![...edges, ...inner].some(e => off(e) < clear * u) && !things.some(t => t.blocks.some(b => { const c = Math.cos(b.turn || 0), s = Math.sin(b.turn || 0), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c + dz * s) < b.w / 2 + 0.15 * u && Math.abs(dz * c - dx * s) < b.d / 2 + 0.15 * u; }));
}

// How often each patch of floor (0.4 m) was looked at, in all and by which of four ways one looked, and what a look from q along d adds: patches filmed for a few seconds, or from one side, count most; ones never filmed not at all, as the model only guesses there
export function thinly({ cells, edges, inner = [], u }, far = 4) {
  const g = 0.4 * u, xs = cells.flat().map(p => p[0]), zs = cells.flat().map(p => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), nx = Math.ceil((Math.max(...xs) - x0) / g), nz = Math.ceil((Math.max(...zs) - z0) / g), P = [], all = [], ways = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = x0 + (i + 0.5) * g, z = z0 + (j + 0.5) * g; if (cells.some(c => { let q = false; for (let a = 0, b = c.length - 1; a < c.length; b = a++) if ((c[a][1] > z) !== (c[b][1] > z) && x < (c[b][0] - c[a][0]) * (z - c[a][1]) / (c[b][1] - c[a][1]) + c[a][0]) q = !q; return q; })) { P.push([x, z]); all.push(0); ways.push([0, 0, 0, 0]); } }
  const side = (ax, az, bx, bz, x, z) => Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax)), W = [...edges, ...inner];
  const seen = (q, d) => { const l = Math.hypot(d[0], d[2]) || 1, a = d[0] / l, b = d[2] / l, L = []; P.forEach(([x, z], i) => { const X = x - q[0], Z = z - q[2], f = X * a + Z * b; if (f < 0.4 * u || f > far * u || Math.abs(X * b - Z * a) > 0.33 * f) return; if (W.some(e => side(q[0], q[2], x, z, e[0], e[1]) !== side(q[0], q[2], x, z, e[2], e[3]) && side(e[0], e[1], e[2], e[3], q[0], q[2]) !== side(e[0], e[1], e[2], e[3], x, z))) return; L.push([i, Math.floor((Math.atan2(Z, X) / (2 * Math.PI) + 1.125) * 4) % 4]); }); return L; }; // the pictures are upright: 18 degrees to a side
  return { add: (q, d) => { for (const [i, w] of seen(q, d)) { all[i]++; ways[i][w]++; } }, worth: (q, d) => seen(q, d).reduce((s, [i, w]) => s + (all[i] ? 1 / all[i] ** 2 + 0.05 / (1 + ways[i][w]) ** 2 : 0), 0), all, at: P };
}

// Where stairs are looked at from: the arc before their foot. Nobody walks up them while filming, and among all the floor of a house they are never what is seen least
export function stairLooks({ things, u }, n, rnd) {
  return things.filter(t => t.kind === 'stairs' || t.name === 'Stairs').flatMap(t => { const B = [...t.blocks].filter(b => !b.p && b.w * b.d > 0).sort((a, b) => a.h - b.h); if (B.length < 3) return []; const a = B[0], b = B.at(-1), l = Math.hypot(b.x - a.x, b.z - a.z); if (!l) return []; const X = (b.x - a.x) / l, Z = (b.z - a.z) / l;
    return Array.from({ length: n }, () => { const w = 1.4 * (rnd() - 0.5), r = (0.7 + 1.3 * rnd()) * u, c = Math.cos(w), s = Math.sin(w), x = a.x - r * (X * c - Z * s), z = a.z - r * (X * s + Z * c), on = 0.3 + 0.3 * rnd(), side = 0.5 * (rnd() - 0.5) * u; return { x, z, yaw: Math.atan2(a.z + on * l * Z + side * X - z, a.x + on * l * X - side * Z - x), high: (0.9 + 0.8 * rnd()) * u }; }); });
}

// n cameras: half a step or two aside of the filming, half where the rooms were filmed least (2026-12-29: anywhere at all, 2 of 118 looked at stairs filmed for five seconds). [{ R, t }]
export function asideOf(shape, cams, n, floor) {
  const { ax, house: H } = shape, u = H.u, rnd = random(7), out = [], C = cams.map(({ R, t }) => { const X = [0, 1, 2].map(i => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2])); return { q: ax.map(a => dot(a, X)), d: ax.map(a => dot(a, [R[6], R[7], R[8]])) }; });
  const xs = H.cells.flat().map(p => p[0]), zs = H.cells.flat().map(p => p[1]), lo = [Math.min(...xs), Math.min(...zs)], hi = [Math.max(...xs), Math.max(...zs)];
  const thin = thinly(H), foot = stairLooks(H, 60, rnd); let some = [], up = 0; for (const c of C) thin.add(c.q, c.d);
  for (let tries = 0; out.length < n && tries < 400 * n; tries++) {
    let x, y, z, yaw, pitch; const aside = out.length < n / 2 && C.length, stair = up < 10 && foot.pop(); if (stair) { ({ x, z, yaw } = stair); y = floor + stair.high; pitch = 0.25 * (rnd() - 0.5); }
    else if (aside) { const c = C[Math.floor(rnd() * C.length)], a = 2 * Math.PI * rnd(), r = (0.15 + 0.6 * rnd()) * u; x = c.q[0] + r * Math.cos(a); z = c.q[2] + r * Math.sin(a); y = c.q[1] + 0.3 * u * (rnd() - 0.5); yaw = Math.atan2(c.d[2], c.d[0]) + 0.9 * (rnd() - 0.5); pitch = Math.asin(Math.max(-1, Math.min(1, c.d[1]))) + 0.3 * (rnd() - 0.5); }
    else { x = lo[0] + rnd() * (hi[0] - lo[0]); z = lo[1] + rnd() * (hi[1] - lo[1]); y = floor + (1 + 0.7 * rnd()) * u; yaw = 2 * Math.PI * rnd(); pitch = 0.1 - 0.6 * rnd(); }
    if (y < floor + 0.4 * u || !standing(H, x, z)) continue;
    const world = q => [0, 1, 2].map(i => ax[0][i] * q[0] + ax[1][i] * q[1] + ax[2][i] * q[2]), Z = norm(world([Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)])), k = dot(ax[1], Z), Y = norm(ax[1].map((v, i) => k * Z[i] - v)), X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]], P = world([x, y, z]);
    const view = { R: [...X, ...Y, ...Z], t: [X, Y, Z].map(r => -dot(r, P)) }, q = [x, y, z], d = [Math.cos(yaw), 0, Math.sin(yaw)]; if (stair) up++; if (stair || aside) { thin.add(q, d); out.push(view); continue; }
    some.push({ view, q, d, w: thin.worth(q, d) }); if (some.length < 24) continue; const best = some.reduce((a, b) => (b.w > a.w ? b : a)); some = []; thin.add(best.q, best.d); out.push(best.view);
  }
  return out;
}

// views: the photos kept for the model (housepaint.js readPhotos). air: houseAir's, for how far the scan's own floor lies off the plan's. w, h, f: the pictures' size and focal length in pixels.
// Returns [{ R, t, f, cx, cy, w, h, rgb (bytes), depth (Float32Array, -1: teaches nothing) }]
export async function scaffold(shape, views, { cams, air, n = 120, w = 540, h = 960, f = 816, atlasSize = 4096, log = () => {}, onProgress = () => {} }) {
  const { ax, house: H, planes } = shape, u = H.u, sp = roomSpans(shape), floor = planes.find(p => p.axis === 1 && p.side < 0).at, top = planes.find(p => p.axis === 1 && p.side > 0).at, over = air?.floor ? floorAt(air.floor) : () => floor;
  const mesh = roomMesh([], shape, { res: Math.round(Math.min(300, Math.max(180, Math.max(...sp) / (0.03 * sp[1] / 2.5)))), massing: { passes: 3, look: true }, smooth: 4, even: 2, wall: 0.03 }), r = await paintHouse(mesh, views, { atlasSize, plain: roomOutside(mesh), onProgress: p => onProgress(0.6 * p) }), A = r.atlas.w, tex = r.atlas.rgba;
  // in triangles small enough to follow the scan's own floor, which rises and falls by up to a hand where the plan's is flat: [x, y, z, u, v] a corner, in the house's directions
  const T = [], p = mesh.positions, bend = q => { const s = Math.min(1, Math.max(0, (top - q[1]) / (top - floor))), d = over(q[0], q[2]) - floor; return Math.abs(d) < 0.4 * u ? [q[0], q[1] + s * d, q[2], q[3], q[4]] : q; };
  const cut = (a, b, c) => { const L = [[a, b, c], [b, c, a], [c, a, b]].map(v => [Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1], v[0][2] - v[1][2]), v]).sort((s, t) => t[0] - s[0])[0]; if (L[0] < 0.6 * u) { T.push(...bend(a), ...bend(b), ...bend(c)); return; } const [s, t, o] = L[1], m = s.map((v, i) => (v + t[i]) / 2); cut(s, m, o); cut(m, t, o); };
  for (let j = 0; j < mesh.indices.length; j += 3) { const c = [0, 1, 2].map(k => { const i = 3 * mesh.indices[j + k], P = [p[i], p[i + 1], p[i + 2]]; return [...ax.map(a => dot(a, P)), r.uv[2 * (j + k)], r.uv[2 * (j + k) + 1]]; }); cut(...c); }
  const soft = H.things.filter(t => SOFT.test(t.name || '') || t.kind === 'chair').flatMap(t => t.blocks), stands = (x, y, z) => soft.some(b => { const c = Math.cos(b.turn || 0), s = Math.sin(b.turn || 0), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c + dz * s) < b.w / 2 + 0.08 * u && Math.abs(dz * c - dx * s) < b.d / 2 + 0.08 * u && y < floor + (b.h + 0.1) * u; });
  const N = T.length / 5, Q = new Float32Array(3 * N), out = [], at = asideOf(shape, cams, n, floor);
  for (const [i, { R, t }] of at.entries()) {
    const M = [0, 1, 2].map(a => ax.map(q => R[3 * a] * q[0] + R[3 * a + 1] * q[1] + R[3 * a + 2] * q[2])), iz = new Float32Array(w * h), rgb = new Uint8Array(3 * w * h), depth = new Float32Array(w * h).fill(-1), cx = w / 2, cy = h / 2;
    for (let j = 0; j < N; j++) for (let a = 0; a < 3; a++) Q[3 * j + a] = M[a][0] * T[5 * j] + M[a][1] * T[5 * j + 1] + M[a][2] * T[5 * j + 2] + t[a];
    for (let j = 0; j < N; j += 3) { let S = [0, 1, 2].map(k => [Q[3 * (j + k)], Q[3 * (j + k) + 1], Q[3 * (j + k) + 2], T[5 * (j + k) + 3], T[5 * (j + k) + 4]]); const near = 0.05 * u, m = S.filter(q => q[2] > near).length; if (!m) continue;
      if (m < 3) S = S.flatMap((q, k) => { const e = S[(k + 1) % 3], o = q[2] > near ? [q] : []; if ((q[2] > near) !== (e[2] > near)) { const s = (near - q[2]) / (e[2] - q[2]); o.push(q.map((v, g) => v + s * (e[g] - v))); } return o; });
      const P = S.map(q => [f * q[0] / q[2] + cx, f * q[1] / q[2] + cy, 1 / q[2], q[3] / q[2], q[4] / q[2]]);
      for (let k = 2; k < P.length; k++) { const a = P[0], e = P[k - 1], d = P[k], G = (e[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (e[1] - a[1]); if (!G) continue; const y1 = Math.min(h - 1, Math.floor(Math.max(a[1], e[1], d[1]) - 0.5)), x0 = Math.max(0, Math.ceil(Math.min(a[0], e[0], d[0]) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(a[0], e[0], d[0]) - 0.5));
        for (let y = Math.max(0, Math.ceil(Math.min(a[1], e[1], d[1]) - 0.5)); y <= y1; y++) for (let x = x0; x <= x1; x++) { const U = x + 0.5 - a[0], V = y + 0.5 - a[1], s1 = (U * (d[1] - a[1]) - (d[0] - a[0]) * V) / G, s2 = ((e[0] - a[0]) * V - U * (e[1] - a[1])) / G, s0 = 1 - s1 - s2; if (s0 < 0 || s1 < 0 || s2 < 0) continue; const v = s0 * a[2] + s1 * e[2] + s2 * d[2], q = y * w + x; if (v <= iz[q]) continue; iz[q] = v;
          const o = 4 * (Math.min(A - 1, Math.max(0, ((s0 * a[4] + s1 * e[4] + s2 * d[4]) / v * A) | 0)) * A + Math.min(A - 1, Math.max(0, ((s0 * a[3] + s1 * e[3] + s2 * d[3]) / v * A) | 0))); rgb[3 * q] = tex[o]; rgb[3 * q + 1] = tex[o + 1]; rgb[3 * q + 2] = tex[o + 2]; } } }
    const O = [0, 1, 2].map(a => -(M[0][a] * t[0] + M[1][a] * t[1] + M[2][a] * t[2])); let used = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = y * w + x; if (!iz[q]) continue; const z = 1 / iz[q], a = (x + 0.5 - cx) / f * z, b = (y + 0.5 - cy) / f * z, X = [0, 1, 2].map(k => O[k] + M[0][k] * a + M[1][k] * b + M[2][k] * z); if (stands(...X)) continue; depth[q] = z; used++; }
    if (used > 0.25 * w * h) out.push({ R, t, f, cx, cy, w, h, rgb, depth }); onProgress(0.6 + 0.4 * (i + 1) / at.length);
  }
  log(`house: ${out.length} views drawn from its model for the splat to learn from`); return out;
}
