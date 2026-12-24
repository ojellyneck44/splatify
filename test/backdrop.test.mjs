import test from 'node:test'; import assert from 'node:assert/strict'; import { backdrop } from '../public/js/backdrop.js';
// eight cameras in a ring looking out; every frame is blue above its middle row and green below
const cams = Array.from({ length: 8 }, (_, k) => { const a = k * Math.PI / 4, z = [Math.sin(a), 0, Math.cos(a)], x = [Math.cos(a), 0, -Math.sin(a)], R = [...x, 0, 1, 0, ...z], C = z.map(v => -2 * v); return { R, t: [0, 1, 2].map(i => -(R[3 * i] * C[0] + R[3 * i + 1] * C[1] + R[3 * i + 2] * C[2])) }; });
const w = 40, h = 40, data = new Uint8ClampedArray(4 * w * h); for (let i = 0; i < w * h; i++) data.set(i < w * h / 2 ? [40, 80, 220, 255] : [30, 160, 30, 255], 4 * i);
test('a dome far behind the walk, in the colours the frames saw that way', () => {
  const b = backdrop(cams, [[0, 0, 3]], cams.map(c => ({ ...c, f: 30, cx: 20, cy: 20, w, h, data })), { most: 3000 });
  assert.ok(b.n > 1500 && b.n <= 3000, `${b.n} splats`); assert.ok(b.far >= 20);
  let sky = 0, high = 0; for (let i = 0; i < b.n; i++) { const d = b.data.subarray(16 * i, 16 * i + 16); assert.ok(d.every(Number.isFinite)); if (-d[1] > 0.1 * b.far) { high++; if (d[12] > d[11]) sky++; } }
  assert.ok(high > 500 && sky > 0.99 * high, `${sky} of ${high} blue`);
});
test('too few frames: none', () => assert.equal(backdrop(cams, [], []), null));
