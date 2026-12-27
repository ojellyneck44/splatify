// The empty air of a scanned house (2026-12-25): places many frames look straight through, by their measured depth. What training hangs there, over a
// worktop or in the middle of a room, only looks right from the filming path. Under the floor is kept clear too: a shiny floor learns the room upside down there.
// maps: as js/house.js houseShape takes them, their depth put right. Returns { lo, cell, n: [x, y, z], air: a byte a cell, 1: keep clear, share } along the house's directions.
export function houseAir(maps, shape, points = [], { cm = 6, least = 6 } = {}) {
  const { ax, planes, house } = shape, P = (a, s) => planes.find(p => p.axis === a && p.side === s).at, c = cm / 100 * house.u, lo = [0, 1, 2].map(a => P(a, -1) - (a === 1 ? 0 : 4 * c)), n = [0, 1, 2].map(a => Math.ceil((P(a, 1) + (a === 1 ? 0.4 * house.u : 4 * c) - lo[a]) / c)) /* 40 cm over the ceiling too: what hung there was seen through it */, [NX, NY, NZ] = n, N = NX * NY * NZ, free = new Uint8Array(N), on = new Uint8Array(N), past = new Uint8Array(N), thin = 0.08 * house.u;
  for (const m of maps) { // walked a row of cells at a time: each step along x adds the same to its place in the frame
    const { R, t, w, h, fx, fy, cx, cy, depth, flat, flats } = m, M = [0, 1, 2].map(r => ax.map(a => R[3 * r] * a[0] + R[3 * r + 1] * a[1] + R[3 * r + 2] * a[2])), dx = M.map(r => r[0] * c);
    for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) {
      const at = [lo[0] + 0.5 * c, lo[1] + (y + 0.5) * c, lo[2] + (z + 0.5) * c]; let X = t[0] + M[0][0] * at[0] + M[0][1] * at[1] + M[0][2] * at[2], Y = t[1] + M[1][0] * at[0] + M[1][1] * at[1] + M[1][2] * at[2], Q = t[2] + M[2][0] * at[0] + M[2][1] * at[1] + M[2][2] * at[2];
      for (let x = 0, i = (z * NY + y) * NX; x < NX; x++, i++, X += dx[0], Y += dx[1], Q += dx[2]) {
        if (Q < 2 * c) continue; const u = (fx * X / Q + cx) | 0, v = (fy * Y / Q + cy) | 0; if (u < 2 || v < 2 || u >= w - 2 || v >= h - 2) continue; const d = depth[v * w + u]; if (!(d > 0)) continue;
        // on a wall, a floor or a ceiling the frame saw as one: just there and nowhere near it. Given the slack below, a ceiling seen at a slant stayed a cloud half a metre deep (2026-12-27)
        const f = flat?.[v * w + u]; if (f) { const { n: a, at: b, over } = flats[f - 1], X = lo[0] + (x + 0.5) * c, s = a[0] * X + a[1] * at[1] + a[2] * at[2] - b - (over ? over(X, at[2]) : 0); if (s > thin) { if (free[i] < 255) free[i]++; } else if (s > -thin) { if (on[i] < 255) on[i]++; } else if (s > -0.45 * house.u) { const L = over ? free : past; if (L[i] < 255) L[i]++; } continue; } // over a ceiling and under a floor there is no next room
        if (Q > d + 0.08 * d + c) continue; // behind what's seen: says nothing
        if (Q > 0.88 * d - 2 * c) { if (on[i] < 255) on[i]++; } else if (free[i] < 255) free[i]++;
      }
    }
  }
  const air = new Uint8Array(N); let k = 0; for (let i = 0; i < N; i++) if (free[i] >= least && on[i] < 0.12 * free[i] || free[i] + past[i] >= least && on[i] < 2) { air[i] = 1; k++; } // behind a wall: only where next to nobody saw a thing, or the next room's cupboard went
  for (const X of points) { const q = ax.map((a, i) => Math.floor((a[0] * X[0] + a[1] * X[1] + a[2] * X[2] - lo[i]) / c)); for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const [a, b, d] = [q[0] + x, q[1] + y, q[2] + z]; if (a >= 0 && b >= 0 && d >= 0 && a < NX && b < NY && d < NZ && air[(d * NY + b) * NX + a]) { air[(d * NY + b) * NX + a] = 0; k--; } } }
  return { lo, cell: c, n, air, share: k / N };
}
// How far over the plan's flat floor the scan's own floor lies, place by place: a long walk's solve sags and swells by a decimetre. Holding the splat to one flat height
// cut dark holes in the first floor's tiles, 8 to 11 cm low in the kitchen (2026-12-25). points: the solve's. Returns at(x, z) along the house's directions, and the grid it reads.
export function floorField(points, { ax, planes, house: { u } }, { side = -1, within = 0.25, least = 30 } = {}) {
  const y0 = planes.find(p => p.axis === 1 && p.side === side).at, c = 0.5 * u, P = points.map(X => ax.map(a => a[0] * X[0] + a[1] * X[1] + a[2] * X[2])).filter(q => Math.abs(q[1] - y0) < within * u), lo = [0, 2].map(k => planes.find(p => p.axis === k && p.side === -1).at - c), n = [0, 2].map((k, i) => Math.ceil((planes.find(p => p.axis === k && p.side === 1).at + c - lo[i]) / c)), bin = Array.from({ length: n[0] * n[1] }, () => []);
  for (const q of P) { const i = Math.floor((q[0] - lo[0]) / c), j = Math.floor((q[2] - lo[1]) / c); if (i >= 0 && j >= 0 && i < n[0] && j < n[1]) bin[j * n[0] + i].push(q); }
  let y = Array.from(bin, (_, k) => { const i = k % n[0], j = (k / n[0]) | 0, v = []; for (let b = Math.max(0, j - 2); b <= Math.min(n[1] - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(n[0] - 1, i + 2); a++) for (const q of bin[b * n[0] + a]) if (Math.hypot(q[0] - lo[0] - (i + 0.5) * c, q[2] - lo[1] - (j + 0.5) * c) < 0.9 * u) v.push(q[1] - y0); return v.length < least ? null : v.sort((a, b) => a - b)[v.length >> 2]; }); // the lowest quarter's top: skirting, feet of chairs and rugs stand over it
  if (!y.some(v => v != null)) y.fill(0);
  while (y.includes(null)) { const was = y; y = was.map((v, k) => { if (v != null) return v; const i = k % n[0], near = [i > 0 && was[k - 1], i < n[0] - 1 && was[k + 1], was[k - n[0]], was[k + n[0]]].filter(v => typeof v === 'number'); return near.length ? near.reduce((a, b) => a + b) / near.length : null; }); }
  return { lo, c, n, y };
}
// The ceiling's own height the same way (2026-12-27), 20 cm under to 20 over the plan's from place to place. Held to one height it was a different one from what the photos showed, and a cloud half a metre deep.
// The solve has next to no points on a plain ceiling, so it goes by each frame's depth: the middle height of what faces down, a half metre at a time.
export function ceilingField(maps, S) {
  const { ax, planes, house: { u } } = S, T = planes.find(p => p.axis === 1 && p.side === 1).at, P = [], e = 4;
  for (const m of maps) {
    const { R, t, w, h, depth } = m, cells = new Map(), at = (x, y) => { const z = depth[y * w + x]; if (!(z > 0)) return null; const a = (x + 0.5 - m.cx) / m.fx * z - t[0], b = (y + 0.5 - m.cy) / m.fy * z - t[1], c = z - t[2]; return [0, 1, 2].map(k => R[k] * a + R[3 + k] * b + R[6 + k] * c); };
    const up = X => ax[1][0] * X[0] + ax[1][1] * X[1] + ax[1][2] * X[2];
    for (let y = e; y < h - e; y += e) for (let x = e; x < w - e; x += e) {
      const X = at(x, y); if (!X || Math.abs(up(X) - T) > 0.35 * u) continue; const l = at(x - e, y), r = at(x + e, y), a = at(x, y - e), b = at(x, y + e); if (!l || !r || !a || !b) continue;
      const p = [0, 1, 2].map(k => r[k] - l[k]), q = [0, 1, 2].map(k => b[k] - a[k]), N = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; if (Math.abs(up(N)) < 0.9 * Math.hypot(...N)) continue;
      const k = ax.filter((_, i) => i !== 1).map(v => Math.floor((v[0] * X[0] + v[1] * X[1] + v[2] * X[2]) / (0.5 * u))).join(); (cells.get(k) || cells.set(k, []).get(k)).push(X);
    }
    for (const L of cells.values()) if (L.length > 9) P.push(L.sort((a, b) => up(a) - up(b))[L.length >> 1]);
  }
  return floorField(P, S, { side: 1, within: 0.35, least: 8 });
}
export const floorAt = ({ lo, c, n, y }) => (x, z) => { const a = Math.min(n[0] - 1.001, Math.max(0, (x - lo[0]) / c - 0.5)), b = Math.min(n[1] - 1.001, Math.max(0, (z - lo[1]) / c - 0.5)), i = a | 0, j = b | 0, s = a - i, t = b - j, k = j * n[0] + i; return (y[k] * (1 - s) + y[k + 1] * s) * (1 - t) + (y[k + n[0]] * (1 - s) + y[k + n[0] + 1] * s) * t; };
// Whether a place is in it, or under the floor (deep: how far, in metres). last: for the clear-out once training is over, when nothing grows back: the floor's own splats, and what lies
// under them, stay. Taking those left dark smudges all over the first floor's tiles (7,366 splats, 2026-12-25).
export const inAir = ({ lo, cell, n, air, floor, shown }, shape, { deep = 0.15, last = false } = {}) => { const { ax, house } = shape, over = floor ? floorAt(floor) : () => 0, behind = shown ? behindWalls(shown, shape) : () => false; return (x, y, z) => {
  if (behind(x, y, z)) return true;
  const q = ax.map((a, i) => (a[0] * x + a[1] * y + a[2] * z - lo[i]) / cell); if (last && q[1] * cell < over(q[0] * cell + lo[0], q[2] * cell + lo[2]) + 0.15 * house.u) return false; if (q[1] < 0) return q[1] * cell < over(q[0] * cell + lo[0], q[2] * cell + lo[2]) - deep * house.u && q[0] >= 0 && q[2] >= 0 && q[0] < n[0] && q[2] < n[2];
  const [a, b, c] = q.map(Math.floor); return a >= 0 && c >= 0 && a < n[0] && b < n[1] && c < n[2] && air[(c * n[1] + b) * n[0] + a] === 1;
}; };
// Behind the walls (2026-12-27): with nothing to stop them, big soft splats grew out there, some 1,700 to 3,800 a house, and a wall only had to be nearly solid: from the filming path they
// filled its thin spots, a step aside you looked through it at a smear, or at a window from the far side of the house. outOf: over 30 cm outside the outer walls or over the ceiling.
const key = (i, j, k) => (i + 512) * 1048576 + (j + 512) * 1024 + k + 512;
function outOf({ ax, planes, house: H }) {
  const u = H.u, top = planes.find(p => p.axis === 1 && p.side === 1).at, at = X => ax.map(a => a[0] * X[0] + a[1] * X[1] + a[2] * X[2]), plan = new Map();
  const far = (x, z) => { const s = 0.1 * u, i = Math.floor(x / s), j = Math.floor(z / s), k = i * 65536 + j; let v = plan.get(k); if (v === undefined) { const X = (i + 0.5) * s, Z = (j + 0.5) * s;
    const inside = H.cells.some(P => { let q = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > Z) !== (P[b][1] > Z) && X < (P[b][0] - P[a][0]) * (Z - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) q = !q; return q; });
    v = !inside && H.edges.every(([a, b, d, e]) => { const p = d - a, q = e - b, t = Math.max(0, Math.min(1, ((X - a) * p + (Z - b) * q) / (p * p + q * q || 1))); return Math.hypot(X - a - t * p, Z - b - t * q) > 0.3 * u; }); plan.set(k, v); } return v; };
  return X => { const q = at(X); return q[1] > top + 0.3 * u || far(q[0], q[2]) ? q.map(v => Math.floor(v / (0.25 * u))) : null; }; // its 25 cm block, or null
}
// The blocks out there where at least two frames show a surface, as through a window or an open door, with those round them. maps: the frames that teach, their depth put right.
export function shownBehind(maps, shape, { step = 5, least = 2 } = {}) {
  const out = outOf(shape), n = new Map(), last = new Map(), shown = new Set();
  maps.forEach((m, f) => { const { R, t } = m; for (let y = step >> 1; y < m.h; y += step) for (let x = step >> 1; x < m.w; x += step) {
    const d = m.depth[y * m.w + x]; if (!(d > 0)) continue; const a = (x + 0.5 - m.cx) / m.fx * d - t[0], b = (y + 0.5 - m.cy) / m.fy * d - t[1], e = d - t[2], q = out([0, 1, 2].map(k => R[k] * a + R[3 + k] * b + R[6 + k] * e)); if (!q) continue;
    const k = key(...q); if (last.get(k) !== f) { last.set(k, f); n.set(k, (n.get(k) || 0) + 1); }
  } });
  for (const [k, v] of n) if (v >= least) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let d = -1; d < 2; d++) shown.add(k + a * 1048576 + b * 1024 + d);
  return Float64Array.from(shown);
}
// X, Y, Z => true out there where nothing is shown.
export function behindWalls(blocks, shape) { const out = outOf(shape), shown = new Set(blocks); return (x, y, z) => { const q = out([x, y, z]); return !!q && !shown.has(key(...q)); }; }
