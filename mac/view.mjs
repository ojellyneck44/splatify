// Works out a good starting view for the viewer from COLMAP's text model: the point the video was about
// (orbit target), where the first frame was taken (start eye), and which way is up.
// Target: each frame looks at whatever sits at its typical depth (median depth of the points it saw); the target is
// the median of those. (Lines of sight don't meet neatly when the camera moves in and out, which put the target of a
// shoe on the floor 30 units away.) Without points, the least-squares meeting point of the lines of sight is used.
// Up: phones are held without much roll, so each frame's sideways axis is level even when it tilts down at the
// floor; up is the direction perpendicular to all of them. (Averaging the frames' own up is wrong for top-down shots.)

function rot([w, x, y, z]) { // world→camera rotation matrix from a unit quaternion
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}
const add = (a, b) => a.map((v, i) => v + b[i]), scale = (a, s) => a.map(v => v * s);
const len = a => Math.hypot(...a), norm = a => scale(a, 1 / len(a));

// Eigenvector of a symmetric 3x3 with the smallest eigenvalue (Jacobi rotations).
function smallestEigenvector(M) {
  const a = M.map(r => r.slice()), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
    }
  }
  const i = [0, 1, 2].reduce((m, k) => (a[k][k] < a[m][m] ? k : m), 0);
  return [v[0][i], v[1][i], v[2][i]];
}
const median = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };

function solve3(A, b) { // Cramer's rule; fine for one well-conditioned 3×3
  const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(A);
  if (Math.abs(d) < 1e-9) return null;
  return [0, 1, 2].map(c => det(A.map((row, r) => row.map((v, k) => (k === c ? b[r] : v)))) / d);
}

export function cameraView(imagesTxt, pointsTxt = '') {
  const cams = [];
  // Two lines per image; the second (its 2D points) is blank when nothing matched, so only comments are dropped.
  const lines = imagesTxt.split('\n').filter(l => !l.startsWith('#'));
  for (let i = 0; i < lines.length; i += 2) {
    const f = lines[i].trim().split(/\s+/);
    if (f.length < 10) continue;
    const q = f.slice(1, 5).map(Number), t = f.slice(5, 8).map(Number), R = rot(q);
    const Rt = [0, 1, 2].map(c => R.map(row => row[c])); // camera→world
    const C = scale(Rt.map(row => row[0] * t[0] + row[1] * t[1] + row[2] * t[2]), -1);
    const seen = (lines[i + 1] || '').trim().split(/\s+/).filter((_, k) => k % 3 === 2).filter(id => id !== '-1');
    cams.push({ name: f[9], C, fwd: R[2], up: scale(R[1], -1), right: R[0], seen });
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
  const fwd = norm(cams.reduce((s, c) => add(s, c.fwd), [0, 0, 0]));
  const pts = new Map();
  for (const l of pointsTxt.split('\n')) { if (!l || l[0] === '#') continue; const f = l.split(' '); pts.set(f[0], [+f[1], +f[2], +f[3]]); }
  const focus = cams.map(c => {
    const depths = c.seen.map(id => pts.get(id)).filter(Boolean).map(P => add(P, scale(c.C, -1)).reduce((s, v, k) => s + v * c.fwd[k], 0)).filter(d => d > 0);
    return depths.length >= 5 ? add(c.C, scale(c.fwd, median(depths))) : null;
  }).filter(Boolean);
  let target = focus.length >= 3 ? [0, 1, 2].map(k => median(focus.map(p => p[k]))) : solve3(A, b);
  // Cameras that walked forward instead of circling don't converge: look ahead of them instead.
  if (!target || len(add(target, scale(mean, -1))) > spread * 6) target = add(mean, scale(fwd, spread * 1.5));
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const { right: r } of cams) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] += r[i] * r[j];
  const avgUp = norm(cams.reduce((s, c) => add(s, c.up), [0, 0, 0]));
  let up = norm(smallestEigenvector(M));
  if (up.reduce((s, v, k) => s + v * avgUp[k], 0) < 0) up = scale(up, -1); // the side the frames' tops point to
  // Start exactly where a real frame was taken (the middle of the video): splats look their best on the filmed path,
  // and anywhere off it (even the same direction at a different distance) shows floaters first.
  const eye = cams[cams.length >> 1].C;
  const r6 = v => v.map(x => +x.toFixed(5));
  const sky = Math.max(...cams.map(c => c.C.reduce((s, v, k) => s + v * up[k], 0))); // highest camera: the viewer's sky cut (viewer-controls.js)
  return { registered: cams.length, target: r6(target), eye: r6(eye), up: r6(up), sky: +sky.toFixed(5) };
}

