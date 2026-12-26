import test from 'node:test'; import assert from 'node:assert/strict'; import { join, thinned } from '../public/js/loma.js';
const frame = n => ({ keypoints: Float32Array.from({ length: 6 * n }, (_, k) => k), descriptors: new Uint8Array(128 * n).fill(7), colors: new Uint8Array(3 * n).fill(9), width: 10, height: 20 });
const L = { points: new Map([[0, Float32Array.of(1, 2, 3, 4)], [4, Float32Array.of(5, 6)], [6, Float32Array.of(8, 9)]]), colors: new Map([[0, Uint8Array.of(1, 1, 1, 2, 2, 2)], [4, Uint8Array.of(3, 3, 3)], [6, Uint8Array.of(4, 4, 4)]]), pairs: [{ a: 0, b: 4, ia: Uint32Array.of(1), ib: Uint32Array.of(0) }, { a: 0, b: 6, ia: Uint32Array.of(0), ib: Uint32Array.of(0) }] };
test("LoMa's points come after each frame's own, and its pairs point at them", () => {
  const F = Array.from({ length: 7 }, (_, i) => frame(i === 4 ? 3 : 2)), M = [{ a: 0, b: 4, ia: Uint32Array.of(1), ib: Uint32Array.of(2) }]; join(F, M, L);
  assert.equal(F[0].keypoints.length, 24); assert.deepEqual([...F[0].keypoints.slice(18, 20)], [3, 4]); assert.equal(F[0].descriptors.length, 512); assert.deepEqual([...F[4].colors.slice(-3)], [3, 3, 3]); assert.equal(F[1].keypoints.length, 12);
  assert.deepEqual(M.map(m => [m.a, m.b, [...m.ia], [...m.ib]]), [[0, 4, [1, 3], [2, 3]], [0, 6, [2], [2]]]);
});
test('every 2nd frame only: the same points in the same order, numbered anew', () => {
  const T = thinned(L, 2); assert.deepEqual([...T.points.keys()], [0, 2, 3]); assert.deepEqual(T.pairs.map(p => [p.a, p.b]), [[0, 2], [0, 3]]); assert.equal(thinned(L, 4).pairs.length, 1);
});
