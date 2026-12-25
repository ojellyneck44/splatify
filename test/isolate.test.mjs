import assert from 'node:assert/strict';
import { isolationBox, modelBox, insideBox, maskFrames } from '../public/js/isolate.js';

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

// Wisps: faint splats (alpha < 0.10) and faint stretched needles (alpha < 0.22, ratio > 3.5) are dropped;
// solid splats and compact semi-transparent splats stay.
{
  const { wispKeep } = await import('../public/js/isolate.js');
  const names = ['opacity', 'scale_0', 'scale_1', 'scale_2'];
  const logit = a => Math.log(a / (1 - a));
  const data = Float32Array.from([
    logit(0.05), -4, -4, -4,      // too faint -> drop
    logit(0.16), -2, -4, -4,      // faint + ratio exp(2)=7.39 > 3.5 -> drop
    logit(0.16), -4, -4, -4,      // faint but compact (ratio 1) -> keep
    logit(0.35), -2, -4, -4,      // solid needle -> keep
  ]);
  assert.deepEqual(Array.from(wispKeep(data, 4, 4, names)), [0, 0, 1, 1]);
  console.log('wisps ok');
}

// With cut-outs the box is loose: it reaches under the ground (shoes) and out to held-out hands, but not to the cameras.
{
  const { looseBox } = await import('../public/js/isolate.js'), { withWhole } = await import('../public/js/cutout.js');
  const b = { c: [0, 0, 0], up: [0, 1, 0], plane: -1.4, floor: -1.33, r: 0.7, top: 1.8, reach: 4 }, l = looseBox(b);
  assert.ok(l.floor < b.plane && l.floor > b.plane - 0.2, 'down to just under the ground');
  assert.ok(l.r > 1.5 && l.r <= 0.6 * b.reach, `out to the hands (${l.r.toFixed(2)})`);
  assert.equal(looseBox({ ...b, plane: null, floor: null }).floor, null, 'no floor found: none made up');
  assert.ok(looseBox({ ...b, top: 0, r: 1 }).r < 1.2, 'a shoe keeps about its own footprint');
  const { boxPoints } = await import('../public/js/isolate.js'), ys = boxPoints(l).map(p => p[1]);
  assert.ok(Math.min(...ys) === l.floor && Math.max(...ys) === l.top, 'the carving box reaches the feet and the top');
  // a head crop (20 x 20 of the frame from 40, 10, at twice the size) takes what its whole frame's cut-out has there
  const pim = { tw: 100, th: 80, fw: 100, fh: 80 }, pk = { f: 90, cx: 50, cy: 40 }, pa = new Uint8Array(8000); for (let y = 20; y < 80; y++) for (let x = 0; x < 100; x++) pa[y * 100 + x] = 255;
  const im = { tw: 40, th: 40, fw: 40, fh: 40 }, a = withWhole(new Uint8Array(1600), im, { f: 180, cx: 20, cy: 60 }, pim, pk, pa);
  assert.equal(a[19 * 40 + 5], 0, 'above: still empty'); assert.equal(a[20 * 40 + 5], 255, 'the shirt below is back');
  console.log('loose box and crops ok');
}

// A 3D model's box (modelBox): a person isolated on their own has no floor in the splat, and a dense layer of them (a T-shirt's
// hem) isn't one; with ground all round, the floor is the ground, as before.
{
  const rnd = (s => () => ((s = (s * 16807) % 2147483647) / 2147483647))(7), ring = (n, r, lo, hi) => Array.from({ length: n }, () => { const a = 2 * Math.PI * rnd(), q = r * Math.sqrt(rnd()); return [q * Math.cos(a), lo + (hi - lo) * rnd(), q * Math.sin(a)]; });
  const person = [...ring(3000, 0.25, -0.9, 0.9), ...ring(2500, 0.27, -0.06, -0.03)], saved = { c: [0, 0.1, 0], up: [0, 1, 0], floor: -0.95, r: 0.35, top: 0.85 }, alone = modelBox(saved, cams, person);
  assert.ok(alone.floor + 0.1 < -0.88 && alone.plane == null, `cut at ${alone.floor + 0.1}`);
  const ground = Array.from({ length: 9000 }, () => [5 * rnd() - 2.5, -0.9 + 0.01 * rnd(), 5 * rnd() - 2.5]), on = modelBox(saved, cams, [...ring(3000, 0.25, -0.9, 0.9), ...ground]);
  assert.ok(Math.abs(on.plane + 0.1 + 0.895) < 0.03, `ground at ${on.plane + 0.1}`);
  console.log('model box ok');
}

// Someone standing a little off the middle of the walk is measured from their own middle, not the walk's: the owner's mother came out nearly as
// wide as tall, and so got no close-ups of her head (2026-12-24)
{
  const { headSphere } = await import('../public/js/head.js'), rnd = (s => () => ((s = (s * 16807) % 2147483647) / 2147483647))(11);
  const person = (x, n = 2500) => Array.from({ length: n }, () => { const a = 2 * Math.PI * rnd(), q = 0.22 * Math.sqrt(rnd()); return [x + q * Math.cos(a), -0.3 + 1.7 * rnd(), q * Math.sin(a)]; });
  const mid = isolationBox(cams, [...floor, ...person(0)]), off = isolationBox(cams, [...floor, ...person(0.3)]);
  assert.ok(off.r < 1.25 * mid.r, `off the middle ${off.r.toFixed(2)}, in it ${mid.r.toFixed(2)}`); assert.ok(Math.abs(off.c[0] - 0.3) < 0.08, `middle at ${off.c[0].toFixed(2)}`);
  assert.ok(headSphere(cams, [...floor, ...person(0.3)]), 'and has a head');
  console.log('off the middle ok');
}
