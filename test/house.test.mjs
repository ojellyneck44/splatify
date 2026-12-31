// A made-up house, drawn as depth from places walked through it: its walls, its furniture and the solid made of them (js/house.js), and its empty air (js/houseair.js).
import { mostlySeen } from '../public/js/houseplan.js';
import test from 'node:test'; import assert from 'node:assert/strict';
import { surfaceNets, windsOutward } from '../public/js/mesh.js'; import { houseShape, houseMesh, houseSolid, legged, bare } from '../public/js/house.js'; import { houseAir, inAir, floorField, floorAt } from '../public/js/houseair.js'; import { printCheck } from '../public/js/print.js';
const H = 2.5, WALLS = [[0, 0, 10, 0], [10, 0, 10, 4], [10, 4, 6, 4], [6, 4, 6, 5], [6, 5, 0, 5], [0, 5, 0, 0], [6, 0, 6, 1.5], [6, 2.7, 6, 4]], BOX = [2, 1.8, 3.6, 2.6, 0.75]; // two rooms and the wall between them, with a doorway; a table
const cast = (o, d) => { let best = 1e9; const y = d[1] > 0 ? (H - o[1]) / d[1] : -o[1] / d[1]; if (y > 0) best = y; for (const [a, b, c, e] of WALLS) { const dx = c - a, dz = e - b, k = d[0] * dz - d[2] * dx; if (Math.abs(k) < 1e-9) continue; const s = ((a - o[0]) * dz - (b - o[2]) * dx) / k, v = ((a - o[0]) * d[2] - (b - o[2]) * d[0]) / k; if (s > 1e-6 && v >= 0 && v <= 1) best = Math.min(best, s); }
  let n = 0, f = 1e9; [[0, BOX[0], BOX[2]], [1, 0, BOX[4]], [2, BOX[1], BOX[3]]].forEach(([k, l, h]) => { const p = (l - o[k]) / d[k], q = (h - o[k]) / d[k]; n = Math.max(n, Math.min(p, q)); f = Math.min(f, Math.max(p, q)); }); return n < f && n > 1e-6 ? Math.min(best, n) : best; };
