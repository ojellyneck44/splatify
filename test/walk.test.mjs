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
// A full circle, then round again a little closer (inside the distance band, like a person's second pass down at the
// legs): the walk ends where the first circle closes.
{
  const step = 0.3, loopCams = Math.ceil(2 * Math.PI / step); // 21 steps make a circle
  const cams = [...Array(loopCams + 1)].map((_, k) => ({ ...look([2 * Math.cos(k * step), 0.3, 2 * Math.sin(k * step)]), imgIdx: k }))
    .concat([...Array(15)].map((_, k) => ({ ...look([1.7 * Math.cos((k + 1) * step), 0.3, 1.7 * Math.sin((k + 1) * step)]), imgIdx: loopCams + 1 + k })));
  const run = walkAround(cams, { points }).run;
  assert.equal(run[0], 0);
  assert.ok(run[1] >= loopCams - 1 && run[1] <= loopCams + 1, `run ends at ${run[1]}, the circle closes at ${loopCams}`);
  assert.deepEqual(walkAround(cams, { points, loop: 0 }).run, [0, cams.length - 1], 'without the circle rule the second pass stays');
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
