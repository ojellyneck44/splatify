// Joints that hold a room's pieces (js/room-pieces.js) together without glue (2026-12-12). Nothing shows but a fine line: the face
// seen from inside is cut straight along the seam, and what locks is behind it.
// - Under the floor: jigsaw tabs. The earlier piece's knobs reach under the later one's floor, into pockets in its underside.
// - In the walls: hooks. Each wall is an inner skin, a core and an outer skin; the earlier piece's core ends in a hook that runs
//   up inside the later one's wall, capped under its rim, with a small ridge near the foot that clicks past the outer skin.
// - Where a tall wall is cut across: a tongue along the core of the lower part, in a groove of the upper.
// Every one of them is the same all the way up, so a piece goes in straight down, in the order of the numbers, and prints flat on
// its own floor with no support. Two sides of a joint are one shape and what's left of it, so they always match.
// Sizes in mm. filament: a 0.4 mm nozzle; resin: finer, and brittle, so no click.
export const FITS = {
  filament: { T: 7, skin: 1.6, outer: 1.2, neck: 2, reach: 10, head: 4.5, base: 1.5, knob: 6, stem: 3.6, out: 8.5, cap: 3, ridge: 0.5, gap: 0.12, show: 0.04, foot: 0.25, cell: 0.85 },
  resin: { T: 5, skin: 1.2, outer: 0.9, neck: 1.4, reach: 7.5, head: 3.4, base: 1.1, knob: 4.4, stem: 2.6, out: 6.2, cap: 2.2, ridge: 0, gap: 0.06, show: 0.02, foot: 0, cell: 0.7 },
};
const out = (...a) => Math.max(...a), inn = (...a) => Math.min(...a);

