// node build-face.mjs FLAME.pkl OUTDIR: the face model asset (FLAME 2023 Open, CC-BY-4.0): the head surface with its eyeballs,
// the first K shape and E expression components as int16, and each vertex's face weight (1 on the face, 0 on scalp/ears/neck)
import { readPickle } from './pkl.mjs'; import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const [src, out] = process.argv.slice(2), K = 50, E = 10, N = 5023, o = readPickle(readFileSync(src));
const V = o.v_template.data, S = o.shapedirs.data, F = o.f.data, T = [];
for (let f = 0; f < F.length; f += 3) if (F[f] < N && F[f + 1] < N && F[f + 2] < N) T.push(F[f], F[f + 1], F[f + 2]);
let nose = 0; for (let i = 0; i < 3931; i++) if (V[3 * i + 2] > V[3 * nose + 2]) nose = i;
const [nx, ny, nz] = [V[3 * nose], V[3 * nose + 1], V[3 * nose + 2]], ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mask = new Float32Array(N);
for (let i = 0; i < N; i++) { const x = V[3 * i] - nx, y = V[3 * i + 1] - ny, z = V[3 * i + 2] - nz;
  mask[i] = ss(-0.085, -0.06, z) * ss(-0.1, -0.075, y) * (1 - ss(0.05, 0.07, y)) * (1 - ss(0.05, 0.068, Math.abs(x))); }
const comps = [...Array(K).keys(), ...Array.from({ length: E }, (_, e) => 300 + e)], M = comps.length, scale = [], q = new Int16Array(N * 3 * M);
comps.forEach((k, m) => { let mx = 0; for (let i = 0; i < N * 3; i++) mx = Math.max(mx, Math.abs(S[i * 400 + k])); scale.push(mx / 32767); for (let i = 0; i < N * 3; i++) q[m * N * 3 + i] = Math.round(S[i * 400 + k] / scale[m]); });
mkdirSync(out, { recursive: true });
const tmpl = Float32Array.from(V.subarray(0, 3 * N)), tri = Uint16Array.from(T);
const parts = [tmpl, mask, q, tri], bytes = parts.reduce((a, p) => a + p.byteLength, 0), bin = Buffer.alloc(bytes); let off = 0; const at = [];
for (const p of parts) { Buffer.from(p.buffer, p.byteOffset, p.byteLength).copy(bin, off); at.push(off); off += p.byteLength; }
writeFileSync(`${out}/face.bin`, bin);
writeFileSync(`${out}/face.json`, JSON.stringify({ source: 'FLAME 2023 Open (CC-BY-4.0), Li, Bolkart, Black, Li, Romero 2017', N, skin: 3931, K, E, nose, T: T.length / 3, offsets: { template: at[0], mask: at[1], comps: at[2], tri: at[3] }, scale }));
console.log(N, T.length / 3, 'tris', bytes, 'bytes, nose', nose, [nx, ny, nz].map(v => v.toFixed(3)));
