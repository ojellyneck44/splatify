// A house's plan as a builder would draw it (2026-12-25): walls as straight lines at right angles or 45 degrees, from what the filming cameras saw.
// Every view's depth says which upright surfaces it saw and which way they face. Those pile up along the walls' lines; the lines, drawn right across
// the plan, cut it into cells, and each cell is room or not by whether cameras looked through it, with borders kept where a wall was seen.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Every upright surface the views saw, in the room's own directions: { x, z, y (0 floor, 1 ceiling), a (its facing angle), w (m2 seen), v (view) }.
function uprights(maps, { ax, floor, H }, step = 2, flats = false) {
  const cap = Math.ceil(maps.reduce((s, m) => s + Math.ceil(m.w / step) * Math.ceil(m.h / step), 0)), S = { x: new Float32Array(cap), z: new Float32Array(cap), y: new Float32Array(cap), a: new Float32Array(cap), w: new Float32Array(cap), n: 0, cams: [], flat: [] };
  const u = H / 2.6; // about a metre
  for (const m of maps) {
    const C = [0, 1, 2].map(a => -(m.R[a] * m.t[0] + m.R[3 + a] * m.t[1] + m.R[6 + a] * m.t[2])), c = ax.map(a => dot(a, C)), M = ax.map(a => [dot(m.R.slice(0, 3), a), dot(m.R.slice(3, 6), a), dot(m.R.slice(6, 9), a)]); S.cams.push(c);
    const at = (x, y) => { const z = m.depth[y * m.w + x]; if (!(z > 0)) return null; const X = (x + 0.5 - m.cx) / m.fx, Y = (y + 0.5 - m.cy) / m.fy; return [z * (M[0][0] * X + M[0][1] * Y + M[0][2]), z * (M[1][0] * X + M[1][1] * Y + M[1][2]), z * (M[2][0] * X + M[2][1] * Y + M[2][2]), z]; };
    const r = Math.max(3, Math.round(m.w / 80));
    for (let y = r; y < m.h - r; y += step) for (let x = r; x < m.w - r; x += step) {
      const p = at(x, y); if (!p) continue; const h = (c[1] + p[1] - floor) / H; if (h < (flats ? -0.3 : 0.02) || h > (flats ? 1.4 : 1.02)) continue;
      const l = at(x - r, y), q = at(x + r, y), t = at(x, y - r), b = at(x, y + r); if (!l || !q || !t || !b) continue; const z = p[3]; if (Math.abs(l[3] + q[3] - 2 * z) > 0.03 * z || Math.abs(t[3] + b[3] - 2 * z) > 0.03 * z) continue; // a fold or an edge
      const A = [q[0] - l[0], q[1] - l[1], q[2] - l[2]], B = [b[0] - t[0], b[1] - t[1], b[2] - t[2]]; let n = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]]; const L = Math.hypot(...n); if (!L) continue; n = n.map(v => v / L); if (dot(n, p) > 0) n = n.map(v => -v);
      if (flats && Math.abs(n[1]) > 0.95) { S.flat.push({ y: c[1] + p[1], up: n[1] > 0 }); continue; } if (Math.abs(n[1]) > 0.35) continue; const far = Math.hypot(p[0], p[1], p[2]), cos = -dot(n, p) / far; if (cos < 0.2) continue;
      const i = S.n++; S.x[i] = c[0] + p[0]; S.z[i] = c[2] + p[2]; S.y[i] = h; S.a[i] = Math.atan2(n[2], n[0]); S.w[i] = Math.min(4, (z * z * step * step / (m.fx * m.fy) / cos) / (u * u) * 1e4) / (1 + (far / (4 * u)) ** 2);
    }
  }
  return S;
}

