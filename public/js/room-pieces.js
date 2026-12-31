// A room's model in pieces that each fit a printer, so it can be printed larger than the printer is (2026-12-12). Not a grid:
// seen from above, every place has a price (through a sofa or a picture dear, along a floorboard's joint, a rug's edge or the
// foot of a cabinet cheap), and each cut takes the cheapest winding way across what it splits. Whatever still doesn't fit is
// split again by a way of its own, so cuts don't line up. What holds the pieces together is hidden in the floor and walls (js/room-joints.js).
// All on the model's voxel grid (js/room-mesh.js `grid`), so every piece is a closed solid of its own.
import { wellComposed } from './print.js?v=10';
import { flatten } from './flatten.js?v=2';
import { makeJoints, wallsOf } from './room-joints.js?v=2';
import { surfaceNets, taubin, windsOutward } from './mesh.js?v=45';

// Specks of haze hanging in the room, off everything, emptied from the grid: only what hangs together with the room is kept.
export function dropLoose({ field, NX, NY, NZ, h }) {
  const NXY = NX * NY, id = new Int32Array(field.length), q = new Int32Array(field.length); let n = 0, best = 0, most = 0;
  for (let i = 0; i < field.length; i++) { if (id[i] || field[i] <= 0) continue; id[i] = ++n; let a = 0, b = 0; q[b++] = i; while (a < b) { const c = q[a++], x = c % NX, y = ((c / NX) | 0) % NY, z = (c / NXY) | 0; for (const [ok, j] of [[x > 0, c - 1], [x < NX - 1, c + 1], [y > 0, c - NX], [y < NY - 1, c + NX], [z > 0, c - NXY], [z < NZ - 1, c + NXY]]) if (ok && !id[j] && field[j] > 0) { id[j] = n; q[b++] = j; } } if (b > most) { most = b; best = n; } }
  for (let i = 0; i < field.length; i++) if (id[i] && id[i] !== best) field[i] = -0.25 * h;
}

