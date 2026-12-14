// js/prune.js: keeps the matches one camera move explains, throws out the rest, and whole pairs with nothing in common.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { pruneMatches } from '../public/js/prune.js';
let seed = 1; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647, W = 1000, H = 1600, f = 1400;
function scene(n, bad, { flat = false } = {}) {
  const c = Math.cos(0.15), s = Math.sin(0.15), ka = new Float32Array(6 * n), kb = new Float32Array(6 * n), see = (X, Y, Z) => [f * X / Z + W / 2, f * Y / Z + H / 2], b = (X, Y, Z) => see(c * X + s * Z - 0.6, Y + 0.02, -s * X + c * Z + 0.1);
  for (let i = 0; i < n; i++) { const X = 1.4 * rand() - 0.7, Y = 2 * rand() - 1, Z = flat ? 4 + 0.3 * X : 3 + 2 * rand(), e = 0.004, p = see(X, Y, Z), q = b(X, Y, Z), px = see(X + e, Y, Z), py = see(X, Y + e, Z), qx = b(X + e, Y, Z), qy = b(X, Y + e, Z), j = () => rand() - 0.5;
    ka.set([p[0] + j(), p[1] + j(), px[0] - p[0], py[0] - p[0], px[1] - p[1], py[1] - p[1]], 6 * i); kb.set(i < bad ? [W * rand(), H * rand(), 2 * rand(), 0, 0, 2 * rand()] : [q[0] + j(), q[1] + j(), qx[0] - q[0], qy[0] - q[0], qx[1] - q[1], qy[1] - q[1]], 6 * i); }
  const id = Uint32Array.from({ length: n }, (_, i) => i); return pruneMatches(ka, kb, id, id, { width: W, height: H, rand });
}
test('half or most of the matches wrong: the right ones stay, nearly all the wrong ones go', () => { for (const bad of [0, 200, 280]) { const k = scene(400, bad), right = k.filter(i => i >= bad).length; assert.ok(right > 0.97 * (400 - bad), `${bad}: kept ${right} of ${400 - bad}`); assert.ok(k.length - right < 0.12 * bad + 1, `${bad}: ${k.length - right} wrong ones left`); } });
test('a flat wall keeps its matches too', () => { const k = scene(400, 150, { flat: true }); assert.ok(k.filter(i => i >= 150).length > 0.95 * 250); });
test('frames with nothing in common: the pair goes', () => { let gone = 0; for (let i = 0; i < 20; i++) gone += !scene([16, 40, 120, 300][i % 4], [16, 40, 120, 300][i % 4]).length; assert.ok(gone >= 16, `${gone} of 20`); assert.equal(scene(10, 0).length, 0); });
test('a quarter right is still found', () => { let ok = 0; for (let i = 0; i < 10; i++) ok += scene(200, 150).filter(i => i >= 150).length > 40; assert.ok(ok >= 9, `${ok} of 10`); });
import { straightKeypoints } from '../public/js/colmap.js';
test('a feature found on the film frame lands where the straightened frame shows it', () => {
  const lens = { f: 1400, k1: 0.04 }, size = { width: W, height: H }, X = 180, Y = 260, u = (X - 500) / 1400, v = (Y - 800) / 1400, k = 1 + 0.04 * (u * u + v * v), kp = new Float32Array([u * k * 1400 + 500, v * k * 1400 + 800, 3, 0, 0, 3]), o = straightKeypoints(kp, size, lens);
  assert.ok(Math.hypot(o[0] - X, o[1] - Y) < 0.01, `${o}`); assert.ok(Math.abs(o[2] - 3) < 0.15 && Math.abs(o[5] - 3) < 0.15);
});
import { explained } from '../public/js/prune.js';
test('cameras that are right explain their matches; one turned wrongly doesn’t', () => {
  const cam = (y, t) => ({ registered: true, R: [Math.cos(y), 0, Math.sin(y), 0, 1, 0, -Math.sin(y), 0, Math.cos(y)], t }), im = [cam(0, [0, 0, 0]), cam(0.15, [-0.6, 0.02, 0.1])], camera = { focal: f, cx: 0, cy: 0 }, n = 200, k = [new Float32Array(6 * n), new Float32Array(6 * n)], id = Uint32Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < n; i++) { const X = [1.4 * rand() - 0.7, 2 * rand() - 1, 3 + 2 * rand()]; im.forEach(({ R, t }, c) => { const p = [0, 1, 2].map(a => R[3 * a] * X[0] + R[3 * a + 1] * X[1] + R[3 * a + 2] * X[2] + t[a]); k[c].set([f * p[0] / p[2], f * p[1] / p[2]], 6 * i); }); }
  const F = k.map(keypoints => ({ keypoints })), M = [{ a: 0, b: 1, ia: id, ib: id }]; assert.ok(explained({ images: im, camera }, F, M) > 0.99); assert.ok(explained({ images: [im[0], cam(0.15, [0.1, -0.6, 0.1])], camera }, F, M) < 0.3); assert.equal(explained({ images: [im[0], { registered: false }], camera }, F, M), 0);
});
