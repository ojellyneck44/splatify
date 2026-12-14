// How close is a room's exported 3D model to the room? Measured on roomtest.mjs's made-up room, whose true shape is known.
//   node roomtest.mjs make DIR; ROOM=1 node apptest.mjs …; node roomtest.mjs score DIR JOBID      (saves how the two line up)
//   node roommodel.mjs DIR JOBID [model.stl|.glb in the splat's units; none: made here by js/room.js]
// Two ways, in millimetres of the real room: "off" is from the model's surface to the nearest true one (what's there is
// right), "missed" from the true surface the cameras saw to the model's (what's missing). DIR/JOBID-model.png: both, side by side.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { join } from 'node:path';
import v8 from 'node:v8'; import { readSplats, covariances, renderView } from '../../public/js/mesh.js';
import { organic } from './organic.mjs'; import { roomPlanes, roomShape, onWalls } from '../../public/js/room.js'; import { readCloud } from '../../public/js/stereo.js'; import { roomViews, roomMesh } from '../../public/js/room-mesh.js'; import { printCheck } from '../../public/js/print.js';
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a);

// the true room: each solid's size, turn (about y) and middle, and the distance to it (under 0 inside)
export function truth(T) {
  const shapes = organic();
  const S = T.solids.map(({ type, m }) => { const col = [0, 1, 2].map(c => [m[4 * c], m[4 * c + 1], m[4 * c + 2]]), half = col.map(c => len(c) / 2); return { type, half, ax: col.map((c, i) => c.map(v => v / (2 * half[i]))), c: [m[12], m[13], m[14]] }; });
  const one = (s, p) => {
    const v = sub(p, s.c), q = s.ax.map(a => dot(v, a)), h = s.half;
    if (shapes[s.type]) { const { lo, hi, d } = shapes[s.type], far = len(q.map((x, i) => Math.max(lo[i] - x, 0, x - hi[i]))); return far > 0.1 ? far : d(q); } // 1:1, so its own metres are the room's
    if (s.type === 'sphere') { const a = len(q.map((x, i) => x / h[i])), b = len(q.map((x, i) => x / h[i] ** 2)); return b < 1e-9 ? -Math.min(...h) : a * (a - 1) / b; }
    const d = s.type === 'cylinder' ? [Math.hypot(q[0], q[2]) - h[0], Math.abs(q[1]) - h[1]] : q.map((x, i) => Math.abs(x) - h[i]);
    return Math.hypot(...d.map(x => Math.max(x, 0))) + Math.min(0, Math.max(...d));
  };
  return { S, sdf: p => { let d = Infinity; for (const s of S) { const e = one(s, p); if (e < d) d = e; } return d; }, which: p => { let d = Infinity, k = 0; S.forEach((s, i) => { const e = one(s, p); if (Math.abs(e) < d) { d = Math.abs(e); k = i; } }); return k; } };
}
// from the splat's units to the true room's metres
export const toRoom = A => p => { const v = sub(p, A.t).map(x => x / A.k); return [0, 1, 2].map(i => A.Q[i] * v[0] + A.Q[3 + i] * v[1] + A.Q[6 + i] * v[2]); };
export const stats = d => { const s = Float64Array.from(d).sort(), q = f => +(1000 * s[Math.min(s.length - 1, Math.floor(f * s.length))]).toFixed(1), in_ = mm => +(100 * s.filter(v => v <= mm / 1000).length / s.length).toFixed(1); return { n: s.length, median: q(0.5), p90: q(0.9), p95: q(0.95), p99: q(0.99), in5: in_(5), in10: in_(10), in20: in_(20), in50: in_(50) }; };
// The line-up settled on the splat's own measured points (view.json `shape`), which are good to half a millimetre where the cameras
// it starts from are a few millimetres and a quarter of a degree out: small turns, a shift and a scale that bring them onto the true
// surfaces, the half that fits best deciding.
export function settle(A, shape, tr) {
  let P = []; const R0 = toRoom(A), of = new Map(); for (let i = 0; i < shape.points.length; i += 4) { const p = shape.points.slice(i, i + 3), w = tr.which(R0(p)); if (!of.has(w)) of.set(w, []); of.get(w).push(p); } // the most exact come first; no thing has a bigger say than 120 points: a round rug had half of them, and fits at any turn
  for (const v of of.values()) P = P.concat(v.slice(0, 120)); let B = { Q: [...A.Q], k: A.k, t: [...A.t] };
  for (let it = 0; it < 25; it++) {
    const R = toRoom(B), rows = P.map(p => { const q = R(p), d = tr.sdf(q), g = [0, 1, 2].map(a => { const u = [...q], v = [...q]; u[a] += 0.001; v[a] -= 0.001; return (tr.sdf(u) - tr.sdf(v)) / 0.002; }); return { q, d, g }; }), cut = rows.map(r => Math.abs(r.d)).sort((a, b) => a - b)[Math.floor(0.6 * rows.length)] + 1e-4;
    const M = Array.from({ length: 7 }, () => new Float64Array(8)); for (const { q, d, g } of rows) { if (Math.abs(d) > cut || len(g) < 0.5) continue; const J = [g[0], g[1], g[2], g[2] * q[1] - g[1] * q[2], g[0] * q[2] - g[2] * q[0], g[1] * q[0] - g[0] * q[1], dot(g, q)]; for (let a = 0; a < 7; a++) { for (let b = 0; b < 7; b++) M[a][b] += J[a] * J[b]; M[a][7] -= J[a] * d; } }
    for (let a = 0; a < 7; a++) { M[a][a] += 1e-6; let p = a; for (let r = a + 1; r < 7; r++) if (Math.abs(M[r][a]) > Math.abs(M[p][a])) p = r; [M[a], M[p]] = [M[p], M[a]]; for (let r = 0; r < 7; r++) if (r !== a) { const f = M[r][a] / M[a][a]; for (let c = a; c < 8; c++) M[r][c] -= f * M[a][c]; } }
    const x = M.map((r, a) => r[7] / r[a]), [wx, wy, wz] = x.slice(3, 6), W = [1, -wz, wy, wz, 1, -wx, -wy, wx, 1], s = 1 + x[6]; // room' = s W room + shift
    const Q = [0, 1, 2].flatMap(i => [0, 1, 2].map(j => B.Q[3 * i] * W[3 * j] + B.Q[3 * i + 1] * W[3 * j + 1] + B.Q[3 * i + 2] * W[3 * j + 2])), n = [0, 1, 2].map(i => Q.slice(3 * i, 3 * i + 3)), e0 = n[0].map(v => v / len(n[0])), p1 = n[1].map((v, i) => v - dot(n[1], e0) * e0[i]), e1 = p1.map(v => v / len(p1)), e2 = [e0[1] * e1[2] - e0[2] * e1[1], e0[2] * e1[0] - e0[0] * e1[2], e0[0] * e1[1] - e0[1] * e1[0]];
    const Qn = [...e0, ...e1, ...(dot(e2, n[2]) < 0 ? e2.map(v => -v) : e2)], k = B.k / s; B = { Q: Qn, k, t: [0, 1, 2].map(i => B.t[i] - (Qn[3 * i] * x[0] + Qn[3 * i + 1] * x[1] + Qn[3 * i + 2] * x[2]) * k) }; if (Math.hypot(...x) < 1e-7) break;
  }
  return B;
}
// points the filming cameras could see on the true surface: rays from the true path marched to it
export function seenPoints(T, tr, { poses = 120, w = 48 } = {}) {
  const out = [], f = 0.5 / Math.tan(T.FOV * Math.PI / 360), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = len(a); return a.map(v => v / l); }, h = Math.round(w * 16 / 9);
  for (let i = 0; i < poses; i++) { const { eye, fwd } = T.poses[Math.floor((i + 0.5) * T.poses.length / poses)], x = unit(cross(fwd, [0, 1, 0])), y = cross(fwd, x);
    for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const a = (u + 0.5 - w / 2) / h, b = (v + 0.5 - h / 2) / h, d = unit([0, 1, 2].map(k => a * x[k] + b * y[k] + f * fwd[k])); let t = 0, e = 1; for (let k = 0; k < 200 && e > 0.0004 && t < 12; k++) { e = tr.sdf(eye.map((c, j) => c + t * d[j])); t += e; } if (e < 0.002) out.push(eye.map((c, j) => c + t * d[j])); } }
  return out;
}

