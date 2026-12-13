// A room's model in pieces that each fit a printer, so it can be printed larger than the printer is (2026-12-12). Not a grid:
// seen from above, every place has a price (through a sofa or a picture dear, along a floorboard's joint, a rug's edge or the
// foot of a cabinet cheap), and each cut takes the cheapest winding way across what it splits. Whatever still doesn't fit is
// split again by a way of its own, so cuts don't line up. Through the floor's and walls' thickness the cut slopes at 45°: the
// pieces overlap, no light shows through, they find their place when slid together, and neither side needs support to print.
// All on the model's voxel grid (js/room-mesh.js `grid`), so every piece is a closed solid of its own.
import { wellComposed } from './print.js?v=5';
import { surfaceNets, taubin, windsOutward } from './mesh.js?v=15';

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
  const stands = i => tall[i] > 0.025 * roomH, apart = (a, b) => (a && b ? Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) : 0);
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const i = z * NX + x; if (!inX(x) || !inZ(z)) continue;
    if (stands(i)) { cost[i] = 14 + 40 * tall[i] / roomH; continue; }
    let edge = 0; for (const [a, b] of [[1, 0], [0, 1]]) { const p = x + a < NX && x - a >= 0 && z + b < NZ && z - b >= 0; if (p) edge = Math.max(edge, apart(rgb[i + a + b * NX], rgb[i - a - b * NX])); }
    let foot = false; for (let b = -2; b <= 2 && !foot; b++) for (let a = -2; a <= 2; a++) { const X = x + a, Z = z + b; if (X >= 0 && Z >= 0 && X < NX && Z < NZ && stands(Z * NX + X)) { foot = true; break; } }
    cost[i] = Math.min(foot ? 0.55 : 1, 1 - 0.75 * Math.min(1, edge / 0.12)); // a line in the floor, or the shadow at a thing's foot, hides it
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
  return { cost, tall, rgb };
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
  const soft = way.map((_, u) => { let s = 0, t = 0; for (let d = -4; d <= 4; d++) { const g = Math.exp(-d * d / 5); s += g * way[Math.max(0, Math.min(nu - 1, u + d))]; t += g; } return s / t; }); // no stair steps
  return { way: soft, price: best[(nu - 1) * w + v] };
}

// The cuts that make every piece fit: bed [across, along, up] and all sizes in grid units, lap: how far a joint reaches under its
// neighbour. Returns a tree: { box, mask, y: [from, to] } for a piece, or { axis (0: the cut crosses x = way[z], 2: z = way[x],
// 1: a level, way its height everywhere), way, a, b } for a cut, a on its lower side. Several layouts are tried: a cut's price
// is what it goes through, and every piece more costs too, so neither slivers nor a seam through the sofa come cheap.
export function planCuts(grid, costs, bed, lap, { each = 45 } = {}) {
  const { NX, NZ, lo, h, field, NY } = grid, { cost } = costs, NXY = NX * NY; let x0 = NX, x1 = 0, z0 = NZ, z1 = 0, y0 = NY, y1 = 0;
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) for (let y = 0; y < NY; y++) if (field[x + y * NX + z * NXY] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const room = bed.map(b => Math.floor((b - 2 * lap) / h)), big = Math.max(room[0], room[1]), small = Math.min(room[0], room[1]);
  const extent = mask => { let a0 = NX, a1 = -1, b0 = NZ, b1 = -1; for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (mask[z * NX + x]) { a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, z); b1 = Math.max(b1, z); } return [a0, b0, a1, b1]; };
  // levels: where the walls are cut across when they're taller than the printer, at the height that meets the least but wall
  const floors = (mask, box) => {
    let y1 = y0; for (let z = box[1]; z <= box[3]; z++) for (let x = box[0]; x <= box[2]; x++) if (mask[z * NX + x]) for (let y = NY - 1; y > y1; y--) if (field[x + y * NX + z * NXY] > 0) { y1 = y; break; } // this part's own top
    const tall = y1 - y0 + 1, k = Math.ceil(tall / room[2]); if (k < 2) return { tree: { box, mask, y: [y0, y1] }, price: each };
    const area = y => { let n = 0; for (let z = box[1]; z <= box[3]; z++) for (let x = box[0]; x <= box[2]; x++) if (mask[z * NX + x] && field[x + y * NX + z * NXY] > 0) n += cost[z * NX + x] > 3 ? 3 : 1; return n; };
    const cut = (from, k) => { if (k < 2) return { box, mask, y: [from, y1] }; const a = Math.max(from + 4, y1 + 1 - (k - 1) * room[2]), b = Math.min(from + room[2], y1 - 4); let at = b, best = Infinity; for (let y = a; y <= b; y++) { const p = area(y); if (p < best) { best = p; at = y; } } return { axis: 1, way: [at], a: { box, mask, y: [from, at] }, b: cut(at, k - 1) }; };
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
    let win = null; for (const t of tries.sort((p, q) => p.guess - q.guess).filter((t, i, all) => !all.slice(0, i).some(q => q.along === t.along && Math.abs(q.way[q.way.length >> 1] - t.way[t.way.length >> 1]) < 4)).slice(0, [10, 6, 3][depth] || 2)) {
      const way = new Float64Array(t.along ? NX : NZ); for (let u = 0; u < way.length; u++) way[u] = t.way[Math.max(0, Math.min(t.way.length - 1, u - t.p0))];
      const A = new Uint8Array(mask.length), B = new Uint8Array(mask.length); for (let z = b0; z <= b1; z++) for (let x = a0; x <= a1; x++) { const i = z * NX + x; if (mask[i]) ((t.along ? z <= way[x] : x <= way[z]) ? A : B)[i] = 1; }
      const a = split(A, depth + 1), b = split(B, depth + 1), price = t.price + a.price + b.price; if (a.tree && b.tree && (!win || price < win.price)) win = { price, tree: { axis: t.along ? 2 : 0, way, price: t.price, a: a.tree, b: b.tree } };
    }
    return win || { ...floors(mask, box), price: 1e6 };
  };
  const all = new Uint8Array(NX * NZ); for (let z = z0; z <= z1; z++) all.fill(1, z * NX + x0, z * NX + x1 + 1); return split(all, 0).tree;
}

