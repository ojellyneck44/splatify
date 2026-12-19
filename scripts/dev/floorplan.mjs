// node floorplan.mjs JOBID OUT.png [HOST]: a room's Floor plan model (js/room-mesh.js floorPlan), made in Node from the splat on the dev
// server, drawn from above (grey by height: walls light, floor dark) and from a corner. For trying the plan without the model page.
import { writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { readSplats } from '../../public/js/mesh.js'; import { roomViews, roomMesh } from '../../public/js/room-mesh.js';
const [ID, OUT, HOST = 'http://localhost:8797'] = process.argv.slice(2);
const view = await fetch(`${HOST}/api/jobs/${ID}/view.json`).then(r => r.json()), s = readSplats(await fetch(`${HOST}/api/jobs/${ID}/splat.ply?r=2`).then(r => r.arrayBuffer()));
const all = view.cams, cams = all.length > 240 ? Array.from({ length: 240 }, (_, i) => all[Math.round(i * (all.length - 1) / 239)]) : all;
const t0 = Date.now(), maps = roomViews(s, cams), mesh = roomMesh(maps, view.shape, { res: 180, floorPlan: true, smooth: 0, even: 0, wall: 0.06, ...JSON.parse(process.env.OPT || '{}') });
const P = mesh.positions, ax = view.shape.ax, n = P.length / 3, q = i => ax.map(a => a[0] * P[3 * i] + a[1] * P[3 * i + 1] + a[2] * P[3 * i + 2]);
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < n; i++) { const v = q(i); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } }
const W = 700, H = 700, k = 660 / Math.max(hi[0] - lo[0], hi[2] - lo[2]), img = Buffer.alloc(3 * W * H, 255), zb = new Float32Array(W * H).fill(-Infinity);
const V = Array.from({ length: n }, (_, i) => q(i)), I = mesh.indices, X = v => 20 + (v[0] - lo[0]) * k, Y = v => 20 + (v[2] - lo[2]) * k;
for (let t = 0; t < I.length; t += 3) { // each triangle filled from above, the highest wins
  const a = V[I[t]], b = V[I[t + 1]], c = V[I[t + 2]], x0 = Math.max(0, Math.floor(Math.min(X(a), X(b), X(c)))), x1 = Math.min(W - 1, Math.ceil(Math.max(X(a), X(b), X(c)))), y0 = Math.max(0, Math.floor(Math.min(Y(a), Y(b), Y(c)))), y1 = Math.min(H - 1, Math.ceil(Math.max(Y(a), Y(b), Y(c))));
  const h = (Math.max(a[1], b[1], c[1]) - lo[1]) / (hi[1] - lo[1] || 1), g = Math.round(60 + 190 * h), d = (X(b) - X(a)) * (Y(c) - Y(a)) - (X(c) - X(a)) * (Y(b) - Y(a)); if (!d) continue;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const u = ((X(b) - x) * (Y(c) - y) - (X(c) - x) * (Y(b) - y)) / d, v = ((X(c) - x) * (Y(a) - y) - (X(a) - x) * (Y(c) - y)) / d; if (u < -0.02 || v < -0.02 || u + v > 1.04) continue; const o = y * W + x; if (h > zb[o]) { zb[o] = h; img.fill(g, 3 * o, 3 * o + 3); } }
}
const raw = join(tmpdir(), `fp-${ID}.rgb`); writeFileSync(raw, img); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', raw, OUT]);
console.log(OUT, `${n} vertices, ${mesh.indices.length / 3} triangles, ${((Date.now() - t0) / 1000).toFixed(0)} s; spans (room units)`, [0, 1, 2].map(i => (hi[i] - lo[i]).toFixed(2)).join(' x '));
