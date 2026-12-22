// The iPhone CPU matcher must give the GPU matcher's matches (COLMAP's brute-force rule)
import assert from 'node:assert/strict';
import { matchPair } from '../public/js/cpu-match-worker.js';
const f = Math.fround, INV = f(1 / (512 * 512)), ang = d => f(Math.acos(Math.min(f(INV * d), 1)));
const one = (X, Y) => { const nX = X.length / 128, nY = Y.length / 128, r = []; for (let i = 0; i < nX; i++) { let b = 0, s = 0, bi = -1; for (let j = 0; j < nY; j++) { let d = 0; for (let k = 0; k < 128; k++) d += X[i * 128 + k] * Y[j * 128 + k]; if (d > b) { s = b; b = d; bi = j; } else if (d > s) s = d; } r.push(bi < 0 || ang(b) > f(0.7) || ang(b) >= f(f(0.8) * ang(s)) ? -1 : bi); } return r; };
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const mk = n => { const a = new Uint8Array(n * 128); for (let i = 0; i < n; i++) { const v = []; let s = 0; for (let k = 0; k < 128; k++) { const x = rnd() ** 3; v.push(x); s += x * x; } s = Math.sqrt(s); for (let k = 0; k < 128; k++) a[i * 128 + k] = Math.min(255, Math.round(512 * v[k] / s)); } return a; };
const A = mk(200), B = mk(220);
for (let i = 0; i < 100; i++) for (let k = 0; k < 128; k++) B[(2 * i) * 128 + k] = Math.max(0, Math.min(255, A[i * 128 + k] + Math.round((rnd() - 0.5) * 20)));
const ab = one(A, B), ba = one(B, A), want = []; ab.forEach((j, i) => { if (j >= 0 && ba[j] === i) want.push([i, j]); });
const r = matchPair(A, B), got = [...r.ia].map((i, k) => [i, r.ib[k]]);
assert.ok(want.length > 50);
assert.deepEqual(got, want);
console.log('cpu-match: ok,', got.length, 'matches');
