// How well a subject was filmed, from the cameras kept with its splat (view.json): { top: the highest view of the head, in degrees
// over it, sides: how many of the twelve 30° slices round it were filmed }, or null when it can't be told.
export function coverage(v) {
  if (!v?.box || !(v.cams?.length >= 8)) return null;
  const b = v.box, u = b.up, fl = b.plane ?? b.floor; if (fl == null) return null;
  const H = b.top - fl, hd = [0, 1, 2].map(i => b.c[i] + u[i] * (b.top - 0.08 * H)), a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], x = cr(a, u), y = cr(x, u);
  let top = -90; const sides = new Set();
  for (const k of v.cams) { const C = [0, 1, 2].map(a => -(k.R[a] * k.t[0] + k.R[3 + a] * k.t[1] + k.R[6 + a] * k.t[2])), d = C.map((x, i) => x - hd[i]), h = dot(d, u), r = Math.sqrt(Math.max(1e-9, dot(d, d) - h * h)); top = Math.max(top, Math.atan2(h, r) * 180 / Math.PI); sides.add(Math.floor((Math.atan2(dot(d, y), dot(d, x)) / Math.PI + 1) * 6) % 12); }
  return { top, sides: sides.size };
}