if (process.argv[1].endsWith('roommodel.mjs')) {
  const [DIR, ID, CMD] = process.argv.slice(2), T = JSON.parse(readFileSync(join(DIR, 'truth.json'))), A0 = JSON.parse(readFileSync(join(DIR, `${ID}.align.json`))), tr = truth(T), sh = JSON.parse(readFileSync(join(DIR, 'view.json'))).shape, A = sh ? settle(A0, sh, tr) : A0, R = toRoom(A);
  if (sh) writeFileSync(join(DIR, `${ID}.settled.json`), JSON.stringify(A));
  const b = readFileSync(join(DIR, 'splat.ply')), s = readSplats(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), view = JSON.parse(readFileSync(join(DIR, 'view.json')));
  if (CMD === 'depth') { // how far the splat's own depth is out, by what it's of
    const ids = []; for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.02) ids.push(i); const cov = covariances(s, ids);
    for (const opaque of (process.env.OP || '0.7,0.5').split(',').map(Number)) { const all = [], by = {}; let none = 0, tot = 0;
      for (let c = 0; c < view.cams.length; c += 5) { const k = 512 / view.cams[c].h, cam = view.cams[c], m = renderView(s, ids, cov, { ...cam, f: cam.f * k, fy: (cam.fy ?? cam.f) * k, cx: cam.cx * k, cy: cam.cy * k, w: cam.w * k, h: 512 }, Math.round(cam.w * k), { opaque, maxRad: +process.env.RAD || 32 });
        for (let y = 2; y < m.h; y += 4) for (let x = 2; x < m.w; x += 4) { const d = m.depth[y * m.w + x]; tot++; if (!d) { none++; continue; } const q = [(x + 0.5 - m.cx) / m.fx * d - m.t[0], (y + 0.5 - m.cy) / m.fy * d - m.t[1], d - m.t[2]], P = R([0, 1, 2].map(i => m.R[i] * q[0] + m.R[3 + i] * q[1] + m.R[6 + i] * q[2])), e = tr.sdf(P); all.push(Math.abs(e)); const w = tr.which(P), where = ['floor', 'ceiling', 'back wall', 'front wall', 'left wall', 'bare wall'][w] || 'things'; (by[where] ??= []).push(e); } }
      console.log('depth at', opaque, 'none', (100 * none / tot).toFixed(1) + '%', JSON.stringify(stats(all))); for (const k in by) console.log('  ', k.padEnd(10), JSON.stringify(stats(by[k].map(Math.abs))), 'middle, signed:', (1000 * by[k].sort((a, b) => a - b)[by[k].length >> 1]).toFixed(1)); }
  } else {
    // the splat's shape (view.json), or for one made before that: solve.json's points (roomsolve.mjs), moved to this splat
    let shape = view.shape;
    if (shape && process.env.REPLAN) { const X = [], e = []; for (let i = 0; i < shape.points.length; i += 4) { X.push(shape.points.slice(i, i + 3)); e.push(shape.points[i + 3]); } shape = roomShape(roomPlanes(view.cams, X, e), X, e); } // REPLAN=1: the walls found again, with js/room.js as it is now
    if (!shape) { const S = JSON.parse(readFileSync(join(DIR, 'solve.json'))), A0 = JSON.parse(readFileSync(join(DIR, 'solve.align.json'))), R0 = toRoom(A0), fwd = p => [0, 1, 2].map(i => (A.Q[3 * i] * p[0] + A.Q[3 * i + 1] * p[1] + A.Q[3 * i + 2] * p[2]) * A.k + A.t[i]), X = S.points.map(p => fwd(R0(p.slice(0, 3)))), e = S.points.map(p => p[6] / A0.k * A.k); shape = roomShape(roomPlanes(view.cams, X, e), X, e); }
    const mf = join(DIR, `${ID}.views.bin`); let maps; if (existsSync(mf)) maps = v8.deserialize(readFileSync(mf)); else { maps = roomViews(s, view.cams); writeFileSync(mf, v8.serialize(maps)); }
    const t0 = Date.now(), opt = JSON.parse(process.env.OPT || '{}'); if (process.env.CLOUD) { const c = v8.deserialize(readFileSync(join(DIR, process.env.CLOUD))); const X = [], e = []; for (let i = 0; i < shape.points.length; i += 4) { X.push(shape.points.slice(i, i + 3)); e.push(shape.points[i + 3]); } shape = { ...shape, ...onWalls(shape, X, e, maps, c), cloud: { pos: c.pos, cell: c.cell } }; } else if (view.cloud) shape.cloud = readCloud(new Uint8Array(readFileSync(join(DIR, view.cloud))).buffer); /* CLOUD=file.bin: points for a splat made without them */ const mesh = roomMesh(maps, shape, opt), secs = (Date.now() - t0) / 1000;
    await measure(mesh, { secs, name: process.env.NAME || 'model' });
  }

  async function measure(mesh, { secs, name }) {
    const p = mesh.positions, t = mesh.indices, P = new Float64Array(p.length); for (let i = 0; i < p.length; i += 3) P.set(R([p[i], p[i + 1], p[i + 2]]), i);
    const [X, Y, Z] = T.SIZE, cut = Y - 0.14, inner = q => Math.abs(q[0]) < X / 2 + 0.04 && Math.abs(q[2]) < Z / 2 + 0.04 && q[1] > -0.04 && q[1] < cut;
    // points all over the model's inner surface, 25 mm apart or closer, in a lookup grid
    const pts = [], g = new Map(), cs = 0.05, key = q => `${Math.floor(q[0] / cs)},${Math.floor(q[1] / cs)},${Math.floor(q[2] / cs)}`;
    for (let f = 0; f < t.length; f += 3) { const [a, b, c] = [0, 1, 2].map(k => [P[3 * t[f + k]], P[3 * t[f + k] + 1], P[3 * t[f + k] + 2]]), m = Math.max(len(sub(a, b)), len(sub(b, c)), len(sub(c, a))), n = Math.max(1, Math.ceil(m / 0.012)); for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, q = a.map((x, k) => x + u * (b[k] - x) + v * (c[k] - x)); if (inner(q)) { pts.push(q); const k = key(q); if (!g.has(k)) g.set(k, []); g.get(k).push(q); } } }
    const near = q => { let d = 9; const c = q.map(v => Math.floor(v / cs)); for (let r = 0; r < 12 && d > (r - 1) * cs; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) { if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue; for (const w of g.get(`${c[0] + x},${c[1] + y},${c[2] + z}`) || []) { const e = len(sub(w, q)); if (e < d) d = e; } } return d; };
    const some = pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 60000)) === 0), seen = seenPoints(T, tr).filter(q => q[1] < cut - 0.02), S2 = seen.filter((_, i) => i % Math.max(1, Math.floor(seen.length / 30000)) === 0), miss = S2.map(near), kind = q => ['floor', 'ceiling', 'back wall', 'front wall', 'left wall', 'bare wall'][tr.which(q)] || 'things';
    // "off" only counts where a camera could have seen: what's hidden is filled in on purpose
    const G2 = new Set(); for (const q of seen) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) G2.add(`${Math.floor(q[0] / 0.1) + x},${Math.floor(q[1] / 0.1) + y},${Math.floor(q[2] / 0.1) + z}`);
    const off = some.map(q => ({ e: Math.abs(tr.sdf(q)), q, seen: G2.has(q.map(v => Math.floor(v / 0.1)).join()) })), by = {}; S2.forEach((q, i) => (by[kind(q)] ??= []).push(miss[i]));
    const ck = printCheck(mesh); console.log(`${name}: ${secs?.toFixed(0)} s, ${ck.triangles} triangles, ${ck.pieces} piece(s), open edges ${ck.openEdges}, pinched ${ck.pinchedEdges}, cell ${(1000 * mesh.cell / A.k).toFixed(1)} mm`);
    console.log('missed (true surface the cameras saw -> model)', JSON.stringify(stats(miss))); for (const k in by) console.log('   ', k.padEnd(10), JSON.stringify(stats(by[k])));
    const vis = off.filter(o => o.seen), things = {}; for (const o of vis) { const k = tr.which(o.q); if (k >= 6) (things[k] ??= []).push(tr.sdf(o.q)); }
    console.log('off (model -> true surface), all', JSON.stringify(stats(off.map(o => o.e)))); console.log('off, where a camera could see', JSON.stringify(stats(vis.map(o => o.e))));
    for (const k in things) if (things[k].length > 150) { const e = things[k].sort((a, b) => a - b), at = f => (1000 * e[Math.floor(f * e.length)]).toFixed(0), s = tr.S[k]; console.log('   ', `${s.type} ${s.half.map(h => (2 * h).toFixed(2)).join('x')}`.padEnd(28), String(e.length).padStart(5), 'signed (+ is too big) p5/25/50/75/95:', at(0.05), at(0.25), at(0.5), at(0.75), at(0.95)); } writeFileSync(join(DIR, `${name}.bin`), v8.serialize({ P, t, cut }));
  }
}
