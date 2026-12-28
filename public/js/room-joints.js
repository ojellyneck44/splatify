// Joints that hold a room's pieces (js/room-pieces.js) together without glue (2026-12-12). Nothing shows but a fine line: the face
// seen from inside is cut straight along the seam, and what locks is behind it.
// - Under the floor: jigsaw tabs. The earlier piece's knobs reach under the later one's floor, into pockets in its underside.
// - In the walls: hooks. Each wall is an inner skin, a core and an outer skin; the earlier piece's core ends in a hook that runs
//   up inside the later one's wall, capped under its rim, with a small ridge near the foot that clicks past the outer skin.
// - Where a tall wall is cut across: a tongue along the core of the lower part, in a groove of the upper.
// Every one of them is the same all the way up, so a piece goes in straight down, in the order of the numbers, and prints flat on
// its own floor with no support. Two sides of a joint are one shape and what's left of it, so they always match.
import { inPoly } from './housethings.js?v=1';
// Sizes in mm. filament: a 0.4 mm nozzle; resin: finer, and brittle, so no click.
export const FITS = {
  filament: { T: 7, skin: 1.6, outer: 1.2, neck: 2, reach: 10, head: 4.5, base: 1.5, knob: 6, stem: 3.6, out: 8.5, cap: 3, ridge: 0.5, gap: 0.12, show: 0.04, foot: 0.25, cell: 0.85 },
  resin: { T: 5, skin: 1.2, outer: 0.9, neck: 1.4, reach: 7.5, head: 3.4, base: 1.1, knob: 4.4, stem: 2.6, out: 6.2, cap: 2.2, ridge: 0, gap: 0.06, show: 0.02, foot: 0, cell: 0.7 },
};
const out = (...a) => Math.max(...a), inn = (...a) => Math.min(...a);
const within = (cells, x, z) => cells.some(P => inPoly(P, x, z));
// A house's walls (js/house.js shape.house), wherever they stand and whichever way they run: { x, z (on the inner face), dx, dz (along it), nx, nz (into the wall), L }. T: how thick.
export const wallsOf = ({ cells, edges, inner }, T) => [...edges.map(e => [e, 0]), ...inner.map(e => [e, 1])].map(([[ax, az, bx, bz], mid]) => { const L = Math.hypot(bx - ax, bz - az) || 1e-9, dx = (bx - ax) / L, dz = (bz - az) / L, k = !mid && within(cells, (ax + bx) / 2 + dz * 0.2 * T, (az + bz) / 2 - dx * 0.2 * T) ? -1 : 1, nx = dz * k, nz = -dx * k, o = mid ? -T / 2 : 0; return { x: ax + o * nx, z: az + o * nz, dx, dz, nx, nz, L }; });
const inWall = (w, X, Z) => [(X - w.x) * w.dx + (Z - w.z) * w.dz, (X - w.x) * w.nx + (Z - w.z) * w.nz];

