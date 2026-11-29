// Works out a good starting view for the viewer from COLMAP's images.txt:
// the point every camera was aimed at (orbit target), the first camera's position (start eye), and which way is up.

function rot([w, x, y, z]) { // world→camera rotation matrix from a unit quaternion
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}
const add = (a, b) => a.map((v, i) => v + b[i]), scale = (a, s) => a.map(v => v * s);
const len = a => Math.hypot(...a), norm = a => scale(a, 1 / len(a));

function solve3(A, b) { // Cramer's rule; fine for one well-conditioned 3×3
  const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(A);
  if (Math.abs(d) < 1e-9) return null;
  return [0, 1, 2].map(c => det(A.map((row, r) => row.map((v, k) => (k === c ? b[r] : v)))) / d);
}

export function cameraView(imagesTxt) {
  const cams = [];
  // Two lines per image; the second (its 2D points) is blank when nothing matched, so only comments are dropped.
  const lines = imagesTxt.split('\n').filter(l => !l.startsWith('#'));
  for (let i = 0; i < lines.length; i += 2) {
    const f = lines[i].trim().split(/\s+/);
    if (f.length < 10) continue;
    const q = f.slice(1, 5).map(Number), t = f.slice(5, 8).map(Number), R = rot(q);
    const Rt = [0, 1, 2].map(c => R.map(row => row[c])); // camera→world
    const C = scale(Rt.map(row => row[0] * t[0] + row[1] * t[1] + row[2] * t[2]), -1);
    cams.push({ name: f[9], C, fwd: R[2], up: scale(R[1], -1) });
  }
  if (!cams.length) return { registered: 0 };
  cams.sort((a, b) => a.name.localeCompare(b.name));

  // Least-squares point nearest every camera's line of sight.
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
  for (const { C, fwd: d } of cams) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const m = (r === c ? 1 : 0) - d[r] * d[c];
    A[r][c] += m; b[r] += m * C[c];
  }
  const mean = scale(cams.reduce((s, c) => add(s, c.C), [0, 0, 0]), 1 / cams.length);
  const spread = Math.max(1e-3, ...cams.map(c => len(add(c.C, scale(mean, -1)))));
  let target = solve3(A, b);
  const fwd = norm(cams.reduce((s, c) => add(s, c.fwd), [0, 0, 0]));
  // Cameras that walked forward instead of circling don't converge: look ahead of them instead.
  if (!target || len(add(target, scale(mean, -1))) > spread * 6) target = add(mean, scale(fwd, spread * 1.5));
  const up = norm(cams.reduce((s, c) => add(s, c.up), [0, 0, 0]));
  // Start where the first frame was taken, at the typical camera distance (one odd camera shouldn't put you inside the scene).
  const dists = cams.map(c => len(add(c.C, scale(target, -1)))).sort((x, y) => x - y);
  const dir = add(cams[0].C, scale(target, -1)), eye = add(target, scale(norm(len(dir) > 1e-6 ? dir : scale(fwd, -1)), dists[dists.length >> 1]));
  const r6 = v => v.map(x => +x.toFixed(5));
  return { registered: cams.length, target: r6(target), eye: r6(eye), up: r6(up) };
}

