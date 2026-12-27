import assert from 'node:assert/strict'; import { skyFill } from '../public/js/sky-fill.js';
// a dome filmed up to 35 degrees, blue on one side and grey on the other, with a brown body in the middle
const at = [], rgb = []; for (let el = -5; el < 35; el += 2) for (let az = 0; az < 360; az += 2) { const e = el * Math.PI / 180, a = az * Math.PI / 180; at.push(50 * Math.cos(e) * Math.cos(a), 50 * Math.sin(e), 50 * Math.cos(e) * Math.sin(a)); rgb.push(...(az < 180 ? [0.2, 0.4, 0.9] : [0.6, 0.6, 0.6])); }
for (let i = 0; i < 500; i++) { at.push(0.01 * i, 1, 0); rgb.push(0.5, 0.2, 0.1); }
const s = { n: at.length / 3, pos: Float32Array.from(at), rgb: Float32Array.from(rgb), alpha: new Float32Array(at.length / 3).fill(0.9) }, f = skyFill(s, { c: [0, 0, 0], from: 40, up: [0, 1, 0] });
assert.ok(f.at.every(p => Math.hypot(...p) > 50), 'behind what was filmed'); assert.ok(f.at.some(p => p[1] > 0.99 * Math.hypot(...p)), 'up to the top');
const top = f.rgb.at(-1); assert.ok(top[2] > 0.65 && top[2] < 0.85 && top[0] > 0.3 && top[0] < 0.5, 'the top is a blend of both sides'); assert.ok(f.rgb.every(c => c.every(v => v >= 0.19 && v <= 0.91)), 'no colour that was not there');
assert.equal(skyFill({ ...s, pos: s.pos.map(v => v / 10) }, { c: [0, 0, 0], from: 40, up: [0, 1, 0] }), null, 'no backdrop, nothing added'); console.log('skyfill ok');
