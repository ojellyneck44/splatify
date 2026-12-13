import assert from 'node:assert/strict'; import { emptyAir } from '../public/js/air.js';
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const cams = Array.from({ length: 40 }, (_, i) => { const a = i / 40 * 2 * Math.PI, C = [3 * Math.cos(a), 1.4, 3 * Math.sin(a)], z = norm([-C[0], -0.4, -C[2]]), x = norm(cross([0, -1, 0], z)), y = cross(z, x), R = [...x, ...y, ...z]; return { R, t: [0, 1, 2].map(k => -(R[3 * k] * C[0] + R[3 * k + 1] * C[1] + R[3 * k + 2] * C[2])) }; });
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const floor = Array.from({ length: 1500 }, () => { const r = 4 * Math.sqrt(rnd()), a = 6.283 * rnd(); return [r * Math.cos(a), 0.004 * rnd(), r * Math.sin(a)]; }), body = Array.from({ length: 900 }, () => [0.4 * (rnd() - 0.5), 1.8 * rnd(), 0.3 * (rnd() - 0.5)]);
const branch = Array.from({ length: 60 }, () => [1 + 0.1 * rnd(), 2.6 + 0.1 * rnd(), 0.1 * rnd()]), air = emptyAir(cams, [...floor, ...body]), with_ = emptyAir(cams, [...floor, ...body, ...branch]);
assert.ok(air(0, 2.2, 0), 'the sky stuck over the head'); assert.ok(!air(0, 1.85, 0), 'the hair stays'); assert.ok(!air(0, 1, 0), 'and the body'); assert.ok(!air(8, 3, 0), 'the sky far off stays');
assert.ok(air(1.05, 2.65, 0.05) && !with_(1.05, 2.65, 0.05), 'a branch overhead, with points measured on it, stays'); assert.equal(emptyAir(cams.slice(0, 3), body), null);
console.log('air ok');
