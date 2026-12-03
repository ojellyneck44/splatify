import test from 'node:test';
import assert from 'node:assert/strict';
import { plainHlg, undoPixels } from '../public/js/hdr.js';

test('the table matches the curve within a level', () => {
  const d = new Uint8ClampedArray(4 * 500); for (let i = 0; i < d.length; i++) d[i] = (i * 7919) % 256;
  const want = []; for (let p = 0; p < d.length; p += 4) want.push(plainHlg(d[p] / 255, d[p + 1] / 255, d[p + 2] / 255));
  undoPixels(d);
  want.forEach((o, k) => o.forEach((v, c) => assert.ok(Math.abs(255 * v - d[4 * k + c]) <= 1.5, `${k} ${c}`)));
});

test("Chrome's dark warm grey comes back to the iPhone's", () => {
  const o = plainHlg(117 / 255, 102 / 255, 85 / 255).map(v => Math.round(255 * v)); // means of the same frame, Chrome vs iPhone 125/121/105
  assert.ok(o[1] > 110 && o[2] > 95 && o[0] > o[2], o.join('/'));
});