const look = (x, z, k) => {
  const a = k * Math.PI / 4 + 0.1, tilt = -0.25, f = [Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt)], r = [-Math.sin(a), 0, Math.cos(a)], dn = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]], R = [...r, ...dn, ...f], C = [x, 1.4, z], t = [0, 1, 2].map(i => -(R[3 * i] * C[0] + R[3 * i + 1] * C[1] + R[3 * i + 2] * C[2])), w = 120, h = 90, fx = 75, depth = new Float32Array(w * h), seen = [];
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const p = (u + 0.5 - w / 2) / fx, q = (v + 0.5 - h / 2) / fx, d = [0, 1, 2].map(i => r[i] * p + dn[i] * q + f[i]), s = cast(C, d); depth[v * w + u] = s; if (u % 12 === 5 && v % 12 === 5) seen.push(C.map((c, i) => c + s * d[i])); } return { R, t, fx, fy: fx, cx: w / 2, cy: h / 2, w, h, depth, seen, C };
};
const maps = []; for (const [x, z] of [[1, 1], [3, 1], [5, 1], [5, 4], [3, 4], [1, 4], [1, 2.4], [7, 1], [9, 1], [9, 3], [7, 3], [8, 2]]) for (let k = 0; k < 8; k++) maps.push(look(x, z, k));
const shape = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], size: 10, planes: [[0, -1, 0], [0, 1, 10], [1, -1, 0], [1, 1, H], [2, -1, 0], [2, 1, 5]].map(([axis, side, at]) => ({ axis, side, at, n: 100 })) };
const S = houseShape(maps, shape, {});
const area = P => Math.abs(P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
test('its floor has the house’s own outline, not the box round it, and the wall between its rooms', () => {
  assert.ok(S?.house); const A = S.house.cells.reduce((s, c) => s + area(c), 0); assert.ok(Math.abs(A - 46) < 2, `floor ${A.toFixed(1)} m², not 46`); // the box is 50
  for (const e of [...S.house.edges, ...S.house.inner]) assert.ok(Math.min(Math.abs(e[0] - e[2]), Math.abs(e[1] - e[3])) < 0.02, `a slanted wall ${e}`);
  assert.ok(S.house.inner.some(e => Math.hypot(e[0] - e[2], e[1] - e[3]) > 0.8), 'no wall between the rooms');
});
test('the table is one plain block of its own size', () => {
  const T = S.house.things.filter(t => t.x > 1.5 && t.x < 4.1 && t.z > 1.3 && t.z < 3.1); assert.equal(T.length, 1); const [a, b] = [T[0].w, T[0].d].sort((p, q) => q - p); assert.ok(Math.abs(a - 1.6) < 0.25 && Math.abs(b - 0.8) < 0.25 && Math.abs(T[0].tall - 0.75) < 0.15, `${a} × ${b}, ${T[0].tall} high`);
});
test('its models have no gaps, with furniture and as a floor plan', () => { for (const floorPlan of [false, true]) { const c = printCheck(houseMesh(S, { surfaceNets, windsOutward }, { floorPlan, res: 220, wall: 0.06, floor: 0.05 })); assert.deepEqual([c.pieces, c.openEdges, c.pinchedEdges], [1, 0, 0]); } });
test('the middle of a room and under the floor are kept clear; the table, the walls and the floor aren’t', () => {
  const A = houseAir(maps, S), clear = inAir(A, S), was = p => clear(...p); assert.ok(was([4.5, 1.3, 2.4]) && was([8, 1.2, 1.5]) && was([4, -0.4, 2])); for (const p of [[2.8, 0.74, 2.2], [2.8, 0.3, 2.2], [0.02, 1.2, 2.5], [5, 0.01, 3], [6, 1.2, 0.8]]) assert.ok(!was(p), `${p} was cleared`);
});
test('a floor that sags in the scan is followed: its splats stay, what hangs over it goes, and the last clear-out never touches the floor', () => {
  const u = S.house.u, y0 = S.planes.find(p => p.axis === 1 && p.side === -1).at, at = (x, y, z) => [0, 1, 2].map(k => S.ax[0][k] * x + S.ax[1][k] * (y0 + y * u) + S.ax[2][k] * z), [x0, x1] = [-1, 1].map(s => S.planes.find(p => p.axis === 0 && p.side === s).at), [z0, z1] = [-1, 1].map(s => S.planes.find(p => p.axis === 2 && p.side === s).at), mid = (x0 + x1) / 2, sag = x => (x > mid ? -0.12 : 0);
  const pts = []; for (let x = x0; x < x1; x += 0.12 * u) for (let z = z0; z < z1; z += 0.12 * u) pts.push(at(x, sag(x), z)); const floor = floorField(pts, S), over = floorAt(floor), z = (z0 + z1) / 2, lo = x0 + 0.2 * (x1 - x0), hi = x0 + 0.8 * (x1 - x0);
  assert.ok(Math.abs(over(lo, z) / u) < 0.02 && Math.abs(over(hi, z) / u + 0.12) < 0.02); const A = { ...houseAir(maps, S), floor }, now = inAir(A, S), last = inAir(A, S, { last: true });
  assert.ok(!now(...at(hi, -0.22, z)) && now(...at(lo, -0.22, z)) && now(...at(hi, -0.35, z))); assert.ok(!last(...at(lo, -0.35, z)) && !last(...at(hi, 0.05, z))); assert.ok(last(4.5, 1.3, 2.4));
});
test('a slanted wall is drawn only as far as most of it was seen', () => {
  assert.ok(mostlySeen([{ a: 0, b: 1.4 }], 0, 1.6)); assert.ok(mostlySeen([{ a: 0, b: 0.6 }, { a: 1, b: 1.6 }], 0, 2)); assert.ok(!mostlySeen([{ a: 1, b: 1.6 }], 0, 3.5)); assert.ok(!mostlySeen([{ a: 4, b: 6 }], 0, 1));
});
test('a low thing found by its height alone goes where the frames say floor, and stays where they say anything else', () => {
  // one camera 2 m up, looking straight down on a flat floor labelled k
  const see = k => ({ w: 40, h: 40, fx: 40, fy: 40, cx: 20, cy: 20, R: [1, 0, 0, 0, 0, 1, 0, -1, 0], t: [0, 0, 2], depth: new Float32Array(1600).fill(1.9), what: new Uint8Array(1600).fill(12), who: new Uint8Array(1600), segs: [{ k, sure: 1 }] });
  const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], plan = { u: 1, floor: 0, yaw: 0 }, low = { tall: 0.3, w: 1, d: 1, blocks: [{ x: 0, z: 0, w: 1, d: 1, h: 0.3, turn: 0, r: 0 }] }, left = (k, t) => bare([t], [see(k)], { ax }, plan, () => {}).length;
  assert.equal(left(118, low), 0); assert.equal(left(63, low), 1); assert.equal(left(118, { ...low, name: 'Coffee table' }), 1); assert.equal(left(118, { ...low, tall: 0.7 }), 1);
});
test('told what the frames show, it makes the table a table, once', () => {
  const see = m => { const of = new Uint8Array(m.w * m.h); m.depth.forEach((d, i) => { const c = [(i % m.w + 0.5 - m.cx) / m.fx, (Math.floor(i / m.w) + 0.5 - m.cy) / m.fy, 1], p = [0, 1, 2].map(k => m.C[k] + d * (m.R[k] * c[0] + m.R[3 + k] * c[1] + m.R[6 + k] * c[2])); of[i] = p[0] > BOX[0] - 0.02 && p[0] < BOX[2] + 0.02 && p[2] > BOX[1] - 0.02 && p[2] < BOX[3] + 0.02 && p[1] > 0.03 && p[1] < 0.8 ? 1 : 0; }); return { w: m.w, h: m.h, of, segs: [{ k: 199, sure: 1 }, { k: 67, sure: 1 }] }; };
  const F = houseShape(maps.map(m => ({ ...m, depth: m.depth.slice(), see: see(m) })), shape, {}), T = F.house.things.filter(t => t.x > 1.5 && t.x < 4.1 && t.z > 1.3 && t.z < 3.1); assert.equal(T.length, 1); assert.match(T[0].name, /able/); const [a, b] = [T[0].w, T[0].d].sort((p, q) => q - p); assert.ok(Math.abs(a - 1.6) < 0.25 && Math.abs(b - 0.8) < 0.25, `${a} × ${b}`);
  const c = printCheck(houseMesh(F, { surfaceNets, windsOutward }, { res: 220, wall: 0.06 })); assert.deepEqual([c.pieces, c.openEdges, c.pinchedEdges], [1, 0, 0]);
});
test('a screen low on a wall is a TV on a stand', () => {
  const see = (m, peak = 0) => { const of = new Uint8Array(m.w * m.h); m.depth.forEach((d, i) => { const c = [(i % m.w + 0.5 - m.cx) / m.fx, (Math.floor(i / m.w) + 0.5 - m.cy) / m.fy, 1], p = [0, 1, 2].map(k => m.C[k] + d * (m.R[k] * c[0] + m.R[3 + k] * c[1] + m.R[6 + k] * c[2])); of[i] = p[0] > BOX[0] - 0.02 && p[0] < BOX[2] + 0.02 && Math.abs(p[2] - (peak ? 0 : BOX[1])) < 0.02 && p[1] > 0.1 && p[1] < (peak && Math.abs(p[0] - 2.8) < 0.45 ? (peak > 1 ? 1.2 : 1.75) : peak > 1 ? 0.33 : 0.8) ? 1 : 0; }); return { w: m.w, h: m.h, of, segs: [{ k: 199, sure: 1 }, { k: 72, sure: 1 }] }; };
  const T = houseShape(maps.map(m => ({ ...m, depth: m.depth.slice(), see: see(m) })), shape, {}).house.things.filter(t => t.name === 'TV'); assert.equal(T.length, 1); assert.ok(Math.abs(T[0].w - 1.6) < 0.3 && T[0].blocks[1].h > T[0].blocks[0].h, JSON.stringify(T[0]));
  // on the wall, its middle seen as high as a cupboard: still one TV as wide as its stand, no cabinet made of that part
  const H = houseShape(maps.map(m => ({ ...m, depth: m.depth.slice(), see: see(m, 1) })), shape, {}).house.things.filter(t => /^TV/.test(t.name)); assert.deepEqual(H.map(t => t.name), ['TV']); assert.ok(Math.abs(H[0].w - 1.6) < 0.3, JSON.stringify(H[0]));
  // a screen narrower than its stand keeps its own width
  const [N] = houseShape(maps.map(m => ({ ...m, depth: m.depth.slice(), see: see(m, 2) })), shape, {}).house.things.filter(t => t.name === 'TV'); assert.ok(N.blocks[0].w > 1.1 && Math.abs(N.blocks[1].w - 0.9) < 0.2 && Math.abs(N.blocks[1].x - 2.8) < 0.1, JSON.stringify(N.blocks));
});
test('a table as high as a worktop that nobody can look under is a kitchen island', async () => {
  const { filled } = await import('../public/js/houselook.js'), t = { kind: 'table', blocks: [{ x: 0, z: 0, w: 1.1, d: 1.1, h: 0.86, turn: 0, r: 0 }] };
  assert.equal(filled(() => [0.4, 2], t, 1), true); assert.equal(filled(() => [2, 0.4], t, 1), false); assert.equal(filled(() => [0, 0], t, 1), false); assert.equal(filled(() => [0.4, 2], { ...t, blocks: [{ ...t.blocks[0], h: 0.74 }] }, 1), false);
});
test('chairs come along when their table is cut back, one to a short end, and stay at an island', async () => {
  const { reseat } = await import('../public/js/houselook.js'), box = (x, z, w, d, h) => ({ x, z, w, d, h, turn: 0, r: 0 }), table = (w, d) => ({ kind: 'table', x: 0, z: 0, blocks: [box(0, 0, w, d, 0.86)] }), chair = (x, z) => ({ kind: 'chair', seat: true, x, z, blocks: [box(x, z, 0.45, 0.45, 0.45)] });
  const L = [table(1.4, 3), chair(-0.75, 1), chair(-0.4, 1.55), chair(0.4, 1.55)], now = [table(0.9, 1.8), ...L.slice(1)], open = () => [2, 0.2], shut = () => [0.2, 2];
  const C = reseat(open, L, now, 1).filter(t => t?.seat); assert.equal(C.length, 2); assert.ok(Math.abs(C[0].x + 0.5) < 1e-6 && Math.abs(C[0].z) < 0.7 && C[0].blocks[0].x === C[0].x); assert.ok(Math.abs(C[1].x) < 1e-6 && Math.abs(C[1].z - 0.95) < 1e-6);
  assert.deepEqual(reseat(shut, L, now, 1).filter(t => t?.seat).map(t => t.x), [-0.75, -0.4, 0.4]);
});
test('a house with a sharp corner has no gaps in it', () => {
  const p = [[0, 0], [10, 0], [0, 5]], c = printCheck(houseMesh({ ...shape, house: { u: 1, cells: [p], edges: p.map((a, i) => [...a, ...p[(i + 1) % 3]]), inner: [], things: [] } }, { surfaceNets, windsOutward }, { res: 220, wall: 0.25 })); assert.deepEqual([c.pieces, c.openEdges, c.pinchedEdges], [1, 0, 0]);
});
test('if telling the furniture from the frames fails, the walls and plain blocks still come', () => {
  const L = [], F = houseShape(maps.map(m => ({ ...m, depth: m.depth.slice(), see: { w: 4, h: 4, of: new Uint8Array(16).fill(3), segs: [{ k: 67, sure: 1 }] } })), shape, { log: s => L.push(s) }); assert.ok(F.house.things.length && F.house.edges.length); assert.ok(L.some(l => /by its height alone/.test(l)));
});
test('the model takes its colours from the frames: a red table on a grey floor, blue behind it, and nothing where no frame looked', async () => {
  const { packPhotos, readPhotos, paintHouse } = await import('../public/js/housepaint.js'), { roomOutside } = await import('../public/js/room-mesh.js'), F = houseShape(maps.map(m => ({ ...m, depth: m.depth.slice() })), shape), u = F.house.u, thing = F.house.things[0], ax = F.ax, d3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], floor = F.planes.find(p => p.axis === 1 && p.side < 0).at, W = 64, H = 64;
  const mesh = houseMesh(F, { surfaceNets, windsOutward }, { res: 120, massing: true });
  // each frame coloured by what its depth lands on
  const paint = m => { const rgb = new Uint8Array(3 * W * H), C = [0, 1, 2].map(a => -(m.R[a] * m.t[0] + m.R[3 + a] * m.t[1] + m.R[6 + a] * m.t[2])); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = (x + 0.5) / W * m.w, Y = (y + 0.5) / H * m.h, z = m.depth[(Y | 0) * m.w + (X | 0)], c = [(X - m.cx) / m.fx * z - 0, (Y - m.cy) / m.fy * z, z], P = [0, 1, 2].map(a => C[a] + m.R[a] * c[0] + m.R[3 + a] * c[1] + m.R[6 + a] * c[2]), q = ax.map(a => d3(a, P)), on = Math.abs(q[0] - thing.x) < thing.w / 2 + 0.05 * u && Math.abs(q[2] - thing.z) < thing.d / 2 + 0.05 * u && q[1] > floor + 0.1 * u; rgb.set(on ? [200, 30, 30] : q[1] < floor + 0.1 * u ? [120, 120, 120] : [30, 30, 200], 3 * (y * W + x)); } return rgb; };
  const pics = maps.map(paint), file = packPhotos(maps.map((m, i) => ({ R: m.R, t: m.t, fx: m.fx / m.w, fy: m.fy / m.h, cx: m.cx / m.w, cy: m.cy / m.h, depth: m.depth, dw: m.w, dh: m.h, jpeg: Uint8Array.of(i) })), u), views = readPhotos(file.buffer, b => ({ rgb: pics[b[0]], w: W, h: H }));
  assert.equal(views.length, maps.length); const r = await paintHouse(mesh, views, { atlasSize: 1024, plain: roomOutside(mesh) }), P = mesh.positions, T = mesh.indices, seen = { table: [], floor: [], out: [] };
  for (let f = 0; f < T.length / 3; f++) for (const w of [[0.34, 0.33, 0.33], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7]]) { // places on the triangles, as flat parts have few corners
    const mix = g => w[0] * g(0) + w[1] * g(1) + w[2] * g(2), at = [0, 1, 2].map(k => mix(j => P[3 * T[3 * f + j] + k])), q = ax.map(a => d3(a, at)), px = [0, 1].map(k => Math.floor(mix(j => r.uv[6 * f + 2 * j + k]) * r.atlas.w)), c = [0, 1, 2].map(k => r.atlas.rgba[4 * (px[1] * r.atlas.w + px[0]) + k] / 255); if (Math.abs(q[0] - thing.x) < thing.w / 3 && Math.abs(q[2] - thing.z) < thing.d / 3 && q[1] > floor + 0.5 * thing.tall * u) seen.table.push(c); else if (Math.abs(q[1] - floor) < 0.01 * u && Math.hypot(q[0] - thing.x, q[2] - thing.z) > 1.2 * u) seen.floor.push(c); }
  const share = (L, ok) => L.filter(ok).length / L.length; assert.ok(seen.table.length && seen.floor.length); assert.ok(share(seen.table, c => c[0] > 2 * c[2]) > 0.9, 'table red'); assert.ok(share(seen.floor, c => Math.abs(c[0] - c[2]) < 0.15) > 0.7, 'floor grey ' + share(seen.floor, c => Math.abs(c[0] - c[2]) < 0.15)); assert.ok(r.uv.every(v => v >= 0 && v <= 1));
});
test('flat parts are a few big triangles: the same shape, still closed', async () => {
  const { flatten } = await import('../public/js/flatten.js'), n = 21, at = (x, y, z) => (x * n + y) * n + z, P = [], T = [], id = new Map(), v = (...p) => { const k = at(...p); if (!id.has(k)) { id.set(k, P.length / 3); P.push(...p); } return id.get(k); };
  for (let a = 0; a < 3; a++) for (const s of [0, n - 1]) for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) { const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => { const p = []; p[a] = s; p[(a + 1) % 3] = i + x; p[(a + 2) % 3] = j + y; return v(...p); }); if (!s) c.reverse(); T.push(c[0], c[1], c[2], c[0], c[2], c[3]); }
  const m = flatten({ positions: Float32Array.from(P), indices: Uint32Array.from(T) }, { near: 0.01 }), c = printCheck({ ...m, colors: new Float32Array(m.positions.length) }); assert.ok(m.indices.length / 3 < 200, `${m.indices.length / 3} triangles left of ${T.length / 3}`); assert.deepEqual([c.pieces, c.openEdges, c.pinchedEdges], [1, 0, 0]); assert.ok(Math.abs(c.volume - 8000) < 1, `volume ${c.volume}`);
});
test('seen from outside, a house is cut at its own outline: kept inside, hidden beyond it, its walls marked with the way out', async () => {
  const { houseMask } = await import('../public/js/viewer-controls.js'), M = houseMask({ ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], planes: [{ axis: 1, side: -1, at: 0 }, { axis: 1, side: 1, at: 2.5 }], house: { cells: [[[0, 0], [8, 0], [8, 3], [0, 3]], [[0, 3], [3, 3], [3, 7], [0, 7]]], edges: [[0, 0, 8, 0], [8, 0, 8, 3], [8, 3, 3, 3], [3, 3, 3, 7], [3, 7, 0, 7], [0, 7, 0, 0]] } });
  const at = (x, z) => { const i = Math.floor(x * M.x[0] + M.x[3]), j = Math.floor(z * M.z[2] + M.z[3]); return M.rgba.slice(4 * (j * M.n + i), 4 * (j * M.n + i) + 4); };
  for (const p of [[4, 1.5], [1.5, 5], [3.1, 5]]) assert.equal(at(...p)[0], 0, `${p} is hidden`); for (const p of [[3.3, 5], [6, 5], [-0.8, 3], [8.8, 1]]) assert.equal(at(...p)[0], 255, `${p} shows`); // an L: the yard in its corner is outside
  assert.equal(at(4, 1.5)[3], 0); const w = at(2.95, 5); assert.ok(w[3] === 255 && w[1] > 250 && Math.abs(w[2] - 128) < 3, `the wall's way out: ${w}`); assert.equal(houseMask({ planes: [] }), null);
});
test('a corner sofa is told from plain ones, and its corner is the one away from the person filming', async () => {
  const { cornerOf } = await import('../public/js/houseseen.js'), nx = 120, nz = 120, m = 0.05, patch = (...R) => { const q = new Set(); for (const [a, b, c, d] of R) for (let z = b; z < d; z++) for (let x = a; x < c; x++) q.add(z * nx + x); return [...q]; };
  const arms = [[20, 30, 39, 85], [39, 66, 70, 85]], L = cornerOf([patch(...arms)], [[20, 30, 70, 85]], [60, 40], nx, nz, m); // along the left and the far side, filmed from the open quarter
  assert.ok(L && L.share > 0.8, JSON.stringify(L)); assert.deepEqual([L.sx, L.sz], [1, -1]); assert.ok(Math.abs(L.x - 20) <= 2 && Math.abs(L.z - 85) <= 2);
  assert.equal(cornerOf([patch([20, 30, 39, 75])], [[20, 30, 39, 75]], [60, 50], nx, nz, m), null); // one plain couch
  assert.equal(cornerOf([patch([20, 30, 39, 75]), patch([60, 30, 79, 75])], [[20, 30, 39, 75], [60, 30, 79, 75]], [50, 100], nx, nz, m), null); // two across from each other
});

