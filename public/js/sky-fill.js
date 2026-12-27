// What's all round a person or thing, past what was filmed (2026-12-26). The backdrop far behind a scan (js/backdrop.js) is only right as seen from the
// filming walk: over the top it ends in a torn edge, and what a fence or a house hid of it was never seen at all, so from outside the walk it came apart in
// streaks (the owner). So the colours that were really seen are carried on all the way round, blurred: sky above, the ground's own colour below. Haze, no
// made-up detail. The viewer melts the backdrop into this as you leave the walk. For the viewer only (js/viewer.js); the splat's own file is unchanged.
const STEP = 5 * Math.PI / 180, LOW = -8 * Math.PI / 180, SHUT = 0.7; // SHUT: how much stands in front (as optical depth) before a direction counts as hidden
export const OUT = 7; // how far out it hangs, in `from`s: well past any backdrop (30 walks at most, 3.5 froms), so the viewer can tell the two apart

// s: as readSplats gives it. c: the walk's middle, from: how far off the backdrop starts, walk: the walk's reach (viewer-controls.js farBehind), up.
// Returns { at, rgb, wide } or null when there's no backdrop to go by.
export function skyFill(s, { c, from, walk, up }) {
  const l = Math.hypot(...up), u = up.map(v => v / l), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const q = cross(u, Math.abs(u[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0]), ql = Math.hypot(...q), e1 = q.map(v => v / ql), e2 = cross(u, e1), nz = Math.round(2 * Math.PI / STEP), nh = Math.round(Math.PI / STEP), N = nz * nh;
  const el = j => (j + 0.5) * STEP - Math.PI / 2, back = new Float64Array(4 * N), near = new Float64Array(4 * N), shut = new Float64Array(N), low = [];
  for (let i = 0; i < s.n; i++) {
    const d = [s.pos[3 * i] - c[0], s.pos[3 * i + 1] - c[1], s.pos[3 * i + 2] - c[2]], r = Math.hypot(...d); const e = Math.asin(Math.max(-1, Math.min(1, dot(d, u) / r)));
    if (e < LOW && r > 0.5 * walk && r < from) low.push(i);
    if (!(r > walk)) continue; // nearer is the subject, and the ground it stands on
    const j = Math.min(nh - 1, Math.floor((e + Math.PI / 2) / STEP)), k = Math.floor((Math.atan2(dot(d, e2), dot(d, e1)) / (2 * Math.PI) + 1) * nz) % nz, o = j * nz + k, far = r > from;
    const z = [s.scale[3 * i], s.scale[3 * i + 1], s.scale[3 * i + 2]].sort((a, b) => b - a), w = far ? s.alpha[i] : s.alpha[i] * Math.min(1, 2 * Math.PI * z[0] * z[1] / (r * r * STEP * STEP * Math.max(0.05, Math.cos(el(j)))));
    const S = far ? back : near; for (let a = 0; a < 3; a++) S[4 * o + a] += w * Math.max(0, Math.min(1, s.rgb[3 * i + a])); S[4 * o + 3] += w; if (!far) shut[o] += w;
  }
  // the ground is mostly its usual colour, by area: a few spots of glare on a floor lit everything under the sneaker white
  const area = i => { const z = [s.scale[3 * i], s.scale[3 * i + 1], s.scale[3 * i + 2]].sort((a, b) => b - a); return s.alpha[i] * z[0] * z[1]; }, all = low.reduce((a, i) => a + area(i), 0);
  const usual = [0, 1, 2].map(a => { let t = 0; for (const i of low.sort((p, q) => s.rgb[3 * p + a] - s.rgb[3 * q + a])) if ((t += area(i)) >= all / 2) return Math.max(0, Math.min(1, s.rgb[3 * i + a])); return 0; });
  const known = new Uint8Array(N), col = new Float64Array(3 * N), mean = [[0, 0, 0, 0], [0, 0, 0, 0]]; let sky = 0; // of the ground, of the sky: each unknown place starts from its own side's
  for (let j = 0; j < nh; j++) for (let k = 0; k < nz; k++) {
    const i = j * nz + k, seen = back[4 * i + 3] > 0.5; if (seen) sky++; const S = el(j) < LOW ? (shut[i] > SHUT ? near : null) : seen && shut[i] < SHUT ? back : null; if (!S) continue;
    const M = mean[el(j) < LOW ? 0 : 1]; known[i] = 1; M[3]++; for (let a = 0; a < 3; a++) M[a] += col[3 * i + a] = S === near ? 0.2 * S[4 * i + a] / S[4 * i + 3] + 0.8 * usual[a] : S[4 * i + a] / S[4 * i + 3];
  }
  if (sky < 60 || mean[0][3] + mean[1][3] < 20) return null;
  for (let i = 0; i < N; i++) if (!known[i]) { const own = mean[el(Math.floor(i / nz)) < LOW ? 0 : 1], M = own[3] ? own : mean[own === mean[0] ? 1 : 0]; for (let a = 0; a < 3; a++) col[3 * i + a] = M[a] / M[3]; }
  // unknown places take the average of what's round them until it settles, then everything is softened a little; the end rows meet themselves across the poles
  for (let pass = 0; pass < 406; pass++) for (let j = 0; j < nh; j++) { const side = 1 / Math.max(0.05, Math.cos(el(j))) ** 2, W = 2 * side + 2; for (let k = 0; k < nz; k++) {
    const i = j * nz + k; if (known[i] && pass < 400) continue; const L = j * nz + (k + nz - 1) % nz, R = j * nz + (k + 1) % nz, over = j * nz + (k + (nz >> 1)) % nz, hi = j + 1 < nh ? i + nz : over, lo = j ? i - nz : over;
    for (let a = 0; a < 3; a++) col[3 * i + a] = (side * (col[3 * L + a] + col[3 * R + a]) + col[3 * hi + a] + col[3 * lo + a]) / W;
  } }
  const far = OUT * from, at = [], rgb = [];
  for (let j = 0; j < nh; j++) { const h = el(j), m = Math.max(3, Math.round(nz * Math.cos(h))); for (let k = 0; k < m; k++) { const t = 2 * Math.PI * (k + 0.5) / m, i = j * nz + Math.floor((k + 0.5) / m * nz); at.push([0, 1, 2].map(a => c[a] + far * (Math.cos(h) * (Math.cos(t) * e1[a] + Math.sin(t) * e2[a]) + Math.sin(h) * u[a]))); rgb.push([0, 1, 2].map(a => col[3 * i + a])); } }
  return { at, rgb, rot: [1, 0, 0, 0], wide: 0.85 * STEP * far, thin: 0.85 * STEP * far };
}
