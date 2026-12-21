// The 360° video's sums (js/orbit-video.js): an even size in the view's own shape, and a turn that ends where it began.
import test from 'node:test';
import assert from 'node:assert/strict';
import { videoSize, aroundAxis } from '../public/js/orbit-video.js';

test('the video keeps the view\'s shape, long side 1920, both sides even', () => {
  assert.deepEqual(videoSize(800, 600), [1920, 1440]);
  for (const [w, h] of [[375, 811], [1011, 777], [501, 500]]) { const [a, b] = videoSize(w, h); assert.equal(Math.max(a, b), 1920); assert.ok(a % 2 === 0 && b % 2 === 0); assert.ok(Math.abs(a / b - w / h) < 0.01); }
});
test('a point goes once round the subject\'s axis, level and at its own distance, and comes back', () => {
  const c = [1, 2, 3], u = [0, -1, 0], p = [4, 1, 3];
  const q = aroundAxis(p, c, u, Math.PI / 2), back = aroundAxis(p, c, u, 2 * Math.PI);
  assert.ok(Math.abs(q[1] - p[1]) < 1e-9); assert.ok(Math.abs(Math.hypot(q[0] - 1, q[2] - 3) - 3) < 1e-9);
  // the orbit's azimuth grows from a towards b = up x a (viewer-controls.js): the pan has to go the same way
  const b = [u[1] * 0 - u[2] * 0, u[2] * 3 - 0, 0 - u[1] * 3]; assert.ok(Math.abs(q[2] - (3 + b[2])) < 1e-9 && Math.abs(q[0] - 1) < 1e-9);
  back.forEach((v, i) => assert.ok(Math.abs(v - p[i]) < 1e-9));
});
test('a fly-through starts and ends on its stops, passes through each, and turns the short way', async () => {
  const { flyPose } = await import('../public/js/orbit-video.js');
  const stops = [{ T: [0, 0, 0], az: 3.0, el: 0, dist: 1 }, { T: [2, 0, 0], az: -3.0, el: 0.2, dist: 1 }, { T: [2, 0, 4], az: -2.5, el: 0, dist: 2 }];
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const p0 = flyPose(stops, 0), p1 = flyPose(stops, 1), mid = flyPose(stops, 0.5);
  assert.ok(p0.T.every((v, i) => near(v, stops[0].T[i])) && near(p0.az, 3.0));
  assert.ok(p1.T.every((v, i) => near(v, stops[2].T[i])) && near(p1.dist, 2));
  assert.ok(mid.T.every((v, i) => near(v, stops[1].T[i])), 'the middle stop is passed through');
  assert.ok(Math.abs(mid.az - (3.0 + (2 * Math.PI - 6.0))) < 1e-9, '3.0 to -3.0 goes the short way, through pi');
});
