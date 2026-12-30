// A splat as a mesh (js/mesh.js): a solid ball of splats becomes one closed, outward-facing surface of about the
// ball's volume and colour; the files are well formed; the compressed .ply reads back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readSplats, splatMesh, tsdfMesh, clearNeck, placeMesh, toObj, toStl, to3mf, toAmf } from '../public/js/mesh.js';
import { compressPly } from '../public/js/ply-compress.js';

// A float 3DGS .ply of n splats filling a ball of radius 1 (red), plus far, faint floaters.
function ballPly() {
  let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, rows = [];
  for (let i = 0; i < 6000; i++) { // inside the ball, small opaque splats
    let x, y, z; do { x = 2 * rnd() - 1; y = 2 * rnd() - 1; z = 2 * rnd() - 1; } while (x * x + y * y + z * z > 1);
    rows.push([x, y, z, Math.log(0.06), Math.log(0.06), Math.log(0.06), 1, 0, 0, 0, (0.9 - 0.5) / 0.28209479177387814, (0.1 - 0.5) / 0.28209479177387814, (0.1 - 0.5) / 0.28209479177387814, 3]);
  }
  for (let i = 0; i < 40; i++) rows.push([3 + rnd(), 3 * rnd(), 0, Math.log(0.05), Math.log(0.05), Math.log(0.05), 1, 0, 0, 0, 0, 0, 0, -1]); // faint floaters
  const props = ['x', 'y', 'z', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity'];
  const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${rows.length}\n${props.map(p => `property float ${p}`).join('\n')}\nend_header\n`);
  const body = new Float32Array(rows.flat()), buf = new Uint8Array(head.length + body.byteLength);
  buf.set(head); buf.set(new Uint8Array(body.buffer), head.length);
  return { buf: buf.buffer, props, data: body, n: rows.length };
}
const volume = ({ positions: p, indices: t }) => { let v = 0; for (let k = 0; k < t.length; k += 3) { const a = 3 * t[k], b = 3 * t[k + 1], c = 3 * t[k + 2];
  v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; } return v; };

test('a ball of splats becomes one closed, outward-facing surface', () => {
  const m = splatMesh(readSplats(ballPly().buf), { res: 60 });
  const edges = new Map();
  for (let k = 0; k < m.indices.length; k += 3) for (let j = 0; j < 3; j++) { const a = m.indices[k + j], b = m.indices[k + (j + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`; edges.set(key, (edges.get(key) || 0) + 1); }
  // closed: no edge on one triangle only (a hole). Surface nets can join two sheets at an edge (four triangles on it)
  // where the surface pinches; a handful of those is fine for 3D apps and slicers.
  const counts = [...edges.values()], holes = counts.filter(c => c === 1).length, pinch = counts.filter(c => c > 2).length;
  assert.equal(holes, 0, `${holes} edges on one triangle only`);
  assert.ok(pinch <= 0.001 * counts.length, `${pinch} edges shared by more than two triangles`);
  const v = volume(m), ball = 4 / 3 * Math.PI;
  assert.ok(v > 0, `faces point inward (volume ${v})`);
  assert.ok(v > 0.75 * ball && v < 1.45 * ball, `volume ${v.toFixed(2)} vs the ball's ${ball.toFixed(2)}`);
  let r = 0; for (let i = 0; i < m.colors.length; i += 3) r += m.colors[i]; r /= m.colors.length / 3;
  assert.ok(Math.abs(r - 0.9) < 0.05, `red ${r}`);
  for (let i = 0; i < m.positions.length; i += 3) assert.ok(m.positions[i] < 1.6, 'a floater made it into the mesh');
});

