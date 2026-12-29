// The second look (2026-12-25): once the walls and furniture are found, every one is held up against the frames again. Where they looked straight through a place, nothing stands there.
// The first floor's ovens, built into the wall, had got a cupboard 55 cm deep in front of them, and 36 cm of the wall beside them had been taken for room.
import { bend } from './housebend.js?v=1';
import { grow, partsOf, shapeOf, inBlock, inPoly, outline } from './housethings.js?v=1';

// (x, z in the plan's directions, y in metres over the floor) => [how much the frames see through it, how much they see something there]
export function looker(maps, shape, { u, floor, yaw }, slack = 0.05) {
  const S = maps.map(m => { const w = m.w >> 1, h = m.h >> 1, depth = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) depth[y * w + x] = m.depth[2 * y * m.w + 2 * x];
    let tree = null; const e = m.see; if (e?.segs.some(g => g.k === 184 || g.k === 169)) { tree = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = e.of[Math.floor((y + 0.5) / h * e.h) * e.w + Math.floor((x + 0.5) / w * e.w)]; if (j !== 255 && (e.segs[j].k === 184 || e.segs[j].k === 169)) tree[y * w + x] = 1; } } // as tall as a wall, but it stands in the room
    return { tree, R: m.R, t: m.t, fx: m.fx / 2, fy: m.fy / 2, cx: m.cx / 2, cy: m.cy / 2, w, h, depth, seen: m.seen }; }); bend(S, { smooth: 0.1, hold: 0.02 });
  const look = lookIn(S, shape, { u, floor, yaw }, slack); look.maps = S; return look;
}
function lookIn(S, shape, { u, floor, yaw }, slack) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw), { ax } = shape; return (x, y, z) => {
    const a = x * cs - z * sn, c = x * sn + z * cs, b = floor + y * u, X = a * ax[0][0] + b * ax[1][0] + c * ax[2][0], Y = a * ax[0][1] + b * ax[1][1] + c * ax[2][1], Z = a * ax[0][2] + b * ax[1][2] + c * ax[2][2]; let thru = 0, at = 0;
    for (const m of S) { const { R, t } = m, q = R[6] * X + R[7] * Y + R[8] * Z + t[2]; if (q < 0.3 * u || q > 4 * u) continue; const i = (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / q * m.fx + m.cx, j = (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / q * m.fy + m.cy; if (i < 0 || j < 0 || i >= m.w || j >= m.h) continue; const d = m.depth[(j | 0) * m.w + (i | 0)]; if (!(d > 0)) continue; const w = 1 / (1 + (q / (2 * u)) ** 2); const e = slack * (q + u); if (d > q + e) thru += w; else if (m.tree?.[(j | 0) * m.w + (i | 0)]) { if (d > q - 0.6 * u) thru += w; } else if (d > q - e) at += w; }
    return [thru, at];
  };
}

// How empty a block's places are, 0 to 1 (NaN: nobody looked), n x n of them across it at the heights ys.
const places = (look, B, ys, u, n) => Array.from({ length: n * n }, (_, k) => { const a = ((k % n) + 0.5) / n - 0.5, b = (Math.floor(k / n) + 0.5) / n - 0.5, cs = Math.cos(B.turn), sn = Math.sin(B.turn), x = B.x + a * B.w * cs - b * B.d * sn, z = B.z + a * B.w * sn + b * B.d * cs; let e = 0, m = 0; for (const y of ys) { const [t, s] = look(x, y, z); if (t + s < 0.5) continue; m++; if (t > s) e++; } return m ? e / m : NaN; });
const mean = a => { const v = a.filter(x => x === x); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0; };

// Loose chairs nobody would have to walk round: the frames look straight through them. Asked only where the same question finds this scan's couches solid; where its passes lie apart, everything looks empty.
export function phantoms(look, L, u, log = () => {}) {
  const empty = t => mean(places(look, t.blocks[0], [0.1, 0.25, 0.4], u, 6)), sure = L.filter(t => t.kind === 'couch' && t.frames > 4).map(empty).sort((a, b) => a - b); if (!sure.length || sure[sure.length >> 1] > 0.5) return L;
  return L.filter(t => { if (t.kind !== 'chair' || t.seat || t.frames > 4 || empty(t) < 0.9) return true; log(`a chair at ${(t.x / u).toFixed(1)}, ${(t.z / u).toFixed(1)}: looked through, left out`); return false; });
}

// A fridge the frames look straight over isn't one: an island's plain end was taken for a second fridge (house 1, 2026-12-27). At 1.2 and 1.4 m 98 looks in 100 or more went through it; through the real ones 78 at most, as they stand a little off.
export const overlooked = (look, L, u, log = () => {}) => { const keep = L.filter(t => { if (t.name !== 'Fridge') return true; const b = t.blocks[0], c = Math.cos(b.turn || 0), n = Math.sin(b.turn || 0); let T = 0, A = 0; for (const y of [1.2, 1.4]) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const X = b.w * i / 6, Z = b.d * j / 6, [p, q] = look(b.x + X * c - Z * n, y, b.z + X * n + Z * c); T += p; A += q; } if (T + A < 40 || T < 0.92 * (T + A)) return true; log(`no fridge at ${(b.x / u).toFixed(1)}, ${(b.z / u).toFixed(1)}: ${T.toFixed(0)} looks go over it, ${A.toFixed(0)} stop`); return false; }); L.splice(0, L.length, ...keep); return L; }; // in place: the list carries the kitchen's fronts too

