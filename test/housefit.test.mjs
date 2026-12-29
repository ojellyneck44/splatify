// js/housefit.js: passes of a house walk lined up by what hangs on its walls
import test from 'node:test'; import assert from 'node:assert/strict'; import { aligned, carry, stretches } from '../public/js/housefit.js'; import { inRooms } from '../public/js/houseknee.js';
// a room 6 by 4 m; its far wall (z = 4) is plain but for one door and a switch, filmed twice, 20 frames a pass
const H = { u: 1, cells: [[[0, 0], [6, 0], [6, 4], [0, 4]]], edges: [[0, 0, 6, 0], [6, 0, 6, 4], [6, 4, 0, 4], [0, 4, 0, 0]], inner: [], things: [] }, S = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], planes: [{ axis: 1, side: -1, at: 0 }, { axis: 1, side: 1, at: 2.5 }], house: H };
const wall = (x, y) => (x > 2.6 && x < 3.5 && y < 2.05 ? (x < 2.7 || x > 3.4 || y > 1.95 ? 250 : (Math.abs(y - 1) < 0.03 || (x > 3.25 && Math.abs(y - 1.1) < 0.08) ? 60 : 215)) : x > 3.8 && x < 3.9 && y > 1.1 && y < 1.25 ? 250 : 150);
const shot = (x, z, off) => { const w = 270, h = 480, dw = 54, dh = 96, f = 1.1, R = [-1, 0, 0, 0, -1, 0, 0, 0, 1], C = [x, 1.3, z], grey = new Uint8Array(w * h), depth = new Float32Array(dw * dh).fill(4 - z); // straight at the wall
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const X = x - ((i + 0.5) / w - 0.5) / f * (4 - z), Y = 1.3 - ((y + 0.5) / h - 0.5) / f * (h / w) * (4 - z); grey[y * w + i] = Y < 0 ? 100 : wall(X, Y); }
  const O = [C[0] + off, C[1], C[2]]; return { R, seen: [], t: [0, 1, 2].map(k => -(R[3 * k] * O[0] + R[3 * k + 1] * O[1] + R[3 * k + 2] * O[2])), fx: f * dw, fy: f * w / h * dh, cx: dw / 2, cy: dh / 2, w: dw, h: dh, depth, im: { grey, w, h } }; };
const pass = (off, z) => Array.from({ length: 20 }, (_, i) => shot(2.6 + i * 0.05, z + 0.02 * (i % 3), off)), at = v => v.t[0];
const walk = off => [0, 1, 2, 3, 4].flatMap(k => pass(k === 4 ? off : 0, 1.6 - 0.1 * k)), line = V => aligned(S, V, inRooms, i => V[i].im);

test('a pass 60 cm off along a wall is brought back whole, the others stay to the last digit', async () => {
  assert.equal(stretches(H, inRooms).length, 4); const V = walk(0.6), to = await line(V); for (let i = 0; i < 80; i++) assert.deepEqual(to[i].t, V[i].t); for (let i = 80; i < 100; i++) assert.ok(Math.abs(at(to[i]) - at(V[i - 80])) < 0.05, `frame ${i}: ${at(to[i]) - at(V[i - 80])}`);
});
test('passes that agree are left as they are', async () => assert.equal(await line(walk(0.05)), null));
test('nor is a pass moved that shares the solve\'s points with the others', async () => { const V = walk(0.6).filter((_, i) => i % 4 === 0); assert.ok(await line(V)); for (const v of V) v.seen = Array.from({ length: 30 }, (_, k) => [k, 0, 7]); assert.equal(await line(V), null); });
test('a point goes with the cameras that see it', () => { const R = [1, 0, 0, 0, 1, 0, 0, 0, 1]; assert.deepEqual(carry([1, 2, 3], [0], [{ R, t: [0, 0, 0] }], [{ R, t: [-0.5, 0, 0] }]).map(v => +v.toFixed(6)), [1.5, 2, 3]); });
