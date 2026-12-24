// A thin floor gets a backing of its own colour, under it and inside its edges; a solid one gets none.
import assert from 'node:assert/strict';
import { backingPly, floorBacking } from '../public/js/floor-back.js'; import { readSplats } from '../public/js/mesh.js';
const shape = { ax: [[1, 0, 0], [0, -1, 0], [0, 0, 1]], planes: [[0, -1, -2], [0, 1, 2], [1, -1, 0], [1, 1, 2.5], [2, -1, -2], [2, 1, 2]].map(([axis, side, at]) => ({ axis, side, at, n: 50 })) };
const floor = (alpha, hole = 0) => { const P = []; for (let x = -1.5; x <= 1.5; x += 0.03) for (let z = -1.5; z <= 1.5; z += 0.03) if (Math.hypot(x, z) >= hole) P.push([x, 0, z]); const n = P.length;
  return { n, pos: Float32Array.from(P.flat()), scale: new Float32Array(3 * n).fill(0.02), rot: Float32Array.from(P.flatMap(() => [1, 0, 0, 0])), rgb: Float32Array.from(P.flatMap(() => [0.8, 0.7, 0.5])), alpha: new Float32Array(n).fill(alpha) }; };
const b = floorBacking(floor(0.3, 0.2), shape); assert(b.at.length > 5000, `${b.at.length} discs`);
assert(b.at.every(p => p[1] > 0.1 && p[1] < 0.3), 'under the floor (up is -y)'); assert(b.at.every(p => Math.abs(p[0]) < 1.8 && Math.abs(p[2]) < 1.8), 'inside its edges');
assert(b.at.some(p => Math.hypot(p[0], p[2]) < 0.05), 'the hole in the middle is backed'); for (const c of b.rgb) c.forEach((v, a) => assert(Math.abs(v - [0.8, 0.7, 0.5][a]) < 0.02));
const s = readSplats(await backingPly(b).arrayBuffer()), q = s.rot.subarray(0, 4), up = [2 * (q[1] * q[2] - q[0] * q[3]), 1 - 2 * (q[1] ** 2 + q[3] ** 2), 2 * (q[2] * q[3] + q[0] * q[1])];
assert.equal(s.n, b.at.length); assert(Math.abs(Math.abs(up[1]) - 1) < 1e-3, 'they lie flat'); assert(s.scale[1] < s.scale[0] / 3);
assert.equal(floorBacking(floor(0.95), shape)?.at.filter(p => Math.hypot(p[0], p[2]) < 1.2).length ?? 0, 0, 'a solid floor gets none');
console.log('floor-back ok', b.at.length);