// Chairs, those at a table too, that nearly every frame facing them looks straight through: 84 to 100% for three in house 1, 55% at most for all other furniture there and in house 2 (2026-12-26).
export function unseen({ maps }, { ax }, floor, yaw, L, u, log = () => {}) {
  const c0 = Math.cos(yaw), s0 = Math.sin(yaw); return L.filter(t => {
    if (t.kind !== 'chair') return true; const P = []; for (const [n, B] of t.blocks.entries()) { const cs = Math.cos(B.turn), sn = Math.sin(B.turn); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const y of n ? [B.h - 0.1, B.h - 0.25] : [B.h - 0.02]) { const X = i / 5 * B.w, Z = j / 5 * B.d, x = B.x + X * cs - Z * sn, z = B.z + X * sn + Z * cs, a = x * c0 - z * s0, c = x * s0 + z * c0, b = floor + y * u; P.push([0, 1, 2].map(k => a * ax[0][k] + b * ax[1][k] + c * ax[2][k])); } }
    let n = 0, through = 0; for (const m of maps) { let on = 0, past = 0; for (const p of P) { const [x, y, z] = [0, 1, 2].map(k => m.R[3 * k] * p[0] + m.R[3 * k + 1] * p[1] + m.R[3 * k + 2] * p[2] + m.t[k]); if (z < 0.4 * u || z > 4 * u) continue; const i = Math.floor(m.fx * x / z + m.cx), j = Math.floor(m.fy * y / z + m.cy); if (i < 0 || j < 0 || i >= m.w || j >= m.h) continue; const d = m.depth[j * m.w + i]; if (!(d > 0)) continue; if (d - z > 0.3 * u + 0.06 * z) past++; else if (d - z > -0.35 * u) on++; } if (on + past > 8) { n++; if (past > 0.7 * (on + past)) through++; } }
    if (n < 12 || through < 0.8 * n) return true; log(`a chair at ${(t.x / u).toFixed(1)}, ${(t.z / u).toFixed(1)}: ${through} of ${n} frames look through it, left out`); return false; });
}

// A table as high as a worktop that the frames can't look under is a kitchen island: 41% of the looks under house 1's went through, 69 to 91% under real tables.
export function filled(look, t, u) {
  const B = t.blocks[0]; if (t.kind !== 'table' || B.h < 0.8) return false; const G = places(look, B, [0.3, 0.45, 0.6], u, 8); return G.filter(v => v === v).length > 32 && mean(G) < 0.45;
}

