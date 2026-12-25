import test from 'node:test'; import assert from 'node:assert/strict';
import { tints, retint, evened, tintsOf } from '../public/js/tint.js';

test('frames filmed under a drifting white balance come back to one light', () => {
  const W = 240, H = 240, N = 24, rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7), places = Array.from({ length: 600 }, () => [40 + 150 * rnd(), 40 + 150 * rnd(), 40 + 150 * rnd()]);
  const cast = Array.from({ length: N }, (_, i) => (i >= 10 && i < 14 ? [0.8, 0.95, 1.3] : [1, 1, 1])), frames = cast.map((g, i) => { const rgb = new Uint8ClampedArray(3 * W * H).fill(128), at = []; for (let k = 0; k < 150; k++) { const id = (i * 20 + k) % 600, x = 8 + 16 * (k % 14), y = 8 + 16 * ((k / 14) | 0); at.push([id, x / W, y / H]); for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) for (let c = 0; c < 3; c++) rgb[3 * ((y + b) * W + x + a) + c] = places[id][c] * g[c]; } return { rgb, n: 3, w: W, h: H, at }; });
  const { gain } = tints(frames), r = gain.map((g, i) => (g[0] * cast[i][0]) / (g[2] * cast[i][2])); assert.ok(Math.max(...r) / Math.min(...r) < 1.05, `red against blue within ${Math.max(...r) / Math.min(...r)}`);
  assert.ok(Math.abs(gain[2][0] - 1) < 0.03 && Math.abs(gain[2][2] - 1) < 0.03, 'most of the film stays as it was');
});
test('burnt out white stays white, and places nothing is learnt from stay marked', () => {
  const p = retint(new Uint8ClampedArray([250, 250, 250, 100, 100, 100]), 3, [0.8, 1, 1.2]); assert.deepEqual([...p], [250, 250, 250, 80, 100, 120]);
  const f = { name: 'a', rgb: new Float32Array([-1, 0, 0, 0.4, 0.4, 0.4]) }; evened([f], { a: [0.5, 1, 1.5] }); assert.equal(f.rgb[0], -1); assert.ok(Math.abs(f.rgb[3] - 0.2) < 1e-6 && Math.abs(f.rgb[5] - 0.6) < 1e-6);
});
test('cameras in full-size pixels are read right against smaller copies of the frames, and wrong places change nothing', () => {
  const W = 120, H = 160, rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(5), X = [], col = []; for (let y = 0; y < 16; y++) for (let x = 0; x < 20; x++) { X.push([(x - 9.5) * 0.12, (y - 7.5) * 0.12, 2]); col.push([0, 1, 2].map(() => 0.2 + 0.5 * rnd())); }
  const make = (w0 = 1080, h0 = 1440) => { const names = Array.from({ length: 12 }, (_, i) => `f${i}`), R = [1, 0, 0, 0, 1, 0, 0, 0, 1], cams = names.map((name, i) => ({ name, R, t: [0.05 * (i % 4), 0, 0], fx: 900, fy: 900, cx: 540, cy: 720, w: w0, h: h0 })), g = i => (i > 8 ? [0.8, 1, 1.25] : [1, 1, 1]);
    const frames = names.map((name, i) => { const rgb = new Float32Array(3 * W * H).fill(0.5); X.forEach((p, q) => { const x = Math.round((900 * (p[0] + cams[i].t[0]) / 2 + 540) / 9), y = Math.round((900 * p[1] / 2 + 720) / 9); for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const u = x + a, v = y + b; if (u >= 0 && v >= 0 && u < W && v < H) for (let k = 0; k < 3; k++) rgb[3 * (v * W + u) + k] = col[q][k] * g(i)[k]; } }); return { name, rgb, fw: 360, fh: 480, tw: W, th: H }; }); return tintsOf(frames, cams, X.map(p => ({ X: p, v: names }))); };
  const r = make(); assert.ok(r, 'evened'); assert.ok(Math.abs(r.by.f10[0] / r.by.f1[0] - 1.25) < 0.05 && Math.abs(r.by.f10[2] / r.by.f1[2] - 0.8) < 0.05); assert.equal(make(700, 900), null, 'the wrong size is refused');
});
