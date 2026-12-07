// The pose page's pieces and pose maths (js/figure.js): rigid pieces with closed rounded caps, and a pose that moves only
// what hangs from the turned joint, the same way in the posed mesh and in the quaternions the posable .glb carries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { figurePieces, posedMesh, poseTransforms, quat3, turn3 } from '../public/js/figure.js';

// a closed box 2 tall, split at y = 1 into two bones: 'base' (root, joint at 0,0,0) and 'arm' (joint at 0,1,0)
function rod() {
  const P = [], T = [], N = 8, rows = 9;
  for (let r = 0; r < rows; r++) for (let k = 0; k < N; k++) { const a = (k / N) * 2 * Math.PI; P.push(0.2 * Math.cos(a), (2 * r) / (rows - 1), 0.2 * Math.sin(a)); }
  for (let r = 0; r < rows - 1; r++) for (let k = 0; k < N; k++) { const a = r * N + k, b = r * N + (k + 1) % N, c = a + N, d = b + N; T.push(a, c, b, b, c, d); }
  const bot = P.length / 3; P.push(0, 0, 0); const top = bot + 1; P.push(0, 2, 0);
  for (let k = 0; k < N; k++) { T.push(bot, k, (k + 1) % N); T.push(top, (rows - 1) * N + (k + 1) % N, (rows - 1) * N + k); }
  const nv = P.length / 3, region = new Uint8Array(nv); for (let i = 0; i < nv; i++) region[i] = P[3 * i + 1] > 1.01 ? 1 : 0;
  const rig = { joints: [{ name: 'base', parent: -1, pos: [0, 0, 0] }, { name: 'arm', parent: 0, pos: [0, 1, 0] }], region };
  return { mesh: { positions: Float32Array.from(P), indices: Uint32Array.from(T) }, uv: new Float32Array(T.length * 2), rig };
}
const openEdges = (T) => { const e = new Map(); for (let i = 0; i < T.length; i += 3) for (let k = 0; k < 3; k++) { const a = T[i + k], b = T[i + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`; e.set(key, (e.get(key) || 0) + 1); } return [...e.values()].filter(n => n !== 2).length; };

test('each piece is closed: its cut gets a rounded cap', () => {
  const { mesh, uv, rig } = rod(), pieces = figurePieces(mesh, uv, rig);
  assert.equal(pieces.length, 2);
  for (const p of pieces) assert.equal(openEdges(p.T), 0, `${p.name} has open edges`);
  // the arm's cap bulges down below the cut, into the base (a ball joint), not up into the arm
  const arm = pieces.find(p => p.name === 'arm'); let lo = Infinity; for (let i = 1; i < arm.P.length; i += 3) lo = Math.min(lo, arm.P[i]);
  assert.ok(lo < 0.95, `arm cap lowest at ${lo}`);
});

test('a stray island goes to the part round it: no hole left when a limb moves', () => {
  const { mesh, uv, rig } = rod();
  // three vertices low on the base bound to the arm: one triangle of the base would ride with the arm
  const T = mesh.indices, f = 3 * 10; for (let k = 0; k < 3; k++) rig.region[T[f + k]] = 1;
  const pieces = figurePieces(mesh, uv, rig), arm = pieces.find(p => p.name === 'arm');
  let lo = Infinity; for (let i = 1; i < arm.P.length; i += 3) lo = Math.min(lo, arm.P[i]);
  assert.ok(lo > 0.7, `the arm reaches down to ${lo}: the island stayed on it`);
  for (const p of pieces) assert.equal(openEdges(p.T), 0, `${p.name} has open edges`);
});

test('no stretching: a turned joint moves its piece rigidly and leaves the rest', () => {
  const { mesh, uv, rig } = rod(), pieces = figurePieces(mesh, uv, rig);
  const rest = posedMesh(pieces, rig.joints, {}), bent = posedMesh(pieces, rig.joints, { arm: [0, 0, 90] });
  let k = 0;
  for (const p of pieces) { const n = p.P.length / 3;
    for (let v = 0; v < n; v++) { const i = 3 * (k + v);
      for (let a = 0; a < 3; a++) assert.ok(Math.abs(rest.positions[i + a] - p.P[3 * v + a]) < 1e-6, 'rest pose is the scan');
      if (p.name === 'base') for (let a = 0; a < 3; a++) assert.ok(Math.abs(bent.positions[i + a] - p.P[3 * v + a]) < 1e-6, 'the base did not move');
      else { const d0 = Math.hypot(p.P[3 * v] - 0, p.P[3 * v + 1] - 1, p.P[3 * v + 2]), d1 = Math.hypot(bent.positions[i], bent.positions[i + 1] - 1, bent.positions[i + 2]); assert.ok(Math.abs(d0 - d1) < 1e-5, 'distance to the joint kept'); }
    } k += n; }
  // turned 90° about z, the arm's top (0, 2, 0) is now beside the joint at (-1, 1, 0)
  const { R, G } = poseTransforms(rig.joints, { arm: [0, 0, 90] }), r = R[1], top = [r[1] + G[1][0], r[4] + G[1][1], r[7] + G[1][2]];
  assert.ok(Math.hypot(top[0] + 1, top[1] - 1, top[2]) < 1e-6, `top at ${top}`);
});

test('the .glb quaternion turns like the pose', () => {
  for (const e of [[30, 0, 0], [0, 45, 0], [10, -70, 120], [-90, 20, 33]]) {
    const m = turn3(e), [x, y, z, w] = quat3(m), v = [0.3, -0.5, 0.8];
    // q v q*
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])], qv = [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
    const mv = [0, 1, 2].map(i => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
    for (let a = 0; a < 3; a++) assert.ok(Math.abs(qv[a] - mv[a]) < 1e-9, `${e}: ${qv} vs ${mv}`);
  }
});