// A table, cupboard or counter cut back to what is really there, or null if nothing is. A table by its top alone (one sees under it), the rest all the way up.
export function trimmed(look, t, u, log = () => {}, free = () => true) { // free(x, z): inside the house, off its walls and off everything else in it
  if (t.name === 'Fridge') return slid(look, t, u, log, free); if (t.name === 'Stairs') return climbed(look, t, u, log); if (t.blocks.length === 1 && t.blocks[0].slab > 0) return tabled(look, t, u, log, free);
  if (t.name === 'TV' && t.blocks.length === 2 && !t.blocks[0].p) { // its stand's ends, no further in than the screen
    const S = { ...t.blocks[0] }, T = t.blocks[1], cs = Math.cos(S.turn), sn = Math.sin(S.turn), was = S.w, ys = []; for (let y = 0.15; y < S.h - 0.04; y += 0.1) ys.push(y); const mid = (T.x - S.x) * cs + (T.z - S.z) * sn, end = [mid - T.w / 2, mid + T.w / 2], e = [-S.w / 2, S.w / 2]; if (!ys.length) return t;
    for (const i of [0, 1]) { const c = 0.08 * u, g = i ? -c : c; for (let q = e[i]; i ? q + g >= end[1] : q + g <= end[0]; q += g) if (mean(places(look, { ...S, x: S.x + (q + g / 2) * cs, z: S.z + (q + g / 2) * sn, w: c }, ys, u, 5)) < 0.5) { e[i] = q; break; } } // as far as something solid; if nothing is, it stays
    if (e[1] - e[0] === was) return t; const m = (e[0] + e[1]) / 2; S.w = e[1] - e[0]; S.x += m * cs; S.z += m * sn; log(`TV stand ${(was / u).toFixed(2)} m cut back to ${(S.w / u).toFixed(2)}`); return { ...t, x: S.x, z: S.z, w: S.w / u, blocks: [S, T] };
  }
  if (t.blocks.length !== 1 || t.blocks[0].p || /Fridge|Tree|Stairs|Suitcase|Chair|Armchair|[Ss]ofa|Bed|Beanbag|Toilet/.test(t.name || '')) return t; let B = { ...t.blocks[0] }; const ys = []; for (let y = 0.25; y < B.h - 0.04; y += 0.15) ys.push(y); if (!ys.length) return t;
  const n = 10, was = [B.w, B.d]; for (let k = 0; k < 14; k++) { const G = places(look, B, ys, u, n), side = [[1, 0, i => G[i * n + n - 1]], [-1, 0, i => G[i * n]], [0, 1, i => G[(n - 1) * n + i]], [0, -1, i => G[i]]].map(([a, b, f]) => ({ a, b, e: mean(Array.from({ length: n }, (_, i) => f(i))) })).sort((p, q) => q.e - p.e)[0]; if (side.e < 0.6) break; const cs = Math.cos(B.turn), sn = Math.sin(B.turn), c = (side.a ? B.w : B.d) / n; if (side.a) B.w -= c; else B.d -= c; B.x -= (side.a * cs - side.b * sn) * c / 2; B.z -= (side.a * sn + side.b * cs) * c / 2; if (Math.min(B.w, B.d) < 0.18 * u) { log(`${t.name || 'a block'} ${(was[0] / u).toFixed(2)}x${(was[1] / u).toFixed(2)}: looked through, left out`); return null; } }
  if (B.r) B.r = Math.min(B.r, Math.min(B.w, B.d) / 2); if (B.w === was[0] && B.d === was[1]) return t; log(`${t.name || 'a block'} ${(was[0] / u).toFixed(2)}x${(was[1] / u).toFixed(2)} cut back to ${(B.w / u).toFixed(2)}x${(B.d / u).toFixed(2)}${B.r === B.w / 2 ? ', round' : ''}`); return { ...t, x: B.x, z: B.z, w: B.w / u, d: B.d / u, area: B.w * B.d / (u * u), blocks: [B] };
}

// The outline with the fewest turns that still holds the patch well: a counter runs round a kitchen.
function turned(q, nx, nz, eps) {
  const on = new Set(q), fit = p => { let i = 0, n = 0; for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const A = on.has(z * nx + x), B = inPoly(p, x + 0.5, z + 0.5); if (A || B) n++; if (A && B) i++; } return i / n; }; const box = shapeOf(q, nx, nz, 0, eps); let best = null;
  for (let e = eps; e < 5 * eps; e *= 1.2) { const p = outline(q, nx, nz, 0, e); if (!p || p.length > 14) continue; const v = fit(p) - 0.02 * p.length; if (!best || v > best.v) best = { v, p }; }
  const b = box.p ? box.p : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => [box.x + a * box.w / 2, box.z + c * box.d / 2]); return best && best.v > fit(b) - 0.02 * b.length ? { p: best.p } : box;
}

