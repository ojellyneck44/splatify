import test from 'node:test';
import assert from 'node:assert/strict';
import { toSplatGlb } from '../public/js/splat-glb.js';

test('splat GLB: KHR_gaussian_splatting attributes, linear values, glTF quaternion order, upright', () => {
  const s = { n: 2, pos: Float32Array.of(0, 0, 0, 1, 2, 3), scale: Float32Array.of(0.1, 0.2, 0.3, 1, 1, 1), rot: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0), rgb: Float32Array.of(0.5, 0.5, 0.5, 1, 0, 0), alpha: Float32Array.of(0.25, 1) };
  const g = toSplatGlb(s, { up: [0, -1, 0] }), dv = new DataView(g.buffer);
  assert.equal(dv.getUint32(0, true), 0x46546c67); assert.equal(dv.getUint32(8, true), g.length);
  const jl = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(g.subarray(20, 20 + jl))), bin = 20 + jl + 8;
  const prim = json.meshes[0].primitives[0], at = name => { const a = json.accessors[prim.attributes[name]], v = json.bufferViews[a.bufferView]; return { a, off: bin + v.byteOffset }; };
  assert.equal(prim.mode, 0); assert.equal(prim.extensions.KHR_gaussian_splatting.kernel, 'ellipse'); assert.deepEqual(json.extensionsUsed, ['KHR_gaussian_splatting']);
  const sc = at('KHR_gaussian_splatting:SCALE'); assert.ok(Math.abs(dv.getFloat32(sc.off + 4, true) - 0.2) < 1e-6, 'scale linear');
  const op = at('KHR_gaussian_splatting:OPACITY'); assert.equal(dv.getFloat32(op.off, true), 0.25, 'opacity linear');
  const ro = at('KHR_gaussian_splatting:ROTATION'); assert.equal(dv.getInt16(ro.off + 6, true), 32767, 'w last'); assert.equal(dv.getInt16(ro.off + 8, true), 32767, 'x first');
  const sh = at('KHR_gaussian_splatting:SH_DEGREE_0_COEF_0'); assert.ok(Math.abs(dv.getFloat32(sh.off, true)) < 1e-6, 'grey 0.5 is SH 0');
  const q = json.nodes[0].rotation; assert.ok(Math.abs(Math.abs(q[0]) - 1) < 1e-6 || Math.abs(Math.abs(q[2]) - 1) < 1e-6, 'y-down turned half round to y-up');
  for (const v of json.bufferViews) assert.equal(v.byteOffset % 4, 0);
});
