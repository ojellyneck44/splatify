// What stands in a house, as clean shapes (2026-12-25): how high the top surface is over every place of the floor, from the filming frames' own
// depth, then each thing as flat-topped blocks with straight sides (js/houseplan.js finds the walls).
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const insideOf = (P, x, z) => { let s = 0; for (let i = 0; i < P.length; i++) { const A = P[i], D = P[(i + 1) % P.length], v = (D[0] - A[0]) * (z - A[1]) - (D[1] - A[1]) * (x - A[0]); if (v) { if (s && Math.sign(v) !== s) return false; s = Math.sign(v); } } return true; };

// { top (metres over the floor), room (1 inside the plan), nx, nz, c (a place's size), lo } in the plan's own directions
export function heights(maps, shape, plan, { cell = 0.04 } = {}) {
  const { ax } = shape, { u, floor, H, yaw } = plan, c = cell * u, cs = Math.cos(yaw), sn = Math.sin(yaw), P = plan.cells.filter(q => q.room).flatMap(q => q.p), lo = [0, 1].map(a => Math.min(...P.map(p => p[a])) - 4 * c), hi = [0, 1].map(a => Math.max(...P.map(p => p[a])) + 4 * c), nx = Math.ceil((hi[0] - lo[0]) / c), nz = Math.ceil((hi[1] - lo[1]) / c), n = nx * nz;
  const room = new Uint8Array(n); for (const q of plan.cells) { if (!q.room) continue; const X = q.p.map(p => p[0]), Z = q.p.map(p => p[1]); for (let j = Math.max(0, Math.floor((Math.min(...Z) - lo[1]) / c)); j < Math.min(nz, Math.ceil((Math.max(...Z) - lo[1]) / c)); j++) for (let i = Math.max(0, Math.floor((Math.min(...X) - lo[0]) / c)); i < Math.min(nx, Math.ceil((Math.max(...X) - lo[0]) / c)); i++) if (insideOf(q.p, lo[0] + (i + 0.5) * c, lo[1] + (j + 0.5) * c)) room[j * nx + i] = 1; }
  // a vote per frame and place: something at this height (levels of 5 cm), or looked through
  const L = 44, dy = 0.05 * u, hit = new Float32Array(n * L), thru = new Float32Array(n * L), last = new Int32Array(n * L).fill(-1), lastT = new Int32Array(n * L).fill(-1);
  maps.forEach((m, f) => {
    const C = [0, 1, 2].map(a => -(m.R[a] * m.t[0] + m.R[3 + a] * m.t[1] + m.R[6 + a] * m.t[2])), q = ax.map(a => dot(a, C)), M = ax.map(a => [dot(m.R.slice(0, 3), a), dot(m.R.slice(3, 6), a), dot(m.R.slice(6, 9), a)]), cx = q[0] * cs + q[2] * sn, cz = -q[0] * sn + q[2] * cs, cy = q[1] - floor;
    for (let y = 1; y < m.h - 1; y += 2) for (let x = 1; x < m.w - 1; x += 2) {
      const o = y * m.w + x, z = m.depth[o]; if (!(z > 0) || m.skip?.[o] || Math.abs(m.depth[o + 1] - m.depth[o - 1]) > 0.06 * z || Math.abs(m.depth[o + m.w] - m.depth[o - m.w]) > 0.06 * z) continue;
      const a = (x + 0.5 - m.cx) / m.fx, b = (y + 0.5 - m.cy) / m.fy, d0 = M[0][0] * a + M[0][1] * b + M[0][2], d1 = M[1][0] * a + M[1][1] * b + M[1][2], d2 = M[2][0] * a + M[2][1] * b + M[2][2], dx = d0 * cs + d2 * sn, dz = -d0 * sn + d2 * cs, far = z * Math.hypot(d0, d1, d2); if (far > 5 * u) continue; const w = 1 / (1 + (far / (2 * u)) ** 2);
      const I = Math.floor((cx + z * dx - lo[0]) / c), J = Math.floor((cz + z * dz - lo[1]) / c), K = Math.floor((cy + z * d1) / dy + 0.5); const under = d1 > 0 && (() => { const e = m.depth[o + m.w] - m.depth[o - m.w], r = m.depth[o + 1] - m.depth[o - 1]; const at = (X, Y, Z) => { const A = (X + 0.5 - m.cx) / m.fx, B = (Y + 0.5 - m.cy) / m.fy; return [Z * (M[0][0] * A + M[0][1] * B + M[0][2]), Z * (M[1][0] * A + M[1][1] * B + M[1][2]), Z * (M[2][0] * A + M[2][1] * B + M[2][2])]; }, p = at(x + 1, y, m.depth[o + 1]), q = at(x - 1, y, m.depth[o - 1]), s = at(x, y + 1, m.depth[o + m.w]), t = at(x, y - 1, m.depth[o - m.w]), U = p.map((v, i) => v - q[i]), V = s.map((v, i) => v - t[i]), N = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]]; return Math.abs(N[1]) > 0.8 * Math.hypot(...N); })(); // a ceiling, or the underside of a shelf, seen from below
      if (!under && I >= 0 && J >= 0 && I < nx && J < nz && K >= 0 && K < L) { const p = (J * nx + I) * L + K; if (last[p] !== f) { last[p] = f; hit[p] += w; } }
      if ((x + y) % 6) continue; const steps = Math.floor((far - 0.12 * u) / (1.2 * c)); for (let k = 1; k < steps; k++) { const t = z * k * 1.2 * c / far, i = Math.floor((cx + t * dx - lo[0]) / c), j = Math.floor((cz + t * dz - lo[1]) / c), l = Math.floor((cy + t * d1) / dy + 0.5); if (i < 0 || j < 0 || i >= nx || j >= nz || l < 0 || l >= L) continue; const p = (j * nx + i) * L + l; if (lastT[p] !== f) { lastT[p] = f; thru[p] += w; } }
    }
  });
  const top = new Float32Array(n).fill(NaN); // the highest level more seen than seen through; solid down from there
  for (let i = 0; i < n; i++) { if (!room[i]) continue; let any = false; for (let k = L - 1; k >= 0; k--) { const h = hit[i * L + k] + 0.5 * ((k < L - 1 ? hit[i * L + k + 1] : 0) + (k ? hit[i * L + k - 1] : 0)), t = thru[i * L + k]; if (h || t) any = true; if (h > 0.8 && h > 0.6 * t) { top[i] = k * 0.05; break; } } if (top[i] !== top[i] && any) top[i] = 0; }
  return { top, room, nx, nz, c, lo };
}