// A counter is as deep at one end as at the other and turns by 45 or 90 degrees, twice at most: the one that fits what was seen best. e: per cell, 1 a worktop there to -1 looked through.
// The first floor's island came out as a wedge with a spike, as half of its depth was hidden behind the bar on it. Returns { line: [[x, z]] its middle, w, v }, in cells.
export function ribbon(e, nx, nz, box, m) {
  const R = Math.PI / 4, step = 2, cells = []; for (let z = Math.max(0, box[2]); z <= Math.min(nz - 1, box[3]); z += step) for (let x = Math.max(0, box[0]); x <= Math.min(nx - 1, box[1]); x += step) if (e[z * nx + x]) cells.push(x + 0.5, z + 0.5, e[z * nx + x] * step * step * m * m);
  const score = q => { const p = band(q.line, q.w); let s = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const a of p) { x0 = Math.min(x0, a[0]); x1 = Math.max(x1, a[0]); z0 = Math.min(z0, a[1]); z1 = Math.max(z1, a[1]); } for (let i = 0; i < cells.length; i += 3) { const x = cells[i], z = cells[i + 1]; if (x > x0 && x < x1 && z > z0 && z < z1 && inPoly(p, x, z)) s += cells[i + 2]; } return s; };
  const make = (P, a, turns) => { const line = [[P[0], P[1]]]; let h = a; turns.concat(0).forEach((t, i) => { const [x, z] = line.at(-1); line.push([x + P[3 + i] * Math.cos(h * R), z + P[3 + i] * Math.sin(h * R)]); h += t; }); return { line, w: P[2] }; };
  const T = [1, -1, 2, -2], kinds = [[], ...T.map(t => [t]), ...T.flatMap(t => [1, -1, 2, -2].filter(q => q * t > 0 && Math.abs(q + t) < 4 /* round the cook, never a snake */).map(q => [t, q]))], cx = (box[0] + box[1]) / 2, cz = (box[2] + box[3]) / 2, long = Math.max(box[1] - box[0], box[3] - box[2]); let best = null;
  const dear = (a, turns) => 0.06 * turns.length + 0.05 * (Math.abs(a % 2) + Math.abs((a + turns.reduce((s, t) => s + t, 0)) % 2)); // each turn has to pay for itself, and its ends mostly run along the house's walls
  const climb = (P, a, turns) => { let v = score(make(P, a, turns)); for (let d = 0.32 / m; d > 0.03 / m; d /= 2) for (let k = 0, go = true; go && k < 20; k++) { go = false; for (const s of [d, -d]) for (let i = 0; i < P.length + 5; i++) { let Q = P.slice(); if (i < P.length) Q[i] += s; else if (i === P.length + 4) { if (turns.length < 2 || turns[0] !== turns[1]) continue; Q[3] += s; Q[5] += s; Q[4] -= 2 * s * Math.cos(turns[0] * R); /* the run between two turns further in or out */ } else if (i > P.length + 1) { const o = (i === P.length + 2 ? 1 : -1) * s / 2, l = side(make(P, a, turns).line, o); Q = [l[0][0], l[0][1], P[2] + s, ...l.slice(1).map((p, k) => Math.hypot(p[0] - l[k][0], p[1] - l[k][1]))]; /* wider on one side alone */ } else { const h = (i === P.length ? a : a + turns.reduce((s, t) => s + t, 0)) * R; if (i > P.length) Q[Q.length - 1] += s; else { Q[0] -= s * Math.cos(h); Q[1] -= s * Math.sin(h); Q[3] += s; } } // an end drawn out by itself
      if (Q[2] < 0.5 / m || Q[2] > 1.15 / m || Q.slice(3).some(l => l < 0.35 / m)) continue; const w = score(make(Q, a, turns)); if (w > v + 1e-6) { v = w; P = Q; go = true; } } } return { v: v - dear(a, turns), P, a, turns }; };
  const by = [0, 1, 2].map(() => []); for (const turns of kinds) for (let a = 0; a < (turns.length ? 8 : 4); a++) for (const f of [0.3, 0.55]) { const n = turns.length + 1, L = f * long / n, q0 = make([0, 0, 0.7 / m, ...Array(n).fill(L)], a, turns), mid = [0, 1].map(k => q0.line.reduce((s, p) => s + p[k], 0) / q0.line.length); by[turns.length].push(climb([cx - mid[0], cz - mid[1], 0.7 / m, ...Array(n).fill(L)], a, turns)); }
  for (const g of by) { g.sort((p, q) => q.v - p.v); if (!best || g[0].v > best.v) best = g[0]; } best = { v: best.v, ...make(best.P, best.a, best.turns) };
  return best;
}
// The outline of a line drawn w wide, mitred where it turns; from, to: only the part between these places across it (-0.5 to 0.5).
export const band = (line, w, from = -0.5, to = 0.5) => [...side(line, from * w), ...side(line, to * w).reverse()];
const side = (line, o) => line.map((p, i) => { const d = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }, A = i ? d(line[i - 1], p) : d(p, line[1]), B = i < line.length - 1 ? d(p, line[i + 1]) : A, k = 1 + A[0] * B[0] + A[1] * B[1]; return [p[0] - o * (A[1] + B[1]) / k, p[1] + o * (A[0] + B[0]) / k]; });

