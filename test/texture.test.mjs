// A ball of splats, red above and blue below, through the 3D model path: shape, texture, and the three textured files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tsdfMesh, placeMesh } from '../public/js/mesh.js';
import { ringCams, textureMesh } from '../public/js/texture.js';
import { toGlb, toObjZip, toUsdz } from '../public/js/model-files.js';

const N = 4000, s = { n: N, pos: new Float32Array(3 * N), scale: new Float32Array(3 * N).fill(0.06), rot: new Float32Array(4 * N), rgb: new Float32Array(3 * N), alpha: new Float32Array(N).fill(0.95) };
for (let i = 0; i < N; i++) { // even points on the unit sphere; up is -y, so "above" is y < 0
  const y = 1 - 2 * (i + 0.5) / N, r = Math.sqrt(1 - y * y), th = i * 2.399963;
  s.pos.set([r * Math.cos(th), y, r * Math.sin(th)], 3 * i); s.rot[4 * i] = 1; s.rgb.set(y < 0 ? [0.9, 0.1, 0.1] : [0.1, 0.1, 0.9], 3 * i);
}
const view = { target: [0, 0, 0], eye: [0, -1, -4], up: [0, -1, 0] }, cams = ringCams(view, 16);
const mesh = tsdfMesh(s, cams, { res: 60, imgW: 192 }), tex = textureMesh(s, mesh, cams, { up: view.up, size: 256, atlasSize: 1024 });

test('the ball comes out one closed solid, facing out', () => {
  const nt = mesh.indices.length / 3, P = mesh.positions;
  assert.ok(nt > 1000, `${nt} triangles`);
  for (let i = 0; i < P.length; i += 3) { const r = Math.hypot(P[i], P[i + 1], P[i + 2]); assert.ok(r > 0.8 && r < 1.35, `vertex at radius ${r}`); }
  assert.equal(tex.outward, mesh.outward);
});

test('nearly every triangle gets a picture, and the colours land where they belong', () => {
  const nt = mesh.indices.length / 3;
  assert.ok(tex.stats.unseen < 0.1 * nt, `${tex.stats.unseen} of ${nt} unseen`);
  for (const v of tex.uv) assert.ok(v >= 0 && v <= 1);
  let right = 0, n = 0; const P = mesh.positions, c = tex.colors;
  for (let i = 0; i < P.length / 3; i++) { const y = P[3 * i + 1]; if (Math.abs(y) < 0.3) continue; n++; if ((y < 0) === (c[3 * i] > c[3 * i + 2])) right++; }
  assert.ok(right > 0.95 * n, `${right} of ${n} vertices the right colour`);
});

test('.glb, .zip (obj) and .usdz are well formed', async () => {
  const placed = { ...placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up: view.up, heightMm: 1 }), outward: tex.outward }, jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const glb = new DataView(await toGlb(placed, tex.uv, jpeg).arrayBuffer());
  assert.equal(glb.getUint32(0, true), 0x46546c67); assert.equal(glb.getUint32(8, true), glb.byteLength);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb.buffer, 20, glb.getUint32(12, true))));
  assert.equal(json.accessors[3].count, mesh.indices.length);
  const names = async blob => { const b = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(b.buffer), out = []; let o = 0;
    while (dv.getUint32(o, true) === 0x04034b50) { const nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true), size = dv.getUint32(o + 18, true), name = new TextDecoder().decode(b.subarray(o + 30, o + 30 + nl)); out.push({ name, data: o + 30 + nl + xl }); o += 30 + nl + xl + size; } return out; };
  assert.deepEqual((await names(toObjZip(placed, tex.uv, jpeg, 'ball'))).map(f => f.name), ['ball.obj', 'ball.mtl', 'ball.jpg']);
  const usdz = await names(toUsdz(placed, tex.uv, jpeg, 'ball'));
  assert.deepEqual(usdz.map(f => f.name), ['model.usda', 'texture.jpg']);
  for (const f of usdz) assert.equal(f.data % 64, 0, `${f.name} data at ${f.data}`);
});

