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
export function misplaced(maps, metre, { most = 0.35, reach = 3 } = {}) {
  const C = maps.map(({ R, t }) => [0, 1, 2].map(k => -(R[k] * t[0] + R[3 + k] * t[1] + R[6 + k] * t[2]))), F = maps.map(m => m.R.slice(6, 9)), out = [];
  // one round only: judged again without the ones left out, whole stretches of the walk went too
  maps.forEach((a, i) => { const by = []; maps.forEach((b, j) => { if (Math.abs(i - j) < 3 /* placed from each other */ || dot(F[i], F[j]) < 0.3 || Math.hypot(...C[i].map((v, k) => v - C[j][k])) > reach * metre) return; const s = through(a, b, Math.max(4, Math.round(a.w / 21))); if (s != null) by.push(s); }); if (by.length > 3 && mid(by) > most) out.push(i); });
  return out;
}