// Counters by what the frames couldn't look through from knee to worktop: a kitchen island at an angle came out as a small box in the middle of itself. is(x, z): a worktop was made out there.
export function worktops(look, tops, others, is, { u, inner }, log = () => {}) {
  const { room, nx, nz, c, lo } = tops, m = c / u, n = nx * nz, a = new Uint8Array(n), at = i => [lo[0] + (i % nx + 0.5) * c, lo[1] + (Math.floor(i / nx) + 0.5) * c];
  for (let i = 0; i < n; i++) { if (!room[i]) continue; const [x, z] = at(i); if (others.some(t => t.blocks.some(b => inBlock(b.p ? b : { ...b, w: b.w + 0.16 * u, d: b.d + 0.16 * u }, x, z)))) continue; let T = 0, A = 0; for (const y of [0.35, 0.5, 0.65, 0.78]) { const [p, q] = look(x, y, z); T += p; A += q; } if (T < 1 || T < A) a[i] = 1; }
  const by = (x, z) => inner.some(({ A, B }) => { const dx = B[0] - A[0], dz = B[1] - A[1], t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - A[0] - t * dx, z - A[1] - t * dz) < 0.1 * u; }); for (let i = 0; i < n; i++) if (a[i] && by(...at(i))) a[i] = 0; // a wall inside the house ends it
  const E = () => { const e = new Float32Array(n); for (let i = 0; i < n; i++) { const [x, z] = at(i); if (!room[i] || others.some(t => t.blocks.some(b => inBlock(b, x, z))) || by(x, z)) { e[i] = -1; continue; } if (tops.top[i] > 0.7 && tops.top[i] < 1.25) { e[i] = 1; continue; } let T = 0, A = 0; for (const y of [0.35, 0.5, 0.65, 0.78]) { const [p, q] = look(x, y, z); T += p; A += q; } if (T + A > 0.5) { const f = A / (T + A); e[i] = f < 0.05 ? -1 : f - 0.35; } } return e; }; let ev = null;
  const out = []; for (const q of partsOf(grow(grow(grow(grow(a, 0.1 / m, nx, nz), -0.1 / m, nx, nz), -0.13 / m, nx, nz), 0.13 / m, nx, nz).map((v, i) => (room[i] ? v : 0)), nx, nz)) {
    const top = q.filter(i => is(...at(i))); if (q.length * m * m < 0.3 || top.length < 0.25 * q.length) continue; const H = top.map(i => tops.top[i]).filter(v => v > 0.7 && v < 1.2).sort((p, q) => p - q), h = H.length > 10 ? Math.round(H[H.length >> 1] * 50) / 50 : 0.9, f = turned(q, nx, nz, 0.1 / m);
    const g = Math.round(0.6 / m), Qx = q.map(i => i % nx), Qz = q.map(i => Math.floor(i / nx)), r = ribbon(ev ||= E(), nx, nz, [Math.min(...Qx) - g, Math.max(...Qx) + g, Math.min(...Qz) - g, Math.max(...Qz) + g], m), was = f.p || band([[f.x - f.w / 2, f.z], [f.x + f.w / 2, f.z]], f.d);
    let old = 0; for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) if (inPoly(was, x + 0.5, z + 0.5)) old += ev[z * nx + x] * m * m;
    if (r.v > old + 0.05) { // and a bar along its back, 10 cm or more over the worktop, is a step of its own
      const K = 8, put = p => p.map(p => [lo[0] + p[0] * c, lo[1] + p[1] * c]), H = Array.from({ length: K }, (_, k) => { const p = band(r.line, r.w, k / K - 0.5, (k + 1) / K - 0.5), a = []; for (let i = 0; i < n; i++) if (tops.top[i] > 0.7 && tops.top[i] < 1.25 && inPoly(p, i % nx + 0.5, Math.floor(i / nx) + 0.5)) a.push(tops.top[i]); return a; }), up = a => a.filter(v => v > h + 0.09), part = a => (a.length > 40 ? up(a).length / a.length : 0); let bar = null;
      for (const back of [false, true]) for (const k of [2, 3]) { const A = [], O = []; H.forEach((a, i) => ((back ? K - 1 - i : i) < k ? A : O).push(...a)); const by = part(A) - part(O); if (part(A) > 0.35 && by > 0.2 && (!bar || by > bar.by + 0.03)) { const v = up(A).sort((a, b) => a - b); bar = { by, back, k, h: Math.round(v[v.length >> 1] * 50) / 50 }; } }
      const cut = bar && (bar.back ? 0.5 - bar.k / K : bar.k / K - 0.5), whole = put(band(r.line, r.w)), X = whole.map(p => p[0]), Z = whole.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), area = Math.abs(whole.reduce((s, p, i) => { const b = whole[(i + 1) % whole.length]; return s + p[0] * b[1] - b[0] * p[1]; }, 0)) / 2 / (u * u);
      out.push({ name: 'Counter', x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: (x1 - x0) / u, d: (z1 - z0) / u, area, tall: bar?.h || h, turn: 0, blocks: bar ? [{ h, p: put(band(r.line, r.w, bar.back ? -0.5 : cut, bar.back ? cut : 0.5)) }, { h: bar.h, p: put(band(r.line, r.w, bar.back ? cut : -0.5, bar.back ? 0.5 : cut)) }] : [{ h, p: whole }] });
      log(`a counter ${(r.w * m).toFixed(2)} deep with ${r.line.length - 2} turns${bar ? `, a bar at ${bar.h}` : ''}`); continue;
    }
    const B = f.p ? { h, p: f.p.map(p => [lo[0] + p[0] * c, lo[1] + p[1] * c]) } : { h, x: lo[0] + f.x * c, z: lo[1] + f.z * c, w: f.w * c, d: f.d * c, turn: 0, r: 0 }, X = q.map(i => at(i)[0]), Z = q.map(i => at(i)[1]), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z);
    out.push({ name: 'Counter', x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: (x1 - x0) / u, d: (z1 - z0) / u, area: q.length * m * m, tall: h, turn: 0, blocks: [B] });
  }
  log(`${out.length} worktops: ${out.map(t => `${t.w.toFixed(2)}x${t.d.toFixed(2)} ${t.blocks[0].p ? `outline ${t.blocks[0].p.length}` : 'box'}@${t.tall}`).join(', ')}`); return out;
}

