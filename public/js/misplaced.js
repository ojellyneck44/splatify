// Frames a long walk's solve put in the wrong place (2026-12-25). Filmed close to a blank wall a frame has next to nothing to hold on to, and what it shows is then trained in mid-air: chairs and tables
// seemed to move with the eye in houses 1 and 2, as each filming place had a copy of its own. Such a frame is told by the others: they look straight through what it shows.
// On the first floor, which lines up, 8 of 327 frames are told so; in house 1 62, in house 2 58.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mid = a => a.sort((x, y) => x - y)[a.length >> 1];

// The share of what a shows that b looks through: over 14% nearer to b than what b sees there. null when b sees too little of it.
function through(a, b, step) {
  let all = 0, n = 0, k = 0; const { R, t } = a, Q = b.R, T = b.t;
  for (let y = step >> 1; y < a.h; y += step) for (let x = step >> 1; x < a.w; x += step) {
    const d = a.depth[y * a.w + x]; if (!(d > 0)) continue; all++;
    const p = (x + 0.5 - a.cx) / a.fx * d - t[0], q = (y + 0.5 - a.cy) / a.fy * d - t[1], r = d - t[2], X = R[0] * p + R[3] * q + R[6] * r, Y = R[1] * p + R[4] * q + R[7] * r, Z = R[2] * p + R[5] * q + R[8] * r;
    const z = Q[6] * X + Q[7] * Y + Q[8] * Z + T[2]; if (!(z > 0.05 * d)) continue; const u = Math.floor(b.fx * (Q[0] * X + Q[1] * Y + Q[2] * Z + T[0]) / z + b.cx), v = Math.floor(b.fy * (Q[3] * X + Q[4] * Y + Q[5] * Z + T[1]) / z + b.cy);
    if (u < 0 || v < 0 || u >= b.w || v >= b.h) continue; const D = b.depth[v * b.w + u]; if (!(D > 0)) continue; n++; if (z < 0.86 * D) k++;
  }
  return n < 0.35 * all || n < 20 ? null : k / n;
}
// maps: [{ R, t, fx, fy, cx, cy, w, h, depth }] in filming order, metre: one in the scene's own units. Returns the places in maps of the misplaced ones.
export function misplaced(maps, metre, { most = 0.35, reach = 3 } = {}) { return clash(maps, metre, { reach }).flatMap((c, i) => (c > most ? [i] : [])); } // one round only: judged again without the ones left out, whole stretches of the walk went too
// How much of what each frame shows the others look straight through, 0 to 1 (null: too few see it). only: just these frames
export function clash(maps, metre, { reach = 3, only = null } = {}) {
  const C = maps.map(({ R, t }) => [0, 1, 2].map(k => -(R[k] * t[0] + R[3 + k] * t[1] + R[6 + k] * t[2]))), F = maps.map(m => m.R.slice(6, 9));
  return maps.map((a, i) => { if (only && !only.has(i)) return null; const by = []; maps.forEach((b, j) => { if (Math.abs(i - j) < 3 /* placed from each other */ || dot(F[i], F[j]) < 0.3 || Math.hypot(...C[i].map((v, k) => v - C[j][k])) > reach * metre) return; const s = through(a, b, Math.max(4, Math.round(a.w / 21))); if (s != null) by.push(s); }); return by.length > 3 ? mid(by) : null; });
}

const outline = H => ({
  within: ([x, z]) => H.cells.some(c => { let q = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) if ((c[i][1] > z) !== (c[j][1] > z) && x < (c[j][0] - c[i][0]) * (z - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) q = !q; return q; }),
  wall: ([x, z]) => Math.min(...H.edges.map(([a, b, c, d]) => { const X = c - a, Z = d - b, k = Math.max(0, Math.min(1, ((x - a) * X + (z - b) * Z) / (X * X + Z * Z || 1))); return Math.hypot(x - a - k * X, z - b - k * Z); })),
});

// A stretch of the walk that stands outside the house its own frames helped to draw, over 30 cm through an outer wall, where no other pass ever stood: house 2's three hallway doors were filmed
// a second time and put a metre to the side, a ghost of the hallway behind its wall (2026-12-26). A nook the plan misses is kept, as people pass it more than once. maps as above, house: shape.house.
export function outside(maps, { ax, house: H }) {
  const u = H.u, P = maps.map(({ R, t }) => { const C = [0, 1, 2].map(k => -(R[k] * t[0] + R[3 + k] * t[1] + R[6 + k] * t[2])); return [dot(ax[0], C), dot(ax[2], C)]; });
  const { within, wall } = outline(H);
  const off = P.map(p => !within(p) && wall(p) > 0.15 * u), far = P.map((p, i) => off[i] && wall(p) > 0.3 * u && !P.some((q, j) => Math.abs(i - j) > 15 && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5 * u)), out = [];
  for (let i = 0; i < off.length; i++) { if (!off[i]) continue; let j = i; while (off[j + 1]) j++; let n = 0; for (let k = i; k <= j; k++) if (far[k]) n++; if (n >= 4 && n > 0.3 * (j - i + 1)) for (let k = i; k <= j; k++) out.push(k); i = j; }
  return out;
}

// What such frames leave behind: a place over 30 cm outside the outer walls that they show a surface at and none of the good frames does (the view out of a window stays). X => true where it's a leftover.
export function leftover(good, bad, { ax, house: H }) {
  const { within, wall } = outline(H), shows = (maps, X) => maps.some(m => { const z = m.R[6] * X[0] + m.R[7] * X[1] + m.R[8] * X[2] + m.t[2]; if (!(z > 0)) return false; const u = Math.floor(m.fx * (m.R[0] * X[0] + m.R[1] * X[1] + m.R[2] * X[2] + m.t[0]) / z + m.cx), v = Math.floor(m.fy * (m.R[3] * X[0] + m.R[4] * X[1] + m.R[5] * X[2] + m.t[1]) / z + m.cy); if (u < 0 || v < 0 || u >= m.w || v >= m.h) return false; const D = m.depth[v * m.w + u]; return D > 0 && Math.abs(z / D - 1) < 0.12; });
  return X => { const p = [dot(ax[0], X), dot(ax[2], X)]; return !within(p) && wall(p) >= 0.3 * H.u && shows(bad, X) && !shows(good, X); };
}

// Frames placed on next to nothing (2026-12-27): under 40 of the solve's points, mostly close to a blank wall. Their place is a guess, and what they show was smeared over things others saw well.
// counts: each frame's points. Over a quarter of them so and the whole solve is thin: then none is left out.
export function adrift(counts, least = 40) { const L = counts.flatMap((n, i) => n < least ? [i] : []); return L.length > counts.length / 4 ? [] : L; }
