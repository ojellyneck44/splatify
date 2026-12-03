// plyToGaussians is the exact inverse of Splat.js's gaussiansToPly (and reads properties in any order).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaussiansToPly } from '../public/vendor/splatjs-a84620c/io/ply.js';
import { plyToGaussians } from '../public/lab/ply-read.js';

test('round trip through gaussiansToPly', async () => {
  const n = 50, shK = 15, data = new Float32Array(n * 16), sh = new Float32Array(n * shK * 3);
  for (let i = 0; i < data.length; i++) data[i] = Math.sin(i * 1.7) * 2;
  for (let i = 0; i < sh.length; i++) sh[i] = Math.cos(i * 0.3) * 0.2;
  const g = plyToGaussians(await (await gaussiansToPly(data, n, sh, shK, 'sigmoid')).arrayBuffer());
  assert.equal(g.n, n); assert.equal(g.shK, shK);
  const C0 = 0.28209479177387814, sig = v => 1 / (1 + Math.exp(-v)), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} vs ${b}`);
  for (let i = 0; i < n; i++) {
    const b = i * 16;
    for (const k of [0, 1, 2, 3, 4, 5, 13]) near(g.data[b + k], data[b + k]);
    for (const k of [10, 11, 12]) near(g.data[b + k], (sig(data[b + k]) - 0.5) / C0);
    const ql = Math.hypot(data[b + 6], data[b + 7], data[b + 8], data[b + 9]);
    for (const k of [6, 7, 8, 9]) near(g.data[b + k], data[b + k] / ql);
  }
  for (let i = 0; i < sh.length; i++) near(g.sh[i], sh[i]);
});

test('properties in alphabetical order (as Brush writes them)', () => {
  const props = ['f_dc_0', 'f_dc_1', 'f_dc_2', 'f_rest_0', 'f_rest_1', 'f_rest_10', 'f_rest_11', 'f_rest_2', 'f_rest_3', 'f_rest_4', 'f_rest_5', 'f_rest_6', 'f_rest_7', 'f_rest_8', 'f_rest_9',
    'opacity', 'rot_0', 'rot_1', 'rot_2', 'rot_3', 'scale_0', 'scale_1', 'scale_2', 'x', 'y', 'z'];
  const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex 1\n${props.map(p => `property float ${p}`).join('\n')}\nend_header\n`);
  const vals = new Float32Array(props.map((p, i) => i + 1)), buf = new Uint8Array(head.length + vals.byteLength);
  buf.set(head); buf.set(new Uint8Array(vals.buffer), head.length);
  const g = plyToGaussians(buf.buffer), v = p => props.indexOf(p) + 1;
  assert.deepEqual([...g.data.slice(0, 14)], ['x', 'y', 'z', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity'].map(v));
  assert.equal(g.shK, 4);
  assert.deepEqual([...g.sh], Array.from({ length: 12 }, (_, k) => v(`f_rest_${k}`)));
});