// photoDetail: the splat's drawing is a blurred pattern; the photo is the sharp pattern, darker (another exposure) and
// 3 px off. The result should be lined up, sharp and at the drawing's brightness: closer to the truth than the drawing.
{
  const { photoDetail } = await import('../public/js/texture.js');
  const w = 160, h = 120, truth = new Float32Array(3 * w * h), Q = new Float32Array(3 * w * h);
  const pat = (x, y) => (((x >> 3) + (y >> 4)) % 2 ? 0.8 : 0.3) * (0.9 + 0.1 * Math.sin(x / 7)); // blocky letters-ish
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { truth[3 * (y * w + x) + c] = pat(x, y); Q[3 * (y * w + x) + c] = 0.6 * pat(Math.max(0, x - 3), y); }
  const S = new Float32Array(3 * w * h); // the truth blurred (box 9x9): soft, like a splat drawing
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0, k = 0; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const X = Math.min(w - 1, Math.max(0, x + i)), Y = Math.min(h - 1, Math.max(0, y + j)); a += pat(X, Y); k++; } for (let c = 0; c < 3; c++) S[3 * (y * w + x) + c] = a / k; }
  const { rgb, matched } = photoDetail(S, Q, w, h);
  const err = a => { let e = 0, n = 0; for (let y = 16; y < h - 16; y++) for (let x = 16; x < w - 16; x++) { e += Math.abs(a[3 * (y * w + x)] - truth[3 * (y * w + x)]); n++; } return e / n; };
  assert.ok(matched > 0.8, `matched ${matched}`);
  assert.ok(err(rgb) < 0.6 * err(S), `photo detail error ${err(rgb).toFixed(3)} vs drawing ${err(S).toFixed(3)}`);
  console.log('photo detail ok', err(S).toFixed(3), '->', err(rgb).toFixed(3));
}

test('sharpenFace steepens an edge without ringing past the cap, and leaves flat areas alone', async () => {
  const { sharpenFace } = await import('../public/js/texture.js');
  const w = 20, h = 4, rgb = new Float32Array(3 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) rgb[3 * (y * w + x) + c] = x < 10 ? 0.3 : 0.7;
  const before = rgb.slice(); sharpenFace(rgb, w, h);
  const at = x => rgb[3 * (w + x)];
  assert.ok(at(9) < before[3 * (w + 9)] && at(10) > before[3 * (w + 10)], 'the edge gets steeper');
  assert.ok(Math.abs(at(9) - 0.3) <= 0.12 + 1e-6, 'capped');
  assert.ok(Math.abs(at(2) - 0.3) < 1e-6 && Math.abs(at(17) - 0.7) < 1e-6, 'flat areas untouched');
});

test('levelSeams: two pictures meeting at a seam agree there afterwards; the face picture never changes', async () => {
  const { levelSeams } = await import('../public/js/texture.js');
  // a strip of 4 x 2 quads in one 40 x 20 px picture space; left half labelled picture 0 (dark), right half picture 1 (bright)
  const W = 40, H = 20, mk = (v, face) => ({ w: W, h: H, face, rgb: new Float32Array(3 * W * H).fill(v) });
  const nv = 5 * 3, P = [], T = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 5; i++) P.push(4 + 8 * i, 2 + 8 * j);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) { const a = j * 5 + i; T.push(a, a + 1, a + 6, a, a + 6, a + 5); }
  const label = Int32Array.from({ length: T.length / 3 }, (_, f) => ((f >> 1) % 4 < 2 ? 0 : 1));
  const proj = new Float32Array(2 * nv * 2); for (let l = 0; l < 2; l++) proj.set(P, 2 * l * nv);
  const pics = [mk(0.4, false), mk(0.5, false)];
  assert.ok(levelSeams(pics, label, T, nv, proj) > 0);
  const at = (q, x, y) => q.rgb[3 * (y * W + x)];
  assert.ok(Math.abs(at(pics[0], 19, 10) - at(pics[1], 21, 10)) < 0.03, 'the seam (x = 20) no longer steps');
  const face = [mk(0.4, true), mk(0.5, false)]; levelSeams(face, label, T, nv, proj);
  assert.equal(at(face[0], 19, 10), Math.fround(0.4), 'the face picture is the anchor');
  assert.ok(Math.abs(at(face[1], 21, 10) - 0.4) < 0.03, 'the other picture meets it');
});
