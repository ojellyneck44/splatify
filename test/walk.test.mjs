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
// A video that is all walk is left whole.
assert.equal(walkSpan(ring(Array(20).fill(2)), { points }), null);
// Without points, the cameras' lines of sight find the subject.
assert.deepEqual(walkAround(ring([...walk, ...close, ...tail])).run, [0, 15]);
console.log('walk ok');