// Seen from above, in grid cells (x + z * NX): how high the solid stands over the floor (grid units), and what it costs to cut there.
// colour: (x, y, z in room units) -> [r, g, b] or null. ends: the room's inside (js/room-mesh.js `room.ends`).
export function cutCosts(grid, ends, colour) {
  const { field, NX, NY, NZ, lo, h } = grid, NXY = NX * NY, n = NX * NZ, tall = new Float32Array(n), cost = new Float32Array(n).fill(1), floorY = ends[1][0], roomH = ends[1][1] - floorY, rgb = new Array(n);
  const inX = x => lo[0] + x * h > ends[0][0] && lo[0] + x * h < ends[0][1], inZ = z => lo[2] + z * h > ends[2][0] && lo[2] + z * h < ends[2][1];
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) { if (!inX(x) || !inZ(z)) continue; let y = NY - 1; while (y > 0 && field[x + y * NX + z * NXY] <= 0) y--; tall[z * NX + x] = Math.max(0, lo[1] + y * h - floorY); rgb[z * NX + x] = colour(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h); }
  // lines in the floor (between boards or tiles, a pattern's): darker or lighter than what's a little to either side. 0 to 1
  const lum = i => (rgb[i] ? 0.3 * rgb[i][0] + 0.6 * rgb[i][1] + 0.1 * rgb[i][2] : null), lines = new Float32Array(n), raw = [new Float32Array(n), new Float32Array(n)];
  for (let z = 3; z < NZ - 3; z++) for (let x = 3; x < NX - 3; x++) { const i = z * NX + x; if (!inX(x) || !inZ(z) || tall[i] > 0.025 * roomH) continue; const me = lum(i); if (me == null) continue; for (const [k, d] of [[0, 1], [1, NX]]) { const a = lum(i - 3 * d), b = lum(i + 3 * d), c = lum(i - 2 * d), e = lum(i + 2 * d); if (a == null || b == null || c == null || e == null) continue; raw[k][i] = Math.max(0, Math.min(a, b, c, e) - me, 0.7 * (me - Math.max(a, b, c, e))); } }
  // a line goes on for a while: each place takes the middle of what's 10 cells along it either way, so gaps close and specks go
  for (let z = 3; z < NZ - 3; z++) for (let x = 3; x < NX - 3; x++) { const i = z * NX + x; if (tall[i] > 0.025 * roomH || !inX(x) || !inZ(z)) continue; let best = 0; for (const [k, d, at, N] of [[0, NX, z, NZ], [1, 1, x, NX]]) { const v = []; for (let j = -10; j <= 10; j++) if (at + j >= 0 && at + j < N) { const q = raw[k][i + j * d], l = raw[k][i + j * d - (k ? NX : 1)] || 0, r = raw[k][i + j * d + (k ? NX : 1)] || 0; v.push(Math.max(q, 0.8 * l, 0.8 * r)); } v.sort((p, q) => p - q); if (raw[k][i] > 0.006 || v[v.length >> 1] > 0.03) best = Math.max(best, v[Math.floor(0.45 * v.length)]); } lines[i] = Math.min(1, Math.max(0, (best - 0.014) / 0.03)); }
  const stands = i => tall[i] > 0.025 * roomH, apart = (a, b) => (a && b ? Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) : 0);
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const i = z * NX + x; if (!inX(x) || !inZ(z)) continue;
    if (stands(i)) { cost[i] = 14 + 40 * tall[i] / roomH; continue; }
    let edge = 0; for (const [a, b] of [[1, 0], [0, 1]]) { const p = x + a < NX && x - a >= 0 && z + b < NZ && z - b >= 0; if (p) edge = Math.max(edge, apart(rgb[i + a + b * NX], rgb[i - a - b * NX])); }
    let foot = false; for (let b = -2; b <= 2 && !foot; b++) for (let a = -2; a <= 2; a++) { const X = x + a, Z = z + b; if (X >= 0 && Z >= 0 && X < NX && Z < NZ && stands(Z * NX + X)) { foot = true; break; } }
    cost[i] = Math.min(foot ? 0.55 : 1, 1 - 0.6 * Math.min(1, edge / 0.12), 1 - 0.93 * lines[i]); // a line in the floor, or the shadow at a thing's foot, hides it
  }
  // the walls' own cells: what the cut would run up there. Their price is the dearest of what stands against the wall and how far
  // its colours stray from plain wall up the whole height (a picture, a window, a door)
  const wallPrice = (axis, side, k) => { // k: the cell along the wall
    const at = ends[axis][side < 0 ? 0 : 1], o = axis === 0 ? 2 : 0, p = [0, 0, 0]; p[axis] = at - side * 0.4 * h; p[o] = lo[o] + k * h; const cs = []; for (let j = 1; j < 16; j++) { p[1] = floorY + roomH * j / 17; const c = colour(p[0], p[1], p[2]); if (c) cs.push(c); } return cs; };
  for (const [axis, N] of [[0, NZ], [2, NX]]) for (const side of [-1, 1]) {
    const cols = Array.from({ length: N }, (_, k) => wallPrice(axis, side, k)), all = cols.flat(); if (!all.length) continue; const mid = [0, 1, 2].map(a => all.map(c => c[a]).sort((p, q) => p - q)[all.length >> 1]);
    const edge = Math.round((ends[axis][side < 0 ? 0 : 1] - lo[axis]) / h), odd = cols.map(cs => (cs.length ? cs.filter(c => apart(c, mid) > 0.16).length / cs.length : 0));
    for (let k = 0; k < N; k++) {
      let by = 0; for (let d = 1; d <= 3; d++) { const e = edge - side * d, i = axis === 0 ? k * NX + e : e * NX + k; by = Math.max(by, tall[i] || 0); }
      const price = 1 + 30 * odd[k] + (by > 0.025 * roomH ? 14 + 40 * by / roomH : 0); for (let e = edge; e >= 0 && e < (axis === 0 ? NX : NZ); e += side) cost[axis === 0 ? k * NX + e : e * NX + k] = price;
    }
  }
  // a house: nothing to cut where there's no floor, and a cut crosses walls straight, away from corners, rather than run along one and leave it standing on its own foot
  if (ends.house) for (const W = wallsOf(ends.house, ends.wall), near = 2.6 * ends.wall, z0 = 0, i = { z: z0 }; i.z < NZ; i.z++) for (let x = 0; x < NX; x++) {
    const c = i.z * NX + x, X = lo[0] + x * h, Z = lo[2] + i.z * h; let by = Infinity, turn = Infinity; for (const w of W) { const s = (X - w.x) * w.dx + (Z - w.z) * w.dz, d = (X - w.x) * w.nx + (Z - w.z) * w.nz, a = Math.max(0, -d, d - ends.wall), b = Math.max(0, -s, s - w.L); by = Math.min(by, Math.hypot(a, b)); if (a < near) turn = Math.min(turn, Math.hypot(a, Math.min(Math.abs(s), Math.abs(s - w.L)))); }
    const on = field[c % NX + NX * Math.round((ends[1][0] - 0.5 * ends.wall - lo[1]) / h) + i.z * NXY] > 0; if (!on) cost[c] = 0.05; else if (by <= near) cost[c] = Math.max(by <= 0 ? 5 : 3, by > 0 && stands(c) ? cost[c] : 0) + (turn < near ? 8 : 0);
  }
  return { cost, tall, rgb, lines };
}

