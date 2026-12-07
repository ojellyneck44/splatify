// The Pose page's maths (js/figure.js): the bending surface (each point follows one or two bones), the posed and the
// animated rigged .glb, and the quaternions its joints carry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { skinArrays, posed, toRiggedGlb, quat3, turn3, cutBridges } from '../public/js/figure.js';

// a rod 2 tall, bone 'base' (joint 0,0,0) below y 0.9, 'arm' (joint 0,1,0) above 1.1, blended between
function rod() {
  const P = [], T = [], N = 8, rows = 21;
  for (let r = 0; r < rows; r++) for (let k = 0; k < N; k++) { const a = (k / N) * 2 * Math.PI; P.push(0.2 * Math.cos(a), (2 * r) / (rows - 1), 0.2 * Math.sin(a)); }
  for (let r = 0; r < rows - 1; r++) for (let k = 0; k < N; k++) { const a = r * N + k, b = r * N + (k + 1) % N, c = a + N, d = b + N; T.push(a, c, b, b, c, d); }
  const nv = P.length / 3, J = new Uint16Array(4 * nv), W = new Float32Array(4 * nv), region = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) { const y = P[3 * i + 1], t = Math.min(1, Math.max(0, (y - 0.9) / 0.2)); J[4 * i] = 0; J[4 * i + 1] = 1; W[4 * i] = 1 - t; W[4 * i + 1] = t; region[i] = t > 0.5 ? 1 : 0; }
  const rig = { joints: [{ name: 'base', parent: -1, pos: [0, 0, 0] }, { name: 'arm', parent: 0, pos: [0, 1, 0] }], J, W, region };
  return { mesh: { positions: Float32Array.from(P), indices: Uint32Array.from(T) }, uv: new Float32Array(T.length * 2), rig };
}

test('the scan\'s own pose is the scan; a bend moves the arm and blends across the joint', () => {
  const { mesh, rig } = rod(), P = mesh.positions;
  const rest = posed(P, rig, {}); for (let i = 0; i < P.length; i++) assert.ok(Math.abs(rest[i] - P[i]) < 1e-6);
  const bent = posed(P, rig, { arm: [0, 0, 90] });
  for (let i = 0; i < P.length / 3; i++) {
    const y = P[3 * i + 1];
    if (y < 0.85) for (let a = 0; a < 3; a++) assert.ok(Math.abs(bent[3 * i + a] - P[3 * i + a]) < 1e-6, 'below the blend: not moved');
    if (y > 1.15) assert.ok(Math.abs(Math.hypot(bent[3 * i], bent[3 * i + 1] - 1, bent[3 * i + 2]) - Math.hypot(P[3 * i], y - 1, P[3 * i + 2])) < 1e-5, 'above: turned about the joint');
  }
  // the surface stays one piece: neighbouring rows (0.1 apart) stretch round the bend, as asked, but never tear
  for (let r = 0; r < 20; r++) { const a = 8 * r, b = a + 8, d = Math.hypot(bent[3 * a] - bent[3 * b], bent[3 * a + 1] - bent[3 * b + 1], bent[3 * a + 2] - bent[3 * b + 2]); assert.ok(d < 0.3, `rows ${r} and ${r + 1} ${d.toFixed(3)} apart`); }
});

test('a bridge between two parts that aren\'t joined (a hand on the thigh) is cut; joints keep their surface', () => {
  // bones: hips (root), hand (child of hips' child arm), thigh (child of hips); points 0-2 on the hand, 3-5 on the thigh
  const rig = { joints: [{ name: 'hips', parent: -1 }, { name: 'arm', parent: 0 }, { name: 'hand', parent: 1 }, { name: 'thigh', parent: 0 }], region: Uint8Array.from([2, 2, 1, 3, 3, 0]) };
  const T = Uint32Array.from([0, 1, 2, /* hand-arm: kept */ 0, 1, 3, /* hand-thigh: cut */ 3, 4, 5 /* thigh-hips: kept */]), uv = new Float32Array(18).map((_, i) => i);
  const r = cutBridges(T, uv, rig);
  assert.deepEqual(Array.from(r.indices), [0, 1, 2, 3, 4, 5]); assert.equal(r.cut, 1);
  assert.deepEqual(Array.from(r.uv), [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17]);
});

test('skin arrays: two bones and weights per drawn point', () => {
  const { mesh, uv, rig } = rod(), s = skinArrays(mesh, uv, rig);
  assert.equal(s.j.length, 2 * s.pos.length / 3); for (let i = 0; i < s.w.length; i += 2) assert.ok(Math.abs(s.w[i] + s.w[i + 1] - 1) < 1e-6);
});

test('the rigged .glb opens posed, and carries an animation', () => {
  const { mesh, uv, rig } = rod(), jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const turns = Float32Array.from([...turn3([0, 0, 0]), ...turn3([0, 0, 45])]);
  const F = 5, L = new Float32Array(9 * 2 * F); for (let f = 0; f < F; f++) { L.set(turn3([0, 0, 0]), 18 * f); L.set(turn3([0, 0, 20 * f]), 18 * f + 9); }
  const glb = toRiggedGlb(mesh, uv, jpeg, rig, 'rod', { turns, anim: { title: 'wave', fps: 10, frames: F, L, T: new Float32Array(3 * F) } });
  const n = new DataView(glb.buffer).getUint32(12, true), json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + n)));
  const q = json.nodes[2].rotation, want = quat3(turn3([0, 0, 45])); for (let a = 0; a < 4; a++) assert.ok(Math.abs(q[a] - want[a]) < 1e-6); // stored as 32-bit floats
  const an = json.animations[0]; assert.equal(an.name, 'wave'); assert.equal(an.channels.length, 3); // two rotations and the hips' move
  for (const s of an.samplers) assert.equal(json.accessors[s.output].count, F);
});

test('the .glb quaternion turns like the pose', () => {
  for (const e of [[30, 0, 0], [0, 45, 0], [10, -70, 120], [-90, 20, 33]]) {
    const m = turn3(e), [x, y, z, w] = quat3(m), v = [0.3, -0.5, 0.8];
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])], qv = [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
    const mv = [0, 1, 2].map(i => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
    for (let a = 0; a < 3; a++) assert.ok(Math.abs(qv[a] - mv[a]) < 1e-9, `${e}: ${qv} vs ${mv}`);
  }
});
