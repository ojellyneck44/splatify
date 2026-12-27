// Frames put in the wrong place are told by the others looking through what they show (js/misplaced.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { misplaced, outside, leftover } from '../public/js/misplaced.js';
import { behindWalls, shownBehind, ceilingField, floorAt } from '../public/js/houseair.js';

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

test('nothing may grow behind the walls but what several frames show there, as through a window', () => {
  const shape = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], planes: [{ axis: 1, side: 1, at: 1.5 }], house: { u: 1, cells: [[[-3, -2], [5, -2], [5, 3], [-3, 3]]], edges: [[-3, -2, 5, -2], [5, -2, 5, 3], [5, 3, -3, 3], [-3, 3, -3, -2]] } };
  const maps = row(); for (const m of maps) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = (x + 0.5 - m.cx) / F * 6 - m.t[0], Y = (y + 0.5 - m.cy) / F * 6; if (X > 0 && X < 1.5 && Math.abs(Y) < 0.8) m.depth[y * W + x] = 6; } // a window onto something 6 m off
  const gone = behindWalls(shownBehind(maps, shape), shape);
  assert.ok(!gone(0, 0, 1) && !gone(-2, 0, 2.95) && !gone(-2, 0, 3.2)); // the room, its wall, the wall's own thickness
  assert.ok(gone(-2, 0, 6) && gone(-2, 0, 3.6) && gone(0, 2.2, 1)); assert.ok(!gone(0.7, 0, 6));
  assert.ok(behindWalls(shownBehind(maps.slice(0, 1), shape), shape)(0.7, 0, 6)); // one frame's word isn't enough
});

test('frames placed on next to nothing are named, unless the whole solve is thin', async () => {
  const { adrift } = await import('../public/js/misplaced.js');
  assert.deepEqual(adrift([500, 39, 40, 0, 300, 90, 90, 90]), [1, 3]);
  assert.deepEqual(adrift([10, 10, 500, 500]), []);
});

test('a ceiling that slopes 8 cm over the room is followed, and one frame that is off is not', () => {
  const f = 80, S = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], planes: [[0, -1, -3], [0, 1, 3], [1, -1, -1], [1, 1, 1.5], [2, -1, -3], [2, 1, 3]].map(([axis, side, at]) => ({ axis, side, at })), house: { u: 1 } };
  const up = (x, z, off = 0) => { const m = { R: [1, 0, 0, 0, 0, 1, 0, 1, 0], t: [-x, -z, 0], w: 200, h: 200, fx: f, fy: f, cx: 100, cy: 100, depth: new Float32Array(40000) }; // looking straight up from the floor's height 0
    for (let j = 0; j < 200; j++) for (let i = 0; i < 200; i++) { const a = (i + 0.5 - 100) / f; m.depth[j * 200 + i] = (1.5 + 0.02 * x + off) / (1 - 0.02 * a); } return m; };
  const maps = []; for (let x = -2; x <= 2; x += 0.5) for (let z = -2; z <= 2; z += 1) maps.push(up(x, z)); maps.push(up(0, 0, -0.3)); const h = floorAt(ceilingField(maps, S));
  for (const x of [-2, 0, 2]) assert.ok(Math.abs(h(x, 0) - 0.02 * x) < 0.012, `${x}: ${h(x, 0)}`);
});
