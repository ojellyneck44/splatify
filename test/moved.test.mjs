// A subject that moved between laps (js/moved.js): told apart from one that stood still, and the lap it's learnt from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { movement, bestLap } from '../public/js/moved.js';
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => a.map(v => v / Math.hypot(...a));
const look = (C, T) => { const z = unit(T.map((v, i) => v - C[i])), x = unit(cross(z, [0, 1, 0])), y = cross(z, x), R = [...x, ...y, ...z]; return { R, t: [0, 3, 6].map(k => -dot(R.slice(k, k + 3), C)), f: 800, cx: 450, cy: 800 }; };
let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const lap = (n, h, d) => Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * i / n; return look([d * Math.cos(a), h, d * Math.sin(a)], [0, 0.9, 0]); });
const cams = [...lap(40, 3, 1.8), ...lap(40, 1.4, 3), ...lap(40, 2.6, 3)], box = { c: [0, 0.9, 0], up: [0, 1, 0], floor: -0.9, top: 0.9, r: 0.35 };
const body = Array.from({ length: 150 }, () => { const a = 6.28 * rnd(); return [0.2 * Math.cos(a), 0.1 + 1.2 * rnd(), 0.2 * Math.sin(a)]; }), far = Array.from({ length: 300 }, () => { const a = 6.28 * rnd(); return [7 * Math.cos(a), 3 * rnd(), 7 * Math.sin(a)]; });
const run = shift => {
  const features = cams.map((k, i) => ({ keypoints: new Float32Array([...body.map(p => (i >= 40 ? [p[0] + shift, p[1], p[2] + shift] : p)), ...far].flatMap(X => { const q = [0, 3, 6].map((r, j) => dot(k.R.slice(r, r + 3), X) + k.t[j]); return [800 * q[0] / q[2] + 450, 800 * q[1] / q[2] + 800, 1, 0, 0, 1]; })) }));
  const all = Uint32Array.from({ length: 450 }, (_, i) => i), front = (k, X) => dot(k.R.slice(6), X) + k.t[2] > 0.1, matches = [];
  for (const [a, b] of [[0, 1], [5, 8], [50, 52], [2, 44], [10, 51], [20, 62], [30, 70]]) { const ok = all.filter(i => i < 150 || (front(cams[a], far[i - 150]) && front(cams[b], far[i - 150]))); matches.push({ a, b, ia: ok, ib: ok }); }
  return movement({ matches, features, cams, K: { f: 800, cx: 450, cy: 800 }, box });
};
test('still: matches between laps fit on the subject too; moved 4 cm: there they don\'t, round it they do', () => {
  const still = run(0), moved = run(0.04);
  assert.ok(still.subject > 0.97 && still.around > 0.97, JSON.stringify(still));
  assert.ok(moved.subject < 0.4 && moved.around > 0.97 && moved.subjectNear > 0.97, JSON.stringify(moved));
});
test('the lap learnt from is the level one that sees the whole subject', () => { const b = bestLap(cams, box); assert.ok(b.from >= 36 && b.to <= 84, JSON.stringify(b)); });
