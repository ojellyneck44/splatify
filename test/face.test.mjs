// People's faces (js/face.js): anything that isn't a standing person comes back exactly as it was, and never fetches
// the face model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refineFace, findFeatures, seenMarks, marksFrom, manyMarks, makeFace, closedFace, byFeature } from '../public/js/face.js';
import { carve } from '../public/js/relief.js';
import { MARKS } from '../public/js/face-marks.js';

test('a ball is not a person: unchanged, and the face model is never fetched', async () => {
  const P = [], I = [], C = [], R = 24; // a UV sphere of radius 1
  for (let i = 0; i <= R; i++) for (let j = 0; j < R; j++) { const th = Math.PI * i / R, ph = 2 * Math.PI * j / R; P.push(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)); C.push(0.5, 0.5, 0.5); }
  for (let i = 0; i < R; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, c = a + R, d = b + R; I.push(a, c, b, b, c, d); }
  const mesh = { positions: Float32Array.from(P), colors: Float32Array.from(C), indices: Uint32Array.from(I) };
  let fetched = false;
  const out = await refineFace(mesh, [0, 1, 0], () => { fetched = true; });
  assert.equal(out.mesh, mesh);
  assert.equal(fetched, false);
  assert.match(out.report[0], /^no face/);
});

test('the eyes, nostrils and lips are found in a photo the fitted face misses by a centimetre', () => {
  // a flat face model: a grid of points 2 mm apart, its nose tip in the middle a little out, and two eyeballs
  const V = [], mask = []; let nose = 0; for (let y = -70; y <= 70; y += 2) for (let x = -50; x <= 50; x += 2) { if (!x && !y) nose = V.length / 3; V.push(x / 1000, y / 1000, x || y ? 0 : 0.01); mask.push(1); }
  const skin = V.length / 3; for (const x of [-31, 31]) { V.push(x / 1000, 0.033, 0.002); mask.push(1); }
  const F = { tmpl: Float32Array.from(V), mask, nose, skin, N: skin + 2 }, X = F.tmpl, img = { w: 400, h: 400, rgba: new Uint8ClampedArray(640000).fill(200) }, cam = { R: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [0, 0, 1], f: 1000, cx: 200, cy: 200 };
  const dark = (x, y, rx, ry) => { for (let v = 0; v < 400; v++) for (let u = 0; u < 400; u++) if (Math.abs(u - 200 - x) <= rx && Math.abs(v - 200 + y) <= ry) img.rgba.fill(20, 4 * (v * 400 + u), 4 * (v * 400 + u) + 3); }; // 1 px = 1 mm
  for (const g of [-1, 1]) { dark(4 + 31 * g, 33 - 10, 9, 3); dark(4 + 7 * g, -11 - 10, 3, 2); dark(4 + 30 * g, 50 - 10, 13, 2); } dark(4, -36 - 10, 21, 2);
  const r = findFeatures(F, X, 1, { cam, img }); for (const g of ['eyes', 'nose', 'mouth']) assert.ok(Math.abs(r.off[g][0] - 4) <= 2 && Math.abs(r.off[g][1] + 10) <= 2, `${g} ${r.off[g]}`);
  assert.equal(findFeatures(F, X, 1, { cam, img: { ...img, rgba: new Uint8ClampedArray(640000).fill(200) } }), null); // a blank wall
});

