import test from 'node:test'; import assert from 'node:assert/strict'; import { closets } from '../public/js/houseclosed.js';
// A 6 by 6 m room; a closet 0.8 m deep and 1 m long stands out beside a jog in the wall at z = 0. Twelve frames look at its side from the right, and see it (or, without it, the far wall)
const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], H = { u: 1, cells: [[[0, 0], [6, 0], [6, 6], [0, 6]]], edges: [[0, 0, 2.2, 0], [2.2, 0, 2.2, -3], [2.2, 0, 6, 0], [6, 0, 6, 6], [6, 6, 0, 6], [0, 6, 0, 0]], inner: [], things: [] };
const maps = shut => Array.from({ length: 12 }, (_, i) => { const w = 180, h = 90, fx = 120, E = [5 + 0.03 * i, 1.5, 0.5 + 0.03 * i], depth = new Float32Array(w * h);
  // looks along -x: right of the picture is -z
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dz = -(x + 0.5 - w / 2) / fx; let D = E[0]; if (shut && E[2] + dz * (E[0] - 3) < 1 && E[2] + dz * (E[0] - 3) > 0) D = E[0] - 3; if (dz < 0) D = Math.min(D, E[2] / -dz); depth[y * w + x] = D; }
  const R = [0, 0, -1, 0, -1, 0, -1, 0, 0]; return { R, t: [0, 1, 2].map(k => -(R[3 * k] * E[0] + R[3 * k + 1] * E[1] + R[3 * k + 2] * E[2])), w, h, fx, fy: fx, cx: w / 2, cy: h / 2, depth }; });
test('a shut closet that stands out into a room is built, and nothing where frames look on to the far wall', () => {
  const h = closets(H, maps(true), { ax: I, floor: 0 }); assert.equal(h.inner.length, 3); const [a, b, c, d] = h.inner[0]; assert.ok(Math.abs(a - 2.94) < 0.12 && Math.abs(c - 2.94) < 0.12 && Math.abs(b) < 0.05 && d > 0.8 && d < 1.2, `${h.inner[0]}`);
  assert.equal(closets(H, maps(false), { ax: I, floor: 0 }), H);
});