// Those lines cut into the floor, `deep` at most (grid units): in a print of one colour they are what's left of its pattern, and
// a seam that follows one can't be told from the rest.
export function engrave({ field, NX, NY, NZ, lo, h }, { lines, tall }, floorY, deep) {
  const NXY = NX * NY, j = Math.round((floorY - lo[1]) / h);
  for (let z = 1; z < NZ - 1; z++) for (let x = 1; x < NX - 1; x++) { const i = z * NX + x; if (!(lines[i] > 0.15) || tall[i] > 1.5 * h) continue; for (let y = Math.max(0, j - 5); y < Math.min(NY, j + 4); y++) { const c = x + y * NX + z * NXY; field[c] = Math.min(field[c], floorY - deep * lines[i] - (lo[1] + y * h)); } }
}

// The cheapest way across: for each step along one direction (u), where the cut is in the other (v): v = way[u]. from, to: the
// band of v it must stay in. at(u, v): the price there. Steps of up to 4 cells sideways, paid for by their length.
export function cheapestWay(nu, from, to, at, most = 4) {
  const w = to - from + 1, best = new Float64Array(nu * w), back = new Int8Array(nu * w);
  for (let v = 0; v < w; v++) best[v] = at(0, from + v);
  for (let u = 1; u < nu; u++) for (let v = 0; v < w; v++) {
    let b = Infinity, k = 0; const here = at(u, from + v);
    for (let d = -most; d <= most; d++) { const p = v + d; if (p < 0 || p >= w) continue; let c = best[(u - 1) * w + p] + here * Math.hypot(1, d) + 0.04 * Math.abs(d); if (Math.abs(d) > 1) for (let s = 1; s < Math.abs(d); s++) c += 0.5 * at(u, from + v + Math.sign(d) * s); if (c < b) { b = c; k = d; } }
    best[u * w + v] = b; back[u * w + v] = k;
  }
  let v = 0; for (let i = 1; i < w; i++) if (best[(nu - 1) * w + i] < best[(nu - 1) * w + v]) v = i;
  const way = new Float64Array(nu); for (let u = nu - 1; u >= 0; u--) { way[u] = from + v; v += back[u * w + v]; }
  const soft = way.map((_, u) => { let s = 0, t = 0; for (let d = -3; d <= 3; d++) { const g = Math.exp(-d * d / 2.5); s += g * way[Math.max(0, Math.min(nu - 1, u + d))]; t += g; } return s / t; }); // no stair steps
  return { way: soft, price: best[(nu - 1) * w + v] };
}