// The joints of a tree of cuts (js/room-pieces.js planCuts; its leaves have `id`, its cuts `mask`). mm: millimetres for a grid unit.
// Returns side(cut, X, Y, Z) -> [how far on the cut's first side (mm, under 0 on the second), the clearance there].
export function makeJoints(grid, tree, ends, mm, J) {
  const { NX, NZ, lo, h } = grid, c = h * mm, own = new Int16Array(NX * NZ).fill(-1), cuts = [];
  const visit = n => { if (n.axis === 1 || !n.a) { const m = n.mask || n.a.mask, id = n.plan; for (let i = 0; i < m.length; i++) if (m[i]) own[i] = id; if (n.axis === 1) { cuts.push(n); level(n.b); } return; } cuts.push(n); visit(n.a); visit(n.b); }, level = n => { if (n.a) { cuts.push(n); level(n.b); } };
  let plans = 0; const number = n => { if (n.axis === 1 || !n.a) n.plan = plans++; else { number(n.a); number(n.b); } }; number(tree); visit(tree);
  const at = (way, u) => { const i = inn(way.length - 2, out(0, Math.floor(u))), t = inn(1, out(0, u - i)); return way[i] * (1 - t) + way[i + 1] * t; }, cell = (a, v) => (v - lo[a]) / h;
  // tabs: where both sides are whole floor of one piece each, spread along the seam
  const knobs = []; for (const cut of cuts) {
    cut.tabs = []; if (cut.axis === 1) continue; const along = cut.axis === 2 ? 0 : 2, N = cut.way.length, inside = (x, z, r) => [0, 2].every((a, k) => { const v = lo[a] + [x, z][k] * h; return v - ends[a][0] > r / mm && ends[a][1] - v > r / mm; });
    const whole = (x, z, r) => { let id = -2; for (let k = 0; k <= 16; k++) { const a = k * Math.PI / 8, q = k === 16 ? 0 : r / c, i = Math.round(z + q * Math.sin(a)) * NX + Math.round(x + q * Math.cos(a)); if (!(cut.mask[i] && own[i] >= 0) || (id !== -2 && own[i] !== id)) return -1; id = own[i]; } return id; };
    const good = []; for (let u = 2; u < N - 2; u++) {
      const v = cut.way[u], s = (at(cut.way, u + 5) - at(cut.way, u - 5)) / 10, l = Math.hypot(1, s), n = along === 0 ? [-s / l, 1 / l] : [1 / l, -s / l], p = along === 0 ? [u, v] : [v, u], k = [p[0] + n[0] * J.out / c, p[1] + n[1] * J.out / c];
      const back = [p[0] - n[0] * 7 / c, p[1] - n[1] * 7 / c]; if (!inside(...k, J.knob + 3) || !inside(...back, 5)) continue; const b = whole(...k, Math.min(J.knob + 2.5, J.out - 1)), a = whole(...back, 5.5); if (a >= 0 && b >= 0 && a !== b) good.push({ u, p, n, k, pair: `${a},${b}` });
    }
    for (const pair of new Set(good.map(g => g.pair))) {
      const g = good.filter(q => q.pair === pair), span = (g.at(-1).u - g[0].u) * c, want = out(1, Math.round(span / 38)); // one every 4 cm or so
      for (let i = 0; i < want; i++) { const aim = g[0].u + (g.at(-1).u - g[0].u) * (want === 1 ? 0.5 : i / (want - 1)), best = g.filter(q => knobs.every(o => Math.hypot(o.k[0] - q.k[0], o.k[1] - q.k[1]) * c > 2 * J.knob + 5)).sort((p, q) => Math.abs(p.u - aim) - Math.abs(q.u - aim))[0]; if (best) { cut.tabs.push(best); knobs.push(best); } }
    }
  }
  const top = ends.top, floor = ends[1][0];
  return { cuts, side(cut, X, Y, Z) {
    const wallX = out(ends[0][0] - X, X - ends[0][1]) * mm, wallZ = out(ends[2][0] - Z, Z - ends[2][1]) * mm, fd = (floor - Y) * mm, foot = J.foot * out(0, 1 - (J.T - fd) / 0.7); // the first layers squash out: a little more room there
    if (cut.axis === 1) { const d = out(wallX, wallZ), y = (lo[1] + (cut.way[0] + 0.5) * h - Y) * mm, core = inn(d - J.skin, J.T - J.outer - d, y + 6); return [out(y, core), d > J.skin && d < J.T - J.outer ? J.gap : J.show]; }
    const along = cut.axis === 2 ? 0 : 2, wd = along === 0 ? wallX : wallZ, v = cut.axis === 2 ? Z : X, U = along === 0 ? X : Z;
    if (wd > 0) { // a wall the cut goes through: straight across, from where it meets the wall
      const face = U < (ends[along][0] + ends[along][1]) / 2 ? ends[along][0] : ends[along][1], t = (v - lo[cut.axis] - (at(cut.way, cell(along, face)) + 0.5) * h) * mm, up = (Y - floor) * mm, bump = J.ridge * out(0, 1 - ((up - 10) / 2.2) ** 2);
      const hook = out(inn(J.reach - t, wd - J.skin, J.skin + J.neck - wd), inn(J.reach - t, t - (J.reach - J.head), wd - J.skin, J.T - J.outer - wd + (t > J.reach - J.head ? bump : 0))), cap = (top - Y) * mm - J.cap;
      return [out(-t, inn(hook, cap)), wd > J.skin && wd < J.T - J.outer + 0.3 ? J.gap + foot : J.show + foot];
    }
    const u = cell(along, U), w = cut.way, i = Math.floor(u), s = (at(w, u + 1.5) - at(w, u - 1.5)) / 3, seam = (lo[cut.axis] + (at(w, u) + 0.5) * h - v) * mm / Math.hypot(1, s); if (fd <= 0) return [seam, J.show];
    let tab = -1e9; const x = cell(0, X), z = cell(2, Z); for (const { p, n, k } of cut.tabs) { const dx = (x - k[0]) * c, dz = (z - k[1]) * c; if (dx * dx + dz * dz > 900) continue; const a = ((x - p[0]) * n[0] + (z - p[1]) * n[1]) * c, b = Math.abs((x - p[0]) * -n[1] + (z - p[1]) * n[0]) * c; tab = out(tab, J.knob - Math.hypot(dx, dz), inn(J.stem - b, J.out - a, a + 4)); }
    return [out(seam, inn(fd - J.skin, out(seam + J.base, tab))), fd > J.skin - 0.2 ? J.gap + foot : J.show];
  } };
}
