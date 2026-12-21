// A room's walls, floor and ceiling (2026-12-12). A splat of a plain wall looks right from where it was filmed, but its
// shape is wrong: with nothing on the wall to pin it down, training spreads faint haze over half a metre in front of it (a
// made-up room, scripts/dev/roommodel.mjs). The camera solve's points are exact (half of them within a millimetre there),
// and even a bare wall gets a few, so the flat surfaces are found from those.
import { center, sceneUp } from './walk.js?v=6';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, pct = (a, q) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };
const add = (a, b, k) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];

// cams: [{ R, t }], points: [[x, y, z]], err: how far out each may be (colmap.js `s`). Returns { ax: [x, up, z] (unit, the room's own directions), planes: [{ axis, side, at,
// n (points on it) }], size } or null: along ax[axis], the surface at `at`, the room on its inner side (side 1: the room ends there
// going up the axis, -1: going down). A side with no clear flat surface has none.
export function roomPlanes(cams, points, err = null) {
  if (cams.length < 8 || points.length < 200) return null;
  const C = cams.map(center), mid = [0, 1, 2].map(a => pct(C.map(c => c[a]), 0.5)), far = points.map(p => Math.hypot(...sub(p, mid))), lim = 3 * pct(far, 0.75), keep = points.map((_, i) => i).filter(i => far[i] < lim), pts = keep.map(i => points[i]), size = 2 * pct(far, 0.75);
  const up0 = sceneUp(cams);
  let up = up0; const bin = 0.0015 * size, flat = u => { const a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = unit(cross(a, u)); return [x, cross(x, u)]; };
  // how sharply the points pile up along a direction: floor first (below cameras), then all horizontal surfaces
  const camMedUp = pct(C.map(c => dot(c, up0)), 0.5);
  const floorPts = pts.filter(p => { const h = dot(p, up0) - camMedUp; return h < -0.04 * size && h > -0.45 * size; });
  const levelPts = floorPts.length >= 120 ? floorPts : (pts.length > 4000 ? pts.filter((_, i) => i % Math.ceil(pts.length / 4000) === 0) : pts);
  const peaky = d => { const h = new Map(); let s = 0; for (const p of pts) { const k = Math.floor(dot(p, d) / bin); h.set(k, (h.get(k) || 0) + 1); } for (const n of h.values()) s += n * n; return s; };
  const peakyLvl = d => { const h = new Map(); let s = 0; for (const p of levelPts) { const k = Math.floor(dot(p, d) / (1.5 * bin)); h.set(k, (h.get(k) || 0) + 1); } for (const n of h.values()) s += n * n; return s; };
  const best = (f, from, to, step) => { let b = -1, at = from; for (let v = from; v <= to + 1e-9; v += step) { const s = f(v); if (s > b) { b = s; at = v; } } return at; };
  // level: lock up onto the flat floor / horizontal surfaces within ±10° of the cameras' own up
  { const [f1, f2] = flat(up); let bu = up, bs = peakyLvl(up); for (let a = -0.16; a <= 0.161; a += 0.02) for (let b = -0.16; b <= 0.161; b += 0.02) { if (a * a + b * b > 0.032) continue; const cand = unit([0, 1, 2].map(k => up[k] + a * f1[k] + b * f2[k])), sc = peakyLvl(cand); if (sc > bs) { bs = sc; bu = cand; } } up = bu; }
  for (const [span, step] of [[0.04, 0.008], [0.008, 0.002], [0.002, 0.0005]]) for (const e of flat(up)) { const u0 = up; up = unit(add(u0, e, best(v => peakyLvl(unit(add(u0, e, v))), -span, span, step))); }
  const [e1, e2] = flat(up), dir = t => e1.map((v, i) => Math.cos(t) * v + Math.sin(t) * e2[i]), both = t => peaky(dir(t)) + peaky(dir(t + Math.PI / 2));
  let yaw = best(both, 0, Math.PI / 2, 0.01); for (const s of [0.01, 0.002, 0.0004]) yaw = best(both, yaw - s, yaw + s, s / 5);
  const x = dir(yaw), z = cross(x, up), ax = [x, up, z], Q = pts.map(p => ax.map(a => dot(p, a))), CQ = C.map(p => ax.map(a => dot(p, a))), planes = [];
  // The outermost surface each way. A point stands for a thin or a thick slice of space, by how well it was measured (`err`:
  // about a third of colmap.js's `s` is what it's really out by); where many slices overlap there's a sheet. From the outside
  // in, the first sheet spread over the wall and as strong as its surroundings: a wall's pictures make a stronger one further in.
  const sig = keep.map(i => Math.max(0.00015 * size, err ? err[i] / 3 : 0.002 * size));
  for (let a = 0; a < 3; a++) for (const side of [-1, 1]) {
    const edge = pct(CQ.map(c => side * c[a]), 0.90), v = Q.map((q, i) => ({ h: side * q[a], q, e: sig[i] })).filter(p => p.h > edge + 0.005 * size && p.e < 0.01 * size).sort((p, q) => q.h - p.h); if (v.length < 8) continue;
    // the room ends at its walls: next to nothing well measured lies beyond one (a level of shelf tops, the real ceiling over it, was taken for it)
    const sure = v.filter(p => p.e < 0.003 * size), ends = at => { let n = 0; for (const p of sure) { if (p.h <= at + 0.012 * size) break; n++; } return n <= Math.max(5, 0.02 * sure.length); };
    const o = [0, 1, 2].filter(i => i !== a), lo = o.map(i => pct(Q.map(q => q[i]), 0.03)), hi = o.map(i => pct(Q.map(q => q[i]), 0.97)), step = 0.0002 * size, n = Math.ceil((v[0].h - v.at(-1).h) / step) + 1, f = new Float64Array(n), top = v[0].h;
    // counted by how much of the wall backs a sheet, not by points: a picture is hundreds of points in one place
    const G = [16, 10], part = new Map(); for (const p of v) { const c = o.map((b, m) => Math.max(0, Math.min(G[m] - 1, Math.floor(G[m] * (p.q[b] - lo[m]) / (hi[m] - lo[m]))))).join(); if (!part.has(c)) part.set(c, []); part.get(c).push(p); }
    for (const ps of part.values()) { // each patch's say goes to its most exact points
      const W = ps.reduce((t, p) => t + 1 / p.e ** 2, 0.15 / (0.0005 * size) ** 2);
      for (const p of ps) { const r = Math.ceil(3 * p.e / step), c = Math.round((top - p.h) / step), w = 0.0005 * size / p.e ** 3 / W; for (let k = Math.max(0, c - r); k <= Math.min(n - 1, c + r); k++) f[k] += w * Math.exp(-0.5 * ((k - c) * step / p.e) ** 2); }
    }
    const near = Math.round(0.0018 * size / step), cellsOf = on => new Set(on.map(p => o.map((b, m) => Math.max(0, Math.min(3, Math.floor(4 * (p.q[b] - lo[m]) / (hi[m] - lo[m]))))).join())).size, found = [];
    for (let k = 1; k < n - 1; k++) {
      if (!(f[k] >= f[k - 1] && f[k] > f[k + 1])) continue;
      let most = 0; for (let j = Math.max(0, k - near); j < k + near && j < n; j++) most = Math.max(most, f[j]); if (f[k] < most) continue; // the strongest for 2 mm in each metre around
      const at = top - k * step, on = v.filter(p => Math.abs(p.h - at) < 2.5 * p.e); if (on.length >= 8 && f[k] >= 0.3) found.push({ k, at, on, cells: cellsOf(on), f: f[k] });
    }
    const camFar = Math.max(...CQ.map(c => side * c[a]));
    const put = (on, cells) => {
      let W = 0, H = 0; for (const p of on) { const w = 1 / p.e ** 2; W += w; H += w * p.h; }
      const hAt = H / W;
      // Reject interior planes that clip placed cameras or stray clusters far beyond the filmed room
      if (hAt < camFar - 0.005 * size || hAt > camFar + 0.45 * size) return false;
      planes.push({ axis: a, side, at: side * hAt, n: on.length, cells });
      return true;
    };
    // the outermost that's spread over the wall, isn't dwarfed by a sheet just further in (then it's that one's skirt, or strays), and ends the room
    const win = found.find(c => { const next = found.filter(q => q.at <= c.at && q.at > c.at - 0.022 * size); return c.cells >= 5 && c.f >= Math.max(0.25, 0.08 * Math.max(...next.map(q => q.f))) && c.on.length >= 0.035 * Math.max(...next.map(q => q.on.length)) && ends(c.at); });
    if (win && put(win.on, win.cells)) continue;
    // a bare ceiling has a dozen points, none of them good: the densest layer 4 mm in each metre thick, near where the room ends
    const thick = 0.005 * size; let best = null; for (const c of v) { if (c.h < top - 0.3 * size) break; const on = v.filter(p => Math.abs(p.h - c.h) < thick + p.e), cells = cellsOf(on), w = on.reduce((t, p) => t + 1 / (1 + p.e / thick), 0) * cells; if (on.length >= 8 && cells >= 4 && ends(c.h) && (!best || w > best.w)) best = { w, on, cells }; }
    if (best) put(best.on.map(p => ({ ...p, e: Math.hypot(p.e, thick) })), best.cells);
  }
  // Ensure every room axis has both sides (fallback to 5th/95th pct clamped near camera walk) so roomMesh doesn't invent extra space
  for (let a = 0; a < 3; a++) for (const side of [-1, 1]) {
    if (planes.some(p => p.axis === a && p.side === side)) continue;
    const vals = Q.map(q => q[a]).sort((p, r) => p - r);
    const cvals = CQ.map(c => c[a]).sort((p, r) => p - r);
    const qAt = side < 0 ? vals[Math.floor(0.05 * vals.length)] : vals[Math.floor(0.95 * vals.length)];
    const cLo = cvals[Math.floor(0.05 * cvals.length)], cHi = cvals[Math.min(cvals.length - 1, Math.floor(0.95 * cvals.length))];
    const cAt = side < 0 ? cLo - 0.12 * size : cHi + 0.12 * size;
    const at = side < 0 ? Math.max(qAt, cAt) : Math.min(qAt, cAt);
    if (Number.isFinite(at)) planes.push({ axis: a, side, at, n: 0, cells: 0 });
  }
  return { ax, planes, size };
}

