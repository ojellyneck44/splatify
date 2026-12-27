// js/texture.js evenLight: pictures round a subject lit from one side come out evened; evenly lit ones are left alone.
import test from 'node:test'; import assert from 'node:assert/strict';
import { evenLight } from '../public/js/texture.js';

const ring = level => Array.from({ length: 16 }, (_, k) => {
  const th = 2 * Math.PI * k / 16, n = 400, rgb = new Float32Array(3 * n).fill(level(th)), depth = new Float32Array(n).fill(2);
  return { C: [2 * Math.cos(th), 0, 2 * Math.sin(th)], rgb, depth, th };
});
const lum = q => q.rgb[0];

test('for a print, the shaded side is lifted to the lit side', () => {
  const pics = ring(th => 0.45 * Math.exp(0.3 * Math.cos(th))); // front 0.61, back 0.33
  const r = evenLight(pics, [0, -1, 0], [0, 0, 0], 1);
  assert.ok(r && r.before > 1.7, JSON.stringify(r));
  const L = pics.map(lum); assert.ok(Math.max(...L) / Math.min(...L) < 1.05, L.join(' '));
  assert.ok(Math.abs(Math.max(...L) - 0.45 * Math.exp(0.3)) < 0.01); // the lit side is not darkened
});

test('otherwise all sides meet a little over their average', () => {
  const pics = ring(th => 0.45 * Math.exp(0.3 * Math.cos(th))); evenLight(pics, [0, -1, 0], [0, 0, 0]);
  for (const q of pics) assert.ok(Math.abs(lum(q) - 0.45 * Math.exp(0.09)) < 0.01, `${lum(q)}`);
});

test('near white, light and dark stay apart', () => {
  const pics = ring(th => 0.7 * Math.exp(0.3 * Math.cos(th))), back = pics[8]; back.rgb[3] = back.rgb[4] = back.rgb[5] = 0.6; evenLight(pics, [0, -1, 0], [0, 0, 0], 1);
  assert.ok(back.rgb[3] > back.rgb[0] && back.rgb[3] < 1, `${back.rgb[0]} ${back.rgb[3]}`);
});

test('even light is left alone', () => {
  const pics = ring(th => 0.5 + 0.02 * Math.cos(3 * th));
  assert.equal(evenLight(pics, [0, -1, 0], [0, 0, 0]), null);
  assert.ok(pics.every(q => Math.abs(lum(q) - (0.5 + 0.02 * Math.cos(3 * q.th))) < 1e-6));
});

test('a side in the shade that is bluer too comes to the sunny side\'s colour; bluer on the bright side is left, as are clothes of another colour', () => {
  const grey = (way, base = [0.5, 0.5, 0.5]) => { const pics = ring(() => 0.5); for (const q of pics) for (let i = 0; i < q.rgb.length; i++) q.rgb[i] = base[i % 3] * Math.exp(0.12 * Math.cos(q.th) - way * [0.05, 0, -0.05][i % 3] * (1 - Math.cos(q.th))); return pics; }, blue = q => q.rgb[2] / q.rgb[0];
  const a = grey(1); assert.ok(blue(a[8]) > 1.2); const r = evenLight(a, [0, -1, 0], [0, 0, 0]); assert.ok(r.blue > 0.15 && Math.abs(blue(a[8]) - 1) < 0.03 && Math.abs(blue(a[0]) - 1) < 0.01, JSON.stringify([r, blue(a[8]), blue(a[0])]));
  const b = grey(-1); assert.equal(evenLight(b, [0, -1, 0], [0, 0, 0]).blue, 0);
  const red = grey(1, [0.6, 0.2, 0.2]); assert.equal(evenLight(red, [0, -1, 0], [0, 0, 0]).blue, 0);
});