// A depth model gets a room's shape right and its size a little wrong, by a different amount each frame. Here each frame's scale is the one that puts
// its walls where the other frames have theirs, its floor at the floor and its ceiling at the ceiling. Changes each map's depth; returns the factors.
export function lineUp(maps, shape, { rounds = 6, step = 6, log = () => {} } = {}) {
  const { ax, planes } = shape, floor = planes.find(p => p.axis === 1 && p.side < 0).at, H = planes.find(p => p.axis === 1 && p.side > 0).at - floor, u = H / 2.6, c = 0.05 * u, F = maps.map(m => {
    const one = uprights([m], { ax, floor, H }, step, true), C = one.cams[0]; return { C, x: one.x.slice(0, one.n), z: one.z.slice(0, one.n), y: one.y.slice(0, one.n), a: one.a.slice(0, one.n), w: one.w.slice(0, one.n), flat: one.flat, k: 1, pts: null };
  }), K = []; for (let k = 0.6; k < 1.67; k *= 1.015) K.push(k);
  // the camera solve's own points are exact: how many of those matched in a frame (`seen`) agree with its depth at each scale
  maps.forEach((m, n) => { const rat = []; for (const X of m.seen || []) { const z = m.R[6] * X[0] + m.R[7] * X[1] + m.R[8] * X[2] + m.t[2]; if (z <= 0.1 * u) continue; const x = Math.floor(m.fx * (m.R[0] * X[0] + m.R[1] * X[1] + m.R[2] * X[2] + m.t[0]) / z + m.cx), y = Math.floor(m.fy * (m.R[3] * X[0] + m.R[4] * X[1] + m.R[5] * X[2] + m.t[1]) / z + m.cy); if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue; const d = m.depth[y * m.w + x]; if (d > 0) rat.push(Math.log(z / d)); }
    F[n].pts = K.map(k => { let v = 0; for (const q of rat) v += Math.exp(-(((q - Math.log(k)) / 0.04) ** 2)); return rat.length < 40 ? 0 : v / rat.length; }); });
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const f of F) { x0 = Math.min(x0, f.C[0]); x1 = Math.max(x1, f.C[0]); z0 = Math.min(z0, f.C[2]); z1 = Math.max(z1, f.C[2]); } x0 -= 6 * u; z0 -= 6 * u; const nx = Math.ceil((x1 + 6 * u - x0) / c), nz = Math.ceil((z1 + 6 * u - z0) / c), D = 4; // facing in quarter turns: a wall seen from its two sides is two walls
  const at = (f, i, k) => { const X = Math.floor((f.C[0] + k * (f.x[i] - f.C[0]) - x0) / c), Z = Math.floor((f.C[2] + k * (f.z[i] - f.C[2]) - z0) / c); return X < 2 || Z < 2 || X >= nx - 2 || Z >= nz - 2 ? -1 : Z * nx + X; }, face = a => ((Math.round(a / (Math.PI / 2)) % D) + D) % D, up = (f, i, k) => f.C[1] + k * (f.y[i] * H + floor - f.C[1]) - floor;
  const use = (f, i, k) => { const h = up(f, i, k) / H; return h > 0.45 && h < 0.98; };
  for (let r = 0; r < rounds; r++) {
    const wide = [4, 3, 2, 2, 1, 1][Math.min(5, r)], G = Array.from({ length: D }, () => new Float32Array(nx * nz)), mine = F.map(() => new Map()); // each frame counts once a cell
    F.forEach((f, n) => { for (let i = 0; i < f.a.length; i++) { if (!use(f, i, f.k)) continue; const o = at(f, i, f.k); if (o >= 0) { const q = o * D + face(f.a[i]); mine[n].set(q, Math.min(1, (mine[n].get(q) || 0) + 0.5)); } } for (const [q, w] of mine[n]) G[q % D][Math.floor(q / D)] += w; });
    const B = G.map(g => blur(g, nx, nz, wide)); let moved = 0;
    F.forEach((f, n) => {
      const own = Array.from({ length: D }, () => new Map()); for (const [q, w] of mine[n]) { const o = Math.floor(q / D); for (let b = -wide; b <= wide; b++) for (let a = -wide; a <= wide; a++) { const p = o + b * nx + a, v = w * (wide + 1 - Math.abs(a)) * (wide + 1 - Math.abs(b)) / (wide + 1) ** 4; own[q % D].set(p, (own[q % D].get(p) || 0) + v); } }
      const score = K.map((k, j) => { let s = 0, N = 0; for (let i = 0; i < f.a.length; i++) { if (!use(f, i, k)) continue; const o = at(f, i, k); N += f.w[i]; if (o >= 0) { const d = face(f.a[i]); s += f.w[i] * Math.min(8, Math.max(0, B[d][o] - (own[d].get(o) || 0))); } } const wall = N ? s / N : 0; let l = 0, M = 0; for (const p of f.flat) { const h = f.C[1] + k * (p.y - f.C[1]) - (p.up ? floor : floor + H); if (Math.abs(p.y - (p.up ? floor : floor + H)) > 0.45 * u) continue; l += Math.exp(-((h / (0.06 * u)) ** 2)); M++; } return wall + (M > 30 ? 3 * l / M : 0) + (f.pts ? 20 * f.pts[j] : 0) - 15 * Math.log(k) ** 2; });
      let b = 0; for (let j = 1; j < K.length; j++) if (score[j] > score[b]) b = j; moved += Math.abs(Math.log(K[b] / f.k)); f.k = K[b];
    });
    log(`round ${r + 1}: scales moved ${(100 * moved / F.length).toFixed(1)}%`);
  }
  maps.forEach((m, n) => { for (let i = 0; i < m.depth.length; i++) m.depth[i] *= F[n].k; }); return F.map(f => f.k);
}
// a triangle blur, r cells each way
function blur(g, nx, nz, r) { const o = new Float32Array(g.length), t = new Float32Array(g.length), n = (r + 1) ** 2; for (const [a, b, s, L, M] of [[g, t, 1, nx, nz], [t, o, nx, nz, nx]]) for (let j = 0; j < M; j++) for (let i = r; i < L - r; i++) { const q = s === 1 ? j * nx + i : i * nx + j; let v = 0; for (let k = -r; k <= r; k++) v += (r + 1 - Math.abs(k)) * a[q + k * s]; b[q] = v / n; } return o; }