// Which way stairs climb: each of the four ways, from each start and at each slope, against what the frames looked through (over the treads) and what stopped them (under). Their points alone
// run on to the wall behind the railing, and a flight along that wall came out climbing into it.
function climbed(look, t, u, log) {
  const X = [], Z = []; for (const b of t.blocks) { X.push(b.x - b.w / 2, b.x + b.w / 2); Z.push(b.z - b.d / 2, b.z + b.d / 2); } const x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), P = [], M = 9;
  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) for (let y = 0.1; y < 2; y += 0.12) { const x = x0 + (i + 0.5) / M * (x1 - x0), z = z0 + (j + 0.5) / M * (z1 - z0), [T, A] = look(x, y, z); if (T + A > 0.7) P.push([(x - x0) / u, (z - z0) / u, y, 1 - 2 * T / (T + A)]); } // 1: something there, -1: looked through
  let best = null; const w = (x1 - x0) / u, d = (z1 - z0) / u; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { let own = -Infinity; for (let g = 0.55; g < 0.95; g += 0.1) for (let from = -0.8; from < 1; from += 0.1) { let v = 0; for (const [x, z, y, s] of P) { const l = a ? (a > 0 ? x : w - x) : b > 0 ? z : d - z, under = (l - from) * g - y; v += s * Math.max(-1, Math.min(1, under / 0.15)); } v /= P.length || 1; own = Math.max(own, v); if (!best || v > best.v) best = { v, a, b, g, from }; } log(`stairs ${a},${b}: ${own.toFixed(2)}`); }
  if (!best || P.length < 60) return t; const { a, b, g, from } = best, L = a ? w : d, run = 0.18 / g, blocks = []; for (let k = 0; k < 14; k++) { const s = Math.max(0, from + k * run); if (from + (k + 1) * run <= 0.02) continue; if (s > L - 0.1) break; const h = Math.round(18 * (k + 1)) / 100, len = L - s, mid = (s + L) / 2, box = a ? { x: x0 + (a > 0 ? mid : w - mid) * u, z: (z0 + z1) / 2, w: len * u, d: d * u } : { x: (x0 + x1) / 2, z: z0 + (b > 0 ? mid : d - mid) * u, w: w * u, d: len * u }; blocks.push({ h, ...box, turn: 0, r: 0 }); }
  if (blocks.length < 2) return t; return { ...t, blocks, tall: blocks.at(-1).h };
}

