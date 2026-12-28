// js/roomsolve.js on a made-up room: points on the walls of a 6 x 2.6 x 5 m box, a camera that walks and then turns in place
// (the stretch COLMAP's mapper could never place), exact depth. Every camera must come back where it was.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as geom from '../public/vendor/splatjs-a84620c/sfm/geometry.js';
import { moveStretch, roomSolve, seesFloor } from '../public/js/roomsolve.js';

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

test('the cameras COLMAP placed are held, all but a stretch in the wrong place, and the rest hang between them', async () => {
  // as above, but the depth model is up to 15% off from frame to frame, slowly, as the real one is: the chain alone drifts
  const W = 160, H = 240, f = 150, N = 160, LO = [-3, -1.3, -2.5], HI = [3, 1.3, 2.5]; let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pts = Array.from({ length: 1800 }, () => { const a = (rnd() * 3) | 0, p = [0, 1, 2].map(k => LO[k] + rnd() * (HI[k] - LO[k])); p[a] = rnd() < 0.5 ? LO[a] : HI[a]; return p; }), yaw = a => Float64Array.from([Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)]);
  const cams = Array.from({ length: N }, (_, i) => { const a = i * 2 * Math.PI / N, C = [2.2 * Math.cos(a), 0.1, 1.7 * Math.sin(a)], R = yaw(a); return { R, t: geom.m3mulv(R, C).map(v => -v), C }; }), off = i => 1 + 0.15 * Math.sin(i / 9);
  const seen = cams.map(c => { const m = new Map(); pts.forEach((X, k) => { const q = geom.m3mulv(c.R, X), z = q[2] + c.t[2]; if (z < 0.1) return; const u = f * (q[0] + c.t[0]) / z + W / 2, v = f * (q[1] + c.t[1]) / z + H / 2; if (u >= 0 && v >= 0 && u < W && v < H) m.set(k, [u, v, z]); }); return m; }), index = seen.map(m => new Map([...m.keys()].map((k, j) => [k, j])));
  const features = seen.map(m => { const kp = new Float32Array(6 * m.size); [...m.values()].forEach((p, j) => kp.set([p[0], p[1]], 6 * j)); return { keypoints: kp }; }), matches = [];
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) { if (b - a > 6 && b - a < N - 8) continue; /* neighbours, and the walk's end where it began */ const ks = [...seen[a].keys()].filter(k => index[b].has(k)); if (ks.length) matches.push({ a, b, ia: Uint32Array.from(ks, k => index[a].get(k)), ib: Uint32Array.from(ks, k => index[b].get(k)) }); }
  const depthOf = async i => { const c = cams[i], w = 2 * W, h = 2 * H, d = new Float32Array(w * h), Rt = geom.m3t(c.R); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = geom.m3mulv(Rt, [(x / 2 - W / 2) / f, (y / 2 - H / 2) / f, 1]); let z = Infinity; for (let a = 0; a < 3; a++) for (const s of [LO[a], HI[a]]) { const t = (s - c.C[a]) / r[a]; if (t > 0 && t < z) z = t; } d[y * w + x] = z * off(i); } return { d, w, h, rgb: new Uint8Array(4 * w * h) }; };
  // COLMAP's: every 2nd frame, half the size, turned its own way; frames 100 to 126 carried 6 m off to a place that looks the same, some of the frames before and after them
  // not placed: per frame that is less than 8 steps, but nobody walks 6 m in 12 frames
  const turn = yaw(0.7), frames = cams.map((_, i) => i).filter(i => i % 2 === 0 && !(i > 88 && i < 100) && !(i > 126 && i < 138)), away = i => i >= 100 && i <= 126, layout = { frames, R: [], t: [], depths: [] };
  for (const i of frames) { const R = geom.m3mul(cams[i].R, geom.m3t(turn)), C = geom.m3mulv(turn, cams[i].C.map((v, k) => v + (away(i) && k === 0 ? 6 : 0))); layout.R.push(Array.from(R)); layout.t.push(geom.m3mulv(R, C).map(v => -v / 2)); [...seen[i].values()].forEach((p, j) => { if (j % 5 === 0) layout.depths.push([i, j, p[2] / 2]); }); }
  const said = [], solve = l => roomSolve(cams.map((_, i) => ({ name: `${i}.jpg` })), features, matches, { f, width: W, height: H, depthOf, geom, layout: l, log: m => said.push(m) });
  // how far the cameras are from the truth, both laid on each other at three frames
  const err = r => { const D = r.images.map(im => geom.m3mulv(geom.m3t(im.R), im.t).map(v => -v)), h = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); const e = []; for (let i = 0; i < N; i += 7) for (let j = i + 1; j < N; j += 7) e.push(Math.abs(h(D[i], D[j]) - h(cams[i].C, cams[j].C))); return e.sort((a, b) => a - b)[Math.floor(0.9 * e.length)]; };
  const held = err(await solve(layout));
  assert.ok(said.some(m => /frames 100-126: .*left out/.test(m)), said.filter(m => /layout|held/.test(m)).join('\n')); assert.ok(said.some(m => /^room solve: 56 of 160 frames held/.test(m)));
  assert.ok(held < 0.15, `9 in 10 distances between cameras within ${held.toFixed(3)} m, the stretch put elsewhere included`);
});