// The places on those surfaces that the views agree are bare wall (or floor, or ceiling): [{ plane, X, rgb }], on a grid `cell` apart.
// A spot counts when at least three views see it much the same colour, with no measured point in front of it in those views (a
// plain sofa looks the same from everywhere too), and it joins up, without a jump in colour, with a measured point on the surface.
// near: an array to also get the guesses at the gaps between them in. views: [{ R, t, fx, fy, cx, cy, w, h, rgb (0..1, w x h x 3) }], points and err as roomPlanes takes them.
export function wallSpots(g, points, err, views, { cell = 0.014 * g.size, near = null } = {}) {
  const { ax, planes, size } = g, P = points.map(p => ax.map(a => dot(p, a))), good = points.map((_, i) => i).filter(i => err[i] < 0.008 * size), q = [0, 1, 2].map(a => [pct(good.map(i => P[i][a]), 0.01), pct(good.map(i => P[i][a]), 0.99)]);
  const ends = [0, 1, 2].map(a => [-1, 1].map((s, i) => planes.find(p => p.axis === a && p.side === s)?.at ?? q[a][i])); // how far each way the room goes
  // each view's nearest measured thing, in blocks of 1/24 of its width
  const blocks = views.map(v => { const b = v.w / 24, W = 24, H = Math.ceil(v.h / b), z = new Float32Array(W * H).fill(Infinity); for (const i of good) { const X = points[i], c = v.R[6] * X[0] + v.R[7] * X[1] + v.R[8] * X[2] + v.t[2]; if (c <= 0) continue; const x = Math.floor((v.fx * (v.R[0] * X[0] + v.R[1] * X[1] + v.R[2] * X[2] + v.t[0]) / c + v.cx) / b), y = Math.floor((v.fy * (v.R[3] * X[0] + v.R[4] * X[1] + v.R[5] * X[2] + v.t[1]) / c + v.cy) / b); if (x >= 0 && y >= 0 && x < W && y < H && c < z[y * W + x]) z[y * W + x] = c; } return { b, W, z }; });
  const out = [], apart = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])), mid = a => a.sort((x, y) => x - y)[a.length >> 1];
  planes.forEach((pl, k) => {
    const [a, b] = [0, 1, 2].filter(i => i !== pl.axis), na = Math.floor((ends[a][1] - ends[a][0]) / cell), nb = Math.floor((ends[b][1] - ends[b][0]) / cell), grid = new Array(na * nb).fill(null);
    for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
      const c = [0, 0, 0]; c[pl.axis] = pl.at; c[a] = ends[a][0] + (i + 0.5) * cell; c[b] = ends[b][0] + (j + 0.5) * cell; const X = [0, 1, 2].map(d => c[0] * ax[0][d] + c[1] * ax[1][d] + c[2] * ax[2][d]), r = [], gr = [], bl = [];
      views.forEach((v, n) => {
        const z = v.R[6] * X[0] + v.R[7] * X[1] + v.R[8] * X[2] + v.t[2]; if (z < 0.02 * size) return;
        const x = v.fx * (v.R[0] * X[0] + v.R[1] * X[1] + v.R[2] * X[2] + v.t[0]) / z + v.cx, y = v.fy * (v.R[3] * X[0] + v.R[4] * X[1] + v.R[5] * X[2] + v.t[1]) / z + v.cy; if (x < 1 || y < 1 || x >= v.w - 1 || y >= v.h - 1) return;
        const B = blocks[n]; if (B.z[Math.floor(y / B.b) * B.W + Math.floor(x / B.b)] < z - 0.04 * size) return;
        const o = 3 * ((y | 0) * v.w + (x | 0)); r.push(v.rgb[o]); gr.push(v.rgb[o + 1]); bl.push(v.rgb[o + 2]);
      });
      if (r.length < 3) continue;
      const Y = r.map((v, i) => 0.3 * v + 0.6 * gr[i] + 0.1 * bl[i]).sort((x, y) => x - y); if (Y[Math.floor(0.8 * Y.length)] - Y[Math.floor(0.2 * Y.length)] > 0.13) continue;
      grid[j * na + i] = { plane: k, i, j, X, rgb: [mid(r), mid(gr), mid(bl)] };
    }
    if (!pl.n) return; // never plant wall splats on fallback planes with no measured points
    // joined up from the measured points on it (and on what hangs flat on it)
    const seen = new Uint8Array(na * nb), queue = []; for (const i of good) if (Math.abs(P[i][pl.axis] - pl.at) < 0.01 * size) { const x = Math.floor((P[i][a] - ends[a][0]) / cell), y = Math.floor((P[i][b] - ends[b][0]) / cell); for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + u, Y = y + v, o = Y * na + X; if (X >= 0 && Y >= 0 && X < na && Y < nb && grid[o] && !seen[o]) { seen[o] = 1; queue.push(o); } } }
    const start = queue.splice(0), parts = []; seen.fill(0);
    for (const o0 of start) { if (seen[o0]) continue; seen[o0] = 1; const q = [o0]; for (let h = 0; h < q.length; h++) { const s = grid[q[h]]; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = s.i + u, Y = s.j + v, o = Y * na + X, t = X >= 0 && Y >= 0 && X < na && Y < nb ? grid[o] : null; if (t && !seen[o] && apart(t.rgb, s.rgb) < 0.07) { seen[o] = 1; q.push(o); } } } parts.push(q); }
    // The surface itself is the largest stretch; another counts if it's of the same colour. A plain sofa against the wall has
    // measured points at its back edge and looks the same from everywhere, and it was taken for wall and cut out of the model.
    parts.sort((x, y) => y.length - x.length); const main = parts[0] || [], some = main.filter((_, i) => i % Math.max(1, main.length >> 6) === 0).map(o => grid[o].rgb), on = new Array(na * nb);
    for (const q of parts) { const c = [0, 1, 2].map(a => mid(q.map(o => grid[o].rgb[a]))); if (q === main || some.some(m => apart(m, c) < 0.07)) for (const o of q) { on[o] = grid[o]; out.push(grid[o]); } }
    // gaps in it, up to 8 spots wide, guessed to be more of it: for the 3D model, which checks each against its own picture
    if (near) for (let r = 0; r < 8; r++) { const add = []; for (let o = 0; o < na * nb; o++) { if (on[o]) continue; const i = o % na, j = (o / na) | 0, n = [i > 0 && on[o - 1], i < na - 1 && on[o + 1], j > 0 && on[o - na], j < nb - 1 && on[o + na]].find(Boolean); if (n) add.push([o, { plane: k, i, j, rgb: n.rgb, guess: true }]); } for (const [o, s] of add) { on[o] = s; near.push(s); } }
  });
  return { spots: out, ends, cell };
}