// Every piece's solid. ends: the room's inside; wall: the thickness of floor and walls; gap: clearance left on each face of a
// joint (grid units); cut: which triangles are inside a joint; least: a bit smaller than this volume isn't worth a piece,
// and goes to a neighbour that still fits the printer (bed) with it. Returns [{ name, mesh (positions in the room's own directions), box, cut (triangle -> on a joint?) }].
export function roomPieces(grid, tree, { ends, wall, gap = 0, smooth = 2, least = (4 * grid.h) ** 3, bed = null }) {
  const { field, NX, NY, NZ, lo, h } = grid, NXY = NX * NY, out = [];
  // how deep in the floor or a wall a place is, 0 at the face seen from inside the room, 1 at the outside
  const depth = (X, Y, Z) => Math.max(0, Math.min(1, Math.max(ends[1][0] - Y, ends[0][0] - X, X - ends[0][1], ends[2][0] - Z, Z - ends[2][1]) / wall));
  const side = (cut, X, Y, Z) => { // over 0 on the cut's lower side, in grid units: sloped so the lower side reaches under the upper
    const d = depth(X, Y, Z); if (cut.axis === 1) return (lo[1] + (cut.way[0] + 0.5) * h + wall * depth(X, 1e9, Z) - Y) / (d > 0 && d < 1 ? Math.SQRT2 : 1);
    const u = ((cut.axis ? X : Z) - lo[cut.axis ? 0 : 2]) / h, N = cut.way.length, i = Math.max(0, Math.min(N - 2, Math.floor(u))), t = Math.max(0, Math.min(1, u - i)), c = cut.way[i] * (1 - t) + cut.way[i + 1] * t, s = cut.way[Math.min(N - 1, i + 2)] - cut.way[Math.max(0, i - 1)], v = cut.axis ? Z : X;
    return (lo[cut.axis] + (c + 0.5) * h + wall * d - v) / Math.hypot(1, s / 3, d > 0 && d < 1 ? 1 : 0);
  };
  const walk = (node, cuts) => {
    if (node.a) { walk(node.a, [...cuts, [node, 1]]); walk(node.b, [...cuts, [node, -1]]); return; }
    const [a0, b0, a1, b1] = node.box, m = Math.ceil(wall / h) + 4, x0 = Math.max(0, a0 - m), x1 = Math.min(NX - 1, a1 + m), z0 = Math.max(0, b0 - m), z1 = Math.min(NZ - 1, b1 + m), nx = x1 - x0 + 1, nz = z1 - z0 + 1, f = new Float32Array(nx * NY * nz), o = [lo[0] + x0 * h, lo[1], lo[2] + z0 * h];
    for (let z = 0; z < nz; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < nx; x++) {
      let v = field[x0 + x + y * NX + (z0 + z) * NXY]; if (x === 0 && x0 > 0 || x === nx - 1 && x1 < NX - 1 || z === 0 && z0 > 0 || z === nz - 1 && z1 < NZ - 1) v = -h;
      if (v > -h) { const X = lo[0] + (x0 + x) * h, Y = lo[1] + y * h, Z = lo[2] + (z0 + z) * h; for (const [c, s] of cuts) { const e = s * side(c, X, Y, Z) - gap; if (e < v) v = e; } }
      f[x + y * nx + z * nx * NY] = v;
    }
    out.push({ f, nx, nz, o, cuts, node, x0, z0 });
  };
  walk(tree, []);
  // a crumb a cut left on the wrong side (a corner of a frame, the tip of a leaf) goes to the piece it touches most
  for (let i = 0; i < out.length; i++) {
    const A = out[i], { f, nx, nz, x0, z0 } = A, seen = new Uint8Array(f.length), parts = [];
    for (let c0 = 0; c0 < f.length; c0++) { if (seen[c0] || f[c0] <= 0) continue; seen[c0] = 1; const q = [c0]; for (let k = 0; k < q.length; k++) { const c = q[k], x = c % nx, y = ((c / nx) | 0) % NY, z = (c / (nx * NY)) | 0; for (const [ok, j] of [[x > 0, c - 1], [x < nx - 1, c + 1], [y > 0, c - nx], [y < NY - 1, c + nx], [z > 0, c - nx * NY], [z < nz - 1, c + nx * NY]]) if (ok && !seen[j] && f[j] > 0) { seen[j] = 1; q.push(j); } } parts.push(q); }
    if (parts.length < 2 && parts[0]?.length * h ** 3 > least) continue;
    for (const q of parts) {
      if (q.length * h ** 3 > least) continue;
      const near = new Set(); for (const c of q) { const x = c % nx + x0, y = ((c / nx) | 0) % NY, z = ((c / (nx * NY)) | 0) + z0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let d = -2; d <= 2; d++) { const X = x + a, Y = y + b, Z = z + d; if (X >= 0 && Y >= 0 && Z >= 0 && X < NX && Y < NY && Z < NZ) near.add(X + Y * NX + Z * NXY); } }
      const span = (g, set) => { let lo = [1e9, 1e9, 1e9], hi = [-1, -1, -1]; for (const c of set) { const v = g(c); for (let a = 0; a < 3; a++) { if (v[a] < lo[a]) lo[a] = v[a]; if (v[a] > hi[a]) hi[a] = v[a]; } } return [lo, hi]; }, mine = span(c => [c % NX, ((c / NX) | 0) % NY, (c / NXY) | 0], near);
      let to = null, most = 0; for (let j = 0; j < out.length; j++) { if (j === i) continue; const B = out[j]; let n = 0; for (const c of near) { const X = c % NX - B.x0, Y = ((c / NX) | 0) % NY, Z = ((c / NXY) | 0) - B.z0; if (X >= 0 && Z >= 0 && X < B.nx && Z < B.nz && B.f[X + Y * B.nx + Z * B.nx * NY] > 0) n++; } if (n <= most) continue;
        if (bed) { B.span ??= (() => { const all = []; for (let c = 0; c < B.f.length; c++) if (B.f[c] > 0) all.push(c); return span(c => [c % B.nx + B.x0, ((c / B.nx) | 0) % NY, ((c / (B.nx * NY)) | 0) + B.z0], all); })(); const L = [0, 1, 2].map(a => (Math.max(B.span[1][a], mine[1][a]) - Math.min(B.span[0][a], mine[0][a]) + 1) * h); if (L[1] > bed[2] || Math.max(L[0], L[2]) > Math.max(bed[0], bed[1]) || Math.min(L[0], L[2]) > Math.min(bed[0], bed[1])) continue; }
        most = n; to = B; }
      if (to) for (const c of near) { const X = c % NX - to.x0, Y = ((c / NX) | 0) % NY, Z = ((c / NXY) | 0) - to.z0; if (X > 0 && Z > 0 && X < to.nx - 1 && Z < to.nz - 1) { const k = X + Y * to.nx + Z * to.nx * NY; to.f[k] = Math.max(to.f[k], field[c]); } }
      if (!to) continue; to.span = undefined;
      for (const c of q) f[c] = -0.25 * h; // gone from here
    }
  }
  for (const { f, nx, nz } of out) { // cells that meet only along an edge would pinch the surface: the one between them filled (js/print.js)
    const S = new Uint8Array(f.length); for (let i = 0; i < f.length; i++) S[i] = f[i] > 0 ? 1 : 0; wellComposed(S, nx, NY, nz); for (let i = 0; i < f.length; i++) if (S[i] && f[i] <= 0) f[i] = 0.25 * h;
  }
  let n = 0;
  return out.flatMap(({ f, nx, nz, o, cuts, node }) => {
    const { P, T } = surfaceNets(f, nx, NY, nz, o, h, 0, () => [0, 0, 0]);
    return apart({ positions: P, indices: T }, (4 * h) ** 3).map(mesh => { // smoothed, but not at the joints: rounded, their edges would show as a groove along the seam
    if (smooth > 0) { const p = mesh.positions, was = p.slice(), at = new Uint8Array(p.length / 3); for (let i = 0; i < at.length; i++) if (cuts.some(([q]) => Math.abs(side(q, p[3 * i], p[3 * i + 1], p[3 * i + 2])) < gap + 1.1 * h)) at[i] = 1; taubin(mesh, smooth); for (let i = 0; i < at.length; i++) if (at[i]) for (let k = 0; k < 3; k++) p[3 * i + k] = was[3 * i + k]; }
    mesh.cell = h; mesh.outward = windsOutward(mesh, f, nx, NY, nz, o, h);
    const p = mesh.positions, t = mesh.indices, cut = new Uint8Array(t.length / 3); for (let k = 0; k < cut.length; k++) { const c = [0, 1, 2].map(a => (p[3 * t[3 * k] + a] + p[3 * t[3 * k + 1] + a] + p[3 * t[3 * k + 2] + a]) / 3); if (depth(...c) > 0.2) for (const [q] of cuts) if (Math.abs(side(q, ...c)) < gap + 0.45 * h) { cut[k] = 1; break; } } // only well inside: the edge that shows keeps its picture
    return { name: String(++n), mesh, box: node.box, mask: node.mask, y: node.y, cut }; });
  });
}