test('the files are well formed', () => {
  const m = placeMesh(splatMesh(readSplats(ballPly().buf), { res: 40 }), { up: [0, -1, 0], zUp: true, heightMm: 50 });
  let zlo = Infinity, zhi = -Infinity; for (let i = 2; i < m.positions.length; i += 3) { zlo = Math.min(zlo, m.positions[i]); zhi = Math.max(zhi, m.positions[i]); }
  assert.ok(Math.abs(zlo) < 1e-3 && Math.abs(zhi - 50) < 1e-3, `height ${zlo}..${zhi}`);
  const dir = mkdtempSync(join(tmpdir(), 'mesh-')), save = async (b, f) => { writeFileSync(join(dir, f), Buffer.from(await b.arrayBuffer())); return join(dir, f); };
  return Promise.all([save(toObj(m), 'a.obj'), save(toStl(m), 'a.stl'), save(to3mf(m), 'a.3mf'), save(toAmf(m), 'a.amf')]).then(async ([obj, stl, mf, amf]) => {
    const nt = m.indices.length / 3, nv = m.positions.length / 3;
    const objText = (await import('node:fs')).readFileSync(obj, 'utf8');
    assert.equal(objText.split('\n').filter(l => l.startsWith('v ')).length, nv);
    assert.equal(objText.split('\n').filter(l => l.startsWith('f ')).length, nt);
    const st = (await import('node:fs')).readFileSync(stl); assert.equal(st.readUInt32LE(80), nt); assert.equal(st.length, 84 + 50 * nt);
    execFileSync('unzip', ['-tq', mf]); // a valid zip
    const model = execFileSync('unzip', ['-p', mf, '3D/3dmodel.model'], { maxBuffer: 1 << 28 }).toString();
    assert.equal((model.match(/<triangle /g) || []).length, nt); assert.equal((model.match(/<m:color /g) || []).length, nv);
    const am = (await import('node:fs')).readFileSync(amf, 'utf8');
    assert.equal((am.match(/<triangle>/g) || []).length, nt); assert.ok(am.trim().endsWith('</amf>'));
  });
});

test('the compressed .ply reads back close to the original', () => {
  const p = ballPly(), { parts } = compressPly({ n: p.n, props: p.props, data: p.data });
  const total = parts.reduce((s, x) => s + x.byteLength, 0), buf = new Uint8Array(total); let o = 0;
  for (const x of parts) { buf.set(new Uint8Array(x.buffer || x, x.byteOffset || 0, x.byteLength), o); o += x.byteLength; }
  const a = readSplats(p.buf), b = readSplats(buf.buffer);
  assert.equal(b.n, a.n);
  // the compressed file reorders splats (Morton order): compare sorted positions and the mean colour and opacity
  const s = (x, k) => Array.from({ length: x.n }, (_, i) => x.pos[3 * i + k]).sort((u, v) => u - v);
  for (let k = 0; k < 3; k++) { const sa = s(a, k), sb = s(b, k); for (let i = 0; i < sa.length; i += 97) assert.ok(Math.abs(sa[i] - sb[i]) < 0.01, `axis ${k}`); }
  const mean = (x, f) => Array.from({ length: x.n }, (_, i) => f(x, i)).reduce((u, v) => u + v, 0) / x.n;
  assert.ok(Math.abs(mean(a, (x, i) => x.rgb[3 * i]) - mean(b, (x, i) => x.rgb[3 * i])) < 0.01);
  assert.ok(Math.abs(mean(a, (x, i) => x.alpha[i]) - mean(b, (x, i) => x.alpha[i])) < 0.01);
  assert.ok(Math.abs(mean(a, (x, i) => x.scale[3 * i]) - mean(b, (x, i) => x.scale[3 * i])) < 0.003);
});

