import assert from 'node:assert/strict'; import { skyFill, OUT } from '../public/js/sky-fill.js';
// a dome filmed up to 35 degrees, blue on one side and grey on the other; green ground out to 5; a fence on part of the blue side hiding a pink smear
const at = [], rgb = [], scale = [], add = (p, c, s) => { at.push(...p); rgb.push(...c); scale.push(s, s, s); }, R = Math.PI / 180, dir = (el, az, r) => [r * Math.cos(el * R) * Math.cos(az * R), r * Math.sin(el * R), r * Math.cos(el * R) * Math.sin(az * R)];
for (let el = -5; el < 35; el += 2) for (let az = 0; az < 360; az += 2) add(dir(el, az, 50), az > 60 && az < 100 && el < 12 ? [1, 0, 0.8] : az < 180 ? [0.2, 0.4, 0.9] : [0.6, 0.6, 0.6], 1);
for (let el = -60; el < -8; el += 2) for (let az = 0; az < 360; az += 2) add(dir(el, az, 2 / Math.sin(-el * R)), [0.2, 0.5, 0.1], 0.3);
for (let el = -8; el < 14; el += 1) for (let az = 56; az < 104; az += 1) add(dir(el, az, 5), [0.4, 0.2, 0.1], 0.1);
const s = { n: at.length / 3, pos: Float32Array.from(at), rgb: Float32Array.from(rgb), scale: Float32Array.from(scale), alpha: new Float32Array(at.length / 3).fill(0.9) }, o = { c: [0, 0, 0], from: 40, walk: 1.5, up: [0, 1, 0] }, f = skyFill(s, o), near = d => f.rgb[f.at.reduce((b, p, i) => { const q = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; return q > b[0] ? [q, i] : b; }, [-Infinity, 0])[1]];
assert.ok(f.at.every(p => Math.abs(Math.hypot(...p) - OUT * 40) < 1e-3), 'behind everything, on every side'); assert.ok(near([0, 1, 0]) && f.at.some(p => p[1] > 0.99 * OUT * 40) && f.at.some(p => p[1] < -0.99 * OUT * 40), 'top to bottom');
const top = near([0, 1, 0]), low = near([0, -1, 0]), hid = near(dir(4, 80, 1)); assert.ok(top[2] > 0.65 && top[2] < 0.85 && top[0] > 0.3 && top[0] < 0.5, 'the top is a blend of both sides'); assert.ok(low[1] > low[0] && low[1] > low[2], 'the ground colour below');
assert.ok(hid[0] < 0.45, 'what the fence hid takes no part'); assert.ok(f.rgb.every(c => c.every(v => v >= 0 && v <= 0.95)));
assert.equal(skyFill({ ...s, pos: s.pos.map(v => v / 10) }, o), null, 'no backdrop, nothing added'); console.log('skyfill ok');
