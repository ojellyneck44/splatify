// The walk around the subject. A video often mixes one steady circle with close-ups (going in on a face, hair from
// above): those frames don't fit the circle's scene and smear the splat. A person video's full 59 s scored 14.5 dB on
// frames it never trained on, 20.4 dB once trimmed this way (2026-11-30, phone settings). After a first camera solve,
// each camera's distance to the subject tells the two apart: the circle's cameras sit near the median distance,
// close-ups well inside it. Used by the phone (js/phone.js) and the Mac (mac/pipeline.mjs solveWalk).
// Poses are OpenCV world-to-camera (x_cam = R·X + t, R row-major), as Splat.js and COLMAP both give them.
export const center = ({ R, t }) => [0, 1, 2].map(j => -(R[j] * t[0] + R[3 + j] * t[1] + R[6 + j] * t[2]));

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
export function walkAround(cams, { points = [], near = 0.8, far = 1.6, gap = 2 } = {}) {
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
  const keep = ok.map((_, i) => i >= best[0] && i <= best[1]);
  return { target: T, dist, median: med, keep, run: best, dropped: keep.filter(k => !k).length };
}

// Training only on the walk's cameras isn't enough (15.5 dB): their poses were solved together with the close-ups. The
// walk's frames are solved again on their own (20.4 dB), so this gives the span of frames to keep. That needs them
// dense: 54 frames of the walk (of 150 sent) placed 38, 30 (of 80) placed only 10.
// cams: solved cameras, each with imgIdx (position in the frames that were solved), in filming order.
// Returns [first, last] positions in those frames, or null to keep them all (the walk is most of the video already).
export function walkSpan(cams, { points = [], keepAll = 0.75, minCams = 12 } = {}) {
  if (cams.length < minCams) return null;
  const w = walkAround(cams, { points }), n = w.run[1] - w.run[0] + 1;
  if (n >= keepAll * cams.length || n < minCams) return null;
  return [cams[w.run[0]].imgIdx, cams[w.run[1]].imgIdx];
}
