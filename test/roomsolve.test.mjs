// js/roomsolve.js on a made-up room: points on the walls of a 6 x 2.6 x 5 m box, a camera that walks and then turns in place
// (the stretch COLMAP's mapper could never place), exact depth. Every camera must come back where it was.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as geom from '../public/vendor/splatjs-a84620c/sfm/geometry.js';
import { roomSolve, seesFloor } from '../public/js/roomsolve.js';

test('every frame placed, turning in place included', async () => {
  const W = 320, H = 480, f = 300, LO = [-3, -1.3, -2.5], HI = [3, 1.3, 2.5];
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pts = []; for (let i = 0; i < 6000; i++) { const a = (rnd() * 3) | 0, s = rnd() < 0.5 ? 0 : 1, p = [0, 1, 2].map(k => LO[k] + rnd() * (HI[k] - LO[k])); p[a] = s ? HI[a] : LO[a]; pts.push(p); }
  const yaw = a => Float64Array.from([Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)]); // world -> camera
  const cams = []; for (let i = 0; i < 40; i++) { const walk = Math.min(i, 20), C = [-1.2 + 0.08 * walk, 0.1, -0.5 + 0.03 * walk], R = yaw(0.03 * walk + (i > 20 ? 0.09 * (i - 20) : 0)); cams.push({ R, t: geom.m3mulv(R, C).map(v => -v), C }); }
  const project = (c, X) => { const q = geom.m3mulv(c.R, X), z = q[2] + c.t[2]; if (z < 0.1) return null; const u = f * (q[0] + c.t[0]) / z + W / 2, v = f * (q[1] + c.t[1]) / z + H / 2; return u < 0 || v < 0 || u >= W || v >= H ? null : [u, v, z]; };
  const seen = cams.map(c => { const m = new Map(); pts.forEach((X, k) => { const p = project(c, X); if (p) m.set(k, p); }); return m; });
  const features = seen.map(m => { const kp = new Float32Array(6 * m.size); let j = 0; for (const [, p] of m) { kp[6 * j] = p[0]; kp[6 * j + 1] = p[1]; j++; } return { keypoints: kp }; });
  const index = seen.map(m => new Map([...m.keys()].map((k, j) => [k, j])));
  const matches = []; for (let a = 0; a < cams.length; a++) for (let b = a + 1; b < Math.min(cams.length, a + 7); b++) { const ia = [], ib = []; for (const k of seen[a].keys()) if (index[b].has(k)) { ia.push(index[a].get(k)); ib.push(index[b].get(k)); } if (ia.length) matches.push({ a, b, ia: Uint32Array.from(ia), ib: Uint32Array.from(ib) }); }
  // exact depth of the box at every pixel (twice the size: the solver keeps every other one)
  const depthOf = async i => { const c = cams[i], w = 2 * W, h = 2 * H, d = new Float32Array(w * h), Rt = geom.m3t(c.R);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = geom.m3mulv(Rt, [(x / 2 - W / 2) / f, (y / 2 - H / 2) / f, 1]); let z = Infinity; for (let a = 0; a < 3; a++) for (const s of [LO[a], HI[a]]) { const tt = (s - c.C[a]) / r[a]; if (tt > 0 && tt < z) z = tt; } d[y * w + x] = z; }
    return { d, w, h, rgb: new Uint8Array(4 * w * h) }; };
  const r = await roomSolve(cams.map((_, i) => ({ name: `${i}.jpg` })), features, matches, { f, width: W, height: H, depthOf, geom });
  assert.equal(r.images.length, cams.length);
  const C0 = cams[0].C; let worst = 0, worstDeg = 0;
  r.images.forEach((im, i) => {
    const c = geom.m3mulv(geom.m3t(im.R), im.t).map(v => -v), truth = geom.m3mulv(cams[0].R, cams[i].C.map((v, k) => v - C0[k])); // the solve's world is the first camera's
    worst = Math.max(worst, Math.hypot(c[0] - truth[0], c[1] - truth[1], c[2] - truth[2]));
    const Rt = geom.m3mul(cams[i].R, geom.m3t(cams[0].R)); worstDeg = Math.max(worstDeg, Math.hypot(...geom.so3Log(geom.m3mul(geom.m3t(Rt), im.R))) * 180 / Math.PI);
  });
  assert.ok(worst < 0.05, `every camera within 5 cm (worst ${worst.toFixed(3)} m)`);
  assert.ok(worstDeg < 1, `and 1 degree (worst ${worstDeg.toFixed(2)})`);
  assert.ok(r.points.length > 1000);
});

test('a worktop filmed close up is not the floor', () => {
  const all = Array.from({ length: 60 }, (_, i) => ({ i, h: i >= 25 && i < 40 ? 0.9 : 0.03 * Math.sin(i) })), on = seesFloor(all).map(m => m.i);
  assert.ok(!on.some(i => i >= 25 && i < 40), 'the 15 frames over the worktop are left out');
  assert.ok(on.length >= 40, `the rest are kept (${on.length} of 45)`);
});
