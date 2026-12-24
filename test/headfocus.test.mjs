// A head against plain sky, or in shadow, isn't a blurred one (head.js focusOf); a smeared one is.
import assert from 'node:assert'; import { focusOf } from '../public/js/head.js';
const W = 160, H = 160; let s = 1; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, noise = Array.from({ length: W * H }, rnd);
const mean = (x, y, r) => { let t = 0, n = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { t += noise[((y + j + H) % H) * W + (x + i + W) % W]; n++; } return t / n; };
const hair = Float32Array.from(noise, (_, i) => 255 * (0.5 * mean(i % W, i / W | 0, 1) + 0.5 * mean(i % W, i / W | 0, 4)));
const sky = hair.map((v, i) => ((i % W - W / 2) ** 2 + ((i / W | 0) - H / 2) ** 2 < (0.34 * W) ** 2 ? v : 200)), dark = sky.map(v => 0.3 * v);
const smeared = hair.map((_, i) => { let t = 0; for (let k = -3; k <= 3; k++) t += hair[(i / W | 0) * W + (i % W + k + W) % W]; return t / 7; });
const base = focusOf(hair, W, H);
assert.ok(Math.abs(focusOf(sky, W, H) / base - 1) < 0.05, 'plain sky behind'); assert.ok(Math.abs(focusOf(dark, W, H) / base - 1) < 0.05, 'in shadow');
assert.ok(focusOf(smeared, W, H) < 0.82 * base, 'smeared'); assert.equal(focusOf(new Float32Array(W * H), W, H), 0);
console.log('headfocus ok');
