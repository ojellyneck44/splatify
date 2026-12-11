import assert from 'node:assert/strict';
import { walkAround, walkSpan } from '../public/js/walk.js';

// Cameras on circles around the origin, looking at it (OpenCV world-to-camera: rows of R are right, down, forward).
const look = C => {
  const z = C.map(v => -v / Math.hypot(...C)), up = [0, 1, 0];
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
  x = x.map(v => v / Math.hypot(...x));
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], R = [...x, ...y, ...z];
  return { R, t: [0, 1, 2].map(i => -(R[i * 3] * C[0] + R[i * 3 + 1] * C[1] + R[i * 3 + 2] * C[2])) };
};
const ring = radii => radii.map((d, k) => ({ ...look([d * Math.cos(k * 0.4), 0.3, d * Math.sin(k * 0.4)]), imgIdx: k * 2 }));
const points = Array.from({ length: 200 }, (_, i) => [Math.sin(i) * 0.2, Math.cos(i * 1.3) * 0.2, Math.sin(i * 2.1) * 0.2]); // the subject

// A 16-camera walk (one stray close frame inside it), then close-ups, then a short walk: the first walk is kept.
const walk = [2, 2, 2, 2, 2, 1.2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2], close = [0.7, 0.7, 0.6, 0.7, 0.7, 0.6], tail = [2, 2, 2];
const w = walkAround(ring([...walk, ...close, ...tail]), { points });
assert.deepEqual(w.run, [0, 15]);
assert.deepEqual(walkSpan(ring([...walk, ...close, ...tail]), { points }), [0, 30], 'span in frame numbers (imgIdx)');
// With the frame count, unplaced frames stay: the span stops one frame short of the first close-up (imgIdx 32), not at
// the walk's last placed camera.
assert.deepEqual(walkSpan(ring([...walk, ...close, ...tail]), { points, frames: 50 }), [0, 31]);
// What cut off a person's back (2026-12-02): close-ups, then the part of the walk the first solve placed, then the rest
// of the walk it couldn't place (frames 43-99, no cameras). The old rule kept [12, 42]; the rest of the walk stays now.
const at = (radii, from) => ring(radii).map((c, k) => ({ ...c, imgIdx: from + 2 * k }));
const partial = [...at(close, 0), ...at(walk, 12)];
assert.deepEqual(walkSpan(partial, { points }), [12, 42], 'without the frame count: the old rule');
assert.deepEqual(walkSpan(partial, { points, frames: 100 }), [11, 99], 'the unplaced rest of the walk is kept');
// Nothing placed outside the walk but unplaced frames on both sides: keep everything.
assert.equal(walkSpan([...at(walk, 20), ...at([0.7, 0.7, 0.6, 0.7, 0.7], 52)].slice(0, 16), { points, frames: 80 }), null);
// The filming guide's three laps (eye level, then high, then low: since 2026-12-05) are all kept: cutting at the first
// closed circle threw away the high and low laps of every scan (the user's dad, 2026-12-07). The old one-circle rule
// is still there on request (loop: 360).
{
  const step = 0.3, n = Math.ceil(2 * Math.PI / step) + 1; // a circle in 22 steps
  const lap = (h, r, k0) => [...Array(n)].map((_, k) => ({ ...look([r * Math.cos(k * step), h, r * Math.sin(k * step)]), imgIdx: k0 + k }));
  const cams = [...lap(0.3, 2, 0), ...lap(1.4, 1.8, n), ...lap(-0.6, 1.9, 2 * n)];
  assert.deepEqual(walkAround(cams, { points }).run, [0, cams.length - 1], 'all three laps kept');
  assert.equal(walkSpan(cams, { points, frames: cams.length }), null, 'the whole video is the walk');
  const once = walkAround(cams, { points, loop: 360 }).run;
  assert.ok(once[1] < n + 2, `with the old rule it stops after the first lap (${once[1]})`);
  // a close-up pass (well inside the walk's distance) is still cut, by the distance band
  const close = [...cams.slice(0, 2 * n), ...[...Array(12)].map((_, k) => ({ ...look([0.7 * Math.cos(k * step), 0.3, 0.7 * Math.sin(k * step)]), imgIdx: 2 * n + k }))];
  assert.deepEqual(walkAround(close, { points }).run, [0, 2 * n - 1], 'the close-ups are cut');
}
// A video that is all walk is left whole.
assert.equal(walkSpan(ring(Array(20).fill(2)), { points }), null);
// Without points, the cameras' lines of sight find the subject.
assert.deepEqual(walkAround(ring([...walk, ...close, ...tail])).run, [0, 15]);
console.log('walk ok');