// How far the measured surface stands in front of each surface of the room, spot by spot (the middle of the points within 5% of the
// room's size of it), where there are enough to tell. Not along the edges, where the next wall's points are.
export function standing(planes, G, ends, cell, ax, cloud, size) {
  const far = planes.map(() => new Map());
  for (let i = 0; i < cloud.pos.length; i += 3) { const X = [cloud.pos[i], cloud.pos[i + 1], cloud.pos[i + 2]], q = ax.map(a => dot(a, X)); planes.forEach((p, k) => { const d = p.side * (p.at - q[p.axis]); if (d < -0.02 * size || d > 0.05 * size) return; const g = G[k], x = Math.floor((q[g.a] - ends[g.a][0]) / cell), y = Math.floor((q[g.b] - ends[g.b][0]) / cell); if (x < 1 || y < 1 || x >= g.na - 1 || y >= g.nb - 1) return; const o = y * g.na + x; if (!far[k].has(o)) far[k].set(o, []); far[k].get(o).push(d); }); }
  return far.map(m => { const out = new Map(); for (const [o, v] of m) if (v.length >= 5) out.set(o, v.sort((a, b) => a - b)[v.length >> 1]); return out; });
}
export const grids = (planes, ends, cell) => planes.map(p => { const [a, b] = [0, 1, 2].filter(i => i !== p.axis), na = Math.floor((ends[a][1] - ends[a][0]) / cell), nb = Math.floor((ends[b][1] - ends[b][0]) / cell); return { a, b, na, nb, on: new Array(na * nb) }; });
// The walls moved to where the measured points on their bare places lie: the camera solve has a handful of points on a plain wall,
// and put one 3 cm out, or at the front of its pictures.
export function onWalls(g, pts, err, maps, cloud, turn = true) {
  const { ax, planes, size } = g, { spots, ends, cell } = wallSpots(g, pts, err, maps), far = standing(planes, grids(planes, ends, cell), ends, cell, ax, cloud, size);
  const mid = v => v.sort((a, b) => a - b)[v.length >> 1], G = grids(planes, ends, cell), bare = planes.map((p, k) => spots.filter(s => s.plane === k).map(s => ({ s, d: far[k].get(s.j * G[k].na + s.i) })).filter(v => v.d !== undefined));
  if (turn) { // the room's own direction too: how much further one end of each wall lies than the other, all walls together
    const all = []; planes.forEach((p, k) => { if (p.axis === 1 || bare[k].length < 40) return; const along = p.axis === 0 ? 'j' : 'i', v = bare[k].map(({ s, d }) => [(s[along] + 0.5) * cell, d]), w = []; for (let i = 0; i < v.length; i += 2) { const q = v[(i + (v.length >> 1)) % v.length], l = q[0] - v[i][0]; if (Math.abs(l) > 0.1 * size) w.push((q[1] - v[i][1]) / l); } if (w.length > 15) all.push({ n: w.length, t: mid(w) * p.side * (p.axis === 0 ? 1 : -1) }); });
    const N = all.reduce((t, a) => t + a.n, 0), t = N ? all.reduce((s, a) => s + a.n * a.t, 0) / N : 0;
    if (Math.abs(t) > 1e-4 && Math.abs(t) < 0.02) { const X = ax[0].map((v, i) => v + t * ax[2][i]), l = Math.hypot(...X), x = X.map(v => v / l), z = ax[2].map((v, i) => (v - t * ax[0][i]) / l), c = [0, 1, 2].map(a => (ends[a][0] + ends[a][1]) / 2), M = [0, 1, 2].map(i => c[0] * ax[0][i] + c[1] * ax[1][i] + c[2] * ax[2][i]), to = [x, ax[1], z];
      return onWalls({ ...g, ax: to, planes: planes.map(p => ({ ...p, at: p.at + dot(to[p.axis], M) - c[p.axis] })) }, pts, err, maps, cloud, false); } // turned about the room's middle
  }
  return { ...g, planes: planes.map((p, k) => (bare[k].length >= 12 ? { ...p, at: p.at - p.side * mid(bare[k].map(v => v.d)) } : p)) };
}

