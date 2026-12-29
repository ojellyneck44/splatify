import test from 'node:test'; import assert from 'node:assert/strict';
import { rounded } from '../public/js/houseround.js';
// a table seen from the side at sitting height, in metres; the frames see either its near side (a chest) or the wall 3 m on, with a wall close behind in the last case
const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], B = { x: 0, z: 0, w: 1.2, d: 0.6, h: 0.5, turn: 0 }, S = { ax, planes: [{ axis: 1, side: -1, at: 0 }], house: { u: 1, things: [{ name: 'Coffee table', x: 0, z: 0, blocks: [B] }] } };
const look = wall => { const w = 80, h = 80, f = 60, depth = new Float32Array(w * h), c = [0, 0.35, -1.8]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = (x + 0.5 - 40) / f, Y = -(y + 0.5 - 40) / f; let d = wall - c[2]; if (Y < 0) d = Math.min(d, -c[1] / Y); const n = -B.d / 2 - c[2]; if (wall === 'chest' || (Math.abs(X * n) < 0.6 && c[1] + Y * n < 0.5 && c[1] + Y * n > 0.44)) d = Math.min(d || 9, n); depth[y * w + x] = d; }
  return { R: [1, 0, 0, 0, -1, 0, 0, 0, 1], t: [0, c[1], -c[2]], w, h, fx: f, fy: f, cx: 40, cy: 40, depth }; };
const chest = () => { const m = look(3), n = -B.d / 2 + 1.8; for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) { const X = (x + 0.5 - 40) / 60 * n, Y = 0.35 - (y + 0.5 - 40) / 60 * n; if (Math.abs(X) < 0.6 && Y < 0.5 && Y > 0) m.depth[y * 80 + x] = n; } return m; };
const solid = m => !!rounded([m, m, m, m], S).house.things[0].solid;
test('a chest is solid to the floor', () => assert.equal(solid(chest()), true));
test('a table one can look under is not', () => assert.equal(solid(look(3)), false));
test('nor is one with a wall right behind it', () => assert.equal(solid(look(0.35)), false));
test('nor one hardly seen', () => assert.equal(!!rounded([], S).house.things[0].solid, false));