// A table's top: the oblong or round shape that stops most looks inside it and fewest right round it. Glass stops few, but more than the air beside it.
function tabled(look, t, u, log, free) {
  const B = t.blocks[0], cs = Math.cos(B.turn), sn = Math.sin(B.turn), c = 0.05, R = Math.ceil((Math.max(B.w, B.d) / u / 2 + 0.6) / c), N = 2 * R + 1, G = new Float32Array(N * N).fill(NaN); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = (i - R) * c * u, b = (j - R) * c * u; if (!free(B.x + a * cs - b * sn, B.z + a * sn + b * cs)) continue; let T = 0, A = 0; for (const y of [B.h - 0.1, B.h - 0.04, B.h + 0.02]) { const [p, q] = look(B.x + a * cs - b * sn, y, B.z + a * sn + b * cs); T += p; A += q; } if (T + A > 0.7) G[j * N + i] = A / (T + A); }
  const rate = (x, z, w, d, round) => { let i = 0, n = 0, o = 0, m = 0; for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { const v = G[b * N + a]; if (v !== v) continue; const X = Math.abs((a - R) * c - x), Z = Math.abs((b - R) * c - z), e = round ? Math.hypot(X, Z) - w / 2 : Math.max(X - w / 2, Z - d / 2); if (e <= 0) { i += v; n++; } else if (e < 0.16) { o += v; m++; } } return n < 12 || m < 12 ? -1 : (i / n - o / m) * Math.sqrt(Math.min(1.2, Math.sqrt(w * d))); };
  const W = B.w / u, D = B.d / u, was = rate(0, 0, W, D, B.r > 0), find = least => { let best = { v: was, x: 0, z: 0, w: W, d: D, round: B.r > 0 };
  for (const round of [false, true]) for (const big of [1, 0.8, 0.65]) { let s = round ? { x: 0, z: 0, w: big * (W + D) / 2, d: big * (W + D) / 2 } : { x: 0, z: 0, w: W * big, d: D * big }; if (round && Math.max(W, D) > 1.5 * Math.min(W, D)) continue; let v = rate(s.x, s.z, s.w, s.d, round); for (const q of [0.2, 0.1, 0.05]) for (let more = true, k = 0; more && k < 20; k++) { more = false; for (const [e, f, g, h] of round ? [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 1]] : [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]) for (const m of [-q, q]) { const n = { x: s.x + e * m, z: s.z + f * m, w: s.w + g * m, d: s.d + h * m }; if (Math.min(n.w, n.d) < 0.3 || n.w * n.d < least || (round ? n.w > (W + D) / 2 + 0.1 : n.w > W + 0.1 || n.d > D + 0.1) || Math.hypot(n.x, n.z) > 0.35) continue; const o = rate(n.x, n.z, n.w, n.d, round); if (o > v + 1e-3) { v = o; s = n; more = true; } } } if (v > best.v + (round ? 0 : 0.01) && s.w * s.d >= least) best = { v, ...s, round }; } return best; };
  let best = find(0); if (best.w * best.d < 0.4 * W * D && best.v < 0.35) best = find(0.4 * W * D); // cut to less than half its size on a hint alone: the frames disagree there, so the best that isn't
  log(`${t.name} ${W.toFixed(2)}x${D.toFixed(2)} (${was.toFixed(2)}) -> ${best.w.toFixed(2)}x${best.d.toFixed(2)}${best.round ? ' round' : ''} (${best.v.toFixed(2)})`); if (best.v < 0.15) return t; /* a guess scores 0 to 0.1, a table that is there 0.23 and up */ const x = B.x + (best.x * cs - best.z * sn) * u, z = B.z + (best.x * sn + best.z * cs) * u;
  return { ...t, x, z, w: best.w, d: best.d, area: best.w * best.d, blocks: [{ ...B, x, z, w: best.w * u, d: best.d * u, r: best.round ? best.w * u / 2 : 0 }] };
}

