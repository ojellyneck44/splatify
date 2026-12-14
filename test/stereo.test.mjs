// js/stereo.js: what's done with the measured depths (the matching itself needs a graphics card: scripts/dev/stereotest.mjs), and
// js/room.js onWalls: a wall the camera solve put in the wrong place and a little turned goes where the measured points are.
import test from 'node:test'; import assert from 'node:assert/strict';
import { agreed, fuse, partners, readCloud, writeCloud } from '../public/js/stereo.js'; import { onWalls, wallSpots, walled } from '../public/js/room.js'; import { roomMesh } from '../public/js/room-mesh.js';
const W = 60, H = 80, look = x => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [-x, 0, 0], f: 70, cx: 30, cy: 40, w: W, h: H }); // looking at a wall 3 away

test('depths three frames agree on are kept, a stray is dropped, and the points lie on the wall', async () => {
  const cams = [0, 0.3, 0.6, 0.9].map(look), maps = cams.map((_, i) => ({ depth: new Float32Array(W * H).fill(3), cost: new Float32Array(W * H), src: [0, 1, 2, 3].filter(j => j !== i) })); maps[1].depth[40 * W + 30] = 2;
  const ok = agreed(maps, cams, W, H); assert.equal(ok[1].depth[40 * W + 30], 0); assert.ok(Math.abs(ok[1].depth[40 * W + 31] - 3) < 1e-5);
  const c = await fuse(ok, cams, W, H, 0.05, { colours: async () => new Uint8Array(4 * W * H).fill(90) }); assert.ok(c.pos.length / 3 > 1000); for (let i = 2; i < c.pos.length; i += 3) assert.ok(Math.abs(c.pos[i] - 3) < 1e-4); assert.equal(c.rgb[0], 90);
  const back = readCloud(writeCloud(c)); assert.equal(back.pos.length, c.pos.length); assert.ok(Math.abs(back.cell - 0.05) < 1e-6); assert.ok(back.pos.every((v, i) => Math.abs(v - c.pos[i]) < 2e-4));
});

test('frames are matched with ones beside them, not with one that looks the other way', () => {
  const P = []; for (let i = 0; i < 400; i++) P.push([(i % 20) / 5 - 2, Math.floor(i / 20) / 5 - 2, 3]);
  const cams = [0, 0.3, 0.6].map(look).concat({ ...look(0.2), R: [-1, 0, 0, 0, 1, 0, 0, 0, -1] }), near = partners(cams, P); assert.ok(near[0].includes(1) && near[0].includes(2) && !near[0].includes(3)); assert.equal(near[3].length, 0);
});

// a room 4 x 2.5 x 5, seen from inside: its views drawn exactly, plain but for the floor
const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half = [2, 1.25, 2.5], colour = [[0.8, 0.8, 0.7], [0.4, 0.3, 0.2], [0.7, 0.8, 0.8]];
const views = []; for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, e = i % 2 ? 0.45 : -0.45, f = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)], x = [Math.cos(a), 0, -Math.sin(a)], y = [f[1] * x[2] - f[2] * x[1], f[2] * x[0] - f[0] * x[2], f[0] * x[1] - f[1] * x[0]], C = [-0.8 * Math.sin(a), 0.2, -0.8 * Math.cos(a)], R = [...x, ...y, ...f], t = [x, y, f].map(r => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2])), w = 90, h = 120, m = { R, t, w, h, fx: 70, fy: 70, cx: 45, cy: 60, depth: new Float32Array(w * h), rgb: new Float32Array(3 * w * h) };
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const q = [(u + 0.5 - 45) / 70, (v + 0.5 - 60) / 70, 1], d = [0, 1, 2].map(k => R[k] * q[0] + R[3 + k] * q[1] + R[6 + k] * q[2]); let s = Infinity, on = 0; for (let k = 0; k < 3; k++) { const l = (Math.sign(d[k]) * half[k] - C[k]) / d[k]; if (l < s) { s = l; on = k; } } m.depth[v * w + u] = s; for (let k = 0; k < 3; k++) m.rgb[3 * (v * w + u) + k] = colour[on][k]; } views.push(m); }
const pos = []; for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { const [a, b] = [0, 1, 2].filter(i => i !== k); for (let u = -half[a] + 0.02; u < half[a]; u += 0.03) for (let v = -half[b] + 0.02; v < half[b]; v += 0.03) { const p = [0, 0, 0]; p[k] = s * half[k]; p[a] = u; p[b] = v; pos.push(...p); } }
const cloud = { pos: Float32Array.from(pos), cell: 0.03 }, turn = 0.004, tilted = [[Math.cos(turn), 0, Math.sin(turn)], [0, 1, 0], [-Math.sin(turn), 0, Math.cos(turn)]];
const planes = []; for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) planes.push({ axis, side, at: side * half[axis] - (axis === 0 && side > 0 ? 0.04 : 0), n: 50, cells: 12 });
const pts = []; for (let i = 0; i < pos.length; i += 60) pts.push(pos.slice(i, i + 3));

