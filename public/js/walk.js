// The walk around the subject. A video often mixes one steady circle with close-ups (going in on a face, hair from
// above): those frames don't fit the circle's scene and smear the splat. A person video's full 59 s scored 14.5 dB on
// frames it never trained on, 20.4 dB once trimmed this way (2026-11-30, phone settings). After a first camera solve,
// each camera's distance to the subject tells the two apart: the circle's cameras sit near the median distance,
// close-ups well inside it. Used by the phone (js/phone.js) and the Mac (mac/pipeline.mjs solveWalk).
// Poses are OpenCV world-to-camera (x_cam = R·X + t, R row-major), as Splat.js and COLMAP both give them.
export const center = ({ R, t }) => [0, 1, 2].map(j => -(R[j] * t[0] + R[3 + j] * t[1] + R[6 + j] * t[2]));

const row = (R, i) => [R[3 * i], R[3 * i + 1], R[3 * i + 2]];
const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

// Smallest eigenvector + sorted eigenvalues of a 3x3 symmetric matrix via Jacobi rotations.
function smallestEigen(mat) {
  const a = mat.map(r => [...r]), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0; for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]), m = order[0];
  return { vec: unit([v[0][m], v[1][m], v[2][m]]), vals: order.map(i => a[i][i]) };
}

// Up, as the Mac's mac/view.mjs works it out: phones are held without much roll, so each frame's sideways axis is level
// even when it tilts down at the subject; up is the direction perpendicular to all of them (the eigenvector of the
// sideways axes' scatter with the smallest eigenvalue), on the side the frames' tops point to. Averaging the frames' own
// up tipped every scan by the phone's downward tilt (16-24 degrees on the person walk, 2026-12-02).
export function sceneUp(cams) {
  const a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const c of cams) { const r = row(c.R, 0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i][j] += r[i] * r[j]; }
  const { vec: up } = smallestEigen(a);
  const avgUp = cams.reduce((s, c) => [s[0] - c.R[3], s[1] - c.R[4], s[2] - c.R[5]], [0, 0, 0]); // camera "down" is +y
  return dotv(up, avgUp) < 0 ? up.map(x => -x) : up;
}

// Refine `baseUp` (sceneUp) using the 3D vertical vanishing direction of near-vertical edges in the filmed frames.
// When filming on a sloping yard or with a rolled camcorder, sceneUp tilts with the ground/roll; vertical edges
// (walls, windows, doors, fence posts, standing people) still point along gravity. Falls back to `baseUp` when a scene
// lacks crisp vertical lines (e.g. a close-up of an object on a flat floor).
export function verticalUp(samples, baseUp) {
  if (!samples || samples.length < 6) return baseUp;
  const normals = [];
  let activeCams = 0;
  for (const { cam, gray, gw, gh } of samples) {
    const R = cam.R, sc = gw / cam.w;
    const fx = cam.f * sc, fy = (cam.fy ?? cam.f) * sc, cx = (cam.cx ?? cam.w / 2) * sc, cy = (cam.cy ?? cam.h / 2) * sc;
    // Separable [1,2,1]/4 blur avoids staircase bias on sharp 1-px edges so Sobel gradient angles stay unbiased.
    const tmp = new Float32Array(gw * gh), sm = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 1; x < gw - 1; x++) { const i = y * gw + x; tmp[i] = 0.25 * gray[i - 1] + 0.5 * gray[i] + 0.25 * gray[i + 1]; }
    for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const i = y * gw + x; sm[i] = 0.25 * tmp[i - gw] + 0.5 * tmp[i] + 0.25 * tmp[i + gw]; }
    let camHits = 0;
    for (let y = 4; y < gh - 4; y++) for (let x = 4; x < gw - 4; x++) {
      const i = y * gw + x;
      const gx = (sm[i - gw + 1] + 2 * sm[i + 1] + sm[i + gw + 1] - sm[i - gw - 1] - 2 * sm[i - 1] - sm[i + gw - 1]) * 0.125;
      const gy = (sm[i + gw - 1] + 2 * sm[i + gw] + sm[i + gw + 1] - sm[i - gw - 1] - 2 * sm[i - gw] - sm[i - gw + 1]) * 0.125;
      const mag = Math.hypot(gx, gy);
      if (mag < 10 || Math.abs(gx) < 2.2 * Math.abs(gy)) continue;
      const u = (x - cx) / fx, v = (y - cy) / fy;
      const nc = [gx, gy, -(gx * u + gy * v)];
      const nw = unit([
        R[0] * nc[0] + R[3] * nc[1] + R[6] * nc[2],
        R[1] * nc[0] + R[4] * nc[1] + R[7] * nc[2],
        R[2] * nc[0] + R[5] * nc[1] + R[8] * nc[2],
      ]);
      if (Math.abs(dotv(nw, baseUp)) > 0.34) continue; // within ~20° of baseUp
      normals.push({ nw, w: mag });
      camHits++;
    }
    if (camHits > 0) activeCams++;
  }
  if (normals.length < 300 || activeCams < 5) return baseUp;
  let U = unit(baseUp);
  const cosMax = Math.cos(22 * Math.PI / 180);
  for (let it = 0; it < 4; it++) {
    const a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    let inliers = 0;
    for (const { nw, w } of normals) {
      const d = Math.abs(dotv(nw, U));
      if (d >= 0.22) continue; // reject >12.7° outliers (roofs, hills, branches)
      const wt = w / (1 + (d / 0.035) ** 2);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i][j] += wt * nw[i] * nw[j];
      inliers++;
    }
    if (inliers < 200) return baseUp;
    const { vec, vals } = smallestEigen(a);
    if (vals[0] / Math.max(1e-12, vals[1]) >= 0.20) return baseUp;
    const cand = dotv(vec, baseUp) < 0 ? vec.map(x => -x) : vec;
    if (dotv(cand, baseUp) < cosMax) return baseUp;
    U = cand;
  }
  return U.map(x => +x.toFixed(5));
}