// The cuts that make every piece fit: bed [across, along, up] and all sizes in grid units, lap: how far a joint reaches under its
// neighbour. Returns a tree: { box, mask, y: [from, to] } for a piece, or { axis (0: the cut crosses x = way[z], 2: z = way[x],
// 1: a level, way its height everywhere), way, a, b } for a cut, a on its lower side. Several layouts are tried: a cut's price
// is what it goes through, and every piece more costs too, so neither slivers nor a seam through the sofa come cheap.
export function planCuts(grid, costs, bed, lap, { each = 70 } = {}) {
  const { NX, NZ, lo, h, field, NY } = grid, { cost } = costs, NXY = NX * NY; let x0 = NX, x1 = 0, z0 = NZ, z1 = 0, y0 = NY, y1 = 0;
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) for (let y = 0; y < NY; y++) if (field[x + y * NX + z * NXY] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const room = bed.map(b => Math.floor((b - 2 * lap) / h)), big = Math.max(room[0], room[1]), small = Math.min(room[0], room[1]);
  const extent = mask => { let a0 = NX, a1 = -1, b0 = NZ, b1 = -1; for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (mask[z * NX + x]) { a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, z); b1 = Math.max(b1, z); } return [a0, b0, a1, b1]; };
  // levels: where the walls are cut across when they're taller than the printer, at the height that meets the least but wall
  const floors = (mask, box) => {
    let y1 = y0; for (let z = box[1]; z <= box[3]; z++) for (let x = box[0]; x <= box[2]; x++) if (mask[z * NX + x]) for (let y = NY - 1; y > y1; y--) if (field[x + y * NX + z * NXY] > 0) { y1 = y; break; } // this part's own top
    const tall = y1 - y0 + 1, k = Math.ceil(tall / room[2]); if (k < 2) return { tree: { box, mask, y: [y0, y1] }, price: each };
    const area = y => { let n = 0; for (let z = box[1]; z <= box[3]; z++) for (let x = box[0]; x <= box[2]; x++) if (mask[z * NX + x] && field[x + y * NX + z * NXY] > 0) n += cost[z * NX + x] > 3 ? 3 : 1; return n; };
    const cut = (from, k) => { if (k < 2) return { box, mask, y: [from, y1] }; const a = Math.max(from + 4, y1 + 1 - (k - 1) * room[2]), b = Math.min(from + room[2], y1 - 4); let at = b, best = Infinity; for (let y = a; y <= b; y++) { const p = area(y); if (p < best) { best = p; at = y; } } return { axis: 1, way: [at], mask, a: { box, mask, y: [from, at] }, b: cut(at, k - 1) }; };
    return { tree: cut(y0, k), price: each * k };
  };
  const split = (mask, depth) => {
    const box = extent(mask), [a0, b0, a1, b1] = box, L = [a1 - a0 + 1, b1 - b0 + 1]; if (a1 < 0) return { tree: null, price: 0 };
    if (Math.max(...L) <= big && Math.min(...L) <= small) return floors(mask, box);
    if (depth > 8) return { ...floors(mask, box), price: 1e6 };
    const tries = [];
    for (const along of [0, 1]) for (const R of big === small ? [big] : [big, small]) { const S = along ? b0 : a0, len = L[along], k0 = Math.ceil(len / R); if (k0 < 2) continue;
      for (const k of [k0, k0 + 1]) for (let i = 1; i < k; i++) { const least = Math.ceil(0.25 * R), from = Math.max(S + least, S + Math.ceil(len - (k - i) * R)), to = Math.min(S + len - 1 - least, S + Math.floor(i * R)); if (to - from < 2) continue;
        // the cheapest in the whole band, and in each third of it: which leaves the rest of the room easy to cut isn't known yet
        const [p0, p1] = along ? [a0, a1] : [b0, b1], third = (to - from) / 3, bands = to - from < 12 ? [[from, to]] : [[from, to], ...[0, 1, 2].map(j => [Math.round(from + j * third), Math.round(from + (j + 1) * third)])];
        for (const [from, to] of bands) { const r = cheapestWay(p1 - p0 + 1, from, to, (u, v) => { const j = along ? v * NX + p0 + u : (p0 + u) * NX + v; return mask[j] ? cost[j] : 0.02; }); tries.push({ ...r, p0, along, guess: r.price + each * (k - 1) }); } } }
    if (!tries.length) return { ...floors(mask, box), price: 1e6 };
    let win = null; for (const t of tries.sort((p, q) => p.guess - q.guess).filter((t, i, all) => !all.slice(0, i).some(q => q.along === t.along && Math.abs(q.way[q.way.length >> 1] - t.way[t.way.length >> 1]) < 4)).slice(0, [10, 6, 2][depth] || 1)) {
      const way = new Float64Array(t.along ? NX : NZ); for (let u = 0; u < way.length; u++) way[u] = t.way[Math.max(0, Math.min(t.way.length - 1, u - t.p0))];
      const A = new Uint8Array(mask.length), B = new Uint8Array(mask.length); for (let z = b0; z <= b1; z++) for (let x = a0; x <= a1; x++) { const i = z * NX + x; if (mask[i]) ((t.along ? z <= way[x] : x <= way[z]) ? A : B)[i] = 1; }
      const a = split(A, depth + 1), b = split(B, depth + 1), price = t.price + a.price + b.price; if (a.tree && b.tree && (!win || price < win.price)) win = { price, tree: { axis: t.along ? 2 : 0, way, mask, price: t.price, a: a.tree, b: b.tree } };
    }
    return win || { ...floors(mask, box), price: 1e6 };
  };
  const all = new Uint8Array(NX * NZ); for (let z = z0; z <= z1; z++) all.fill(1, z * NX + x0, z * NX + x1 + 1); return split(all, 0).tree;
}

