import assert from 'node:assert/strict';
import { isolationBox, insideBox } from '../public/js/isolate.js';

// A made-up capture: 40 cameras walking a circle (radius 3, at height 0.6) round a small box on a floor, all looking
// at its middle; a floor that runs under everything, and a wall all round at radius 6. World up is +y.
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const cams = Array.from({ length: 40 }, (_, i) => {
  const a = i / 40 * 2 * Math.PI, C = [3 * Math.cos(a), 0.6, 3 * Math.sin(a)];
  const z = norm([0 - C[0], 0.1 - C[1], 0 - C[2]]), x = norm(cross([0, -1, 0], z)), y = cross(z, x); // OpenCV: y down
  const R = [...x, ...y, ...z], t = [0, 1, 2].map(k => -(R[k * 3] * C[0] + R[k * 3 + 1] * C[1] + R[k * 3 + 2] * C[2]));
  return { R, t };
});
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const floor = Array.from({ length: 1500 }, () => { const r = 4 * Math.sqrt(rnd()), a = rnd() * 2 * Math.PI; return [r * Math.cos(a), -0.3 + 0.004 * (rnd() - 0.5), r * Math.sin(a)]; });
const object = Array.from({ length: 600 }, () => [0.4 * (rnd() - 0.5), -0.3 + 0.7 * rnd(), 0.4 * (rnd() - 0.5)]);
const wall = Array.from({ length: 400 }, () => { const a = rnd() * 2 * Math.PI; return [6 * Math.cos(a), -0.3 + 2 * rnd(), 6 * Math.sin(a)]; });
// and another, smaller thing standing on the floor a little way off (inside the cameras' circle)
const clutter = Array.from({ length: 200 }, () => [1.3 + 0.2 * (rnd() - 0.5), -0.3 + 0.3 * rnd(), 0.6 + 0.2 * (rnd() - 0.5)]);
const box = isolationBox(cams, [...floor, ...object, ...wall, ...clutter]);
assert.ok(box, 'a box');
assert.ok(box.floor != null, 'found the floor');
const keep = pts => { const xyz = Float32Array.from(pts.flat()); return insideBox(box, xyz, pts.length).reduce((a, b) => a + b, 0) / pts.length; };
assert.ok(keep(object) > 0.85, `keeps the object (${keep(object).toFixed(2)})`);
assert.ok(keep(floor) < 0.02, `drops the floor (${keep(floor).toFixed(3)})`);
assert.equal(keep(wall), 0, 'drops the wall');
assert.equal(keep(clutter), 0, 'drops the other thing on the floor');
assert.ok(box.r < 0.45, `the footprint fits the object (${box.r.toFixed(2)})`);
assert.equal(isolationBox(cams.slice(0, 3), object), null, 'too few cameras: no isolation');
console.log('isolate ok');