const mid = a => { const s = Float32Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };
export const grow = (a, r, nx, nz) => { const v = r > 0 ? 1 : 0, R = Math.abs(r), o = a.slice(); for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { if (a[z * nx + x] !== v) continue; for (let b = -Math.ceil(R); b <= R; b++) for (let c = -Math.ceil(R); c <= R; c++) if (b * b + c * c <= R * R) { const X = x + c, Z = z + b; if (X >= 0 && Z >= 0 && X < nx && Z < nz) o[Z * nx + X] = v; } } return o; };
export const partsOf = (a, nx, nz) => { const id = new Uint8Array(a.length), out = []; for (let i = 0; i < a.length; i++) { if (!a[i] || id[i]) continue; const q = [i]; id[i] = 1; for (let k = 0; k < q.length; k++) { const c = q[k], x = c % nx, z = (c - x) / nx; for (const [ok, j] of [[x > 0, c - 1], [x < nx - 1, c + 1], [z > 0, c - nx], [z < nz - 1, c + nx]]) if (ok && a[j] && !id[j]) { id[j] = 1; q.push(j); } } out.push(q); } return out; };

// The outline of a patch of places with straight edges: [[x, z]] in places. turn: the thing's own way; every edge lies along it, square to it or
// halfway between. eps: how far the outline may stray, in places.
export function outline(q, nx, nz, turn, eps) {
  const on = new Set(q), has = (x, z) => x >= 0 && z >= 0 && x < nx && z < nz && on.has(z * nx + x), next = new Map(), put = (a, b, c, d) => { const k = a + b * 1e4; if (!next.has(k)) next.set(k, []); next.get(k).push([c, d]); };
  for (const i of q) { const x = i % nx, z = (i - x) / nx; if (!has(x, z - 1)) put(x, z, x + 1, z); if (!has(x + 1, z)) put(x + 1, z, x + 1, z + 1); if (!has(x, z + 1)) put(x + 1, z + 1, x, z + 1); if (!has(x - 1, z)) put(x, z + 1, x, z); }
  let P = []; for (const k0 of next.keys()) { const L = []; let k = k0; while (next.get(k)?.length) { const p = next.get(k).pop(); L.push(p); k = p[0] + p[1] * 1e4; } if (L.length > P.length) P = L; } // the longest ring is the outer one
  if (P.length < 4) return null;
  // Douglas-Peucker, from the two corners furthest apart
  const far = (a, b, p) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return l ? Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l : Math.hypot(p[0] - a[0], p[1] - a[1]); }, dp = L => { let m = 0, k = 0; for (let i = 1; i < L.length - 1; i++) { const v = far(L[0], L.at(-1), L[i]); if (v > m) { m = v; k = i; } } return m > eps ? [...dp(L.slice(0, k + 1)).slice(0, -1), ...dp(L.slice(k))] : [L[0], L.at(-1)]; };
  let a = 0, b = 0, m = 0; for (let i = 0; i < P.length; i += 3) for (let j = i + 1; j < P.length; j += 3) { const v = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]); if (v > m) { m = v; a = i; b = j; } }
  const V = [...dp(P.slice(a, b + 1)).slice(0, -1), ...dp([...P.slice(b), ...P.slice(0, a + 1)]).slice(0, -1)]; if (V.length < 3) return null;
  const E = V.map((p, i) => { const r = V[(i + 1) % V.length]; let g = Math.atan2(r[1] - p[1], r[0] - p[0]); const e = turn + Math.round((g - turn) / (Math.PI / 4)) * Math.PI / 4; g = e; return { v: r, g, l: Math.hypot(r[0] - p[0], r[1] - p[1]), m: [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2] }; });
  for (let i = 0; E.length > 4 && i < E.length; i++) { const p = E[i], j = (i + 1) % E.length, r = E[j]; if (Math.cos(p.g - r.g) < 0.99) continue; const off = Math.abs(-(r.m[0] - p.m[0]) * Math.sin(p.g) + (r.m[1] - p.m[1]) * Math.cos(p.g)); if (off > 2 * eps) continue; const t = p.l + r.l; p.m = [0, 1].map(k => (p.m[k] * p.l + r.m[k] * r.l) / t); p.l = t; p.v = r.v; E.splice(j, 1); i = -1; }
  for (let i = 0; i < E.length; i++) { const p = E[i], r = E[(i + 1) % E.length]; if (Math.abs(Math.sin(p.g - r.g)) > 0.3) continue; const g = p.g + Math.PI / 2; E.splice(i + 1, 0, { g, l: 1, m: p.v, v: p.v }); i++; } // a step between two that run the same way
  const out = []; for (let i = 0; i < E.length; i++) { const p = E[i], r = E[(i + 1) % E.length], s = Math.sin(r.g - p.g); if (Math.abs(s) < 0.3) return V; const t = ((r.m[0] - p.m[0]) * Math.sin(r.g) - (r.m[1] - p.m[1]) * Math.cos(r.g)) / s; out.push([p.m[0] + t * Math.cos(p.g), p.m[1] + t * Math.sin(p.g)]); }
  return out;
}
export const inPoly = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };

