// The planted ground (js/floor.js): a sloping floor with a bare ring gets that ring back in the floor's own colour, and
// nothing where the frames disagree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitGround, bareSpots, colourSpots } from '../public/js/floor.js';

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => a.map(v => v / Math.hypot(...a));
const slope = (x, z) => 0.06 * x; // y up here; the floor rises along x
let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const cams = Array.from({ length: 40 }, (_, i) => { const a = i * Math.PI / 20, C = [3 * Math.cos(a), 1.5, 3 * Math.sin(a)], z = unit([-C[0], -0.75, -C[2]]), x = unit(cross(z, [0, 1, 0])), y = cross(z, x), R = [...x, ...y, ...z]; return { R, t: [0, 3, 6].map(k => -dot(R.slice(k, k + 3), C)), f: 260, cx: 160, cy: 240 }; });
const pts = []; for (let i = 0; i < 1500; i++) { const r = 4.5 * Math.sqrt(rnd()), a = 6.28 * rnd(); if (r > 2.2 && r < 3.6) continue; pts.push([r * Math.cos(a), slope(r * Math.cos(a)) + 0.01 * (rnd() - 0.5), r * Math.sin(a)]); }
for (let i = 0; i < 900; i++) { const a = 6.28 * rnd(); pts.push([0.25 * Math.cos(a), 0.05 + 1.7 * rnd(), 0.25 * Math.sin(a)]); } // a person in the middle

test('the plane is found on a slope, and the bare ring is bare', () => {
  const g = fitGround(cams, pts); assert.ok(g);
  const tilt = Math.acos(g.n[1]) * 180 / Math.PI; assert.ok(Math.abs(tilt - Math.atan(0.06) * 180 / Math.PI) < 0.6, `tilt ${tilt}`);
  const ring = bareSpots(g).filter(p => { const r = Math.hypot(p[0], p[2]); return r > 2.5 && r < 3.3; }); assert.ok(ring.length > 500);
  for (const p of ring) assert.ok(Math.abs(p[1] - slope(p[0])) < 0.04);
});
test('spots take the colour the frames saw; where they disagree, none', () => {
  const g = fitGround(cams, pts), spots = bareSpots(g);
  const view = paint => cams.map((c, k) => { const w = 320, h = 480, data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < data.length; i += 4) data.set(paint(k), i); return { ...c, w, h, data }; });
  const grey = colourSpots(g, spots, view(() => [120, 118, 110, 255])); assert.ok(grey.length > 0.5 * spots.length); assert.ok(Math.abs(grey[0].rgb[0] - 120 / 255) < 1e-6);
  assert.equal(colourSpots(g, spots, view(k => (k % 2 ? [250, 250, 250, 255] : [10, 10, 10, 255]))).length, 0);
});