test('a stretch COLMAP laid in the wrong place is moved back in one piece, though half of its links are wrong', () => {
  let seed = 9; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5, { m3mul, m3t, m3mulv, rodrigues, so3Log } = geom;
  const cam = i => { const R = rodrigues([0.1 * Math.sin(i), 0.04 * i, 0]), C = [3 * Math.cos(i / 20), 0, 3 * Math.sin(i / 20)]; return { R, t: m3mulv(R, C).map(v => -v) }; }, off = { R: rodrigues([0, 0.4, 0]), t: [2, 0, -1] };
  const anchor = new Map(), at = new Map(); for (let i = 0; i < 80; i++) anchor.set(i, cam(i)); for (let i = 100; i < 130; i++) { const P = cam(i), w = m3mulv(P.R, off.t); at.set(i, { R: m3mul(P.R, off.R), t: P.t.map((v, k) => v + w[k]) }); }
  const L = Array.from({ length: 60 }, (_, j) => { const a = j, b = 100 + j % 30, A = cam(a), B = cam(b), R0 = m3mul(B.R, m3t(A.R)), w = m3mulv(R0, A.t), wrong = j % 2 && j % 5; return { a, b, R: m3mul(rodrigues([0.02 * rnd(), 0.02 * rnd(), 0.02 * rnd()]), R0), t: B.t.map((v, k) => v - w[k] + (wrong ? 8 : 0.2) * rnd()) }; });
  const fits = ({ a, b, R, t }, A, B) => { const Rab = m3mul(B.R, m3t(A.R)), w = m3mulv(Rab, A.t); return Math.hypot(...so3Log(m3mul(m3t(R), Rab))) < 0.2 && Math.hypot(...B.t.map((v, k) => v - w[k] - t[k])) < 0.6; };
  const m = moveStretch(at, anchor, L, fits, geom); assert.ok(m.ok >= 34 && m.far > 1, `${m.ok} of 60 agree, moved ${m.far.toFixed(2)} m`);
  for (const [i, P] of m.at) { const c = cam(i), d = Math.hypot(...m3mulv(m3t(P.R), P.t).map((v, k) => v - m3mulv(m3t(c.R), c.t)[k])); assert.ok(d < 0.12, `frame ${i} is ${d.toFixed(2)} m off`); }
});
// a room corner filmed by a camera tilted and rolled: floor 1.4 m under it, walls 2 and 2.5 m off
test('which way is up is told from one frame of a floor and two walls, and not from one plain wall', async () => {
  const { uprightIn } = await import(process.env.RS || '../public/js/roomsolve.js'), w = 126, h = 168, f = 1000, width = 960, height = 1280, unit = v => { const L = Math.hypot(...v); return v.map(x => x / L); }, dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const up = unit([0.3, -1, -0.25]), n1 = unit(cross(up, [1, 0.2, 1])), n2 = cross(n1, up), planes = [[up, -1.4], [n1, dot(n1, [0, 0, 1]) > 0 ? 2 : -2], [n2, dot(n2, [0, 0, 1]) > 0 ? 2.5 : -2.5]];
  const see = P => { const d = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = [(x + 0.5 - w / 2) * width / w / f, (y + 0.5 - h / 2) * height / h / f, 1]; let z = Infinity; for (const [n, k] of P) { const t = k / dot(n, r); if (t > 0) z = Math.min(z, t); } d[y * w + x] = Number.isFinite(z) ? z : 0; } return { w, h, d }; };
  const got = uprightIn(see(planes), [0, -1, 0], { f, width, height }); assert.ok(got); const off = Math.acos(Math.min(1, dot(got, up))) * 180 / Math.PI; assert.ok(off < 3, `${off.toFixed(1)} degrees off`);
  assert.equal(uprightIn(see([planes[1]]), [0, -1, 0], { f, width, height }), null);
});
test('cameras that agree with the depth ten frames on score better than ones that do not', async () => {
  const { depthApart } = await import('../public/js/roomsolve.js'), w = 40, h = 60, n = 30, I = [1, 0, 0, 0, 1, 0, 0, 0, 1], o = { f: 100, width: 40, height: 60 };
  // walking 2 cm a frame straight at a wall 4 m off
  const D = Array.from({ length: n }, (_, i) => ({ w, h, d: new Float32Array(w * h).fill(4 - 0.02 * i) })), P = k => ({ R: Array(n).fill(I), T: Array.from({ length: n }, (_, i) => [0, 0, -0.02 * i * k]) });
  assert.ok(depthApart(D, P(1), o) < 1e-6); assert.ok(depthApart(D, P(3), o) > 0.05); assert.equal(depthApart([], P(1), o), Infinity);
});
test('a held stretch most of its links speak against is let go, one they are split on is not', async () => {
  const { letGo } = await import('../public/js/roomsolve.js'), held = () => new Map([...Array(20).keys(), ...Array(10).keys().map(i => 40 + i), ...Array(10).keys().map(i => 70 + i)].map(i => [i, i]));
  const L = [...Array(9).keys()].map(i => ({ a: i, b: 40 + i, ok: i < 2 })).concat([...Array(9).keys()].map(i => ({ a: 10 + i, b: 70 + i, ok: i % 2 === 0 }))), A = held();
  assert.deepEqual(letGo(A, L, l => l.ok), ['40-49 (7 of 9)']); assert.ok(A.has(5) && A.has(75) && !A.has(45) && A.size === 30);
});

test('how far depths are apart goes by each frame scaled to its own points: one that runs long is no camera out of place', async () => {
  const { depthApart } = await import('../public/js/roomsolve.js'), I = [1, 0, 0, 0, 1, 0, 0, 0, 1], w = 40, h = 40, wall = z => ({ d: new Float32Array(w * h).fill(z), w, h }), o = { f: 40, width: w, height: h };
  const D = Array.from({ length: 12 }, (_, i) => wall(i < 10 ? 2 : 2.6)), P = { R: D.map(() => I), T: D.map(() => [0, 0, 0]) }, scale = D.map((_, i) => (i < 10 ? 1 : 2 / 2.6));
  assert.ok(depthApart(D, P, o) > 0.2); assert.ok(depthApart(D, P, { ...o, scale }) < 0.001);
  P.T = D.map((_, i) => [0, 0, i < 10 ? 0 : 0.5]); assert.ok(depthApart(D, P, { ...o, scale }) > 0.15, 'a camera half a metre off still shows');
});
