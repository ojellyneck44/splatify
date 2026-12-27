// Frames put in the wrong place are told by the others looking through what they show (js/misplaced.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { misplaced, outside, leftover } from '../public/js/misplaced.js';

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

test('a stretch of the walk standing behind a wall alone is named; a nook people pass twice is not', () => {
  const shape = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], house: { u: 1, cells: [[[-1, -2], [30, -2], [30, 2], [-1, 2]]], edges: [[-1, -2, 30, -2], [30, -2, 30, 2], [30, 2, -1, 2], [-1, 2, -1, -2]] } };
  const walk = (n, z) => Array.from({ length: n }, (_, i) => cam(0, [0.4 * i, 0, z(i)])), aside = i => (i >= 20 && i < 30 ? 3 : 0); // ten frames a metre through the wall
  assert.deepEqual(outside(walk(50, aside), shape), [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]); assert.deepEqual(outside(walk(50, () => 0), shape), []);
  assert.deepEqual(outside([...walk(50, aside), ...walk(50, aside)], shape), []);
});

test('behind the wall only what a frame still used shows there is kept', () => {
  const shape = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], house: { u: 1, cells: [[[-1, -2], [2, -2], [2, 2], [-1, 2]]], edges: [[-1, -2, 2, -2], [2, -2, 2, 2], [2, 2, -1, 2], [-1, 2, -1, -2]] } }, good = cam(0), bad = cam(0); bad.depth = bad.depth.map(() => 2.5); const left = leftover([good], [bad], shape); // a surface 3 m ahead, through the wall at 2, and one the misplaced frame puts at 2.5
  assert.deepEqual([[0, 0, 3], [0, 0, 2.5], [0, 0, 4], [0, 0, 1]].map(left), [false, true, false, false]);
});
