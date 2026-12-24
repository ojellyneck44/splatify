import { test } from 'node:test'; import assert from 'node:assert/strict'; import { sameSize } from '../public/js/ruler.js';
const pic = (w, h, f, blank) => { const b = new Float32Array(w * h * 3), a = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { const v = f((x + 0.5) / w, (y + 0.5) / h), p = y * w + x; a[p * 4 + c] = v; b[p * 3 + c] = blank?.((x + 0.5) / w) ? -1 : v; } return { a, b }; };
const f = (x, y) => 0.5 + 0.4 * Math.sin(x * 20) * Math.cos(y * 14), g = (x, y) => f(x, y) + 0.1;
test('the same fault scores the same at two training sizes, and none scores best', () => {
  const s = [[480, 640], [960, 1280]].map(([w, h]) => sameSize(pic(w, h, g).a, pic(w, h, f).b, w, h, 320));
  assert.ok(Math.abs(s[0].db - 20) < 0.3 && Math.abs(s[0].db - s[1].db) < 0.1 && Math.abs(s[0].ssim - s[1].ssim) < 0.01, JSON.stringify(s));
  const same = pic(480, 640, f); assert.ok(sameSize(same.a, same.b, 480, 640, 320).ssim > 0.999);
});
test('what is left out of the photo is not scored', () => {
  const p = pic(640, 480, f, x => x < 0.5), a = p.a.slice(); for (let y = 0; y < 480; y++) for (let x = 0; x < 320; x++) a[(y * 640 + x) * 4] = 1;
  assert.ok(sameSize(a, p.b, 640, 480, 320).db > 60); assert.equal(sameSize(a, new Float32Array(640 * 480 * 3).fill(-1), 640, 480, 320), null);
});
