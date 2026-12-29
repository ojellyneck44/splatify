import test from 'node:test'; import assert from 'node:assert'; import { palette, plain, plainPalette, onlyFilmed } from '../public/js/palette.js';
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
test('a large splat gets only colours seen on plain surfaces: a pink cup does not let a wall be pink', () => {
  const w = 200, h = 200, rgb = new Float32Array(3 * w * h), pink = [0.62, 0.48, 0.54]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(x > 40 && x < 47 && y > 40 && y < 47 ? pink : beige, 3 * (y * w + x)); // six pixels of cup: more than one in ten thousand, but nowhere plain
  const F = [{ rgb, w }], N = ['f_dc_0', 'f_dc_1', 'f_dc_2', 'scale_0', 'scale_1', 'scale_2'], row = (c, a, b) => [...c.map(v => (v - 0.5) / C0), Math.log(a), Math.log(b), Math.log(0.001)], d = new Float32Array([...row(pink, 0.1, 0.1), ...row(pink, 0.005, 0.005), ...row(pink, 0.1, 0.005), ...row(beige, 0.1, 0.1)]), was = d.slice();
  assert.equal(onlyFilmed(d, 4, 6, N, palette(F), { P: plainPalette(F), over: 0.02 }), 1); const c = [0, 1, 2].map(k => 0.5 + C0 * d[k]); assert.ok(c[2] < c[1] + 0.03 && Math.abs(c[0] + c[1] + c[2] - 1.64) < 1e-5); assert.deepEqual([...d.slice(6)], [...was.slice(6)]); // small ones, thin ones and beige ones stay
  assert.deepEqual(plain([{ rgb, w: undefined }, { rgb: null, w }]).map(f => f.rgb.length), [0, 0]);
});
test('a mauve tint beside grey walls goes, a red sign filmed plainly stays', () => {
  const w = 200, h = 200, rgb = new Float32Array(3 * w * h), red = [0.62, 0.1, 0.12], grey = [0.6, 0.6, 0.6], mauve = [0.63, 0.57, 0.62]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(x > 100 && x < 150 && y > 100 && y < 150 ? red : grey, 3 * (y * w + x));
  const F = [{ rgb, w }], N = ['f_dc_0', 'f_dc_1', 'f_dc_2', 'scale_0', 'scale_1', 'scale_2'], row = c => [...c.map(v => (v - 0.5) / C0), Math.log(0.1), Math.log(0.1), Math.log(0.001)], d = new Float32Array([...row(mauve), ...row(red)]), was = d.slice();
  assert.equal(onlyFilmed(d, 2, 6, N, palette(F), { P: plainPalette(F), over: 0.02 }), 1); assert.ok(Math.abs(d[0] - d[1]) < 0.01 && Math.abs(d[2] - d[1]) < 0.01); assert.deepEqual([...d.slice(6)], [...was.slice(6)]);
});