const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// What was filmed. With sparse points (the usual case): each camera looks at the typical depth of the points straight
// ahead of it (within about 25°), and the subject is the middle of those spots, as mac/view.mjs does for the start view.
// Lines of sight alone can meet far away when the camera moves in and out (on a Mac solve of a person video every
// camera came out the same distance from such a point), so they're only the fallback.
export function lookTarget(cams, points = []) {
  if (points.length >= 20) {
    const cos = Math.cos(25 * Math.PI / 180), spots = [];
    for (const c of cams) {
      const C = center(c), f = [c.R[6], c.R[7], c.R[8]], depths = [];
      for (const P of points) {
        const v = [P[0] - C[0], P[1] - C[1], P[2] - C[2]], d = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
        if (d > 0 && d >= cos * Math.hypot(...v)) depths.push(d);
      }
      if (depths.length >= 5) { const d = median(depths); spots.push([0, 1, 2].map(k => C[k] + f[k] * d)); }
    }
    if (spots.length >= 3) return [0, 1, 2].map(k => median(spots.map(p => p[k])));
  }
  return raysTarget(cams);
}

// The point nearest every camera's viewing ray (least squares: sum of (I - f fᵀ)(T - C) = 0).
function raysTarget(cams) {
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0];
  for (const c of cams) {
    const C = center(c), f = [c.R[6], c.R[7], c.R[8]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const m = (i === j ? 1 : 0) - f[i] * f[j];
      A[i * 3 + j] += m; b[i] += m * C[j];
    }
  }
  const det = m => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const D = det(A);
  if (Math.abs(D) < 1e-12) { const C = cams.map(center); return [0, 1, 2].map(k => C.reduce((s, p) => s + p[k], 0) / C.length); }
  return [0, 1, 2].map(k => det(A.map((v, i) => (i % 3 === k ? b[(i / 3) | 0] : v))) / D); // Cramer's rule
}

