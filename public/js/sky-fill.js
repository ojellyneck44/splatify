// The sky nobody filmed (2026-12-26). The backdrop far behind a person or thing (js/backdrop.js) ends where the frames did, and looking up from low
// down showed plain black over a torn edge. Its own colours are carried on over the top, blurred, a little further out than the real ones: haze, no
// made-up detail. For the viewer only (js/viewer.js); the splat's own file is unchanged.
const STEP = 4 * Math.PI / 180, LOW = -8 * Math.PI / 180;

// s: as readSplats gives it. c: the walk's middle, from: how far off the backdrop starts (viewer-controls.js farBehind), up.
// Returns { at, rgb, wide } or null when there's no backdrop to go by.
export function skyFill(s, { c, from, up }) {
  const l = Math.hypot(...up), u = up.map(v => v / l), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const q = cross(u, Math.abs(u[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0]), ql = Math.hypot(...q), e1 = q.map(v => v / ql), e2 = cross(u, e1), nz = Math.round(2 * Math.PI / STEP), nh = Math.ceil((Math.PI / 2 - LOW) / STEP), N = nz * nh, sum = new Float64Array(4 * N), D = [];
  for (let i = 0; i < s.n; i++) {
    const d = [s.pos[3 * i] - c[0], s.pos[3 * i + 1] - c[1], s.pos[3 * i + 2] - c[2]], r = Math.hypot(...d); if (!(r > from)) continue;
    const j = Math.floor((Math.asin(Math.max(-1, Math.min(1, dot(d, u) / r))) - LOW) / STEP), k = Math.floor((Math.atan2(dot(d, e2), dot(d, e1)) / (2 * Math.PI) + 1) * nz) % nz; if (j < 0 || j >= nh) continue;
    const w = s.alpha[i], o = 4 * (j * nz + k); for (let a = 0; a < 3; a++) sum[o + a] += w * Math.max(0, Math.min(1, s.rgb[3 * i + a])); sum[o + 3] += w; D.push(r);
  }
  const known = Uint8Array.from({ length: N }, (_, i) => sum[4 * i + 3] > 0.5 ? 1 : 0), n = known.reduce((a, b) => a + b, 0); if (n < 60) return null;
  // unknown places take the average of what's round them until it settles; the top row meets itself across the pole
  const col = new Float64Array(3 * N), mean = [0, 0, 0]; for (let i = 0; i < N; i++) if (known[i]) for (let a = 0; a < 3; a++) mean[a] += (col[3 * i + a] = sum[4 * i + a] / sum[4 * i + 3]) / n; for (let i = 0; i < N; i++) if (!known[i]) col.set(mean, 3 * i);
  for (let pass = 0; pass < 400; pass++) for (let j = 0; j < nh; j++) { const side = 1 / Math.max(0.05, Math.cos(LOW + (j + 0.5) * STEP)) ** 2; for (let k = 0; k < nz; k++) {
    const i = j * nz + k; if (known[i]) continue; const L = j * nz + (k + nz - 1) % nz, R = j * nz + (k + 1) % nz, up1 = j + 1 < nh ? i + nz : j * nz + (k + (nz >> 1)) % nz, dn = j ? i - nz : i, W = 2 * side + 2;
    for (let a = 0; a < 3; a++) col[3 * i + a] = (side * (col[3 * L + a] + col[3 * R + a]) + col[3 * up1 + a] + col[3 * dn + a]) / W;
  } }
  const far = 1.15 * D.sort((a, b) => a - b)[Math.floor(0.9 * D.length)], at = [], rgb = [];
  for (let j = 0; j < nh; j++) { const h = LOW + (j + 0.5) * STEP, m = Math.max(3, Math.round(nz * Math.cos(h))); for (let k = 0; k < m; k++) { const t = 2 * Math.PI * (k + 0.5) / m, i = j * nz + Math.floor((k + 0.5) / m * nz); at.push([0, 1, 2].map(a => c[a] + far * (Math.cos(h) * (Math.cos(t) * e1[a] + Math.sin(t) * e2[a]) + Math.sin(h) * u[a]))); rgb.push([0, 1, 2].map(a => col[3 * i + a])); } }
  return { at, rgb, rot: [1, 0, 0, 0], wide: 0.75 * STEP * far, thin: 0.75 * STEP * far };
}