// What a 3D model needs of it later (view.json `shape`): the surfaces, the most exact points, and every point on a surface (a
// bare wall has a few dozen, none of them among the best, and without them nothing says it's there).
export function roomShape(g, points, err, most = 10000) {
  const r = (v, d = 4) => +v.toFixed(d), on = i => g.planes.some(p => Math.abs(dot(g.ax[p.axis], points[i]) - p.at) < Math.min(0.01 * g.size, 2.5 * Math.max(0.0003 * g.size, err[i] / 3)));
  const keep = err.map((e, i) => [e, i]).sort((a, b) => a[0] - b[0]).filter(([e, i], n) => e < 0.02 * g.size && (n < most || on(i)));
  return { ax: g.ax.map(a => a.map(v => r(v, 6))), planes: g.planes.map(p => ({ ...p, at: r(p.at) })), size: r(g.size), points: keep.flatMap(([e, i]) => [...points[i].map(v => r(v)), r(e)]) };
}

// Which places the room's bare surfaces rule out. near(x, y, z): on one, within `by` of it, or just behind it. behind(x, y, z): the other side
// of one from most of the cameras, so nothing there can be seen: training leaves clouds there, and from outside they hide the room.
// What's seen through a window or a doorway isn't: there the wall has no bare spots.
export function walled(g, { spots, ends, cell }, cams, by = 0.02 * g.size) {
  const { ax, planes } = g, G = grids(planes, ends, cell), at = p => ax.map(a => dot(a, p)), C = cams.filter((_, i) => i % Math.max(1, Math.floor(cams.length / 16)) === 0).map(c => at(center(c))); for (const s of spots) { const { on, na } = G[s.plane]; on[s.j * na + s.i] = 1; }
  const bare = (k, q) => { const { a, b, na, nb, on } = G[k], x = Math.floor((q[a] - ends[a][0]) / cell), y = Math.floor((q[b] - ends[b][0]) / cell); return x >= 0 && y >= 0 && x < na && y < nb && on[y * na + x] === 1; };
  return {
    near: (x, y, z) => { const q = at([x, y, z]); return planes.some((p, k) => { const d = p.side * (p.at - q[p.axis]); return d < by && d > -3 * by && bare(k, q); }); },
    behind: (x, y, z) => { const q = at([x, y, z]); if (!planes.some(p => p.side * (p.at - q[p.axis]) < -by)) return false; let n = 0; for (const c of C) { let t = 1, w = -1; planes.forEach((p, k) => { const d = q[p.axis] - c[p.axis]; if (p.side * d <= 0) return; const s = (p.at - c[p.axis]) / d; if (s > 0 && s < t) { t = s; w = k; } }); if (w >= 0 && bare(w, c.map((v, i) => v + t * (q[i] - v)))) n++; } return n > 0.75 * C.length; },
  };
}