test('a counter hidden in part is still as deep at one end as at the other, and turns as it does', async () => {
  const { ribbon, band } = await import('../public/js/houselook.js'), { inPoly } = await import('../public/js/housethings.js'), m = 0.04, nx = 100, nz = 100, true_ = band([[30, 15], [30, 50], [50, 70], [75, 70]], 20), e = new Float32Array(nx * nz);
  for (let i = 0; i < e.length; i++) { const x = i % nx, z = (i / nx) | 0; e[i] = inPoly(true_, x + 0.5, z + 0.5) ? (x > 24 && x < 30 && z < 50 ? -0.2 : 1) : -1; } // a strip along the first run that no frame could see into
  const r = ribbon(e, nx, nz, [0, nx - 1, 0, nz - 1], m), p = band(r.line, r.w); let both = 0, any = 0; for (let i = 0; i < e.length; i++) { const a = inPoly(true_, i % nx + 0.5, ((i / nx) | 0) + 0.5), b = inPoly(p, i % nx + 0.5, ((i / nx) | 0) + 0.5); if (a && b) both++; if (a || b) any++; }
  assert.equal(r.line.length, 4); assert.ok(both / any > 0.9, `${both / any}`);
});

test('a sofa back takes the colour of a pillow 32 cm in front of it, a cupboard does not', async () => {
  const { paintHouse } = await import('../public/js/housepaint.js'), W = 120, H = 120, rgb = new Uint8Array(3 * W * H).map((_, i) => [20, 40, 160][i % 3]);
  const view = x0 => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [x0, 0, 0], fx: 1, fy: 1, cx: 0.5, cy: 0.5, depth: new Float32Array(W * H).fill(1.68), dw: W, dh: H, load: async () => ({ rgb, w: W, h: H }) });
  const blue = async thing => { const mesh = { positions: Float32Array.from([-0.5, 0.5, 2, 0.5, 0.5, 2, 0.5, -0.5, 2, -0.5, -0.5, 2]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]), outward: true, room: { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ends: [[-2, 2], [-0.5, 2], [0, 3]], house: { u: 1, edges: [[-2, 3, 2, 3]], things: [{ ...thing, x: 0, z: 2.3, w: 1.2, d: 0.6, tall: 1, blocks: [] }] } } }, d = (await paintHouse(mesh, [view(0), view(0.05), view(-0.05)], { atlasSize: 512 })).atlas.rgba; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 130 && d[i] < 50) n++; return n; };
  const sofa = await blue({ name: 'Sofa', kind: 'couch' }), cupboard = await blue({ name: 'Tall cupboard', kind: 'box' }); assert.ok(sofa > 20000, `${sofa} blue`); assert.ok(cupboard < 0.05 * sofa, `${cupboard} blue`);
});

