// Frames put in the wrong place are told by the others looking through what they show (js/misplaced.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { misplaced } from '../public/js/misplaced.js';

const W = 42, H = 32, F = 30;
// A camera at (x, 0, 0) looking along z at a flat wall 3 away; `at`: where the solve says it stands.
const cam = (x, at = [x, 0, 0]) => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: at.map(v => -v), w: W, h: H, fx: F, fy: F, cx: W / 2, cy: H / 2, depth: new Float32Array(W * H).fill(3) });
const row = () => Array.from({ length: 14 }, (_, i) => cam(i * 0.1));

test('frames that agree are all kept', () => assert.deepEqual(misplaced(row(), 1), []));
test('a frame placed too far back shows its wall in mid-air, and only it is named', () => {
  const maps = row(); maps[6] = cam(0.6, [0.6, 0, -1.2]);
  assert.deepEqual(misplaced(maps, 1), [6]);
});
test('the scene\'s own scale changes nothing', () => {
  const maps = row(); maps[6] = cam(0.6, [0.6, 0, -1.2]); for (const m of maps) { m.t = m.t.map(v => v * 0.2); m.depth = m.depth.map(v => v * 0.2); }
  assert.deepEqual(misplaced(maps, 0.2), [6]);
});