// The room's surfaces measured by matching the frames (js/stereo.js), on a thread of its own: about a minute on a computer. Null when it
// can't be done here; the room is then made as before. onProgress(0-1).
export function measureRoom(files, cams, points, log = () => {}, onProgress = () => {}) {
  const C = cams.map(center), mid = [0, 1, 2].map(a => pct(C.map(c => c[a]), 0.5)), X = points.map(p => p.X), size = 2 * pct(X.map(p => Math.hypot(...sub(p, mid))), 0.75), worker = new Worker(new URL('./stereo-worker.js?v=1', import.meta.url), { type: 'module' });
  return new Promise(done => {
    const end = (cloud, why) => { worker.terminate(); if (why) log(`measured surfaces: none (${why})`); done(cloud); };
    worker.onerror = e => end(null, e.message || 'the worker failed');
    worker.onmessage = ({ data: m }) => { if (m.progress != null) return onProgress(m.progress); if (m.error) return end(null, m.error); log(`measured surfaces: ${m.cloud.pos.length / 3} points from ${m.frames} frames in ${m.secs.toFixed(0)} s`); end(m.cloud.pos.length > 30000 ? m.cloud : null); };
    worker.postMessage({ files, size, points: X, cams: cams.map(c => ({ name: c.name, R: [...c.R], t: [...c.t], f: c.f ?? c.fx, fy: c.fy ?? c.f ?? c.fx, cx: c.cx, cy: c.cy, w: c.width ?? c.w, h: c.height ?? c.h })) });
  });
}