test('a wall 4 cm out in a room turned a quarter of a degree goes where it was measured', () => {
  const g = onWalls({ ax: tilted, planes, size: 5 }, pts, pts.map(() => 0.001), views, cloud); assert.ok(Math.abs(g.ax[0][2]) < 0.0012, `turn left ${g.ax[0][2]}`);
  for (const p of g.planes) assert.ok(Math.abs(p.at - p.side * half[p.axis]) < 0.006, `${p.axis} ${p.side}: ${p.at}`);
});

test('what was measured puts right a splat with haze in front of a panel, and the model is one closed piece', () => {
  const shape = { ax, planes: planes.map(p => ({ ...p, at: p.side * half[p.axis] })), size: 5, points: pts.flatMap(p => [...p, 0.001]) };
  const hazy = views.map(m => { const depth = m.depth.slice(), rgb = m.rgb.slice(), C = [0, 1, 2].map(a => -(m.R[a] * m.t[0] + m.R[3 + a] * m.t[1] + m.R[6 + a] * m.t[2])); for (let v = 0; v < m.h; v++) for (let u = 0; u < m.w; u++) { const o = v * m.w + u, q = [(u + 0.5 - m.cx) / m.fx, (v + 0.5 - m.cy) / m.fy, 1], X = [0, 1, 2].map(k => C[k] + depth[o] * (m.R[k] * q[0] + m.R[3 + k] * q[1] + m.R[6 + k] * q[2])); if (X[2] < 2.49 || Math.abs(X[0]) > 0.7 || Math.abs(X[1]) > 0.6) continue; depth[o] *= 0.94; rgb.set([0.1, 0.3, 0.6], 3 * o); } return { ...m, depth, rgb }; });
  const panel = cloud => { const M = roomMesh(hazy, { ...shape, cloud }, { res: 110 }), z = []; for (let i = 0; i < M.positions.length; i += 3) { const [a, b, c] = M.positions.subarray(i, i + 3); if (Math.abs(a) < 0.5 && Math.abs(b) < 0.4 && c > 2 && c < 2.55) z.push(c); } const edges = new Map(); for (let f = 0; f < M.indices.length; f += 3) for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) { const [p, q] = [M.indices[f + i], M.indices[f + j]], k = p < q ? `${p} ${q}` : `${q} ${p}`; edges.set(k, (edges.get(k) || 0) + 1); } assert.ok([...edges.values()].every(n => n % 2 === 0)); return z.sort((a, b) => a - b)[z.length >> 1]; };
  const without = panel(null), measured = panel(cloud); assert.ok(without < 2.42, `without ${without}`); assert.ok(Math.abs(measured - 2.5) < 0.015, `with ${measured}`);
});

test('behind a bare wall is ruled out, in the room or beyond a gap in the wall is not', () => {
  const g = { ax, planes: planes.map(p => ({ ...p, at: p.side * half[p.axis] })), size: 5 }, w = wallSpots(g, pts, pts.map(() => 0.001), views), open = { ...w, spots: w.spots.filter(s => !(s.plane === 5)) }; // plane 5: the wall at z = 2.5, as if it were all window
  const W = walled(g, open, views); assert.ok(W.behind(-2.6, 0, 0)); assert.ok(!W.behind(-1.9, 0, 0)); assert.ok(!W.behind(0, 0, 3.2)); assert.ok(W.near(1.95, 0.2, 0.3)); assert.ok(!W.near(1.5, 0.2, 0.3)); assert.ok(walled(g, w, views).behind(0, 0, 3.2));
});
