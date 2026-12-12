import assert from 'node:assert/strict';
import { isolationBox, insideBox, maskFrames } from '../public/js/isolate.js';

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
// Masks: each camera's frame gets the box's outline. Cameras here are 160 x 120 pixels, focal 120, looking at the middle.
const W = 160, H = 120, camsK = cams.map((k, i) => ({ ...k, imgIdx: i, f: 120, cx: W / 2, cy: H / 2 }));
const frames = camsK.map(() => ({ tw: W, th: H, fw: W, fh: H, rgb: new Float32Array(W * H * 3) }));
assert.equal(maskFrames(frames, camsK, box), 40, 'every placed frame masked');
const f0 = frames[0], at = (x, y) => f0.alpha[y * W + x];
assert.equal(at(W / 2, H / 2 + 10), 255, 'the object (just below the middle of the picture) is inside the outline');
assert.equal(at(2, 2) + at(W - 3, 2), 0, 'the corners are outside it');
assert.ok(f0.emptyFrac > 0.5 && f0.emptyFrac < 0.98, `most of the frame is background (${f0.emptyFrac.toFixed(2)})`);
assert.ok(f0.rgb.some((v, i) => i % 3 === 0 && v === -1), 'a guard ring of no-loss pixels round the outline');
console.log('isolate ok');

// Strays: a dense cluster far out (a distant wall) stays, a lone splat far out goes, anything near the walk stays.
{
  const { strayKeep } = await import('../public/js/isolate.js');
  const pts = [];
  for (let i = 0; i < 200; i++) pts.push([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]); // the scene, within the walk
  for (let i = 0; i < 60; i++) pts.push([5 + 0.2 * Math.random(), 0.2 * Math.random(), 0.2 * Math.random()]); // a wall far out: dense
  pts.push([0, 6, 0], [0, -6, 2]); // two lone strays far out
  pts.push([0.9, 0, 0]); // alone but inside 1.5 x the walk: kept
  const keep = strayKeep(Float32Array.from(pts.flat()), pts.length, 3, 0, [0, 0, 0], 1);
  const n = pts.length;
  assert.equal(keep.slice(0, 260).every(Boolean), true, 'scene and distant wall kept');
  assert.equal(keep[n - 3], 0); assert.equal(keep[n - 2], 0); assert.equal(keep[n - 1], 1);
  console.log('strays ok');
}

// Wisps: near-invisible splats (alpha < 0.025) and faint stretched needles (alpha < 0.07, ratio > 3.8) are dropped;
// solid splats and compact semi-transparent splats stay.
{
  const { wispKeep } = await import('../public/js/isolate.js');
  const names = ['opacity', 'scale_0', 'scale_1', 'scale_2'];
  const logit = a => Math.log(a / (1 - a));
  const data = Float32Array.from([
    logit(0.01), -4, -4, -4,      // too faint -> drop
    logit(0.05), -2, -4, -4,      // faint + ratio exp(2)=7.39 > 3.8 -> drop
    logit(0.05), -4, -4, -4,      // faint but compact (ratio 1) -> keep
    logit(0.25), -2, -4, -4,      // solid needle -> keep
  ]);
  assert.deepEqual(Array.from(wispKeep(data, 4, 4, names)), [0, 0, 1, 1]);
  console.log('wisps ok');
}