// Before training: points planted over the bare walls, floor and ceiling. files: the frames the cameras are of. Returns
// cloud: the points measured by matching frames (js/stereo.js), if there are any, which put the walls where they are.
// { add: [{ X, rgb }], shape, walls } with walls for walled(...walls, cams), and shape what the 3D model needs later (view.json `shape`): the surfaces and the best points.
export async function plantRoom(files, cams, points, log = () => {}, cloud = null) {
  const X = points.map(p => p.X), err = points.map(p => p.s ?? 1e9); let g = roomPlanes(cams, X, err); if (!g) { log('room: too few points to find its walls'); return { add: [], shape: null, walls: null }; }
  const by = new Map(files.map(f => [f.name, f])), every = Math.max(1, Math.ceil(cams.length / 90)), views = [];
  for (let i = 0; i < cams.length; i += every) {
    const k = cams[i], f = by.get(k.name); if (!f) continue; const bmp = await createImageBitmap(f), w = 320, h = Math.round(320 * bmp.height / bmp.width), s = w / bmp.width, c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h); bmp.close();
    const d = x.getImageData(0, 0, w, h).data, rgb = new Float32Array(3 * w * h); for (let p = 0; p < w * h; p++) for (let a = 0; a < 3; a++) rgb[3 * p + a] = d[4 * p + a] / 255; const F = k.f ?? k.fx;
    views.push({ R: k.R, t: k.t, fx: F * s, fy: (k.fy ?? F) * s, cx: (k.cx ?? (w / s) / 2) * s, cy: (k.cy ?? (h / s) / 2) * s, w, h, rgb });
  }
  if (cloud) g = onWalls(g, X, err, views, cloud);
  // planted only on walls points were found on: a side with none gets a stand-in just past the cameras (for the model's box), which
  // on a whole floor stood in the middle of the house, and a sheet of wall colour planted on it hung in the air (first floor, 2026-12-20)
  const gw = { ...g, planes: g.planes.filter(p => p.n > 0) };
  const W = wallSpots(gw, X, err, views), { spots } = W, NAME = [['wall', 'wall'], ['floor', 'ceiling'], ['wall', 'wall']];
  log(`room: found ${g.planes.map(p => `${NAME[p.axis][+(p.side > 0)]} (${p.n} points)`).join(', ') || 'no flat walls'}; planted ${spots.length} spots on them`);
  return { add: spots.map(s => ({ X: s.X, rgb: s.rgb })), shape: roomShape(g, X, err), walls: [{ ax: gw.ax, planes: gw.planes, size: gw.size }, { spots: spots.map(({ plane, i, j }) => ({ plane, i, j })), ends: W.ends, cell: W.cell }] };
}

