import assert from 'node:assert/strict'; import { roomPlanes, wallSpots, roomShape } from '../public/js/room.js'; import { roomMesh, roomOutside } from '../public/js/room-mesh.js'; import { printCheck, prepareForPrint } from '../public/js/print.js';
// A made-up room, 5 x 2.5 x 4, turned 20° and tilted a little, filmed from a ring inside it; points on its surfaces with a known
// error each, a picture 3 cm off one wall with far more points than the wall, and strays outside.
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2832 * rnd()), c = Math.cos(0.35), s = Math.sin(0.35), turn = p => [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]], HALF = [2.5, 1.25, 2];
const cams = Array.from({ length: 36 }, (_, i) => { const a = i / 36 * 6.2832, C = [1.4 * Math.cos(a), 0.2, 1.1 * Math.sin(a)], z = norm([-C[0], [-0.3, 0.5, -1][i % 3], -C[2]]), x = norm(cross(z, [0, 1, 0])), y = cross(z, x), R = [x, y, z].flatMap(turn), D = turn(C); return { R, t: [0, 1, 2].map(k => -dot(R.slice(3 * k, 3 * k + 3), D)), C }; });
const P = [], err = [], put = (p, n, e) => { const q = [...p]; q[n] += e * gauss() / 3; P.push(turn(q)); err.push(e); };
for (let n = 0; n < 3; n++) for (const side of [-1, 1]) for (let i = 0; i < (n === 1 && side < 0 ? 600 : 60); i++) { const p = HALF.map(h => 2 * h * (rnd() - 0.5)); p[n] = side * HALF[n]; put(p, n, 0.004 + 0.02 * rnd()); }
for (let i = 0; i < 500; i++) put([0.8 * rnd(), 0.6 * rnd(), HALF[2] - 0.03], 2, 0.003);
for (let i = 0; i < 12; i++) { P.push(turn([6 * rnd() - 3, 1, 2.1 + rnd()])); err.push(0.03); }
const g = roomPlanes(cams, P, err); assert.ok(g); assert.equal(g.planes.length, 6, 'four walls, the floor and the ceiling');
for (const p of g.planes) { const size = Math.abs(p.at), want = HALF.map(h => Math.abs(h - size)).sort((a, b) => a - b)[0]; assert.ok(want < 0.012, `a surface within 12 mm of its place (${(1000 * want).toFixed(1)})`); }
assert.ok(g.ax.every(a => Math.max(...[turn([1, 0, 0]), [0, 1, 0], turn([0, 0, 1])].map(b => Math.abs(dot(a, b)))) > 0.9999), 'square to the room');
// what each camera sees: plain walls, each its own colour. Depth is hazy, 20 cm short, as a splat's is.
const colour = (n, side) => (n === 1 ? [0.5, 0.35, 0.2] : [0.8, 0.8 - 0.05 * n, 0.7 + 0.02 * side]), inv = p => [c * p[0] - s * p[2], p[1], s * p[0] + c * p[2]];
const maps = cams.map(k => { const w = 90, h = 160, f = 130, depth = new Float32Array(w * h), rgb = new Float32Array(3 * w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = [(x + 0.5 - w / 2) / f, (y + 0.5 - h / 2) / f, 1], r = inv([0, 1, 2].map(i => k.R[i] * d[0] + k.R[3 + i] * d[1] + k.R[6 + i] * d[2])); let t = 99, n = 0; for (let i = 0; i < 3; i++) { const v = (Math.sign(r[i]) * HALF[i] - k.C[i]) / r[i]; if (v > 0 && v < t) { t = v; n = i; } } depth[y * w + x] = t - 0.2; colour(n, Math.sign(r[n])).forEach((v, a) => { rgb[3 * (y * w + x) + a] = v; }); } return { R: k.R, t: k.t, fx: f, fy: f, cx: w / 2, cy: h / 2, w, h, depth, rgb }; });
assert.ok(wallSpots(g, P, err, maps).spots.length > 1500, 'the bare surfaces are recognised');
const m = roomMesh(maps, roomShape(g, P, err), { res: 70, post: grid => prepareForPrint(grid, [0, 1, 0], { sizeMm: 60, thicken: false, hollow: false, stand: false }) }), ck = printCheck(m);
assert.deepEqual([ck.pieces, ck.openEdges, ck.pinchedEdges], [1, 0, 0], 'one closed piece, ready to print');
const out = roomOutside(m), off = []; for (let f = 0; f < m.indices.length / 3; f++) if (!out.of(f)) { const q = inv([0, 1, 2].map(a => [0, 1, 2].reduce((t, j) => t + m.positions[3 * m.indices[3 * f + j] + a], 0) / 3)); if (q[1] < 1) off.push(Math.min(...HALF.map((h, i) => Math.abs(h - Math.abs(q[i]))))); }
off.sort((a, b) => a - b); assert.ok(off[off.length >> 1] < 0.015 && off[Math.floor(0.9 * off.length)] < 0.05, `the walls where they are, though the depth was 20 cm short (${off[off.length >> 1].toFixed(3)}, ${off[Math.floor(0.9 * off.length)].toFixed(3)})`);
console.log('room ok');
