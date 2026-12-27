import assert from 'node:assert/strict';
import { cameraView } from '../mac/view.mjs';
import { skyHeight, farBehind, offGround } from '../public/js/viewer-controls.js';

// Four identity-rotation cameras can't converge, so the target falls back to a point ahead of them.
// Then a ring of cameras at radius 4 all looking at the origin should give a target near (0,0,0).
const line = (i, q, t) => `${i} ${q.join(' ')} ${t.join(' ')} 1 ${String(i).padStart(4, '0')}.jpg\n\n`;
let txt = '';
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2;
  // Camera at (4cos a, 0, 4sin a) looking at origin; rotation about world Y by angle θ.
  const C = [4 * Math.cos(a), 0, 4 * Math.sin(a)], th = -a - Math.PI / 2;
  const q = [Math.cos(th / 2), 0, Math.sin(th / 2), 0];
  const R = [[Math.cos(th), 0, Math.sin(th)], [0, 1, 0], [-Math.sin(th), 0, Math.cos(th)]];
  const t = R.map(r => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2]));
  txt += line(i + 1, q, t);
}
const v = cameraView(txt);
assert.equal(v.registered, 8);
assert.ok(Math.hypot(...v.target) < 1e-3, `target ${v.target}`);
assert.ok(Math.abs(Math.abs(v.up[1]) - 1) < 1e-3, `up ${v.up}`);
assert.equal(cameraView('').registered, 0);
console.log('view ok');

// Cameras on a ring, tilted 50° down at an object on the floor (y is down, as in COLMAP), with the points they see:
// up must still come out as the floor's normal (-y), and the target at the object, not where the tilted sight lines cross.
{
  const qmul = ([a1, b1, c1, d1], [a2, b2, c2, d2]) => [a1 * a2 - b1 * b2 - c1 * c2 - d1 * d2, a1 * b2 + b1 * a2 + c1 * d2 - d1 * c2, a1 * c2 - b1 * d2 + c1 * a2 + d1 * b2, a1 * d2 + b1 * c2 - c1 * b2 + d1 * a2];
  const rotq = ([w, x, y, z]) => [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]];
  const pitch = 50 * Math.PI / 180, ring = 3, height = -ring * Math.tan(pitch); // cameras above the object (y is down), looking 50° down at it
  let imgs = '', pts = '1 0 0 0 0 0 0 0\n2 0.05 0 0 0 0 0 0\n3 0 0 0.05 0 0 0 0\n4 -0.05 0 0 0 0 0 0\n5 0 0 -0.05 0 0 0 0\n';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, C = [ring * Math.cos(a), height, ring * Math.sin(a)], th = Math.PI / 2 + a;
    const q = qmul([Math.cos(pitch / 2), Math.sin(pitch / 2), 0, 0], [Math.cos(th / 2), 0, Math.sin(th / 2), 0]), R = rotq(q);
    const t = R.map(r => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2]));
    imgs += `${i + 1} ${q.join(' ')} ${t.join(' ')} 1 ${String(i).padStart(4, '0')}.jpg\n0 0 1 0 0 2 0 0 3 0 0 4 0 0 5\n`;
  }
  const v = cameraView(imgs, pts);
  assert.ok(v.up[1] < -0.99, `up should be -y, got ${v.up}`);
  assert.ok(Math.hypot(...v.target) < 0.2, `target should be at the object, got ${v.target}`);
  // the sky line: the cameras' height along up (they sit at y = height, up is -y)
  assert.ok(Math.abs(v.sky - -height) < 1e-3, `sky ${v.sky}`);
  assert.equal(skyHeight(v), v.sky);
  console.log('tilted view ok');
}

// skyHeight from a phone view: the highest camera, or the subject's top when that is higher
{
  const cam = y => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, -y, 0] }), up = [0, 1, 0];
  assert.equal(skyHeight({ up, cams: [cam(1), cam(1.5)] }), 1.5);
  assert.equal(skyHeight({ up, cams: [cam(1)], box: { c: [0, 1, 0], top: 0.8 } }), 1.8);
  // one camera held overhead doesn't lift the line: the upper quartile of five
  assert.equal(skyHeight({ up, cams: [cam(1), cam(1), cam(1.2), cam(1.4), cam(3)], box: { c: [0, 0, 0], top: 1 } }), 1.4);
  assert.equal(skyHeight({ up }), null);
  console.log('sky height ok');
}

// walkRing: cameras on a circle of radius 2 round (1, 0, 0), at two heights: middle (1, h, 0), radius 2
{
  const { walkRing } = await import('../public/js/viewer-controls.js');
  const cams = Array.from({ length: 12 }, (_, k) => { const a = k / 12 * 2 * Math.PI, C = [1 + 2 * Math.cos(a), k % 2 ? -1 : -1.4, 2 * Math.sin(a)]; return { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: C.map(v => -v) }; });
  const r = walkRing({ up: [0, -1, 0], cams });
  assert.ok(Math.abs(r.c[0] - 1) < 1e-6 && Math.abs(r.c[2]) < 1e-6 && Math.abs(r.r - 2) < 1e-6, JSON.stringify(r));
  assert.equal(walkRing({ up: [0, -1, 0] }), null);
  console.log('walk ring ok');
}

// The backdrop stays put inside the walk, follows the eye outside it and never goes away
{ const I = [1, 0, 0, 0, 1, 0, 0, 0, 1], cams = Array.from({ length: 8 }, (_, i) => ({ R: I, t: [-2 * Math.cos(i * Math.PI / 4), 0, -2 * Math.sin(i * Math.PI / 4)] })), far = farBehind({ cams });
  assert.ok(Math.abs(far.from - 17) < 1e-6 && far.along([1.5, 0, 0]).every(v => Math.abs(v) < 1e-9) && Math.abs(far.along([4, 0, 0])[0] - 2) < 1e-6 && Math.abs(far.along([2000, 0, 0])[0] - 1998) < 1e-6 && far.melt([1.9, 0, 0]).every(v => v === 0) && far.melt([7, 0, 0]).every(v => v === 1)); assert.equal(farBehind({ cams: cams.slice(0, 4) }), null); }
// the eye never goes under the ground: slides in first, then stops
{ const under = ({ el, dist }, h) => dist * Math.sin(-el) > h + 1e-9, a = offGround(1, -0.3, 4), b = offGround(1, -1.2, 4); assert.deepEqual(offGround(1, -0.2, 4), { el: -0.2, dist: 4 }); assert.deepEqual(offGround(1, 0.5, 4), { el: 0.5, dist: 4 }); assert.deepEqual(offGround(0, -1, 4), { el: -1, dist: 4 });
  assert.ok(!under(a, 1) && a.el === -0.3 && a.dist < 4 && a.dist > 2.4); assert.ok(!under(b, 1) && Math.abs(b.dist - 2.4) < 1e-9 && b.el > -1.2); }
