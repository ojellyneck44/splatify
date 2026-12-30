import test from 'node:test'; import assert from 'node:assert/strict'; import { castOf, warm, warmPixels, warmSplats } from '../public/js/skintone.js';
const lin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), many = s => Array(6).fill(s);
test('skin in good light is left alone, whoever it is', () => { for (const s of [[204, 146, 137], [120, 78, 60], [235, 190, 175], [90, 58, 46]]) assert.equal(castOf(many(s)), null); assert.equal(castOf([[191, 149, 158]]), null, 'too few photos'); assert.equal(castOf(many([150, 150, 170])), null, 'not skin'); });
test('cold skin is warmed at the same lightness, and navy blacks go black', () => {
  const cast = castOf(many([191, 149, 158])), c = [191, 149, 158].map(v => v / 255), Y = a => 0.2126 * lin(a[0]) + 0.7152 * lin(a[1]) + 0.0722 * lin(a[2]), y0 = Y(c); warm(c, 0, cast);
  assert.ok(Math.abs(lin(c[2]) / lin(c[1]) - 0.84) < 0.02); assert.ok(Math.abs(Y(c) / y0 - 1) < 0.02);
  const k = [4 / 255, 11 / 255, 28 / 255]; warm(k, 0, cast); assert.ok(255 * (Math.max(...k) - Math.min(...k)) < 10, String(k.map(v => v * 255)));
});
test('a little cold is warmed a little', () => { const g = castOf(many([200, 160, 161])).gain; assert.ok(g[2] / g[1] > 0.9 && g[2] / g[1] < 1, String(g)); });
test('photos and splats come out the same colour', () => {
  const cast = castOf(many([191, 149, 158])), px = Uint8ClampedArray.from([191, 149, 158, 255, 9, 17, 31, 255, 240, 240, 240, 255]), C0 = 0.28209479177387814, names = ['f_dc_0', 'f_dc_1', 'f_dc_2'], d = new Float32Array(9); for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) d[3 * i + k] = (px[4 * i + k] / 255 - 0.5) / C0;
  warmPixels(px, cast); warmSplats(d, 3, 3, names, cast); for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) assert.ok(Math.abs(px[4 * i + k] - 255 * (0.5 + C0 * d[3 * i + k])) < 3, `${i} ${k}: ${px[4 * i + k]} ${255 * (0.5 + C0 * d[3 * i + k])}`);
});
