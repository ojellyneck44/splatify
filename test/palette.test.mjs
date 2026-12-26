import test from 'node:test'; import assert from 'node:assert'; import { palette, onlyFilmed } from '../public/js/palette.js';
const C0 = 0.28209479177387814, names = ['x', 'f_dc_0', 'f_dc_1', 'f_dc_2'], fill = c => Float32Array.from({ length: 6000 }, (_, i) => c[i % 3]);
const run = (cols, P) => { const d = new Float32Array(cols.flatMap(c => [7, ...c.map(v => (v - 0.5) / C0)])), n = onlyFilmed(d, cols.length, 4, names, P); return { n, d, out: cols.map((_, i) => [1, 2, 3].map(k => 0.5 + C0 * d[4 * i + k])) }; };
const beige = [0.62, 0.58, 0.52], blue = [0.1, 0.2, 0.45];
test('purple and green over a beige wall turn beige, as bright as they were; filmed colours stay to the bit', () => {
  const P = palette([{ rgb: fill(beige) }, { rgb: fill(blue) }, { rgb: null }]), cols = [[0.75, 0.4, 0.7], [0.5, 0.75, 0.4], beige, blue], { n, d, out } = run(cols, P);
  assert.equal(n, 2); for (const i of [0, 1]) { assert.ok(Math.abs(out[i][0] - out[i][1]) < 0.12 && Math.abs(out[i][2] - out[i][1]) < 0.12); assert.ok(Math.abs(out[i][0] + out[i][1] + out[i][2] - cols[i][0] - cols[i][1] - cols[i][2]) < 1e-5); }
  assert.deepEqual([...d.slice(8)], [...new Float32Array([beige, blue].flatMap(c => [7, ...c.map(v => (v - 0.5) / C0)]))]); assert.equal(d[0], 7);
});
test('brighter than anything filmed goes by the brightest filmed; parts not learnt from and missing frames count for nothing', () => {
  const P = palette([{ rgb: fill(beige) }]); assert.equal(run([[1, 0.85, 1]], P).n, 1); assert.equal(run([[0.97, 0.95, 0.92]], P).n, 0);
  assert.equal(palette([{ rgb: null }]), null); assert.equal(palette([{ rgb: new Float32Array(9000).fill(-1) }]), null);
});
