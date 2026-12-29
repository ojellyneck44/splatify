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

// A stub of wall under 30 cm that ends in the open is a door's frame or something beside it: one stood wedged in House 1's back door
export function noStubs(H) {
  const e = 0.03 * H.u, on = (x, z, not) => [...H.edges, ...H.inner].some(s => { if (s === not) return false; const dx = s[2] - s[0], dz = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - s[0] - t * dx, z - s[1] - t * dz) < e; });
  return { ...H, inner: H.inner.filter(s => s.length > 4 || Math.hypot(s[2] - s[0], s[3] - s[1]) > 0.3 * H.u || (on(s[0], s[1], s) && on(s[2], s[3], s))) };
}