// Which cameras belong to the walk. `cams` in filming order. Distances drift smoothly in and out, so cameras aren't
// judged one by one (dropping the 5 closest of 59 changed nothing): the walk is the longest run of consecutive cameras
// at a steady distance (near..far times the median), allowing `gap` stray ones inside it.
// points: the sparse points' positions ([x, y, z]), for finding the subject.
// near 0.6 since 2026-12-03 (was 0.8): squeezing past a kitchen island put 14 frames of Gabe's walk at 0.65-0.80 of the
// usual distance, which broke the walk in two and kept a third of it; close-ups are caught by the one-circle rule below
// (Thomas's sat at 0.8-0.9, inside the old band anyway).
// loop 0 since 2026-12-07: the filming guide asks for three laps (eye level, high, low) since 2026-12-05, and cutting at
// the first closed circle kept only the first: every scan lost its high and low views (the user's dad came out
// see-through from above, empty under his chair and between his back and the chair; every logged run had been cut).
// Close-ups are still dropped by the distance band. loop: 360 brings the old rule back.
export function walkAround(cams, { points = [], near = 0.6, far = 1.6, gap = 2, loop = 0 } = {}) {
  const T = lookTarget(cams, points);
  const dist = cams.map(c => Math.hypot(...center(c).map((v, k) => v - T[k])));
  const med = median(dist), ok = dist.map(d => d >= near * med && d <= far * med);
  let best = [0, -1], start = -1, miss = 0, last = -1;
  for (let i = 0; i <= ok.length; i++) {
    if (i < ok.length && ok[i]) { if (start < 0) start = i; last = i; miss = 0; continue; }
    if (start >= 0 && i < ok.length && ++miss <= gap) continue;
    if (start >= 0 && last - start > best[1] - best[0]) best = [start, last];
    start = -1; miss = 0;
  }
  // One time around (only with loop set): the run ends where the camera has gone a full circle about the subject. A person's 59 s video went
  // round once at chest height (22 s), then again closer, down at the legs and over the top of the head: those cameras
  // sat at 0.8-0.9 of the walk's distance, inside the band above, and the app trained on all 37 s (23.0 dB on the frames
  // the Mac held out, against 26.4 for the Mac's own 22 s walk; 2026-12-02).
  let looped = false;
  if (loop && best[1] > best[0]) {
    const up = sceneUp(cams), ax = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e1 = unit([ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0]]);
    const e2 = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]];
    let turned = 0, prev = null;
    for (let i = best[0]; i <= best[1]; i++) {
      const d = center(cams[i]).map((v, k) => v - T[k]), a = Math.atan2(dotv(d, e2), dotv(d, e1));
      if (prev != null) { let da = a - prev; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; turned += da; }
      prev = a;
      // only a real second pass is cut (a quarter of the run or more after the circle closes): a little overlap at the end
      // of one walk around is normal, and helps close the loop
      if (Math.abs(turned) >= loop * Math.PI / 180) { if (best[1] - i >= 0.25 * (best[1] - best[0] + 1)) { looped = true; best = [best[0], i]; } break; }
    }
  }
  const keep = ok.map((_, i) => i >= best[0] && i <= best[1]);
  return { target: T, dist, median: med, keep, run: best, looped, dropped: keep.filter(k => !k).length };
}

// Training only on the walk's cameras isn't enough (15.5 dB): their poses were solved together with the close-ups. The
// walk's frames are solved again on their own (20.4 dB), so this gives the span of frames to keep. That needs them
// dense: 54 frames of the walk (of 150 sent) placed 38, 30 (of 80) placed only 10.
// cams: solved cameras, each with imgIdx (position in the frames that were solved), in filming order.
// frames: how many frames were solved. Frames the solve couldn't place say nothing about being walk or close-up, so
// the span only stops at a placed camera that isn't the walk, and otherwise runs to the video's start or end. Without
// this, a first solve that placed half the walk cut the rest away as if it were close-ups: the back of a person,
// gone (Splat.js placed 28-36 of 80 frames, the trim kept 0.8-21.6 s of a 50 s walk, 2026-12-02).
// Returns [first, last] positions in those frames, or null to keep them all (the walk is most of the video already).
export function walkSpan(cams, { points = [], keepAll = 0.75, minCams = 12, frames = 0 } = {}) {
  if (cams.length < minCams) return null;
  const w = walkAround(cams, { points }), n = w.run[1] - w.run[0] + 1;
  // most of the video is the walk: keep it all, unless the walk closed its circle before the frames ran out
  if ((n >= keepAll * cams.length && !w.looped) || n < minCams) return null;
  if (!frames) return [cams[w.run[0]].imgIdx, cams[w.run[1]].imgIdx];
  const first = w.run[0] > 0 ? cams[w.run[0] - 1].imgIdx + 1 : 0;
  const last = w.run[1] < cams.length - 1 ? cams[w.run[1] + 1].imgIdx - 1 : frames - 1;
  return first === 0 && last === frames - 1 ? null : [first, last];
}