// Chairs drawn in with the table they were set at (js/houseseen.js), once each: from its old edge to its new one.
export function reseat(look, L, now, u) {
  const out = now.map((t, i) => (L[i].seat ? null : t)); L.forEach((s, i) => { if (!s.seat) return;
    const k = L.findIndex(t => t.kind === 'table' && inBlock({ ...t.blocks[0], w: t.blocks[0].w + 0.3 * u, d: t.blocks[0].d + 0.3 * u, r: 0 }, s.x, s.z)), a = L[k]?.blocks[0], b = now[k]?.blocks[0]; let to = s;
    if (b && a !== b && !filled(look, now[k], u) /* no table */) { const cs = Math.cos(a.turn), sn = Math.sin(a.turn), dx = s.x - a.x, dz = s.z - a.z, X = dx * cs + dz * sn, Z = -dx * sn + dz * cs, onX = a.w / 2 - Math.abs(X) < a.d / 2 - Math.abs(Z), in_ = (v, was, is) => (is < u ? 0 /* one to a short end */ : 1) * Math.max(-1, Math.min(1, v / Math.max(1e-6, was / 2 - 0.225 * u))) * Math.max(0, is / 2 - 0.225 * u);
      const x = onX ? Math.sign(X) * (b.w / 2 + 0.05 * u) : in_(X, a.w, b.w), z = onX ? in_(Z, a.d, b.d) : Math.sign(Z) * (b.d / 2 + 0.05 * u), mx = b.x + x * cs - z * sn - s.x, mz = b.z + x * sn + z * cs - s.z; to = { ...s, x: s.x + mx, z: s.z + mz, blocks: s.blocks.map(q => ({ ...q, x: q.x + mx, z: q.z + mz })) }; }
    if (!out.some(o => o?.seat && Math.hypot(o.x - to.x, o.z - to.z) < 0.5 * u)) out[i] = to; }); return out;
}

// A fridge to where it stops the frames' looks: a white one has few points of its own to hold it, and one came out half a metre along its wall.
function slid(look, t, u, log, free) {
  const B = t.blocks[0], c = 0.08, R = Math.ceil(1.2 / c), N = 2 * R + 1, G = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { if (!free(B.x + (i - R) * c * u, B.z + (j - R) * c * u)) { G[j * N + i] = -2; continue; } /* outside is ruled out, not just unlikely */ let T = 0, A = 0; for (const y of [0.4, 0.8, 1.2, 1.5]) { const [p, q] = look(B.x + (i - R) * c * u, y, B.z + (j - R) * c * u); T += p; A += q; } G[j * N + i] = T + A > 1 ? A / (T + A) - T / (T + A) : 0.3; } // unseen: behind its front, as likely as not
  const rate = (x, z) => { let v = 0, n = 0; for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) if (Math.abs((a - R) * c - x) < B.w / u / 2 && Math.abs((b - R) * c - z) < B.d / u / 2) { v += G[b * N + a]; n++; } return v / n - 0.1 * Math.hypot(x, z); }; let best = { v: rate(0, 0) + 0.05, x: 0, z: 0 }; for (let x = -0.64; x < 0.7; x += c) for (let z = -0.64; z < 0.7; z += c) { const v = rate(x, z); if (v > best.v) best = { v, x, z }; }
  if (!best.x && !best.z) return t; log(`Fridge moved ${best.x.toFixed(2)}, ${best.z.toFixed(2)}`); const x = B.x + best.x * u, z = B.z + best.z * u; return { ...t, x, z, blocks: [{ ...B, x, z }] };
}