test('a scrap of colour in a part nobody filmed is left out, and what was filmed keeps its own', async () => {
  const { paintHouse } = await import('../public/js/housepaint.js'), W = 200, H = 100, mesh = { positions: Float32Array.from([-2, 1, 2, 2, 1, 2, 2, -1, 2, -2, -1, 2]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]), outward: true, room: { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ends: [[-2, 2], [-1, 1], [0, 2]], house: { u: 1, edges: [[-2, 2, 2, 2]], things: [] } } };
  const view = x0 => { const depth = new Float32Array(W * H), rgb = new Uint8Array(3 * W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, red = x > 170 && x < 178 && y > 46 && y < 54; if (x < 110 || red) depth[i] = 2; rgb.set(red ? [250, 0, 0] : [200, 180, 150], 3 * i); } return { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [x0, 0, 0], fx: 0.5, fy: 1, cx: 0.5 - x0 / 4, cy: 0.5, depth, dw: W, dh: H, load: async () => ({ rgb, w: W, h: H }) }; };
  const paint = async () => { const r = await paintHouse(mesh, [view(0), view(0.02)], { atlasSize: 1024 }), d = r.atlas.rgba; let red = 0, beige = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 150 && d[i + 1] < 90) red++; if (Math.abs(d[i] - 200) < 12 && Math.abs(d[i + 1] - 180) < 12 && Math.abs(d[i + 2] - 150) < 12) beige++; } return { red, beige }; }, { red, beige } = await paint();
  assert.equal(red, 0); assert.ok(beige > 50000, `${beige} beige`);
});