// Every piece's solid, with the joints that hold them together (js/room-joints.js). ends: the room's inside, `top` its rim; mm:
// millimetres for a grid unit; J: the fit. bed: the printer, in grid units. A bit smaller than `least` mm3 that a cut left on the
// wrong side goes to a later piece if it can (an earlier one would be in the way of the piece under it), or goes. Returns
// [{ name (the order they go together in), mesh (positions in the room's own directions), box, mask, cut (triangle -> in a joint?) }].
export function roomPieces(grid, tree, { ends, mm, J, smooth = 2, flat = false /* walls and furniture are planes already (js/house.js) */, least = 10000, onProgress = () => {} }) {
  const { field, NX, NY, NZ, lo, h } = grid, NXY = NX * NY, { side } = makeJoints(grid, tree, ends, mm, J), leaves = [], H = J.cell / mm, loose = least / mm ** 3 / h ** 3;
  const walk = (n, cuts) => { if (n.a) { walk(n.a, [...cuts, [n, 1]]); walk(n.b, [...cuts, [n, -1]]); } else leaves.push({ node: n, cuts }); }; walk(tree, []);
  // whose each cell of the coarse grid is, by the seams alone, and the bits cut off from their piece
  const seam = (n, x, y, z) => (n.axis === 1 ? n.way[0] + 0.5 - y : (n.axis === 2 ? n.way[x] + 0.5 - z : n.way[z] + 0.5 - x)), id = new Int16Array(field.length).fill(-1), moved = new Map();
  for (let c = 0; c < field.length; c++) { if (field[c] <= 0) continue; const x = c % NX, y = ((c / NX) | 0) % NY, z = (c / NXY) | 0; let n = tree; while (n.a) n = seam(n, x, y, z) > 0 ? n.a : n.b; id[c] = n.leaf ??= leaves.findIndex(l => l.node === n); }
  { const seen = new Uint8Array(field.length), parts = leaves.map(() => []); for (let c0 = 0; c0 < field.length; c0++) { if (seen[c0] || id[c0] < 0) continue; seen[c0] = 1; const q = [c0], me = id[c0]; for (let k = 0; k < q.length; k++) { const c = q[k], x = c % NX, y = ((c / NX) | 0) % NY, z = (c / NXY) | 0; for (const [ok, j] of [[x > 0, c - 1], [x < NX - 1, c + 1], [y > 0, c - NX], [y < NY - 1, c + NX], [z > 0, c - NXY], [z < NZ - 1, c + NXY]]) if (ok && !seen[j] && id[j] === me) { seen[j] = 1; q.push(j); } } parts[me].push(q); }
    parts.forEach((ps, me) => { for (const q of ps) { if (q.length > loose) continue; const n = new Map(); for (const c of q) for (const j of [c - 1, c + 1, c - NX, c + NX, c - NXY, c + NXY]) if (id[j] >= 0 && id[j] !== me) n.set(id[j], (n.get(id[j]) || 0) + 1); const to = [...n].filter(([k]) => k > me).sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1; for (const c of q) moved.set(c, to); } }); }
  const solid = (X, Y, Z) => { const x = (X - lo[0]) / h, y = (Y - lo[1]) / h, z = (Z - lo[2]) / h, i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); if (i < 0 || j < 0 || k < 0 || i >= NX - 1 || j >= NY - 1 || k >= NZ - 1) return -h; const a = x - i, b = y - j, d = z - k, c = i + j * NX + k * NXY, m = (p, q, t) => p + (q - p) * t; return m(m(m(field[c], field[c + 1], a), m(field[c + NX], field[c + NX + 1], a), b), m(m(field[c + NXY], field[c + NXY + 1], a), m(field[c + NXY + NX], field[c + NXY + NX + 1], a), b), d); };
  let n = 0; const all = [], joint = (X, Y, Z) => Math.max(ends[1][0] - Y, ends[0][0] - X, X - ends[0][1], ends[2][0] - Z, Z - ends[2][1]) * mm;
  leaves.forEach(({ node, cuts }, me) => {
    const [a0, b0, a1, b1] = node.box, m = (J.reach + 3) / mm, [y0, y1] = node.y, from = [lo[0] + a0 * h - m, lo[1] + (y0 - 2) * h, lo[2] + b0 * h - m], to = [lo[0] + a1 * h + m, lo[1] + (y1 + 2) * h + (cuts.some(([c, s]) => c.axis === 1 && s > 0) ? 8 / mm : 0), lo[2] + b1 * h + m], [nx, ny, nz] = to.map((v, a) => Math.ceil((v - from[a]) / H) + 1), f = new Float32Array(nx * ny * nz).fill(-H);
    for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const X = from[0] + x * H, Y = from[1] + y * H, Z = from[2] + z * H; let v = solid(X, Y, Z); if (v <= -H) continue;
      let w = v; for (const [c, s] of cuts) { const [e, g] = side(c, X, Y, Z), q = (s * e - g) / mm; if (q < w) w = q; }
      if (moved.size) { const c = Math.round((X - lo[0]) / h) + Math.round((Y - lo[1]) / h) * NX + Math.round((Z - lo[2]) / h) * NXY, t = moved.get(c); if (t === me) w = v; else if (t != null) w = Math.min(w, -0.25 * H); }
      f[x + y * nx + z * nx * ny] = w;
    }
    const S = new Uint8Array(f.length); for (let i = 0; i < f.length; i++) S[i] = f[i] > 0 ? 1 : 0; wellComposed(S, nx, ny, nz); for (let i = 0; i < f.length; i++) if (S[i] && f[i] <= 0) f[i] = 0.25 * H; // cells that meet only along an edge would pinch the surface (js/print.js)
    const { P, T } = surfaceNets(f, nx, ny, nz, from, H, 0, () => [0, 0, 0]);
    for (const mesh of apart({ positions: P, indices: T }, least / mm ** 3 / 8)) {
      let p = mesh.positions, t = mesh.indices; const close = (X, Y, Z) => cuts.some(([c]) => Math.abs(side(c, X, Y, Z)[0]) < J.gap + 1.2 * J.cell);
      // smoothed where the scan shows, not at the joints: rounded, their edges would show as a groove, and not fit
      if (smooth > 0) { const was = p.slice(), keep = new Uint8Array(p.length / 3); for (let i = 0; i < keep.length; i++) if (close(p[3 * i], p[3 * i + 1], p[3 * i + 2])) keep[i] = 1; taubin(mesh, smooth); for (let i = 0; i < keep.length; i++) if (keep[i]) for (let k = 0; k < 3; k++) p[3 * i + k] = was[3 * i + k]; }
      mesh.cell = H; mesh.outward = windsOutward(mesh, f, nx, ny, nz, from, H); if (flat) { Object.assign(mesh, flatten(mesh, { near: 0.004 * H, fixed: i => close(p[3 * i], p[3 * i + 1], p[3 * i + 2]) })); p = mesh.positions; t = mesh.indices; } const cut = new Uint8Array(t.length / 3); for (let k = 0; k < cut.length; k++) { const c = [0, 1, 2].map(a => (p[3 * t[3 * k] + a] + p[3 * t[3 * k + 1] + a] + p[3 * t[3 * k + 2] + a]) / 3); if (joint(...c) > 0.3 && close(...c)) cut[k] = 1; }
      all.push({ name: String(++n), mesh, box: node.box, mask: node.mask, y: node.y, cut });
    }
    onProgress((me + 1) / leaves.length);
  });
  return all;
}