// The clean shape nearest a patch of places: { x, z, w, d, turn, r } (a rectangle, its corners rounded by r) or { p: [[x, z]] }, in places.
export function shapeOf(q, nx, nz, turn, eps, plain = false) { // plain: the rectangle, with how well it and a round one fit
  const P = q.map(i => [(i % nx) + 0.5, Math.floor(i / nx) + 0.5]), cs = Math.cos(turn), sn = Math.sin(turn), X = P.map(p => p[0] * cs + p[1] * sn), Z = P.map(p => -p[0] * sn + p[1] * cs), has = new Uint8Array(nx * nz); for (const i of q) has[i] = 1;
  const edge = v => { const s = Float32Array.from(v).sort(); return [s[Math.floor(0.015 * (s.length - 1))] - 0.5, s[Math.ceil(0.985 * (s.length - 1))] + 0.5]; }, [x0, x1] = edge(X), [z0, z1] = edge(Z), rect = (x0, x1, z0, z1) => { const a = (x0 + x1) / 2, b = (z0 + z1) / 2; return { x: a * cs - b * sn, z: a * sn + b * cs, w: x1 - x0, d: z1 - z0, turn, r: 0 }; };
  const score = f => { let i = 0, u = 0; const x0 = Math.max(0, Math.floor(Math.min(...P.map(p => p[0])) - 3)), z0 = Math.max(0, Math.floor(Math.min(...P.map(p => p[1])) - 3)), x1 = Math.min(nx, Math.max(...P.map(p => p[0])) + 3), z1 = Math.min(nz, Math.max(...P.map(p => p[1])) + 3); for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const A = has[z * nx + x], B = f(x + 0.5, z + 0.5); if (A || B) u++; if (A && B) i++; } return i / u; };
  // the rectangle that shares most with the patch: one round all of it took in every loose bit at its edges
  const S = [x0, x1, z0, z1]; let R = rect(...S), top = score((x, z) => inBlock(R, x, z)); for (let step = Math.max(2, Math.min(x1 - x0, z1 - z0) / 6); step >= 1; step /= 2) for (let more = true, k = 0; more && k < 12; k++) { more = false; for (let i = 0; i < 4; i++) for (const by of [-step, step]) { const T = S.slice(); T[i] += by; if (T[1] - T[0] < 4 || T[3] - T[2] < 4) continue; const B = rect(...T), v = score((x, z) => inBlock(B, x, z)); if (v > top + 0.002) { top = v; R = B; S[i] = T[i]; more = true; } } }
  if (plain) return { ...R, fit: top, flat: top, round: score((x, z) => inBlock({ ...R, r: Math.min(R.w, R.d) / 2 }, x, z)) };
  const w = R.w, d = R.d; let one = -1, win = R; for (const k of [0, 0.25, 0.5]) { const B = { ...R, r: k * Math.min(w, d) }, v = score((x, z) => inBlock(B, x, z)) - (k ? 0.02 : 0); if (v > one) { one = v; win = B; } } if (one > 0.84) return win;
  let p = null; for (let e = eps; e < 5 * eps; e *= 1.3) { p = outline(q, nx, nz, turn, e); if (!p || p.length <= 8) break; } if (p?.length > 8) p = null; /* built things have few corners */
  const two = p ? score((x, z) => inPoly(p, x, z)) : 0; return p && two > Math.max(0.78, one + 0.03 + 0.012 * p.length) ? { p, fit: two } : { ...win, fit: one };
}
export const inBlock = (B, x, z) => { if (B.p) return inPoly(B.p, x, z); const cs = Math.cos(B.turn), sn = Math.sin(B.turn), X = Math.abs((x - B.x) * cs + (z - B.z) * sn) - B.w / 2 + B.r, Z = Math.abs(-(x - B.x) * sn + (z - B.z) * cs) - B.d / 2 + B.r; return Math.hypot(Math.max(X, 0), Math.max(Z, 0)) + Math.min(0, Math.max(X, Z)) <= B.r; };