// The joints of a tree of cuts (js/room-pieces.js planCuts; its leaves have `id`, its cuts `mask`). mm: millimetres for a grid unit.
// Returns side(cut, X, Y, Z) -> [how far on the cut's first side (mm, under 0 on the second), the clearance there].
export function makeJoints(grid, tree, ends, mm, J) {
  const { NX, NZ, lo, h } = grid, c = h * mm, own = new Int16Array(NX * NZ).fill(-1), cuts = [];
  const visit = n => { if (n.axis === 1 || !n.a) { const m = n.mask || n.a.mask, id = n.plan; for (let i = 0; i < m.length; i++) if (m[i]) own[i] = id; if (n.axis === 1) { cuts.push(n); level(n.b); } return; } cuts.push(n); visit(n.a); visit(n.b); }, level = n => { if (n.a) { cuts.push(n); level(n.b); } };
  let plans = 0; const number = n => { if (n.axis === 1 || !n.a) n.plan = plans++; else { number(n.a); number(n.b); } }; number(tree); visit(tree);
  const at = (way, u) => { const i = inn(way.length - 2, out(0, Math.floor(u))), t = inn(1, out(0, u - i)); return way[i] * (1 - t) + way[i + 1] * t; }, cell = (a, v) => (v - lo[a]) / h;
  // in a house every wall a cut goes through gets its hook, not only those on the outside of a rectangle; too near a corner there's no room for one
  const W = ends.house ? wallsOf(ends.house, J.T / mm) : null, seamAt = (cut, X, Z) => { const [u, v] = cut.axis === 2 ? [cell(0, X), Z] : [cell(2, Z), X]; return lo[cut.axis] + (at(cut.way, u) + 0.5) * h - v; };
  if (W) for (const cut of cuts) {
    cut.hooks = []; if (cut.axis === 1) continue; const N = cut.way.length, P = u => { const a = lo[cut.axis === 2 ? 0 : 2] + u * h, b = lo[cut.axis] + (cut.way[u] + 0.5) * h; return cut.axis === 2 ? [a, b] : [b, a]; };
    for (const w of W) { const found = []; let was = null; for (let u = 0; u < N; u++) { const p = P(u), i = Math.round(cell(2, p[1])) * NX + Math.round(cell(0, p[0])), q = cut.mask[i] ? inWall(w, ...p) : null; if (q && was && (q[1] > 0) !== (was[1] > 0)) { const t = was[1] / (was[1] - q[1]), s = was[0] + t * (q[0] - was[0]); if (s > 0 && s < w.L && Math.abs(q[1] - was[1]) > 0.6 * Math.abs(q[0] - was[0])) found.push(s); } was = q; }
      for (const s of found) { const go = seamAt(cut, w.x + (s + 4 / mm) * w.dx, w.z + (s + 4 / mm) * w.dz) < 0 ? 1 : -1, on = (go > 0 ? w.L - s : s) * mm, back = (go > 0 ? s : w.L - s) * mm; if (on > J.reach + 2 && back > 4 && !found.some(o => o !== s && Math.abs(o - s) * mm < 3 * J.reach)) cut.hooks.push({ w, s, go, x: w.x + s * w.dx, z: w.z + s * w.dz }); } }
  }
  const clear = (x, z, r) => { const X = lo[0] + x * h, Z = lo[2] + z * h; return within(ends.house.cells, X, Z) && W.every(w => { const [s, d] = inWall(w, X, Z), t = out(-s, 0, s - w.L); return Math.hypot(t, out(-d, 0, d - J.T / mm)) * mm > r; }); }; // floor all round, off every wall
  // tabs: where both sides are whole floor of one piece each, spread along the seam
  const knobs = []; for (const cut of cuts) {
    cut.tabs = []; if (cut.axis === 1) continue; const along = cut.axis === 2 ? 0 : 2, N = cut.way.length, inside = (x, z, r) => [0, 2].every((a, k) => { const v = lo[a] + [x, z][k] * h; return v - ends[a][0] > r / mm && ends[a][1] - v > r / mm; });
    const whole = (x, z, r) => { let id = -2; for (let k = 0; k <= 16; k++) { const a = k * Math.PI / 8, q = k === 16 ? 0 : r / c, i = Math.round(z + q * Math.sin(a)) * NX + Math.round(x + q * Math.cos(a)); if (!(cut.mask[i] && own[i] >= 0) || (id !== -2 && own[i] !== id)) return -1; id = own[i]; } return id; };
    const good = []; for (let u = 2; u < N - 2; u++) {
      const v = cut.way[u], s = (at(cut.way, u + 5) - at(cut.way, u - 5)) / 10, l = Math.hypot(1, s), n = along === 0 ? [-s / l, 1 / l] : [1 / l, -s / l], p = along === 0 ? [u, v] : [v, u], k = [p[0] + n[0] * J.out / c, p[1] + n[1] * J.out / c];
      const back = [p[0] - n[0] * 7 / c, p[1] - n[1] * 7 / c]; if (W ? !clear(...k, J.knob + 1.5) || !clear(...back, 2) || cut.hooks.some(o => Math.hypot(lo[0] + p[0] * h - o.x, lo[2] + p[1] * h - o.z) * mm < J.knob + J.T) : !inside(...k, J.knob + 3) || !inside(...back, 5)) continue; const b = whole(...k, Math.min(J.knob + 2.5, J.out - 1)), a = whole(...back, 5.5); if (a >= 0 && b >= 0 && a !== b) good.push({ u, p, n, k, pair: `${a},${b}` });
    }
    for (const pair of new Set(good.map(g => g.pair))) {
      const g = good.filter(q => q.pair === pair), span = (g.at(-1).u - g[0].u) * c, want = out(1, Math.round(span / 38)); // one every 4 cm or so
      for (let i = 0; i < want; i++) { const aim = g[0].u + (g.at(-1).u - g[0].u) * (want === 1 ? 0.5 : i / (want - 1)), best = g.filter(q => knobs.every(o => Math.hypot(o.k[0] - q.k[0], o.k[1] - q.k[1]) * c > 2 * J.knob + 5)).sort((p, q) => Math.abs(p.u - aim) - Math.abs(q.u - aim))[0]; if (best) { cut.tabs.push(best); knobs.push(best); } }
    }
  }
  const top = ends.top, floor = ends[1][0];
  return { cuts, side(cut, X, Y, Z) {
    const wallX = out(ends[0][0] - X, X - ends[0][1]) * mm, wallZ = out(ends[2][0] - Z, Z - ends[2][1]) * mm, fd = (floor - Y) * mm, foot = J.foot * out(0, 1 - (J.T - fd) / 0.7); // the first layers squash out: a little more room there
    if (cut.axis === 1) { let d = out(wallX, wallZ); if (W) { d = 0; for (const w of W) { const [s, q] = inWall(w, X, Z); if (s > -J.T / mm && s < w.L + J.T / mm && q * mm > 0 && q * mm < J.T) d = out(d, q * mm); } } const y = (lo[1] + (cut.way[0] + 0.5) * h - Y) * mm, core = inn(d - J.skin, J.T - J.outer - d, y + 6); return [out(y, core), d > J.skin && d < J.T - J.outer ? J.gap : J.show]; }
    let hook = null, wd = cut.axis === 2 ? wallX : wallZ; const along = cut.axis === 2 ? 0 : 2, v = cut.axis === 2 ? Z : X, U = along === 0 ? X : Z; if (W) for (const o of cut.hooks) { const [s, d] = inWall(o.w, X, Z), t = (s - o.s) * o.go * mm; if (d > 0 && d * mm < J.T + 0.6 && t > -J.T && t < J.reach + 1.5) { wd = d * mm; hook = [t]; break; } }
    if (W ? hook : wd > 0) { // a wall the cut goes through: straight across, from where it meets the wall
      const face = U < (ends[along][0] + ends[along][1]) / 2 ? ends[along][0] : ends[along][1], t = hook ? hook[0] : (v - lo[cut.axis] - (at(cut.way, cell(along, face)) + 0.5) * h) * mm, up = (Y - floor) * mm, bump = J.ridge * out(0, 1 - ((up - 10) / 2.2) ** 2);
      const grip = out(inn(J.reach - t, wd - J.skin, J.skin + J.neck - wd), inn(J.reach - t, t - (J.reach - J.head), wd - J.skin, J.T - J.outer - wd + (t > J.reach - J.head ? bump : 0))), cap = (top - Y) * mm - J.cap;
      return [out(-t, inn(grip, cap)), wd > J.skin && wd < J.T - J.outer + 0.3 ? J.gap + foot : J.show + foot];
    }
    const u = cell(along, U), w = cut.way, i = Math.floor(u), s = (at(w, u + 1.5) - at(w, u - 1.5)) / 3, seam = (lo[cut.axis] + (at(w, u) + 0.5) * h - v) * mm / Math.hypot(1, s); if (fd <= 0) return [seam, J.show];
    let tab = -1e9; const x = cell(0, X), z = cell(2, Z); for (const { p, n, k } of cut.tabs) { const dx = (x - k[0]) * c, dz = (z - k[1]) * c; if (dx * dx + dz * dz > 900) continue; const a = ((x - p[0]) * n[0] + (z - p[1]) * n[1]) * c, b = Math.abs((x - p[0]) * -n[1] + (z - p[1]) * n[0]) * c; tab = out(tab, J.knob - Math.hypot(dx, dz), inn(J.stem - b, J.out - a, a + 4)); }
    return [out(seam, inn(fd - J.skin, out(seam + J.base, tab))), fd > J.skin - 0.2 ? J.gap + foot : J.show];
  } };
}
