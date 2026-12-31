// Rooms nobody walked into (2026-12-29): a space the filmed house closes in on three or four sides is a room behind a shut door, not a gap in the model. House 1's bathroom was missing.
// They are built as plain rooms, walls and floor only, and listed in house.closed as [x0, z0, x1, z1], so that the plan can say "Not filmed" and no camera is put in them.
import { inRooms } from './houseknee.js?v=2';
const WALL = 0.12, LEAST = 0.85, AREA = 1.6, REACH = 3.2; // metres: between the room and the walls about it; its short side; its floor; how far off a side may be

export function closedRooms(H, { log = () => {} } = {}) {
  const u = H.u, g = 0.05 * u, xs = H.edges.flatMap(e => [e[0], e[2]]), zs = H.edges.flatMap(e => [e[1], e[3]]), x0 = Math.min(...xs), z0 = Math.min(...zs), W = Math.ceil((Math.max(...xs) - x0) / g), D = Math.ceil((Math.max(...zs) - z0) / g), house = new Uint8Array(W * D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) house[z * W + x] = inRooms(H, x0 + (x + 0.5) * g, z0 + (z + 0.5) * g) ? 1 : 0;
  const R = Math.round(REACH * u / g), hit = (x, z, dx, dz) => { for (let i = 1; i <= R; i++) { const a = x + i * dx, b = z + i * dz; if (a < 0 || b < 0 || a >= W || b >= D) return false; if (house[b * W + a]) return true; } return false; };
  const free = Uint8Array.from({ length: W * D }, (_, i) => { const x = i % W, z = (i / W) | 0; return !house[i] && [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(d => hit(x, z, ...d)).length >= 3 ? 1 : 0; }), out = [], T = WALL * u;
  for (let round = 0; round < 3; round++) { // the largest rectangle left, by its floor
    let best = null; const h = new Int32Array(W); for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) { h[x] = free[z * W + x] ? h[x] + 1 : 0; for (let w = 1, m = h[x]; m > 0; w++) { if (!best || w * m > best.n) best = { n: w * m, x: x - w + 1, z: z - m + 1, w, d: m }; if (x - w < 0) break; m = Math.min(m, h[x - w]); } }
    if (!best) break; for (let z = best.z; z < best.z + best.d; z++) free.fill(0, z * W + best.x, z * W + best.x + best.w);
    const r = [x0 + best.x * g + T, z0 + best.z * g + T, x0 + (best.x + best.w) * g - T, z0 + (best.z + best.d) * g - T], w = (r[2] - r[0]) / u, d = (r[3] - r[1]) / u; if (Math.min(w, d) < LEAST || w * d < AREA) break; out.push(r.map(v => Math.round(v * 1e4) / 1e4)); log(`a closed room nobody filmed: ${w.toFixed(1)} by ${d.toFixed(1)} m`);
  }
  if (!out.length) return H;
  return { ...H, closed: out, cells: [...H.cells, ...out.map(([a, b, c, d]) => [[a, b], [c, b], [c, d], [a, d]])], edges: [...H.edges, ...out.flatMap(([a, b, c, d]) => [[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]])] };
}

// Drop any unfilmed placeholder rooms previously added by closedRooms() so exports and plans only contain filmed space.
export function stripClosed(H) {
  if (!H?.closed?.length) return H;
  const eps = 1e-3 * (H.u || 1), eq = (p, q) => Math.abs(p - q) < eps;
  const sameBox = (cell, [a, b, c, d]) => cell?.length === 4 && [[a, b], [c, b], [c, d], [a, d]].every((pt, i) => eq(cell[i][0], pt[0]) && eq(cell[i][1], pt[1]));
  const boxEdges = H.closed.flatMap(([a, b, c, d]) => [[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]]);
  const sameEdge = (e, f) => e.length >= 4 && ((eq(e[0], f[0]) && eq(e[1], f[1]) && eq(e[2], f[2]) && eq(e[3], f[3])) || (eq(e[0], f[2]) && eq(e[1], f[3]) && eq(e[2], f[0]) && eq(e[3], f[1])));
  const { closed: _, ...rest } = H;
  return { ...rest, cells: H.cells.filter(c => !H.closed.some(b => sameBox(c, b))), edges: H.edges.filter(e => !boxEdges.some(f => sameEdge(e, f))) };
}