// Each thing as blocks standing on the floor: [{ id, wall (a run of tall units), blocks: [{ h (metres high), x, z (middle), w, d, turn (radians), r (its corners' radius) } or { h, p: [[x, z]] }], x, z, w, d, tall }].
export function things({ top, room, nx, nz, c, lo }, plan, { log = () => {}, seen = false } = {}) { // seen: couches, chairs and tables were made out already (js/houseseen.js), so what's left is cupboards and counters, one each
  const { u } = plan, m = c / u, n = nx * nz, T = new Float32Array(n), least = 0.05 / (m * m);
  // the middle of the 3 x 3 round each place; unseen places take it too, and the strip right at a wall takes what stands next to it
  const near = (i, r) => { const x = i % nx, z = (i - x) / nx; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const X = x + a, Z = z + b; if (X < 0 || Z < 0 || X >= nx || Z >= nz || !room[Z * nx + X]) return true; } return false; }, rim = new Uint8Array(n); for (let i = 0; i < n; i++) rim[i] = room[i] && near(i, Math.round(0.12 / m)) ? 1 : 0;
  let src = top; for (let pass = 0; pass < 2; pass++) { const out = new Float32Array(n); for (let z = 1; z < nz - 1; z++) for (let x = 1; x < nx - 1; x++) { const i = z * nx + x; if (!room[i] || rim[i]) continue; const v = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const j = i + b * nx + a, t = src[j]; if (room[j] && !rim[j] && t === t) v.push(t); } if (v.length > 2) out[i] = mid(v); } src = out; }
  for (let i = 0; i < n; i++) T[i] = src[i] >= 0.14 ? src[i] : 0;
  let left = []; for (let i = 0; i < n; i++) if (rim[i]) left.push(i); for (let k = 0; k < 6 && left.length; k++) { const now = []; left = left.filter(i => { const j = [i - 1, i + 1, i - nx, i + nx].find(j => room[j] && !rim[j]); if (j == null) return true; now.push([i, j]); return false; }); for (const [i, j] of now) T[i] = T[j]; for (const [i] of now) rim[i] = 0; }
  // from the tallest down: what stands over each height and isn't part of something taller already
  const deep = new Uint8Array(n); for (let i = 0; i < n; i++) if (room[i] && !near(i, Math.round(0.2 / m))) deep[i] = 1;
  const taken = new Int32Array(n), out = [], wide = 0.09 / m;
  for (const from of seen ? [1.5, 1.15, 0.55, 0.3] : [1.5, 1.15, 0.8, 0.55, 0.3, 0.16]) {
    let a = new Uint8Array(n); for (let i = 0; i < n; i++) if (T[i] >= from) a[i] = 1; a = grow(grow(a, 0.12 / m, nx, nz), -0.12 / m, nx, nz); { const no = Uint8Array.from(a, v => 1 - v); for (const q of partsOf(no, nx, nz)) if (q.length < 0.35 / (m * m) && q.every(i => room[i])) for (const i of q) a[i] = 1; } for (let i = 0; i < n; i++) if (!room[i] || taken[i]) a[i] = 0; a = grow(grow(a, -wide, nx, nz), wide, nx, nz); for (let i = 0; i < n; i++) if (taken[i]) a[i] = 0;
    for (const q of partsOf(a, nx, nz)) {
      if (q.length * m * m < (from < 0.3 ? 0.4 : from < 0.8 ? 0.18 : 0.1) || q.reduce((s, i) => s + deep[i], 0) < 0.3 * q.length) continue; /* against a wall and thinner than 30 cm: a picture, a curtain, or the wall a little out */ const h = Math.round(mid(q.map(i => Math.max(from, T[i]))) * 50) / 50, touch = new Map(); let rimN = 0;
      const mine = new Set(q); for (const i of q) for (const j of [i - 1, i + 1, i - nx, i + nx]) if (!mine.has(j)) { rimN++; for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = taken[j + dx + dz * nx]; if (t) { touch.set(t, (touch.get(t) || 0) + 1 / 2); break; } } }
      const [to, by] = [...touch].sort((a, b) => b[1] - a[1])[0] || [0, 0], joins = to && by > 0.2 * rimN && q.length < 2.5 * out[to - 1].at.length ? to : 0; // a seat under its back, a counter before its tall units
      const t = joins ? out[joins - 1] : { id: out.length + 1, at: [], blocks: [], wall: false }; if (!joins) out.push(t);
      const all = q.concat(t.at), P = all.map(i => [i % nx, Math.floor(i / nx)]), box = a => { const cs = Math.cos(a), sn = Math.sin(a), f = v => { const s = Float32Array.from(v).sort(); return s[Math.floor(0.97 * (s.length - 1))] - s[Math.floor(0.03 * (s.length - 1))] + 1; }; return f(P.map(p => p[0] * cs + p[1] * sn)) * f(P.map(p => -p[0] * sn + p[1] * cs)); };
      if (t.turn == null) { t.turn = 0; let small = box(0); for (let d = seen ? 45 : 5; d < 90; d += seen ? 45 : 5) { const b = box(d * Math.PI / 180) * (d === 45 ? 1.1 : 1.3); if (b < small) { small = b; t.turn = d * Math.PI / 180; } } } // along the walls unless another way holds it in a clearly smaller box
      let f = shapeOf(all, nx, nz, t.turn, 0.14 / m); t.blocks.push(f.p ? { h, p: f.p.map(p => [lo[0] + p[0] * c, lo[1] + p[1] * c]) } : { h, x: lo[0] + f.x * c, z: lo[1] + f.z * c, w: f.w * c, d: f.d * c, turn: t.turn, r: f.r * c });
      t.at = all; for (const i of q) taken[i] = t.id; if (t.blocks.length > 1 && Math.abs(t.blocks.at(-1).h - t.blocks.at(-2).h) < 0.14) t.blocks.splice(-2, 1);
    }
  }
  for (const t of out) { const X = t.at.map(i => i % nx), Z = t.at.map(i => Math.floor(i / nx)), M = a => a.reduce((s, v) => s + v, 0) / a.length, S = a => a.reduce((s, v) => Math.max(s, v), 0) - a.reduce((s, v) => Math.min(s, v), 1e9) + 1; Object.assign(t, { x: lo[0] + (M(X) + 0.5) * c, z: lo[1] + (M(Z) + 0.5) * c, w: S(X) * m, d: S(Z) * m, tall: Math.max(...t.blocks.map(b => b.h)), area: t.at.length * m * m }); delete t.at; }
  log(`${out.length} things: ${out.map(t => t.blocks.map(b => (b.p ? `outline ${b.p.length}` : b.r >= 0.49 * Math.min(b.w, b.d) ? 'round' : 'box') + `@${b.h.toFixed(2)}`).join('+')).join(', ')}`); return out;
}