// A cut can leave two bits of wall with nothing between them: each is a piece of its own. Crumbs under `least` (a volume) go.
function apart({ positions: p, indices: t }, least) {
  const nv = p.length / 3, up = Int32Array.from({ length: nv }, (_, i) => i), find = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }; for (let k = 0; k < t.length; k += 3) { const a = find(t[k]); up[find(t[k + 1])] = a; up[find(t[k + 2])] = find(a); }
  const by = new Map(); for (let k = 0; k < t.length; k += 3) { const a = find(t[k]); let g = by.get(a); if (!g) by.set(a, g = { T: [], v: 0 }); g.T.push(t[k], t[k + 1], t[k + 2]); const [i, j, l] = [3 * t[k], 3 * t[k + 1], 3 * t[k + 2]]; g.v += (p[i] * (p[j + 1] * p[l + 2] - p[j + 2] * p[l + 1]) - p[i + 1] * (p[j] * p[l + 2] - p[j + 2] * p[l]) + p[i + 2] * (p[j] * p[l + 1] - p[j + 1] * p[l])) / 6; }
  return [...by.values()].filter(g => Math.abs(g.v) > least).map(g => { const at = new Map(), P = []; const T = g.T.map(v => { let i = at.get(v); if (i == null) { at.set(v, i = P.length / 3); P.push(p[3 * v], p[3 * v + 1], p[3 * v + 2]); } return i; }); return { positions: Float32Array.from(P), colors: new Float32Array(P.length), indices: Uint32Array.from(T) }; });
}