// Whether at least half of a line from a to b was seen as wall
export const mostlySeen = (walls, a, b) => walls.reduce((s, w) => s + Math.max(0, Math.min(b, w.b) - Math.max(a, w.a)), 0) >= 0.5 * (b - a);
// The house's plan: { yaw (its walls' direction against shape.ax, radians), cells: [{ p: [[x, z]] (convex), room }], walls: [{ d (eighths of a turn it faces), at, a, b, w }], u } in
// the walls' own directions, or null. shape: view.json's (js/room.js).
// look (js/houselook.js): the plan is then drawn from what the frames looked through and what stopped them, over the furniture, and the depth only says exactly where each wall is.
export function housePlan(maps, shape, { band = [0.55, 0.96], look = null, known = [], log = () => {}, debug = null } = {}) { // known: walls an earlier pass found, to cut along too
  const { ax, planes } = shape, floor = planes.find(p => p.axis === 1 && p.side < 0).at, H = planes.find(p => p.axis === 1 && p.side > 0).at - floor, u = H / 2.6, each = maps.map(m => uprights([m], { ax, floor, H }, 2));
  // the walls' own directions: where the facing angles pile up, the same every quarter turn
  const bins = 360, hist = new Float32Array(bins); for (const S of each) for (let i = 0; i < S.n; i++) if (S.y[i] > band[0] && S.y[i] < band[1]) hist[Math.floor((((S.a[i] / (Math.PI / 2)) % 1 + 1) % 1) * bins) % bins] += S.w[i];
  let yaw = 0, best = -1; for (let k = 0; k < bins; k++) { let s = 0; for (let d = -20; d <= 20; d++) s += hist[(k + d + bins) % bins] * Math.exp(-((d / 8) ** 2)); if (s > best) { best = s; yaw = k; } } yaw = (yaw + 0.5) / bins * Math.PI / 2; if (yaw > Math.PI / 4) yaw -= Math.PI / 2;
  const cs = Math.cos(yaw), sn = Math.sin(yaw), turn = (x, z) => [x * cs + z * sn, -x * sn + z * cs], c = 0.04 * u, C = each.map(S => turn(S.cams[0][0], S.cams[0][2]));
  const lo = [0, 1].map(a => Math.min(...C.map(p => p[a])) - 5 * u), hi = [0, 1].map(a => Math.max(...C.map(p => p[a])) + 5 * u), nx = Math.ceil((hi[0] - lo[0]) / c), nz = Math.ceil((hi[1] - lo[1]) / c);
  // seen through: how many frames looked across each spot over the furniture; and seen as wall, facing each eighth of a turn, by how many frames
  const free = new Float32Array(nx * nz), shut = new Float32Array(nx * nz), N = Math.ceil(Math.hypot(nx, nz)), W = Array.from({ length: 8 }, () => new Float32Array(N * N)), mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], R = N * c / 2, dirs = [0, 1, 2, 3, 4, 5, 6, 7].map(d => [Math.cos(d * Math.PI / 4), Math.sin(d * Math.PI / 4)]);
  const fans = 360, fan = [];
  each.forEach((S, n) => {
    const wall = new Map(), [cx, cz] = C[n], far = new Float32Array(fans);
    for (let i = 0; i < S.n; i++) {
      if (S.y[i] < band[0] || S.y[i] > band[1]) continue; const [x, z] = turn(S.x[i], S.z[i]), dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz), f = Math.floor((Math.atan2(dz, dx) / (2 * Math.PI) + 0.5) * fans) % fans; if (l > far[f]) far[f] = l;
      const a = (S.a[i] - yaw) / (Math.PI / 4), e = Math.round(a); if (Math.abs(a - e) > 0.36 || l > 6 * u) continue; const d = ((e % 8) + 8) % 8, [px, pz] = dirs[d], X = x - mid[0], Z = z - mid[1], s = Math.floor((X * px + Z * pz + R) / c), t = Math.floor((-X * pz + Z * px + R) / c); if (s < 0 || t < 0 || s >= N || t >= N) continue; const q = d * N * N + s * N + t; wall.set(q, (wall.get(q) || 0) + 1 / (1 + (l / (3 * u)) ** 2));
    }
    for (const [q, w] of wall) W[Math.floor(q / (N * N))][q % (N * N)] += Math.min(1, w);
    fan.push(far);
  });
  const real = look && W.map(g => g.slice()), clear = look && new Float32Array(nx * nz); // clear: 0 to 1, NaN where nobody looked
  if (look) {
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let t = 0, a = 0; for (const y of [1.45, 1.75, 2.05]) { const [p, q] = look(lo[0] + (i + 0.5) * c, y, lo[1] + (j + 0.5) * c); t += p; a += q; } clear[j * nx + i] = t + a < 3 ? NaN : t / (t + a); }
    const soft = blur(clear.map(v => (v === v ? v : 0)), nx, nz, 2); for (const g of W) g.fill(0);
    for (let j = 3; j < nz - 3; j++) for (let i = 3; i < nx - 3; i++) { const o = j * nx + i; if (soft[o] < 0.5 || (soft[o - 1] >= 0.5 && soft[o + 1] >= 0.5 && soft[o - nx] >= 0.5 && soft[o + nx] >= 0.5)) continue; // the edge of what was looked through
      let gx = 0, gz = 0; for (let k = 1; k <= 2; k++) { gx += soft[o + k] - soft[o - k] + 0.5 * (soft[o + k + nx] - soft[o - k + nx] + soft[o + k - nx] - soft[o - k - nx]); gz += soft[o + k * nx] - soft[o - k * nx] + 0.5 * (soft[o + k * nx + 1] - soft[o - k * nx + 1] + soft[o + k * nx - 1] - soft[o - k * nx - 1]); } const L = Math.hypot(gx, gz); if (!(L > 0.3)) continue; let stop = 0; for (let k = 1; k <= 5; k++) { const v = clear[Math.round(j - k * gz / L) * nx + Math.round(i - k * gx / L)]; if (v < 0.4) stop = 1; }
      const a = Math.atan2(gz, gx) / (Math.PI / 4), e = Math.round(a); if (Math.abs(a - e) > 0.42) continue; const d = ((e % 8) + 8) % 8, [px, pz] = dirs[d], X = lo[0] + (i + 0.5) * c - mid[0], Z = lo[1] + (j + 0.5) * c - mid[1], s = Math.floor((X * px + Z * pz + R) / c), t = Math.floor((-X * pz + Z * px + R) / c); if (s > 1 && t > 1 && s < N - 2 && t < N - 2) for (const k of [0, 1]) W[d][s * N + t + k] = Math.min(1, W[d][s * N + t + k] + (stop ? 1 : 0.4)); }
  }
  // straight stretches of wall, strongest first: along each line, the run with the most evidence over what a stray frame or two leave
  const walls = [], B = W.map(g => { const o = new Float32Array(g.length), r = 2; for (let s = r; s < N - r; s++) for (let t = 0; t < N; t++) { let v = 0; for (let k = -r; k <= r; k++) v += g[(s + k) * N + t] * (1 - Math.abs(k) / 4); o[s * N + t] = v; } return o; }), pos = B[0].filter(v => v > 0).sort(), need = look ? 0.45 : Math.max(2.2, 0.35 * (pos[Math.floor(0.93 * pos.length)] || 0)), cap = look ? 1.2 : 4 * need;
  for (let n = 0; n < 60; n++) {
    let top = null; for (let d = 0; d < 8; d++) { const g = B[d]; for (let s = 2; s < N - 2; s++) { let sum = 0, from = 0; for (let t = 0; t < N; t++) { const v = Math.min(cap, g[s * N + t]) - need * (d % 2 ? 1.3 : 1); if (sum <= 0) { sum = 0; from = t; } sum += v; if (sum > (top?.sum || 0)) top = { sum, d, s, a: from, b: t }; } } }
    if (!top || (top.b - top.a + 1) * c < 0.3 * u || top.sum * c < 0.5 * u * need) break;
    // exactly where: the middle of the evidence across it
    let m = 0, mw = 0; for (let k = -4; k <= 4; k++) for (let t = top.a; t <= top.b; t++) { const v = W[top.d][(top.s + k) * N + t] || 0; m += v * k; mw += v; } let at = (top.s + 0.5 + (mw ? m / mw : 0)) * c - R;
    if (look) { const s0 = (at + R) / c, V = []; for (let k = 0; k <= Math.ceil(0.34 * u / c); k++) { let v = 0; for (let t = top.a; t <= top.b; t++) for (let j = -1; j <= 1; j++) v += (2 - Math.abs(j)) * (real[top.d][(Math.round(s0) - k + j) * N + t] || 0); V.push(v * Math.exp(-(((k * c / u - 0.1) / 0.14) ** 2))); } let b = 0; V.forEach((v, k) => { if (v > V[b]) b = k; }); at = ((V[b] > 0 ? Math.round(s0) - b : s0 - 0.09 * u / c) + 0.5) * c - R; } // what was looked through ends a little before the wall
    { const A = top.a * c - R, D = (top.b + 1) * c - R; walls.push(top.d < 4 ? { d: top.d, at, a: A, b: D, w: top.sum * c / u, front: 1 } : { d: top.d - 4, at: -at, a: -D, b: -A, w: top.sum * c / u, front: -1 }); }
    const wide = Math.round(0.16 * u / c); for (let k = -wide; k <= wide; k++) for (let t = Math.max(0, top.a - 6); t <= Math.min(N - 1, top.b + 6); t++) if (B[top.d][(top.s + k) * N + t] !== undefined) B[top.d][(top.s + k) * N + t] = 0;
    // the same stretch as the eighths either side of it saw it
    for (const e of [(top.d + 1) % 8, (top.d + 7) % 8]) for (let t = top.a - 4; t <= top.b + 4; t++) for (let k = -4; k <= 4; k++) { const S = (top.s + 0.5 + k) * c - R, T = (t + 0.5) * c - R, [px, pz] = dirs[top.d], X = S * px - T * pz, Z = S * pz + T * px, [qx, qz] = dirs[e], s = Math.floor((X * qx + Z * qz + R) / c), v = Math.floor((-X * qz + Z * qx + R) / c); if (s >= 0 && v >= 0 && s < N && v < N) B[e][s * N + v] = 0; }
  }
  for (const w of known) walls.push({ ...w });
  for (let i = walls.length - 1; i >= 0; i--) if (walls[i].d % 2 && !known.concat(look ? [] : walls).some(w => w.d === walls[i].d && w.w > 3.2 && Math.abs(w.at - walls[i].at) < 0.3 * u)) walls.splice(i, 1); // few houses have a wall at 45 degrees: one stands only where it was plainly seen
  log(`${walls.length} stretches of wall (need ${need.toFixed(1)}): ` + walls.map(w => `${w.d}@${(w.at / u).toFixed(2)} ${((w.b - w.a) / u).toFixed(2)}m w${w.w.toFixed(1)}`).join(', '));
  // seen through: how many frames looked across each spot, and how many had a wall just before it. A look ends at a wall found above, whatever its own
  // depth says: that is a few per cent out, and one frame in ten would look through every wall there is
  if (look) for (let i = 0; i < free.length; i++) { free[i] = clear[i] === clear[i] ? 10 * clear[i] : 0; shut[i] = 10 - free[i]; } else C.forEach(([cx, cz], n) => {
    const seen = new Uint8Array(nx * nz), hid = new Uint8Array(nx * nz), put = (g, l, a) => { const X = Math.floor((cx + l * Math.cos(a) - lo[0]) / c), Z = Math.floor((cz + l * Math.sin(a) - lo[1]) / c); if (X >= 0 && Z >= 0 && X < nx && Z < nz) g[Z * nx + X] = 1; }, X = cx - mid[0], Z = cz - mid[1];
    const ahead = walls.filter(w => w.w > 6 && w.front * (X * dirs[w.d][0] + Z * dirs[w.d][1] - w.at) > 0.1 * u);
    for (let f = 0; f < fans; f++) {
      if (!fan[n][f]) continue; const a = ((f + 0.5) / fans - 0.5) * 2 * Math.PI, dx = Math.cos(a), dz = Math.sin(a); let L = fan[n][f];
      for (const w of ahead) { const [px, pz] = dirs[w.d], v = dx * px + dz * pz; if (Math.abs(v) < 0.05) continue; const l = (w.at - X * px - Z * pz) / v, t = -(X + l * dx) * pz + (Z + l * dz) * px; if (l > 0 && l < L && t > w.a && t < w.b) L = l; }
      for (let l = 0; l < Math.min(L - 0.05 * u, 5 * u); l += 0.7 * c) put(seen, l, a); if (L < 5 * u) for (let l = L + 0.05 * u; l < L + 0.8 * u; l += 0.7 * c) put(hid, l, a);
    }
    for (let i = 0; i < seen.length; i++) { free[i] += seen[i]; if (!seen[i]) shut[i] += hid[i]; }
    const X0 = Math.floor((cx - lo[0]) / c), Z0 = Math.floor((cz - lo[1]) / c), r = Math.round(0.3 * u / c); for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r) free[(Z0 + b) * nx + X0 + a] += 8; // the filmer stood there
  });
  debug && Object.assign(debug, { free, shut, nx, nz, c, lo, W, N, R, mid, C, dirs });
  // the plan cut into cells along every wall's line. One wall seen from the same side in several stretches comes out a few cm apart: under 22 cm they're one
  const lines = []; for (const w of walls) { const l = lines.filter(l => l.d === w.d && Math.abs(l.at - w.at) < (l.walls[0].front === w.front ? 0.22 : 0.06) * u).sort((a, b) => Math.abs(a.at - w.at) - Math.abs(b.at - w.at))[0]; if (l) { w.at = l.at; l.walls.push(w); } else lines.push({ d: w.d, at: w.at, walls: [w] }); }
  let cells = [[[lo[0] - mid[0], lo[1] - mid[1]], [hi[0] - mid[0], lo[1] - mid[1]], [hi[0] - mid[0], hi[1] - mid[1]], [lo[0] - mid[0], hi[1] - mid[1]]]];
  const clip = (P, n, at, side) => { const o = []; for (let i = 0; i < P.length; i++) { const A = P[i], D = P[(i + 1) % P.length], a = side * (A[0] * n[0] + A[1] * n[1] - at), b = side * (D[0] * n[0] + D[1] * n[1] - at); if (a >= 0) o.push(A); if ((a > 0 && b < 0) || (a < 0 && b > 0)) { const t = a / (a - b); o.push([A[0] + t * (D[0] - A[0]), A[1] + t * (D[1] - A[1])]); } } return o; }, area = P => { let s = 0; for (let i = 0; i < P.length; i++) { const A = P[i], D = P[(i + 1) % P.length]; s += A[0] * D[1] - A[1] * D[0]; } return Math.abs(s) / 2; };
  // a diagonal is cut only where most of it was seen, once the straight walls are in: right across the house it would leave slivers, and 60 cm of one had cut 3.5 m off house 1's hall
  for (const l of [...lines].sort((p, q) => p.d % 2 - q.d % 2)) { const n = dirs[l.d], reach = l.d % 2 ? 0.6 * u : Infinity, next = []; for (const P of cells) { if (reach < Infinity) { const T = P.map(p => -p[0] * n[1] + p[1] * n[0]); if (!l.walls.some(w => Math.max(...T) > w.a - reach && Math.min(...T) < w.b + reach)) { next.push(P); continue; } } const A = clip(P, n, l.at, 1), D = clip(P, n, l.at, -1); if (l.d % 2) { const on = A.filter(p => Math.abs(p[0] * n[0] + p[1] * n[1] - l.at) < 1e-3 * u).map(p => -p[0] * n[1] + p[1] * n[0]), a = Math.min(...on), b = Math.max(...on); if (!mostlySeen(l.walls, a, b)) { next.push(P); continue; } } if (A.length > 2 && D.length > 2 && area(A) > 1e-4 * u * u && area(D) > 1e-4 * u * u) next.push(A, D); else next.push(P); } cells = next; }
  const inside = (P, x, z) => { let s = 0; for (let i = 0; i < P.length; i++) { const A = P[i], D = P[(i + 1) % P.length], v = (D[0] - A[0]) * (z - A[1]) - (D[1] - A[1]) * (x - A[0]); if (v) { if (s && Math.sign(v) !== s) return false; s = Math.sign(v); } } return true; };
  const E = cells.map(P => { const X = P.map(p => p[0]), Z = P.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), step = Math.max(c, Math.sqrt((x1 - x0) * (z1 - z0)) / 24); let n = 0, f = 0; for (let z = z0 + step / 2; z < z1; z += step) for (let x = x0 + step / 2; x < x1; x += step) if (inside(P, x, z)) { const v = free[Math.floor((z + mid[1] - lo[1]) / c) * nx + Math.floor((x + mid[0] - lo[0]) / c)] || 0; const q = Math.floor((z + mid[1] - lo[1]) / c) * nx + Math.floor((x + mid[0] - lo[0]) / c), k = shut[q] || 0; n++; f += Math.min(1, v / 5) * v / (v + k + 1e-6); } return { area: area(P), open: n ? f / n : 0 }; });
  // borders between cells, and how much of each was seen as wall
  const near = [], eps = 1e-3 * u; for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) for (let a = 0; a < cells[i].length; a++) { const A = cells[i][a], D = cells[i][(a + 1) % cells[i].length], L = Math.hypot(D[0] - A[0], D[1] - A[1]); if (L < eps) continue; const t = [(D[0] - A[0]) / L, (D[1] - A[1]) / L]; for (let b = 0; b < cells[j].length; b++) { const P = cells[j][b], Q = cells[j][(b + 1) % cells[j].length]; if (Math.abs((P[0] - A[0]) * t[1] - (P[1] - A[1]) * t[0]) > eps || Math.abs((Q[0] - A[0]) * t[1] - (Q[1] - A[1]) * t[0]) > eps) continue; const p = (P[0] - A[0]) * t[0] + (P[1] - A[1]) * t[1], q = (Q[0] - A[0]) * t[0] + (Q[1] - A[1]) * t[1], s0 = Math.max(0, Math.min(p, q)), s1 = Math.min(L, Math.max(p, q)); if (s1 - s0 < eps) continue; near.push({ i, j, A: [A[0] + t[0] * s0, A[1] + t[1] * s0], B: [A[0] + t[0] * s1, A[1] + t[1] * s1], L: s1 - s0 }); } }
  for (const e of near) { e.seen = 0; for (const l of lines) { const n = dirs[l.d]; if (Math.abs(e.A[0] * n[0] + e.A[1] * n[1] - l.at) > 2 * eps || Math.abs(e.B[0] * n[0] + e.B[1] * n[1] - l.at) > 2 * eps) continue; const a = -e.A[0] * n[1] + e.A[1] * n[0], b = -e.B[0] * n[1] + e.B[1] * n[0]; let s = 0; for (const w of l.walls) s += Math.max(0, Math.min(Math.max(a, b), w.b) - Math.max(Math.min(a, b), w.a)); e.seen = Math.min(1, s / e.L); } }
  // room or not, all at once: open floor wants to be room, unseen floor not, and a border costs its length where no wall was seen
  if (look) for (const e of near) { // a border is a wall where one side is looked through and the other isn't, however narrow the wall is
    const dx = (e.B[0] - e.A[0]) / e.L, dz = (e.B[1] - e.A[1]) / e.L, M = Math.max(2, Math.round(e.L / (0.1 * u))), v = (x, z) => clear[Math.floor((z + mid[1] - lo[1]) / c) * nx + Math.floor((x + mid[0] - lo[0]) / c)] > 0.5; let k = 0, open = 0; for (let i = 0; i < M; i++) { const s = (i + 0.5) / M * e.L, x = e.A[0] + s * dx, z = e.A[1] + s * dz, o = 0.17 * u, p = v(x - o * dz, z + o * dx), q = v(x + o * dz, z - o * dx); if (p !== q) k++; if (v(x, z)) open++; } e.seen = k / M; e.open = open / M;
  }
  const split = () => cut(E.map(e => e.area / (u * u) * (e.open > 0.5 ? 3 * (e.open - 0.5) : 0)), E.map(e => e.area / (u * u) * (e.open < 0.5 ? 2 * (0.5 - e.open) : 0)), near.map(e => ({ i: e.i, j: e.j, w: e.L / u * (0.35 * (1 - e.seen) + 0.02) }))), room = split();
  const out = { yaw, u, floor, H, mid, walls, cells: cells.map((p, i) => ({ p: p.map(q => [q[0] + mid[0], q[1] + mid[1]]), room: room[i], open: E[i].open })), near };
  // walls inside a room: a border with room on both sides, seen as wall, that the filming never walked through
  const cross = (A, B, P, Q) => { const s = (O, D, E) => (D[0] - O[0]) * (E[1] - O[1]) - (D[1] - O[1]) * (E[0] - O[0]); return s(A, B, P) * s(A, B, Q) < 0 && s(P, Q, A) * s(P, Q, B) < 0; }, walk = C.map(c => [c[0] - mid[0], c[1] - mid[1]]), walked = e => walk.some((p, i) => i && Math.hypot(p[0] - walk[i - 1][0], p[1] - walk[i - 1][1]) < 1.5 * u && cross(e.A, e.B, walk[i - 1], p));
  const inner = room => near.filter(e => room[e.i] && room[e.j] && (look ? e.open < 0.35 : e.seen > 0.6) && e.L > 0.12 * u && !walked(e)).map(e => ({ A: [e.A[0] + mid[0], e.A[1] + mid[1]], B: [e.B[0] + mid[0], e.B[1] + mid[1]] })); out.inner = inner(room);
  // a wall inside that stops a step short of another wall goes on to it, unless the filming went through there. Called once the frames have had their say of the walls (houseseen.js)
  out.join = () => { const is = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.02 * u, M = p => [p[0] + mid[0], p[1] + mid[1]], outer = near.filter(e => room[e.i] !== room[e.j]).flatMap(e => [M(e.A), M(e.B)]), left = near.filter(e => room[e.i] && room[e.j] && e.L < 0.5 * u && !walked(e)).map(e => ({ A: M(e.A), B: M(e.B), L: e.L })), has = e => out.inner.some(o => (is(o.A, e.A) && is(o.B, e.B)) || (is(o.A, e.B) && is(o.B, e.A)));
    for (const w of out.inner.slice()) for (const [end, from] of [[w.A, w.B], [w.B, w.A]]) { const L = Math.hypot(end[0] - from[0], end[1] - from[1]), d = [(end[0] - from[0]) / L, (end[1] - from[1]) / L], chain = []; let at = end, far = 0; while (far < 0.6 * u && !outer.some(p => is(p, at))) { let next = null; for (const e of left) for (const [p, q] of [[e.A, e.B], [e.B, e.A]]) if (is(p, at) && ((q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1]) / e.L > 0.99) next = [e, q]; if (!next || has(next[0])) break; chain.push(next[0]); far += next[0].L; at = next[1]; } if (chain.length && far < 0.6 * u && outer.some(p => is(p, at))) out.inner.push(...chain); } };
  return out;
}

