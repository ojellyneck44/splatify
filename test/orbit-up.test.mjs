// The start view's "up" is true vertical for a phone tilted down at the subject (the scans no longer lean).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneUp, cameraView } from '../public/lab/orbit.js';

// Cameras on half a circle (radius 3, height 1.6 above y = 0, world up = -y as in COLMAP), each looking at the origin
// with a 30 degree downward tilt and no roll. World-to-camera R rows: right, down, forward.
function walk(n = 20, arc = Math.PI, tilt = 30 * Math.PI / 180) {
  const up = [0, -1, 0], cams = [];
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1)) * arc, C = [3 * Math.cos(a), -1.6, 3 * Math.sin(a)];
    const flat = [-Math.cos(a), 0, -Math.sin(a)]; // towards the subject, level
    const fwd = [flat[0] * Math.cos(tilt), Math.sin(tilt), flat[2] * Math.cos(tilt)]; // tipped down (+y is down)
    const right = [fwd[1] * up[2] - fwd[2] * up[1], fwd[2] * up[0] - fwd[0] * up[2], fwd[0] * up[1] - fwd[1] * up[0]];
    const rl = Math.hypot(...right), r = right.map(x => x / rl);
    const down = [fwd[1] * r[2] - fwd[2] * r[1], fwd[2] * r[0] - fwd[0] * r[2], fwd[0] * r[1] - fwd[1] * r[0]];
    const R = [...r, ...down, ...fwd], t = [0, 1, 2].map(k => -(R[3 * k] * C[0] + R[3 * k + 1] * C[1] + R[3 * k + 2] * C[2]));
    cams.push({ R, t });
  }
  return cams;
}

test('up is vertical for a downward-tilted half orbit', () => {
  const cams = walk(), up = sceneUp(cams);
  assert.ok(Math.abs(up[0]) < 1e-6 && Math.abs(up[2]) < 1e-6 && Math.abs(up[1] + 1) < 1e-6, `up ${up}`);
  assert.deepEqual(cameraView(cams).up.map(x => +x.toFixed(4)), [0, -1, 0].map(x => +x.toFixed(4)));
  // the old rule (average of the frames' own up) leans: the bug this replaces
  const avg = cams.map(c => [-c.R[3], -c.R[4], -c.R[5]]).reduce((s, v) => s.map((x, k) => x + v[k]));
  const l = Math.hypot(...avg), lean = Math.acos(-avg[1] / l) * 180 / Math.PI;
  assert.ok(lean > 10, `old rule leaned only ${lean}`);
});
