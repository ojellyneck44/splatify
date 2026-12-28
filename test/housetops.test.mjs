// The house painter's joints and line-up (js/housecut.js, js/housealign.js) and tops as thick as they are (js/houseedge.js, js/housetops.js)
import test from 'node:test'; import assert from 'node:assert/strict';
import { apart } from '../public/js/houseedge.js'; import { tops, withSlabs } from '../public/js/housetops.js'; import { solved } from '../public/js/housealign.js'; import { cutter } from '../public/js/housecut.js';

test('a 4 cm edge measures 4 cm, wherever the frame puts it', () => {
  for (const off of [40, 48, 60]) { const w = 72, h = 152, S = new Float32Array(w * h); for (let y = 0; y < h; y++) S.fill(y < off ? 200 : y < off + 16 ? 130 : 40, y * w, (y + 1) * w); const { out } = apart(S); let d = 0; out.forEach((v, i) => { if (v > out[d]) d = i; }); assert.ok(Math.abs(d - 16) <= 1, `${d} rows, not 16`); }
});
const house = { u: 1, cells: [[[0, 0], [5, 0], [5, 5], [0, 5]]], edges: [] };
test('a worktop stands out over its cupboards only where there is room before it', () => {
  const c = { id: 1, name: 'Counter', top: 0.04, blocks: [{ x: 1, z: 0.3, w: 2, d: 0.6, h: 0.9, turn: 0, r: 0 }] }, s = { id: 2, name: 'Stove', blocks: [{ x: 2.4, z: 0.3, w: 0.8, d: 0.6, h: 0.9, turn: 0, r: 0 }] };
  const { slabs, things } = tops([c, s], house), P = things[0].blocks[0].p, X = P.map(p => p[0]), Z = P.map(p => p[1]); assert.equal(things[1], s); assert.equal(slabs.length, 1); assert.ok(Math.abs(slabs[0].from - 0.86) < 1e-9);
  assert.ok(Math.abs(Math.max(...Z) - 0.575) < 1e-6, 'the front is set back 2.5 cm'); assert.ok(Math.max(...X) > 1.99 && Math.min(...Z) < 0.01, 'not beside the stove or at the wall');
});
test('an L-shaped slab is closed and wound outward, whichever way its outline runs', () => {
  const L = [[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]]; for (const p of [L, [...L].reverse()]) for (const outward of [true, false]) {
    const m = withSlabs({ positions: new Float32Array(), indices: new Uint32Array(), colors: new Float32Array(), outward }, [{ p, from: 0.8, h: 0.9 }], 0, 1), q = i => m.positions.subarray(3 * i, 3 * i + 3), E = new Set(); let v = 0;
    for (let i = 0; i < m.indices.length; i += 3) { const t = m.indices.subarray(i, i + 3), [a, b, c] = [...t].map(q); for (let k = 0; k < 3; k++) E.add(t[k] + ',' + t[(k + 1) % 3]); v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
    for (const e of E) assert.ok(E.has(e.split(',').reverse().join())); assert.ok(Math.abs(v - (outward ? 0.5 : -0.5)) < 1e-5, `volume ${v}`); assert.equal(m.rims.size, 12); }
});
test('the cheapest joints really are the cheapest: held against every other way on small graphs', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; for (let k = 0; k < 60; k++) { const n = 7, r = () => 3 * rnd(), P = [], U = Array.from({ length: n }, () => [r(), r()]); for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (rnd() < 0.5) { const B = r(), D = r(); P.push([i, j, rnd() * (B + D), B, D]); }
    const E = x => U.reduce((s, q, i) => s + q[x[i]], 0) + P.reduce((s, [i, j, A, B, D]) => s + (x[i] ? (x[j] ? 0 : D) : x[j] ? B : A), 0); let best = Infinity; for (let m = 0; m < 1 << n; m++) best = Math.min(best, E(Array.from({ length: n }, (_, i) => (m >> i) & 1)));
    const g = cutter(n), s = U.map(q => q[1]), t = U.map(q => q[0]); for (const [i, j, A, B, D] of P) { s[i] += D - A; s[j] -= D; g.edge(i, j, B + D - A, 0); } for (let i = 0; i < n; i++) { const m = Math.min(s[i], t[i]); g.add(i, s[i] - m, t[i] - m); } assert.ok(Math.abs(E([...g.run()].map(v => (v ? 0 : 1))) - best) < 1e-4); }
});
test('frames that lie apart are laid on each other, and one wrong link does not drag them off', () => {
  const W = [2, 0, 2], at = [0, 3, -2, 1], link = (a, b, m) => ({ a, b, W, m: m || [at[a] - at[b], 0] }), s = solved(4, [link(0, 1), link(1, 2), link(2, 3), link(0, 3), link(0, 2), link(1, 3), link(0, 1, [9, 9])], 0.001); assert.ok(Math.abs(s[1][0] - s[2][0] - 5) < 0.4, `${s[1][0] - s[2][0]}`); assert.ok(Math.abs(s[0][0] - s[3][0] + 1) < 0.4);
});