// The cheapest split of the cells (max flow, Dinic): gain[i] is lost if cell i isn't room, cost[i] if it is, w for every border between the two.
function cut(gain, cost, edges) {
  const n = gain.length, S = n, T = n + 1, G = Array.from({ length: n + 2 }, () => []), to = [], cap = [], add = (a, b, x, y) => { G[a].push(to.length); to.push(b); cap.push(x); G[b].push(to.length); to.push(a); cap.push(y); };
  gain.forEach((g, i) => { if (g > 0) add(S, i, g, 0); }); cost.forEach((g, i) => { if (g > 0) add(i, T, g, 0); }); for (const e of edges) add(e.i, e.j, e.w, e.w);
  const eps = 1e-9; let L, it; const levels = () => { L = new Int32Array(n + 2).fill(-1); L[S] = 0; const q = [S]; for (const v of q) for (const e of G[v]) if (cap[e] > eps && L[to[e]] < 0) { L[to[e]] = L[v] + 1; q.push(to[e]); } return L[T] >= 0; };
  const push = (v, f) => { if (v === T) return f; for (; it[v] < G[v].length; it[v]++) { const e = G[v][it[v]]; if (cap[e] > eps && L[to[e]] === L[v] + 1) { const g = push(to[e], Math.min(f, cap[e])); if (g > eps) { cap[e] -= g; cap[e ^ 1] += g; return g; } } } return 0; };
  while (levels()) { it = new Int32Array(n + 2); while (push(S, Infinity) > eps); } return Array.from({ length: n }, (_, i) => L[i] >= 0);
}