test('a frame that stands 30 cm too low still paints the floor, and one that sees only something higher does not', async () => {
  const { paintHouse } = await import('../public/js/housepaint.js'), W = 90, H = 90, view = z => ({ R: [1, 0, 0, 0, 0, 1, 0, -1, 0], t: [0, 0, 0.5], fx: 0.5, fy: 0.5, cx: 0.5, cy: 0.5, depth: new Float32Array(W * H).fill(z), dw: W, dh: H, load: async () => ({ rgb: new Uint8Array(3 * W * H).map((_, i) => [40, 140, 60][i % 3]), w: W, h: H }) }); // looks straight down from 1.5 over the floor
  const green = async z => { const mesh = { positions: Float32Array.from([-1, -1, -1, -1, -1, 1, 1, -1, 1, 1, -1, -1]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]), outward: true, room: { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ends: [[-1, 1], [-1, 1], [-1, 1]], house: { u: 1, edges: [[-1, 1, 1, 1]], things: [] } } }, d = (await paintHouse(mesh, [view(z), view(z)], { atlasSize: 512 })).atlas.rgba; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 40) < 12 && Math.abs(d[i + 1] - 140) < 12) n++; return n; };
  assert.ok(await green(1.5) > 10000); assert.ok(await green(1.8) > 10000); assert.equal(await green(1.0), 0);
});