// A cut can leave two bits of wall with nothing between them: each is a piece of its own. Crumbs under `least` (a volume) go.
function apart({ positions: p, indices: t }, least) {
  const nv = p.length / 3, up = Int32Array.from({ length: nv }, (_, i) => i), find = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }; for (let k = 0; k < t.length; k += 3) { const a = find(t[k]); up[find(t[k + 1])] = a; up[find(t[k + 2])] = find(a); }
  const by = new Map(); for (let k = 0; k < t.length; k += 3) { const a = find(t[k]); let g = by.get(a); if (!g) by.set(a, g = { T: [], v: 0 }); g.T.push(t[k], t[k + 1], t[k + 2]); const [i, j, l] = [3 * t[k], 3 * t[k + 1], 3 * t[k + 2]]; g.v += (p[i] * (p[j + 1] * p[l + 2] - p[j + 2] * p[l + 1]) - p[i + 1] * (p[j] * p[l + 2] - p[j + 2] * p[l]) + p[i + 2] * (p[j] * p[l + 1] - p[j + 1] * p[l])) / 6; }
  return [...by.values()].filter(g => Math.abs(g.v) > least).map(g => { const at = new Map(), P = []; const T = g.T.map(v => { let i = at.get(v); if (i == null) { at.set(v, i = P.length / 3); P.push(p[3 * v], p[3 * v + 1], p[3 * v + 2]); } return i; }); return { positions: Float32Array.from(P), colors: new Float32Array(P.length), indices: Uint32Array.from(T) }; });
}