test('photos that cut the subject’s top off still give a whole, closed model', () => { // Splat 28: wings on a flat head
  const cams = Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8, c = Math.cos(a), s = Math.sin(a), R = [c, 0, -s, 0, 1, 0, s, 0, c]; // round the ball, 4 away, y down
    return { R, t: [0, 0, 4], f: 200, cx: 100, cy: i % 8 ? 38 : 60, w: 200, h: 120 }; }); // most frames end at y = -0.76, the ball at -1
  const m = tsdfMesh(readSplats(ballPly().buf), cams, { box: { c: [0, 0, 0], up: [0, -1, 0], r: 1.3, floor: -1.3, top: 0.99 }, up: [0, -1, 0], res: 60, imgW: 160, smooth: 0 });
  const edges = new Map(), t = m.indices, p = m.positions; for (let k = 0; k < t.length; k += 3) for (let j = 0; j < 3; j++) { const a = t[k + j], b = t[k + (j + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`; edges.set(key, (edges.get(key) || 0) + 1); }
  assert.equal([...edges.values()].filter(c => c === 1).length, 0);
  let top = 0, wide = 0; for (let i = 0; i < p.length; i += 3) { top = Math.max(top, -p[i + 1]); if (-p[i + 1] > 0.8) wide = Math.max(wide, Math.hypot(p[i], p[i + 2])); }
  assert.ok(top > 0.92 && top < 1.2, `top at ${top.toFixed(2)}, the ball's is 1`); assert.ok(wide < 0.85, `${wide.toFixed(2)} wide near the top, the ball is 0.6`);
});

test("wall-coloured haze round a person's neck goes; the person, and haze anywhere else, stays", () => {
  const at = [], rgb = [], size = [], put = (p, c, r) => { at.push(...p); rgb.push(...c); size.push(r, r, r); }, red = [0.7, 0.1, 0.1], wall = [0.8, 0.78, 0.7];
  for (let y = -0.9; y <= 0.12; y += 0.03) for (let a = 0; a < 12; a++) { const r = y > -0.1 ? 0.09 : 0.05 + 0.1 * (y < -0.2); put([r * Math.cos(a * Math.PI / 6), y, r * Math.sin(a * Math.PI / 6)], red, 0.02); }
  const person = size.length / 3; for (let k = 0; k < 6; k++) put([0.17 + 0.01 * k, -0.12, 0], wall, 0.012);
  const neck = size.length / 3; for (let k = 0; k < 6; k++) put([0.17 + 0.01 * k, 0.05, 0], wall, 0.012); // beside the head
  const near = size.length / 3; for (let a = 0; a < 60; a++) for (let y = -2; y <= 2; y += 0.25) put([3 * Math.cos(a * Math.PI / 30), y, 3 * Math.sin(a * Math.PI / 30)], wall, 0.2);
  const n = size.length / 3, s = { n, pos: Float32Array.from(at), rgb: Float32Array.from(rgb), scale: Float32Array.from(size), rot: Float32Array.from({ length: 4 * n }, (_, i) => +(i % 4 === 0)), alpha: new Float32Array(n).fill(0.95) };
  const cams = Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12, c = Math.cos(a), d = Math.sin(a); return { R: [-d, 0, c, 0, -1, 0, c, 0, d].map((v, k) => (k < 3 ? [d, 0, -c][k] : k < 6 ? v : [-c, 0, -d][k - 6])), t: [0, 0, 1.5], f: 400, fy: 400, cx: 200, cy: 200, w: 400, h: 400 }; });
  const box = { c: [0, 0, 0], up: [0, 1, 0], floor: -1, top: 0.2, r: 0.4 }, out = clearNeck(s, cams, { c: [0, 0, 0], r: 0.12 }, box), gone = [...out.alpha].flatMap((v, i) => (v ? [] : [i]));
  assert.deepEqual(gone, [0, 1, 2, 3, 4, 5].map(k => person + k)); assert.ok(neck < near && s.alpha.every(v => v > 0.9));
});

test('a model is drawn from its picture itself, not from shrunken copies where its patches run together; a room is', async () => {
  const { toGlb } = await import('../public/js/model-files.js'), m = { positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), indices: Uint32Array.of(0, 1, 2) }, uv = Float32Array.of(0, 0, 1, 0, 0, 1);
  const filter = async g => +/"minFilter":(\d+)/.exec(Buffer.from(g instanceof Blob ? await g.arrayBuffer() : g).toString('latin1'))[1];
  assert.equal(await filter(toGlb(m, uv, new Uint8Array(4))), 9729); assert.equal(await filter(toGlb(m, uv, new Uint8Array(4), 'x', true)), 9987);
});
