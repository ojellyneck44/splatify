// A flight of stairs behind a wall's line gets its stairwell; a room without one is left as it is. js/housestairs.js
import test from 'node:test'; import assert from 'node:assert/strict'; import { stairwell } from '../public/js/housestairs.js';
const W = 150, H = 264, f = 230;
// a room 3 by 3 m, 2.5 high; behind z = 3, between x = 1 and 2, steps climb away from it to a wall at z = 5.6. The eye stands at x, 1.6 m up, and looks down at them
const frame = (x, flight, named) => { const e = [x, 1.9, 2.5], a = 0.45, R = [1, 0, 0, 0, -Math.cos(a), -Math.sin(a), 0, -Math.sin(a), Math.cos(a)], depth = new Float32Array(W * H);
  const free = ([X, Y, Z]) => Y > 0 && Y < 4 && ((X > 0 && X < 3 && Z > 0 && Z < 3) || (flight && X > 1 && X < 2 && Z >= 3 && Z < 5.6 && Y > 0.18 * Math.ceil((Z - 3) / 0.26)));
  for (let v = 0; v < H; v++) for (let q = 0; q < W; q++) { const c = [(q + 0.5 - W / 2) / f, (v + 0.5 - H / 2) / f, 1], d = [0, 1, 2].map(k => R[k] * c[0] + R[3 + k] * c[1] + R[6 + k] * c[2]); let s = 0.02; while (s < 9 && free(e.map((o, k) => o + s * d[k]))) s += 0.02; depth[v * W + q] = s; }
  return { R, t: [0, 1, 2].map(r => -(R[3 * r] * e[0] + R[3 * r + 1] * e[1] + R[3 * r + 2] * e[2])), w: W, h: H, fx: f, fy: f, cx: W / 2, cy: H / 2, depth, ...(named ? { see: { segs: [{ k: 161 }] } } : {}) }; };
const shape = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], planes: [], house: { u: 1, cells: [[[0, 0], [3, 0], [3, 3], [0, 3]]], edges: [[0, 0, 3, 0], [3, 0, 3, 3], [3, 3, 0, 3], [0, 3, 0, 0]], inner: [], things: [] } };

test('two frames that look up a flight open the wall and build it', () => {
  const S = stairwell([frame(1.45, true, true), frame(1.55, true)], shape), h = S.house, t = h.things[0]; assert.equal(t?.kind, 'stairs'); assert.equal(h.cells.length, 2);
  assert.ok(t.blocks.length >= 8 && t.blocks.every((b, i) => !i || (b.h > t.blocks[i - 1].h && b.d < t.blocks[i - 1].d)), 'each step higher and further back'); assert.ok(t.w > 0.7 && t.w < 1.2 && t.z > 3.8 && t.z < 4.8);
  // still one closed outline: every corner is where two walls meet
  const n = new Map(); for (const [a, b, c, d] of h.edges) for (const k of [`${a},${b}`, `${c},${d}`]) n.set(k, (n.get(k) || 0) + 1); assert.ok([...n.values()].every(v => v === 2), JSON.stringify([...n]));
});
test('nothing without a flight, with one frame only, or where nobody named stairs', () => {
  for (const M of [[frame(1.45, false, true), frame(1.55, false)], [frame(1.5, true, true)], [frame(1.45, true), frame(1.55, true)]]) assert.equal(stairwell(M, shape), shape);
});