// A stub of wall under 30 cm that ends in the open is a door's frame or something beside it: one stood wedged in House 1's back door
export function noStubs(H) {
  const e = 0.03 * H.u, on = (x, z, not) => [...H.edges, ...H.inner].some(s => { if (s === not) return false; const dx = s[2] - s[0], dz = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - s[0] - t * dx, z - s[1] - t * dz) < e; });
  return { ...H, inner: H.inner.filter(s => s.length > 4 || Math.hypot(s[2] - s[0], s[3] - s[1]) > 0.3 * H.u || (on(s[0], s[1], s) && on(s[2], s[3], s))) };
}

// A closet that stands out into a room, its door shut: the plan took its place for floor, as nothing says otherwise but the frames, whose looks end on its side and never come out behind it (House 1's second corner door was missing, 2026-12-29).
// Looks at head height are counted in 10 cm squares. Built only where nine frames or more end on the line, it starts at a wall, and another wall's line lies behind it to close it off.
export function closets(H, maps, { ax, floor, log = () => {} } = {}) {
  const u = H.u, g = 0.1, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], all = H.cells.flat(), lo = k => Math.min(...all.map(p => p[k])) / u - 0.2, x0 = lo(0), z0 = lo(1), nx = Math.ceil((Math.max(...all.map(p => p[0])) / u + 0.2 - x0) / g), nz = Math.ceil((Math.max(...all.map(p => p[1])) / u + 0.2 - z0) / g), pass = new Uint16Array(nx * nz), stop = new Uint16Array(nx * nz);
  for (const m of maps) {
    const own = C => { const p = [0, 1, 2].map(k => m.R[k] * C[0] + m.R[3 + k] * C[1] + m.R[6 + k] * C[2]); return [dot(p, ax[0]) / u, (dot(p, ax[1]) - floor) / u, dot(p, ax[2]) / u]; }, E = own(m.t.map(v => -v)), saw = new Set(), hit = new Set(), cell = (x, z) => { const a = Math.floor((x - x0) / g), c = Math.floor((z - z0) / g); return a >= 0 && c >= 0 && a < nx && c < nz ? c * nx + a : -1; };
    for (let y = 0; y < m.h; y += 3) for (let x = 0; x < m.w; x += 3) { const z = m.depth[y * m.w + x]; if (!(z > 0 && z < 1e6)) continue; const q = own([(x + 0.5 - m.cx) / m.fx * z - m.t[0], (y + 0.5 - m.cy) / m.fy * z - m.t[1], z - m.t[2]]), L = Math.hypot(q[0] - E[0], q[2] - E[2]), N = Math.ceil(L / 0.05);
      for (let i = 0; i < N; i++) { const f = i / N, r = f * L; if (r > 4 || r > L - 0.2 - 0.03 * L) break; const h = E[1] + f * (q[1] - E[1]); if (h > 1.1 && h < 2) saw.add(cell(E[0] + f * (q[0] - E[0]), E[2] + f * (q[2] - E[2]))); }
      if (L < 4 && q[1] > 1.1 && q[1] < 2) hit.add(cell(q[0], q[2])); }
    for (const i of saw) if (i >= 0) pass[i]++; for (const i of hit) if (i >= 0) stop[i]++; }
  const walls = [...H.edges, ...H.inner].map(e => e.slice(0, 4).map(v => v / u)), off = (e, x, z) => { const dx = e[2] - e[0], dz = e[3] - e[1], t = Math.max(0, Math.min(1, ((x - e[0]) * dx + (z - e[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - e[0] - t * dx, z - e[1] - t * dz); }, along = (e, way) => Math.abs(e[way ? 2 : 3] - e[way ? 0 : 1]) > 0.9 * Math.hypot(e[2] - e[0], e[3] - e[1]);
  const inB = (B, x, z) => { if (B.p) return B.p.reduce((c, a, i) => { const b = B.p.at(i - 1); return (a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !c : c; }, false); const X = x - B.x, Z = z - B.z, cs = Math.cos(B.turn || 0), sn = Math.sin(B.turn || 0); return Math.abs(X * cs + Z * sn) < B.w / 2 && Math.abs(-X * sn + Z * cs) < B.d / 2; }, tall = H.things.filter(t => t.tall > 1), free = (x, z) => inRooms(H, x * u, z * u) && !tall.some(t => t.blocks.some(B => inB(B, x * u, z * u)));
  let best = null; for (const way of [0, 1]) for (const s of [1, -1]) { // way 1: a wall along x; s: the side it is seen from
    const A = way ? nx : nz, B = way ? nz : nx, at = (V, r, l) => (r < 0 || l < 0 || r >= A || l >= B ? 0 : V[way ? l * nx + r : r * nx + l]), spot = (r, l) => (way ? [x0 + (r + 0.5) * g, z0 + (l + 0.5) * g] : [x0 + (l + 0.5) * g, z0 + (r + 0.5) * g]);
    for (let l = 2; l < B - 3; l++) { let run = 0, sum = 0; for (let r = 0; r <= A; r++) {
      const hit = at(stop, r, l) + at(stop, r, l - s), front = at(pass, r, l + 2 * s), ok = r < A && hit >= 5 && hit > 1.5 * Math.max(1, at(pass, r, l - 2 * s)) && front >= 4 && Math.max(at(pass, r, l - 3 * s), at(pass, r, l - 4 * s)) <= Math.max(2, front / 4) && [0, 2, 3].every(k => free(...spot(r, l - k * s))) && [0, 1, 2, 3, 4, 5].every(k => !walls.some(e => along(e, way) && off(e, ...spot(r, l - k * s)) < 0.12));
      if (ok) { run++; sum += hit; continue; }
      if (run >= 5 && sum / run >= 9 && (!best || sum > best.sum)) for (const [end, d] of [[r - run - 1, 1], [r, -1]]) if (walls.some(e => off(e, ...spot(end, l)) < 0.15)) { // it starts at a wall, and runs on while looks still end on it
        let far = d > 0 ? r - 1 : r - run; while (Math.max(at(stop, far + d, l), at(stop, far + d, l - s)) >= 4) far += d;
        const line = spot(0, l)[way ? 1 : 0] - s * g / 2, from = spot(end, l)[way ? 0 : 1], to = spot(far, l)[way ? 0 : 1] + d * g / 2, C = walls.filter(e => along(e, way) && [e.slice(0, 2), e.slice(2)].some(p => Math.abs(p[way ? 0 : 1] - from) < 0.25)).map(e => e[way ? 1 : 0]).filter(v => (line - v) * s > 0.4 && (line - v) * s < 1.3).sort((a, b) => (b - a) * s), start = walls.filter(e => along(e, 1 - way) && off(e, ...spot(end, l)) < 0.15).map(e => e[way ? 0 : 1])[0];
        if (C.length && start != null && Math.abs(to - start) > 0.6 && Math.abs(to - start) < 2.5) best = { sum, way, line, start, to, back: C[0], n: Math.round(sum / run) }; }
      run = sum = 0; } } }
  if (!best) return H;
  const { way, line, start, to, back, n } = best, p = (a, b) => (way ? [a * u, b * u] : [b * u, a * u]); log(`a closet standing out into the room: ${Math.abs(to - start).toFixed(1)} by ${Math.abs(line - back).toFixed(1)} m, ${n} frames end on it`);
  const T = 0.06, f = line + Math.sign(back - line) * T, e = to + Math.sign(start - to) * T; // the looks end on its faces: its walls, 12 cm thick, lie behind those
  return { ...H, inner: [...H.inner, [...p(start, f), ...p(e, f)], [...p(e, f), ...p(e, back)], [...p(e, back), ...p(start, back)]] };
}
