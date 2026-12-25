// The empty air of a scanned house (2026-12-25): places many frames look straight through, by their measured depth. What training hangs there, over a
// worktop or in the middle of a room, only looks right from the filming path. Under the floor is kept clear too: a shiny floor learns the room upside down there.
// maps: as js/house.js houseShape takes them, their depth put right. Returns { lo, cell, n: [x, y, z], air: a byte a cell, 1: keep clear, share } along the house's directions.
export function houseAir(maps, shape, points = [], { cm = 6, least = 6 } = {}) {
  const { ax, planes, house } = shape, P = (a, s) => planes.find(p => p.axis === a && p.side === s).at, c = cm / 100 * house.u, lo = [0, 1, 2].map(a => P(a, -1) - (a === 1 ? 0 : 4 * c)), n = [0, 1, 2].map(a => Math.ceil((P(a, 1) + (a === 1 ? 0 : 4 * c) - lo[a]) / c)), [NX, NY, NZ] = n, N = NX * NY * NZ, free = new Uint8Array(N), on = new Uint8Array(N);
  for (const m of maps) { // walked a row of cells at a time: each step along x adds the same to its place in the frame
    const { R, t, w, h, fx, fy, cx, cy, depth } = m, M = [0, 1, 2].map(r => ax.map(a => R[3 * r] * a[0] + R[3 * r + 1] * a[1] + R[3 * r + 2] * a[2])), dx = M.map(r => r[0] * c);
    for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) {
      const at = [lo[0] + 0.5 * c, lo[1] + (y + 0.5) * c, lo[2] + (z + 0.5) * c]; let X = t[0] + M[0][0] * at[0] + M[0][1] * at[1] + M[0][2] * at[2], Y = t[1] + M[1][0] * at[0] + M[1][1] * at[1] + M[1][2] * at[2], Q = t[2] + M[2][0] * at[0] + M[2][1] * at[1] + M[2][2] * at[2];
      for (let x = 0, i = (z * NY + y) * NX; x < NX; x++, i++, X += dx[0], Y += dx[1], Q += dx[2]) {
        if (Q < 2 * c) continue; const u = (fx * X / Q + cx) | 0, v = (fy * Y / Q + cy) | 0; if (u < 2 || v < 2 || u >= w - 2 || v >= h - 2) continue; const d = depth[v * w + u]; if (!(d > 0)) continue;
        if (Q > d + 0.08 * d + c) continue; // behind what's seen: says nothing
        if (Q > 0.88 * d - 2 * c) { if (on[i] < 255) on[i]++; } else if (free[i] < 255) free[i]++;
      }
    }
  }
  const air = new Uint8Array(N); let k = 0; for (let i = 0; i < N; i++) if (free[i] >= least && on[i] < 0.12 * free[i]) { air[i] = 1; k++; }
  for (const X of points) { const q = ax.map((a, i) => Math.floor((a[0] * X[0] + a[1] * X[1] + a[2] * X[2] - lo[i]) / c)); for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const [a, b, d] = [q[0] + x, q[1] + y, q[2] + z]; if (a >= 0 && b >= 0 && d >= 0 && a < NX && b < NY && d < NZ && air[(d * NY + b) * NX + a]) { air[(d * NY + b) * NX + a] = 0; k--; } } }
  return { lo, cell: c, n, air, share: k / N };
}
// How far over the plan's flat floor the scan's own floor lies, place by place: a long walk's solve sags and swells by a decimetre. Holding the splat to one flat height
// cut dark holes in the first floor's tiles, 8 to 11 cm low in the kitchen (2026-12-25). points: the solve's. Returns at(x, z) along the house's directions, and the grid it reads.
export function floorField(points, { ax, planes, house: { u } }) {
  const y0 = planes.find(p => p.axis === 1 && p.side === -1).at, c = 0.5 * u, P = points.map(X => ax.map(a => a[0] * X[0] + a[1] * X[1] + a[2] * X[2])).filter(q => Math.abs(q[1] - y0) < 0.25 * u), lo = [0, 2].map(k => planes.find(p => p.axis === k && p.side === -1).at - c), n = [0, 2].map((k, i) => Math.ceil((planes.find(p => p.axis === k && p.side === 1).at + c - lo[i]) / c)), bin = Array.from({ length: n[0] * n[1] }, () => []);
  for (const q of P) { const i = Math.floor((q[0] - lo[0]) / c), j = Math.floor((q[2] - lo[1]) / c); if (i >= 0 && j >= 0 && i < n[0] && j < n[1]) bin[j * n[0] + i].push(q); }
  let y = Array.from(bin, (_, k) => { const i = k % n[0], j = (k / n[0]) | 0, v = []; for (let b = Math.max(0, j - 2); b <= Math.min(n[1] - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(n[0] - 1, i + 2); a++) for (const q of bin[b * n[0] + a]) if (Math.hypot(q[0] - lo[0] - (i + 0.5) * c, q[2] - lo[1] - (j + 0.5) * c) < 0.9 * u) v.push(q[1] - y0); return v.length < 30 ? null : v.sort((a, b) => a - b)[v.length >> 2]; }); // the lowest quarter's top: skirting, feet of chairs and rugs stand over it
  if (!y.some(v => v != null)) y.fill(0);
  while (y.includes(null)) { const was = y; y = was.map((v, k) => { if (v != null) return v; const i = k % n[0], near = [i > 0 && was[k - 1], i < n[0] - 1 && was[k + 1], was[k - n[0]], was[k + n[0]]].filter(v => typeof v === 'number'); return near.length ? near.reduce((a, b) => a + b) / near.length : null; }); }
  return { lo, c, n, y };
}
export const floorAt = ({ lo, c, n, y }) => (x, z) => { const a = Math.min(n[0] - 1.001, Math.max(0, (x - lo[0]) / c - 0.5)), b = Math.min(n[1] - 1.001, Math.max(0, (z - lo[1]) / c - 0.5)), i = a | 0, j = b | 0, s = a - i, t = b - j, k = j * n[0] + i; return (y[k] * (1 - s) + y[k + 1] * s) * (1 - t) + (y[k + n[0]] * (1 - s) + y[k + n[0] + 1] * s) * t; };
// Whether a place is in it, or under the floor (deep: how far, in metres). last: for the clear-out once training is over, when nothing grows back: the floor's own splats, and what lies
// under them, stay. Taking those left dark smudges all over the first floor's tiles (7,366 splats, 2026-12-25).
export const inAir = ({ lo, cell, n, air, floor }, { ax, house }, { deep = 0.15, last = false } = {}) => { const over = floor ? floorAt(floor) : () => 0; return (x, y, z) => {
  const q = ax.map((a, i) => (a[0] * x + a[1] * y + a[2] * z - lo[i]) / cell); if (last && q[1] * cell < over(q[0] * cell + lo[0], q[2] * cell + lo[2]) + 0.15 * house.u) return false; if (q[1] < 0) return q[1] * cell < over(q[0] * cell + lo[0], q[2] * cell + lo[2]) - deep * house.u && q[0] >= 0 && q[2] >= 0 && q[0] < n[0] && q[2] < n[2];
  const [a, b, c] = q.map(Math.floor); return a >= 0 && c >= 0 && a < n[0] && b < n[1] && c < n[2] && air[(c * n[1] + b) * n[0] + a] === 1;
}; };