// How far the room reaches along its own directions, [side, height, other side], in the splat's units: from wall to wall, or
// where a wall wasn't found, over the points.
export function roomSpans({ ax, planes, points }) {
  return [0, 1, 2].map(a => { const p = planes.filter(q => q.axis === a); if (p.length === 2) return Math.abs(p[0].at - p[1].at); const v = []; for (let i = 0; i < points.length; i += 4) v.push(dot(ax[a], [points[i], points[i + 1], points[i + 2]])); const lo = p.find(q => q.side < 0)?.at ?? pct(v, 0.01), hi = p.find(q => q.side > 0)?.at ?? pct(v, 0.99); return hi - lo; });
}

// Interior free-space carving for room scans: voxels on rays between >= 2 cameras and confirmed 3D points (with a 1-voxel
// safety margin around every point) are marked empty so training cannot place mid-air floaters/billboards in front of cameras.
export function roomFreeAir(cams, points, { behind = null, res = 120 } = {}) {
  const X = points.map(p => p.X || p);
  if (cams.length < 4 || X.length < 100) return behind || (() => false);
  const C = cams.map(center);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const c of C) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c[k]); hi[k] = Math.max(hi[k], c[k]); }
  for (const p of X) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const h = Math.max(1e-3, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / res);
  for (let k = 0; k < 3; k++) { lo[k] -= h; hi[k] += h; }
  const NX = Math.ceil((hi[0] - lo[0]) / h) + 1, NY = Math.ceil((hi[1] - lo[1]) / h) + 1, NZ = Math.ceil((hi[2] - lo[2]) / h) + 1, NXY = NX * NY;
  const occ = new Uint8Array(NXY * NZ), hits = new Uint8Array(NXY * NZ), seen = new Int32Array(NXY * NZ).fill(-1);
  const idx = (x, y, z) => (x >= 0 && y >= 0 && z >= 0 && x < NX && y < NY && z < NZ ? x + y * NX + z * NXY : -1);
  for (const p of X) {
    const i = idx(Math.floor((p[0] - lo[0]) / h), Math.floor((p[1] - lo[1]) / h), Math.floor((p[2] - lo[2]) / h));
    if (i >= 0) occ[i] = 1;
  }
  for (const c of C) {
    const gx = Math.floor((c[0] - lo[0]) / h), gy = Math.floor((c[1] - lo[1]) / h), gz = Math.floor((c[2] - lo[2]) / h);
    for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy + dz * dz > 5) continue;
      const i = idx(gx + dx, gy + dy, gz + dz); if (i >= 0 && !occ[i]) hits[i] = Math.max(hits[i], 3); // where a camera stood is air
    }
  }
  // Rays go from each camera only to the points it saw (`v`: the names of the frames a point was matched in). Cast to every point
  // in its picture, a ray from the living room ran through the wall to the kitchen's points behind it and cleared the wall. Points
  // without `v` (planted, from depth) cast none.
  const byName = new Map(cams.map((c, i) => [c.name, i])), sees = cams.map(() => []);
  points.forEach((p, pi) => { if (p.v) for (const n of p.v) { const ci = byName.get(n); if (ci != null) sees[ci].push(pi); } });
  const most = Math.max(1, ...sees.map(s => s.length)), everyP = Math.max(1, Math.floor(most / 4000));
  cams.forEach((cam, ci) => {
    const c = C[ci], R = cam.R, t = cam.t;
    for (let k = 0; k < sees[ci].length; k += everyP) {
      const p = X[sees[ci][k]], z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + t[2];
      if (z <= 2 * h) continue;
      const dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2], dist = Math.hypot(dx, dy, dz);
      const stop = Math.min(0.94, Math.max(0, 1 - 2.2 * h / Math.max(1e-6, dist))), steps = Math.min(96, Math.floor(dist * stop / (0.8 * h)));
      for (let s = 1; s <= steps; s++) {
        const f = stop * s / steps;
        const i = idx(Math.floor((c[0] + f * dx - lo[0]) / h), Math.floor((c[1] + f * dy - lo[1]) / h), Math.floor((c[2] + f * dz - lo[2]) / h));
        if (i < 0) continue;
        if (occ[i]) break;
        if (seen[i] !== ci) { seen[i] = ci; if (hits[i] < 255) hits[i]++; }
      }
    }
  });
  // cleared: crossed by rays from three cameras, with no point in it or next to it (a plain floor between its points, by a glass
  // table whose reflections are points under the floor, stays)
  const near = i => { const x = i % NX, y = Math.floor(i / NX) % NY, z = Math.floor(i / NXY); for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = idx(x + dx, y + dy, z + dz); if (j >= 0 && occ[j]) return true; } return false; };
  const clear = new Uint8Array(NXY * NZ); let cleared = 0;
  for (let i = 0; i < clear.length; i++) if (hits[i] >= 3 && !occ[i] && !near(i)) { clear[i] = 1; cleared++; }
  const kill = (x, y, z) => {
    if (behind?.(x, y, z)) return true;
    const i = idx(Math.floor((x - lo[0]) / h), Math.floor((y - lo[1]) / h), Math.floor((z - lo[2]) / h));
    return i >= 0 && clear[i] === 1;
  };
  kill.cleared = cleared; kill.of = NXY * NZ;
  return kill;
}