// The plan to put it together by: the room from above, its seams and the pieces' numbers. Returns { w, h, rgba, marks: [{ x, y, text }] }.
export function piecesMap(grid, rgb, pieces, S = 4) {
  const { NX, NZ } = grid, w = NX * S, h = NZ * S, rgba = new Uint8ClampedArray(4 * w * h), own = new Int16Array(NX * NZ).fill(-1), ids = new Map();
  for (const p of pieces) { if (!ids.has(p.mask)) ids.set(p.mask, { n: ids.size, names: [], s: [0, 0, 0] }); ids.get(p.mask).names.push(p.name); }
  for (const [mask, d] of ids) for (let i = 0; i < mask.length; i++) if (mask[i]) { own[i] = d.n; d.s[0] += i % NX; d.s[1] += (i / NX) | 0; d.s[2]++; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y / S) | 0) * NX + ((x / S) | 0), o = 4 * (y * w + x), c = rgb[i] || [0.85, 0.84, 0.8]; let edge = false; for (const [a, b] of [[2, 0], [0, 2], [-2, 0], [0, -2]]) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h || own[((Y / S) | 0) * NX + ((X / S) | 0)] !== own[i]) edge = true; } for (let a = 0; a < 3; a++) rgba[o + a] = own[i] < 0 ? 12 : edge ? [200, 245, 70][a] : 255 * (0.25 + 0.6 * c[a]); rgba[o + 3] = 255; }
  return { w, h, rgba, marks: [...ids.values()].map(d => ({ x: S * d.s[0] / d.s[2], y: S * d.s[1] / d.s[2], text: d.names.join('·') })) };
}