test('a table with a corner through a wall is pulled back to it, and one inside stays as it is', async () => {
  const { pulled } = await import('../public/js/house.js'), in_ = (x, z) => x <= 1 || z <= 0.6, B = { x: 0.5, z: 0.5, w: 1.4, d: 0.9, h: 0.75, turn: 0, r: 0 }; // the house's wall is at x = 1 past z = 0.6
  const q = pulled(B, in_, 1); assert.ok(q.x + q.w / 2 <= 1.001, `right side at ${q.x + q.w / 2}`); assert.ok(Math.abs(q.x - q.w / 2 + 0.2) < 1e-6 && q.d === 0.9); assert.deepEqual(pulled({ ...B, x: 0.2 }, in_, 1), { ...B, x: 0.2 });
});
test('a chair the frames look straight through is left out, one they stop at stays, and one few frames faced stays too', async () => {
  const { unseen } = await import('../public/js/houselook.js'), ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t = { kind: 'chair', seat: true, x: 0, z: 0, blocks: [{ h: 0.45, x: 0, z: 0, w: 0.45, d: 0.45, turn: 0 }, { h: 0.9, x: 0, z: 0.2, w: 0.45, d: 0.08, turn: 0 }] };
  const map = z => ({ R: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [0, 0.6, 2], fx: 50, fy: 50, cx: 40, cy: 40, w: 80, h: 80, depth: new Float32Array(6400).fill(z) }), left = (n, z) => unseen({ maps: Array.from({ length: n }, () => map(z)) }, { ax }, 0, 0, [t], 1).length;
  assert.equal(left(20, 4), 0); assert.equal(left(20, 2), 1); assert.equal(left(5, 4), 1);
});
test('a chair and a table stand on four legs in the model that is looked at: open under the seat, solid at a leg', () => {
  const house = { u: 1, cells: [[[-2, -2], [2, -2], [2, 2], [-2, 2]]], edges: [[-2, -2, 2, -2], [2, -2, 2, 2], [2, 2, -2, 2], [-2, 2, -2, -2]], inner: [] }, chair = { name: 'Chair', seat: true, blocks: [{ h: 0.45, x: 0, z: 0, w: 0.45, d: 0.45, turn: 0, r: 0 }, { h: 0.9, x: 0, z: 0.2, w: 0.45, d: 0.08, turn: 0, r: 0 }] };
  const at = blocks => houseSolid(house, { floor: 0, top: 2.5, T: 0.1, h: 0.025, blocks }), open = at(legged(chair, 1)), full = at(chair.blocks);
  assert.ok(full(0, 0.2, 0) > 0 && open(0, 0.2, 0) < 0 && open(0, 0.42, 0) > 0 && open(0, 0.7, 0.2) > 0 && open(0.175, 0.2, 0.175) > 0 && open(0, -0.05, 0) > 0);
  assert.equal(legged({ name: 'Sofa', blocks: chair.blocks }, 1), chair.blocks);
  { const one = [chair.blocks[0]]; assert.ok(legged({ kind: 'table', name: 'Low table', blocks: one }, 1).length > 1); assert.equal(legged({ kind: 'box', name: 'Low table', blocks: one }, 1), one); } // what the frames can't see through has no legs
});
test('a file to look at takes less material than a print, whose furniture is solid', () => {
  const G = { ...S, house: { ...S.house, things: S.house.things.map((t, i) => (i ? t : { ...t, name: 'Table', blocks: [{ h: 0.75, x: t.x, z: t.z, w: 1.4 * S.house.u, d: 1.4 * S.house.u, turn: 0, r: 0.7 * S.house.u /* round */ }] })) } };
  const [print, look] = [{ passes: 3 }, { passes: 3, look: true }].map(massing => printCheck(houseMesh(G, { surfaceNets, windsOutward }, { res: 220, wall: 0.06, massing })));
  assert.ok(look.volume < print.volume); assert.deepEqual([look.pieces, look.openEdges, look.pinchedEdges], [1, 0, 0]);
});
test('a sofa loses what the frames look straight through and keeps what they stop at; a table is left alone', async () => {
  const { carve } = await import('../public/js/housecarve.js'), h = 0.05, [NX, NY, NZ] = [50, 30, 50], lo = [-1.25, -0.2, -1.25], blocks = [{ h: 0.8, x: 0, z: 0, w: 1.6, d: 1.2, turn: 0, r: 0 }];
  const run = (kind, wall) => { // seen from the front (+z) by frames whose depth is a flat sheet at z = wall
    const field = new Float32Array(NX * NY * NZ); for (let z = 0, i = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) { const X = lo[0] + x * h, Y = lo[1] + y * h, Z = lo[2] + z * h; field[i] = Math.max(-Y, Math.min(0.8 - Math.abs(X), 0.6 - Math.abs(Z), 0.8 - Y)); }
    const v = { R: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [0, 0.5, 2.5], fx: 0.6, fy: 0.6, cx: 0.5, cy: 0.5, dw: 20, dh: 20, depth: new Float32Array(400).fill(2.5 - wall) };
    const moved = carve({ field, NX, NY, NZ, lo, h }, { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], house: { u: 1 } }, 0, [{ kind, blocks }], Array(9).fill(v)), at = (x, y, z) => field[Math.round((x - lo[0]) / h) + NX * (Math.round((y - lo[1]) / h) + NY * Math.round((z - lo[2]) / h))]; return { moved, at };
  };
  const cut = run('couch', -0.1); assert.ok(cut.moved && cut.at(0, 0.5, 0.45) < 0 && cut.at(0, 0.5, -0.3) > 0 && cut.at(0, 0.1, 0.45) < 0 && cut.at(0, -0.1, 0.45) > 0); // the front gone down to the floor, the back and the floor there
  assert.ok(run('couch', 0.6).at(0, 0.5, 0.45) > 0); assert.equal(run('table', -0.1).moved, null);
});
test('a table most frames call a worktop is an island, with as many stools as their outlines gather in, not one more', async () => {
  const { named } = await import('../public/js/house.js'), seat = z => ({ kind: 'chair', seat: true, name: 'Chair', x: -0.6, z, blocks: [{ h: 0.45, x: -0.6, z, w: 0.45, d: 0.45, turn: 0, r: 0 }] }), table = () => ({ kind: 'table', name: 'Table', tall: 0.74, blocks: [{ h: 0.74, x: 0, z: 0, w: 1, d: 2.2, turn: 0, r: 0 }] });
  const F = { counter: (x, z) => z > -0.6, abreast: [-0.45, -0.4, -0.4, -0.35, 0.4, 0.4, 0.45, 0.5, 1].map(z => [-0.7, z]) }, L = [table(), seat(-0.65), seat(-0.06), seat(0.54)]; named(F, L, 1);
  assert.deepEqual(L.map(t => t.name), ['Kitchen island', 'Bar stool', 'Bar stool']); assert.ok(Math.abs(L[1].z + 0.4) < 0.11 && Math.abs(L[2].z - 0.42) < 0.11 && L[2].blocks[0].z === L[2].z);
  const D = [table(), seat(-0.65), seat(0.54)]; named({ ...F, counter: () => false }, D, 1); assert.deepEqual(D.map(t => t.name), ['Table', 'Chair', 'Chair']); // a dining table keeps its chairs
});
test("the plan's names lie on their things and never over each other", async () => {
  const { planOf } = await import('../public/js/room-plan.js'), box = (name, x, z) => ({ id: x, name, x, z, w: 1, d: 1, tall: 0.7, area: 1, blocks: [{ h: 0.7, x, z, w: 1, d: 1, turn: 0, r: 0 }] });
  const shape = { ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], planes: [[0, -1, -4], [0, 1, 4], [1, -1, 0], [1, 1, 2.6], [2, -1, -3], [2, 1, 3]].map(([axis, side, at]) => ({ axis, side, at })), house: { u: 1, cells: [[[-4, -3], [4, -3], [4, 3], [-4, 3]]], edges: [], inner: [], things: [box('Sofa', 0, 0), box('Beanbag', 0.1, 0.05), box('Table', 2, 2)], spots: [{ name: 'Lamp', x: -2, z: -2 }] } };
  const p = planOf(shape); assert.deepEqual(p.labels.map(l => l.text), ['Sofa', 'Table', 'Lamp']); assert.ok(p.label > 0 && p.labels.every(l => l.x > 0 && l.x < p.w && l.y > 0 && l.y < p.h));
});
test('a strip of chair along a couch is the end of it; a chair beside one stays', async () => {
  const { couchEnds } = await import('../public/js/houseseen.js'), n = 80, m = 0.05, at = (a, b, c, d) => { const q = new Map(); for (let z = b; z < d; z++) for (let x = a; x < c; x++) q.set(z * n + x, 1); return q; };
  const T = [{ kind: 'couch', at: at(10, 20, 28, 38) }, { kind: 'chair', at: at(28, 20, 34, 38), cut: 0.1 }, { kind: 'chair', at: at(10, 40, 20, 50), cut: 0.1 }], who = new Int32Array(n * n).fill(-1); T.forEach((t, k) => { for (const i of t.at.keys()) who[i] = k; });
  couchEnds(T, who, n, n, m); assert.equal(who[25 * n + 31], 0); assert.ok(T[0].at.has(25 * n + 31)); assert.equal(who[45 * n + 15], 2);
});
test('a table with chairs at it is as high as one sits at; one without, or an island, stays', async () => {
  const { seated } = await import('../public/js/house.js'), box = (x, z, w, d, h) => ({ h, x, z, w, d, turn: 0, r: 0 }), T = name => ({ kind: 'table', name, tall: 1.06, blocks: [box(0, 0, 1.3, 1.5, 1.06)] }), C = [-0.8, 0.8].map(x => ({ kind: 'chair', name: 'Chair', x, z: 0, tall: 0.9, blocks: [box(x, 0, 0.45, 0.45, 0.45)] }));
  assert.equal(seated([T('Table'), ...C], 1)[0].blocks[0].h, 0.76); assert.equal(seated([T('Table'), C[0]], 1)[0].tall, 1.06); assert.equal(seated([T('Kitchen island'), ...C], 1)[0].tall, 1.06);
});
test('a chair drawn where each pass put it is one chair; two that frames show side by side stay two', async () => {
  const { oneChair } = await import('../public/js/houseseen.js'), chair = (x, z, frames) => ({ kind: 'chair', x, z, w: 0.45, d: 0.45, frames, blocks: [{ h: 0.45, x, z, w: 0.45, d: 0.45, turn: 0 }] }), L = () => [chair(0, 0, 3), chair(0.5, 0, 4)], apart = [{ f: 1, x: 0, z: 0 }, { f: 2, x: 0.5, z: 0 }, { f: 3, x: 0.02, z: 0 }];
  const one = oneChair(L(), apart, 1); assert.equal(one.length, 1); assert.equal(one[0].frames, 7); assert.ok(one[0].x > 0.25 && one[0].x < 0.35);
  assert.equal(oneChair(L(), [4, 5].flatMap(f => [{ f, x: 0, z: 0 }, { f, x: 0.5, z: 0 }]), 1).length, 2);
});
test('a slot too narrow to stand in, walled along both sides, is no room; a passage as narrow that goes on is', async () => {
  const { slots } = await import('../public/js/houseplan.js'), box = (x0, z0, x1, z1) => ({ room: true, p: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] }), plan = () => ({ u: 1, mid: [0, 0], cells: [box(0, 0, 4, 2), box(0, 2, 2, 3), box(2, 2, 2.3, 3), box(2.3, 2, 4, 3)], near: [{ i: 0, j: 1, A: [0, 2], B: [2, 2], L: 2 }, { i: 0, j: 2, A: [2, 2], B: [2.3, 2], L: 0.3 }, { i: 0, j: 3, A: [2.3, 2], B: [4, 2], L: 1.7 }, { i: 1, j: 2, A: [2, 2], B: [2, 3], L: 1 }, { i: 2, j: 3, A: [2.3, 2], B: [2.3, 3], L: 1 }], inner: [{ A: [2, 2], B: [2, 3] }, { A: [2.3, 2], B: [2.3, 3] }] });
  const shut = plan(); slots(shut); assert.deepEqual(shut.cells.map(c => c.room), [true, true, false, true]); assert.equal(shut.inner.length, 0);
  const kept = plan(); slots(kept, () => true); assert.ok(kept.cells[2].room);
  const open = plan(); open.inner.pop(); slots(open); assert.ok(open.cells[2].room);
});
test('what leans on a wall behind chairs that hide its foot is built; a scrap as high is not', async () => {
  const { extras } = await import('../public/js/housesolid.js'), nx = 100, nz = 100, c = 0.04, n = nx * nz, room = Uint8Array.from({ length: n }, (_, i) => (i % nx > 4 && i % nx < 95 && i >= 5 * nx && i < 95 * nx ? 1 : 0)), at = to => { const top = new Float32Array(n); for (let z = 30; z < to; z++) for (let x = 84; x < 95; x++) top[z * nx + x] = 0.85; return extras({ top, low: new Uint8Array(n) }, { room, nx, nz, c, lo: [0, 0] }, [], { u: 1 }); };
  const [t, ...more] = at(65); assert.ok(t && t.leans && t.wall && !more.length); assert.ok(t.d > 1.1 && t.w < 0.6, `${t.w} ${t.d}`); assert.equal(at(38).length, 0);
});
test('where a lighter photo takes over on a plain wall no step is left, and a door’s edge stays as sharp', async () => {
  const { seamless } = await import('../public/js/housepaint.js'), cw = 40, ch = 12, nc = cw * ch, KEEP = 6, who = new Int16Array(KEEP * nc).fill(-1), how = new Float32Array(KEEP * nc), col = new Float32Array(3 * KEEP * nc), mid = new Float32Array(3 * nc), own = x => (x < 30 ? 120 : 60); // a dark door from 30 on
  for (let c = 0; c < nc; c++) { const x = c % cw, w = Math.max(0, Math.min(1, (x - 17) / 4)), put = (j, v, h, g) => { who[KEEP * c + j] = v; how[KEEP * c + j] = h; col.fill(own(x) * g, 3 * (KEEP * c + j), 3 * (KEEP * c + j) + 3); }; if (w < 1) put(0, 0, 1 - w, 1); if (w > 0) put(1, 1, w, 1.2); mid.fill(own(x), 3 * c, 3 * c + 3); }
  const k = seamless([{ cw, ch, at: 0 }], { used: new Uint8Array(nc).fill(1), who, how, col, G: new Float32Array(6).fill(1), mid, nc, KEEP }), at = x => { const c = 5 * cw + x; return k[3 * c] * (how[KEEP * c] * col[3 * KEEP * c] + how[KEEP * c + 1] * col[3 * (KEEP * c + 1)]); };
  for (let x = 1; x < 29; x++) assert.ok(Math.abs(at(x) / at(x - 1) - 1) < 0.015, `a step at ${x}: ${at(x - 1)} ${at(x)}`); assert.ok(at(31) / at(28) < 0.56);
});
test('a wall far from everyone who filmed it still ends the room: its floor is not cut off where the looks got too long to count', async () => {
  const room = [[0, 0, 6.6, 0], [6.6, 0, 6.6, 3], [6.6, 3, 5.7, 3], [5.7, 3, 5.7, 4], [5.7, 4, 0, 4], [0, 4, 0, 0]], kept = WALLS.splice(0, WALLS.length, ...room), far = []; try { for (const [x, z] of [[0.6, 1], [1.2, 1], [1.8, 1], [1.8, 2], [1.8, 3], [1.2, 3], [0.6, 3], [0.6, 2]]) for (let k = 0; k < 8; k++) far.push(look(x, z, k)); } finally { WALLS.splice(0, WALLS.length, ...kept); }
  const h = houseShape(far, { ...shape, planes: shape.planes.map(p => p.axis === 0 && p.side > 0 ? { ...p, at: 6.6 } : p.axis === 2 && p.side > 0 ? { ...p, at: 4 } : p) }, {})?.house; assert.ok(h); assert.ok(Math.abs(Math.max(...h.edges.flatMap(e => [e[0], e[2]])) - 6.6) < 0.15, `ends at ${Math.max(...h.edges.flatMap(e => [e[0], e[2]])).toFixed(2)}, not 6.6`);
});
test('of two fridges a step apart the one more frames show is kept; one across the house stays too', async () => {
  const { oneFridge } = await import('../public/js/houseseen.js'), f = (x, frames) => ({ kind: 'fridge', x, z: 0, frames });
  assert.deepEqual(oneFridge([f(0, 2), f(1.1, 5), f(6, 3)], 1).map(t => t.x), [1.1, 6]);
});
test('the closed space between two rooms stays closed, though the wall behind both was plainly seen', async () => {
  const two = [[0, 0, 4, 0], [4, 0, 4, 1], [4, 1, 4.6, 1], [4.6, 1, 4.6, 0], [4.6, 0, 8, 0], [8, 0, 8, 5], [8, 5, 4.6, 5], [4.6, 5, 4.6, 2], [4.6, 2, 4, 2], [4, 2, 4, 5], [4, 5, 0, 5], [0, 5, 0, 0]], kept = WALLS.splice(0, WALLS.length, ...two), M = []; try { for (const [x, z] of [[1, 1], [3, 1.5], [3, 3], [1, 3], [2, 2], [5.4, 1.5], [7, 1], [7, 3], [5.4, 3], [6, 2]]) for (let k = 0; k < 8; k++) M.push(look(x, z, k)); } finally { WALLS.splice(0, WALLS.length, ...kept); }
  const h = houseShape(M, { ...shape, planes: shape.planes.map(p => p.axis === 0 && p.side > 0 ? { ...p, at: 8 } : p) }, {})?.house; assert.ok(h); const A = h.cells.reduce((s, c) => s + area(c), 0); assert.ok(Math.abs(A - 37.6) < 0.8, `floor ${A.toFixed(1)} m², not 37.6`);
});
test('a fridge beside a counter stands against the wall too, though a cupboard hangs over the gap', async () => {
  const { snug } = await import('../public/js/house.js'), B = (x, z, w, d, more) => ({ x, z, w, d, turn: 0, r: 0, h: 1, ...more }), f = { kind: 'fridge', name: 'Fridge', x: 0, z: 0.45, blocks: [B(0, 0.45, 0.8, 0.8, { h: 1.6 })] };
  snug([f, { name: 'Counter', blocks: [B(1.5, 0.6, 2, 0.6)] }, { kind: 'hung', name: 'Upper cupboards', blocks: [B(0.7, 0.8, 1.2, 0.35, { from: 1.4, h: 2 })] }], (x, z) => z < 1, 1);
  assert.ok(Math.abs(f.x - 0.1) < 0.03 && Math.abs(f.z - 0.6) < 0.03, `${f.x} ${f.z}`);
});
