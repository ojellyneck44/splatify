// node scripts/dev/roomprint.mjs JOBID OUT.glb ['{"res":180,"floorPlan":false,...}'] [HOST]: a room's model as the model page makes it
// (js/room-mesh.js roomMesh on the splat's views), in Node, one grey, to compare settings quickly: draw it with glbshots.mjs mono=1.
// The views are cached beside OUT (they take the longest).
import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import v8 from 'node:v8';
import { readSplats } from '../../public/js/mesh.js'; import { roomViews, roomMesh } from '../../public/js/room-mesh.js';
const [ID, OUT, OPT = '{}', HOST = 'http://localhost:8797'] = process.argv.slice(2), opt = JSON.parse(OPT);
const view = await fetch(`${HOST}/api/jobs/${ID}/view.json`).then(r => r.json()), buf = await fetch(`${HOST}/api/jobs/${ID}/splat.ply`).then(r => r.arrayBuffer());
const s = readSplats(buf), cache = `${OUT}.${ID}.views.bin`, t0 = Date.now();
let maps; if (existsSync(cache)) maps = v8.deserialize(readFileSync(cache)); else { maps = roomViews(s, view.cams); writeFileSync(cache, v8.serialize(maps)); }
const t1 = Date.now(), mesh = roomMesh(maps, view.shape, { res: 180, smooth: 4, even: 2.0, wall: 0.03, ...opt }), P = mesh.positions, T = mesh.indices;
console.log(`${ID}: ${P.length / 3} vertices, ${T.length / 3} triangles; views ${((t1 - t0) / 1000).toFixed(0)} s, mesh ${((Date.now() - t1) / 1000).toFixed(0)} s`);
// a bare GLB: positions and triangles, y up as the splat's room axes have it (ax[1] is up, possibly pointing down: flipped if so)
const ax = view.shape.ax, up = ax[1], n = P.length / 3, pos = new Float32Array(3 * n), fl = view.shape.planes.find(p => p.axis === 1 && p.side < 0), cl = view.shape.planes.find(p => p.axis === 1 && p.side > 0), flip = fl && cl && fl.at > cl.at ? -1 : 1; // floor below the ceiling
for (let i = 0; i < n; i++) { const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]; pos[3 * i] = p[0] * ax[0][0] + p[1] * ax[0][1] + p[2] * ax[0][2]; pos[3 * i + 1] = flip * (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]); pos[3 * i + 2] = flip * (p[0] * ax[2][0] + p[1] * ax[2][1] + p[2] * ax[2][2]); }
const idx = Uint32Array.from(T), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < pos.length; i++) { const a = i % 3; if (pos[i] < mn[a]) mn[a] = pos[i]; if (pos[i] > mx[a]) mx[a] = pos[i]; }
const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(idx.buffer)]);
const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength }],
  accessors: [{ bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min: mn, max: mx }, { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' }] };
let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8); head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
jh.writeUInt32LE(js.length, 0); jh.write('JSON', 4); bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4);
writeFileSync(OUT, Buffer.concat([head, jh, js, bh, bin])); console.log('wrote', OUT);