test('carving: a shadow goes in, a coloured print stays flat, the surface stays closed', () => {
  const P = [], I = [], uv = [], R = 48, w = 256, rgba = new Uint8ClampedArray(4 * w * w).fill(200);
  for (let i = 0; i <= R; i++) for (let j = 0; j <= R; j++) { const th = Math.PI * i / R, ph = 2 * Math.PI * (j % R) / R; P.push(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)); }
  const at = (i, j) => (i % R ? i * (R + 1) + j % R : i ? R * (R + 1) : 0); // one point at each pole and along the seam
  for (let i = 0; i < R; i++) for (let j = 0; j < R; j++) for (const t of [[[i, j], [i, j + 1], [i + 1, j]], [[i, j + 1], [i + 1, j + 1], [i + 1, j]]]) { const v = t.map(q => at(...q)); if (new Set(v).size < 3) continue; for (let k = 0; k < 3; k++) { I.push(v[k]); uv.push(t[k][1] / R, t[k][0] / R); } }
  for (let y = 124; y < 132; y++) for (let x = 0; x < w; x++) { const o = 4 * (y * w + x); if (x > 40 && x < 90) rgba.set([90, 90, 90], o); else if (x > 150 && x < 200) rgba.set([200, 40, 60], o); }
  const out = carve({ positions: Float32Array.from(P), indices: Uint32Array.from(I) }, { uv: Float32Array.from(uv), colors: new Uint8Array(P.length), atlas: { w, h: w, rgba } }, { depth: 0.01 }), p = out.mesh.positions, t = out.mesh.indices, seen = new Map();
  const r = x => { let m = 9; for (let i = 0; i < p.length; i += 3) { const u = (Math.atan2(p[i + 2], p[i]) / 2 / Math.PI + 1) % 1; if (Math.abs(p[i + 1]) < 0.01 && Math.abs(u * w - x) < 8) m = Math.min(m, Math.hypot(p[i], p[i + 1], p[i + 2])); } return m; };
  assert.ok(r(65) < 0.99, `shadow at ${r(65)}`); assert.ok(r(175) > 0.994, `print at ${r(175)}`);
  for (let f = 0; f < t.length; f += 3) for (let k = 0; k < 3; k++) { const a = t[f + k], b = t[f + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`; seen.set(key, (seen.get(key) || 0) + 1); }
  assert.ok([...seen.values()].every(c => c === 2)); assert.equal(t.length, 4 * I.length); assert.equal(out.tex.uv.length, 2 * t.length);
});

test("the face model's eyes, lips and nostrils are closed, and the eyes sit on the eyeballs", () => {
  const d = new URL('../public/models/face/', import.meta.url), b = readFileSync(new URL('face.bin', d)), F = makeFace(JSON.parse(readFileSync(new URL('face.json', d))), b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const K = closedFace(F), A = K.at(F.tmpl), e = new Map(); for (let f = 0; f < K.T.length; f += 3) for (let k = 0; k < 3; k++) { const a = K.T[f + k], c = K.T[f + (k + 1) % 3], q = a < c ? `${a},${c}` : `${c},${a}`; e.set(q, (e.get(q) || 0) + 1); }
  for (const [q, n] of e) { assert.ok(n <= 2); if (n === 1) assert.ok(F.mask[+q.split(',')[0]] < 0.3, `open at ${q}`); } // only the neck's edge is open
  assert.equal(K.caps.length, 5); assert.equal(K.caps.filter(c => c.eye).length, 2);
  for (const c of K.caps) if (c.eye) { const end = c.first + 4 * c.L.length, z = A[3 * end + 2]; assert.ok(z > 0.03, `an eye's middle at ${z}`); } // a socket's back is at 1 cm or less
});

test("the landmark finder's eyes, mouth and nose go with the face model's own, left and right, up and down", () => {
  const d = new URL('../public/models/face/', import.meta.url), b = readFileSync(new URL('face.bin', d)), F = makeFace(JSON.parse(readFileSync(new URL('face.json', d))), b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const cam = { R: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [0, 0, 1], f: 1000, cx: 200, cy: 200 }, points = Array.from({ length: 478 }, () => [NaN, NaN]), n = [0, 1].map(a => F.tmpl[3 * F.nose + a]);
  // a face as a photo shows it (x right, y down, mm from the nose's tip), seen by a camera 1 m in front
  const at = { 1: [0, 0], 33: [-45, -32], 133: [-17, -31], 159: [-31, -37], 145: [-31, -27], 263: [45, -32], 362: [17, -31], 386: [31, -37], 374: [31, -27], 78: [-23, 36], 308: [23, 36], 13: [0, 35], 14: [0, 37] };
  for (const [i, [x, y]] of Object.entries(at)) points[i] = [200 + 1000 * n[0] + x, 200 - 1000 * n[1] + y];
  const { marks, off } = seenMarks(F, F.tmpl, { cam, points }); assert.equal(marks.length, 13);
  for (const g in off) for (const o of off[g]) assert.ok(1000 * Math.hypot(...o) < 14, `${g} ${o.map(v => (1000 * v).toFixed(1))}`); // the average face, so within a centimetre or so; the wrong corner is 28 mm or more off
});

test('the eyes, mouth and nose are placed in space from the photos that agree, and a face seen on the back of a head is left out', () => {
  const d = new URL('../public/models/face/', import.meta.url), b = readFileSync(new URL('face.bin', d)), F = makeFace(JSON.parse(readFileSync(new URL('face.json', d))), b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const ls = [33, 159, 133, 145, 362, 386, 263, 374, 78, 13, 308, 14, 1], none = () => Array.from({ length: 478 }, () => [0, 0]);
  const cam = a => ({ R: [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)], t: [0, 0, 1], f: 800, cx: 200, cy: 200 }), first = marksFrom(F, [0, 0.4, -0.4].map(a => ({ cam: cam(a), points: none().map(() => [200, 200]) })), 0.012); // which points it asks for, in order
  assert.equal(first.marks.length, 13);
  const pics = [0, 0.4, -0.4, 0.8].map(a => { const c = cam(a), points = none(); first.marks.forEach(({ v }, k) => { const p = [0, 1, 2].map(i => F.tmpl[3 * v + i]), q = [0, 1, 2].map(i => c.R[3 * i] * p[0] + c.R[3 * i + 1] * p[1] + c.R[3 * i + 2] * p[2] + c.t[i]); points[ls[k]] = [200 + 800 * q[0] / q[2], 200 + 800 * q[1] / q[2]]; }); return { cam: c, points }; });
  pics.push({ cam: cam(3), points: none().map((_, i) => [150 + (i * 37) % 100, 150 + (i * 53) % 100]) });
  const got = marksFrom(F, pics, 0.012); assert.equal(got.views, 4); for (const { v, to } of got.marks) assert.ok(Math.hypot(...to.map((x, a) => x - F.tmpl[3 * v + a])) < 1e-6);
  assert.equal(marksFrom(F, pics.slice(0, 2), 0.012), null);
});

test('the many places come out where the photos show them, nose and all', () => {
  const d = new URL('../public/models/face/', import.meta.url), b = readFileSync(new URL('face.bin', d)), F = makeFace(JSON.parse(readFileSync(new URL('face.json', d))), b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), X = Float32Array.from(F.tmpl), true_ = Float32Array.from(X, (v, i) => (i % 3 === 2 ? v - 0.004 : v)); // the fit is 4 mm too far out
  const pics = [0, 0.5, -0.5, 0.25].map(a => { const cam = { R: [Math.cos(a), 0, Math.sin(a), 0, -1, 0, Math.sin(a), 0, -Math.cos(a)], t: [0, 0, 1], f: 800, cx: 200, cy: 200 }, points = Array.from({ length: 478 }, () => [0, 0]); for (let m = 0; m < MARKS.length; m += 2) { const v = MARKS[m + 1], p = [0, 1, 2].map(k => true_[3 * v + k]), q = [0, 1, 2].map(r => cam.R[3 * r] * p[0] + cam.R[3 * r + 1] * p[1] + cam.R[3 * r + 2] * p[2] + cam.t[r]); points[MARKS[m]] = [800 * q[0] / q[2] + 200, 800 * q[1] / q[2] + 200]; } return { cam, points }; });
  const got = manyMarks(F, X, pics, 0.012); assert.ok(got.length > 60, `${got.length} places`);
  for (const { v, to } of got) assert.ok(Math.hypot(...to.map((x, k) => x - true_[3 * v + k])) < 2e-4);
  assert.deepEqual(manyMarks(F, X, pics.slice(0, 2), 0.012), []); // two photos aren't enough to tell a wrong one
});

test('the face photo counts at the eyes, nose and mouth and nowhere on the cheek, jaw, forehead or neck', () => {
  for (const [x, y] of [[0, 0], [32, 25], [-32, 50], [0, -36], [-25, -30]]) assert.equal(byFeature(x, y), 1);
  for (const [x, y] of [[55, -20], [-45, -45], [0, 75], [0, -80]]) assert.equal(byFeature(x, y), 0);
});

test('someone sitting is turned with the knees, and so the face, to the front, the head in the middle', async () => {
  const { facingOut } = await import('../public/js/face.js'), P = [], a = 2.2, put = (x, y, z) => P.push(Math.cos(a) * x + Math.sin(a) * z + 0.1, y, -Math.sin(a) * x + Math.cos(a) * z);
  for (let i = 0; i < 4000; i++) { const u = (i * 0.618) % 1, v = (i * 0.414) % 1, w = i / 4000; if (i % 4 === 0) put(0.3 * u - 0.15, 1.08 + 0.22 * w, 0.2 * v - 0.1); else if (i % 4 === 1) put(0.4 * u - 0.2, 0.5 + 0.55 * w, 0.2 * v - 0.1); else put(0.4 * u - 0.2, 0.32 + 0.2 * w, 0.6 * v - 0.1); }
  const R = facingOut(Float32Array.from(P), 1.3); let lap = 0, n = 0, head = 0, m = 0; for (let i = 0; i < R.positions.length; i += 3) { if (R.positions[i + 1] < 0.5) { lap += R.positions[i + 2]; n++; } if (R.positions[i + 1] > 1.1) { head += R.positions[i]; m++; } }
  assert.ok(lap / n > 0.1, `lap at ${lap / n}`); assert.ok(Math.abs(head / m) < 0.02, `head at ${head / m}`);
});