// The plan to put it together by: the room from above, its seams and the pieces' numbers. Returns { w, h, rgba, marks: [{ x, y, text }] }.
export function piecesMap(grid, rgb, pieces, S = 4, rest = 0) { // rest: how much of the colours to show where there's no piece
  const { NX, NZ } = grid, w = NX * S, h = NZ * S, rgba = new Uint8ClampedArray(4 * w * h), own = new Int16Array(NX * NZ).fill(-1), ids = new Map();
  for (const p of pieces) { if (!ids.has(p.mask)) ids.set(p.mask, { n: ids.size, names: [], s: [0, 0, 0] }); ids.get(p.mask).names.push(p.name); }
  for (const [mask, d] of ids) for (let i = 0; i < mask.length; i++) if (mask[i]) { own[i] = d.n; d.s[0] += i % NX; d.s[1] += (i / NX) | 0; d.s[2]++; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y / S) | 0) * NX + ((x / S) | 0), o = 4 * (y * w + x), c = rgb[i] || [0.85, 0.84, 0.8]; let edge = false; for (const [a, b] of [[2, 0], [0, 2], [-2, 0], [0, -2]]) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h || own[((Y / S) | 0) * NX + ((X / S) | 0)] !== own[i]) edge = true; } for (let a = 0; a < 3; a++) rgba[o + a] = own[i] < 0 ? 12 + 255 * rest * c[a] : edge ? [200, 245, 70][a] : 255 * (0.25 + 0.6 * c[a]); rgba[o + 3] = 255; }
  return { w, h, rgba, marks: [...ids.values()].map(d => ({ x: S * d.s[0] / d.s[2], y: S * d.s[1] / d.s[2], text: d.names.join('·') })) };
}
