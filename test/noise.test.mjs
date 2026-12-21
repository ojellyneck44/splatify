// js/noise.js floorNoise: noise goes just under the floor (away from the ceiling), only under where the filming walked.
import test from 'node:test'; import assert from 'node:assert/strict';
import { floorNoise } from '../public/js/noise.js';
test('noise lies a few cm under the floor, under the walk, not under the far end of the room', () => {
  // a 10 x 2.5 x 10 room, y up, cameras walking near x = 2 at chest height; COLMAP-style cameras looking along +x
  // rows: right, down (-y), forward; turning as they walk a small loop (a camera's up is found from how its right turns)
  const cams = []; for (let i = 0; i < 24; i++) { const a = 2 * Math.PI * i / 24, R = [-Math.sin(a), 0, Math.cos(a), 0, -1, 0, Math.cos(a), 0, Math.sin(a)], C = [2 + 0.3 * Math.cos(a), 1.4, 5 + 0.3 * Math.sin(a)]; cams.push({ R, t: [0, 1, 2].map(r => -(R[3 * r] * C[0] + R[3 * r + 1] * C[1] + R[3 * r + 2] * C[2])) }); }
  const pts = []; for (let a = 0; a <= 10; a += 0.2) for (let b = 0; b <= 10; b += 0.2) { pts.push([a, 0, b], [a, 2.5, b], [0, b / 4, a], [10, b / 4, a], [a, b / 4, 0], [a, b / 4, 10]); }
  const nz = floorNoise(cams, pts);
  assert.ok(nz && nz.n > 100, 'made');
  let maxX = -Infinity; for (let k = 0; k < nz.n; k++) { const y = nz.data[16 * k + 1]; assert.ok(y < -0.02 && y > -0.2, `under the floor: ${y}`); maxX = Math.max(maxX, nz.data[16 * k]); }
  assert.ok(maxX < 4.5, 'only under where the filming walked');
});