// Squeezing past furniture: six frames in a row at 0.7 of the walk's distance are still the walk (Gabe, 2026-12-03:
// 14 frames at 0.65-0.80 broke his walk in two and the app trained on a third of it)
assert.deepEqual(walkAround(ring([2, 2, 2, 2, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 2, 2, 2, 2, 2]), { points }).run, [0, 14], 'a squeeze is not a gap');
console.log('walk squeeze ok');

// verticalUp: recovers true vertical from vertical edges even when cameras are rolled 8°
import { verticalUp } from '../public/js/walk.js';
{
  const gw = 80, gh = 60, f = 70, cx = 40, cy = 30;
  const trueUp = [0, -1, 0];
  const l = Math.hypot(0.14, -1, 0), baseUp = [0.14 / l, -1 / l, 0]; // ~8° tilted
  const posts = [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]; // vertical posts at (x, z)
  const samples = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, pos = [2.5 * Math.cos(a), 0, 2.5 * Math.sin(a)];
    const fwd = [-Math.cos(a), 0, -Math.sin(a)];
    const cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const nm = v => { const k = Math.hypot(...v); return v.map(x => x / k); };
    const right = nm(cr(fwd, baseUp)), down = cr(fwd, right), R = [...right, ...down, ...fwd];
    const gray = new Float32Array(gw * gh).fill(40);
    for (const [px, pz] of posts) {
      for (let iy = 8; iy < gh - 8; iy++) {
        // Intersect screen row iy with the vertical line (px, y, pz)
        const v = (iy - cy) / f;
        const a0 = R[3] - v * R[6], a1 = R[4] - v * R[7], a2 = R[5] - v * R[8];
        const py = -(a0 * (px - pos[0]) + a2 * (pz - pos[2])) / (a1 || 1e-6);
        if (Math.abs(py) > 0.8) continue;
        const d = [px - pos[0], py - pos[1], pz - pos[2]];
        const xc = d[0] * R[0] + d[1] * R[1] + d[2] * R[2], zc = d[0] * R[6] + d[1] * R[7] + d[2] * R[8];
        if (zc <= 0.5) continue;
        const ex = cx + f * xc / zc;
        for (let ix = Math.max(4, Math.floor(ex) - 2); ix <= Math.min(gw - 5, Math.ceil(ex) + 4); ix++) {
          const cov = Math.max(0, Math.min(1, ix - ex)) * Math.max(0, Math.min(1, ex + 4 - ix));
          gray[iy * gw + ix] = Math.max(gray[iy * gw + ix], 40 + 180 * cov);
        }
      }
    }
    samples.push({ cam: { R, f, fy: f, cx, cy, w: gw, h: gh }, gray, gw, gh });
  }
  const got = verticalUp(samples, baseUp);
  const errDeg = Math.acos(Math.min(1, Math.abs(got[0] * trueUp[0] + got[1] * trueUp[1] + got[2] * trueUp[2]))) * 180 / Math.PI;
  assert.ok(errDeg < 1.0, `expected <1° from true vertical, got ${errDeg.toFixed(2)}° (${got})`);
  assert.deepEqual(verticalUp(samples.map(s => ({ ...s, gray: new Float32Array(gw * gh) })), baseUp), baseUp);
  console.log('verticalUp ok');
}
