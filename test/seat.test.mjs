// What someone sits on comes off their model: a stand-in person of boxes, on a post, and standing.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { takeSeat } from '../public/js/seat.js';
const N = [70, 70, 140], h = 0.01, inside = (p, L) => L.some(([a, b, c, d, e, f]) => p[0] > a && p[0] < b && p[1] > c && p[1] < d && p[2] > e && p[2] < f);
const LEGS = [[0.42, 0.54, 0.12, 0.27, 0, 0.5], [0.42, 0.54, 0.43, 0.58, 0, 0.5]], TOP = [[0.12, 0.54, 0.12, 0.58, 0.46, 0.62], [0.1, 0.34, 0.1, 0.6, 0.55, 1.1], [0.14, 0.32, 0.25, 0.45, 1.1, 1.34]], POST = [0.12, 0.3, 0.27, 0.43, 0, 0.5];
const make = boxes => { const field = new Float32Array(N[0] * N[1] * N[2]).fill(-0.03); let i = 0; for (let z = 0; z < N[2]; z++) for (let y = 0; y < N[1]; y++) for (let x = 0; x < N[0]; x++, i++) if (inside([x * h, y * h, z * h], boxes)) field[i] = 0.03; return { field, NX: N[0], NY: N[1], NZ: N[2], lo: [0, 0, 0], h }; };
const at = (G, x, y, z) => G.field[Math.round(x / h) + N[0] * (Math.round(y / h) + N[1] * Math.round(z / h))] > 0;
test('the post goes, right up to a level underside; legs and body stay', () => {
  const G = make([...LEGS.map(b => b.map((v, k) => (k === 4 ? 0.04 : v))), ...TOP, POST, [0.46, 0.48, 0.2, 0.22, 0, 0.05]]), bare = make([...LEGS.map(b => b.map((v, k) => (k === 4 ? 0.04 : v))), ...TOP]), r = takeSeat(G, [0, 0, 1]); assert.ok(r, 'nothing found');
  let off = 0, body = 0; for (let i = 0; i < G.field.length; i++) { off += (G.field[i] > 0) !== (bare.field[i] > 0); body += bare.field[i] > 0; } assert.ok(off < 0.05 * body, /* the middle and the back of the underside are taken up too */ `${off} of ${body} cells differ`);
  for (const z of [0.05, 0.25, 0.42]) assert.ok(!at(G, 0.2, 0.35, z), `post left at ${z}`); assert.ok(!at(G, 0.47, 0.21, 0.02), 'a blade of grass left under the sole'); assert.ok(at(G, 0.2, 0.35, 0.56)); assert.ok(at(G, 0.48, 0.2, 0.2));
  assert.ok(r.near(0.2, 0.35, 0.48)); assert.ok(!r.near(0.48, 0.2, 0.2)); assert.ok(!r.near(0.2, 0.35, 0.8));
});
test('sitting on nothing, or standing: nothing changes', () => {
  for (const boxes of [[...LEGS, ...TOP], [[0.2, 0.32, 0.1, 0.25, 0, 0.7], [0.2, 0.32, 0.4, 0.55, 0, 0.7], [0.18, 0.36, 0.1, 0.55, 0.65, 1.3]]]) { const G = make(boxes), was = G.field.slice(); assert.equal(takeSeat(G, [0, 0, 1]), null); assert.deepEqual(G.field, was); }
});
test('a round seat is pressed level, so the figure rests on a table edge', () => {
  const G = make([...LEGS, ...TOP, POST]), ball = (x, y) => 0.46 + 1.5 * ((x - 0.28) ** 2 + (y - 0.35) ** 2); // underside sagging in the middle, up to 9 cm higher at its edge
  for (let z = 0, i = 0; z < N[2]; z++) for (let y = 0; y < N[1]; y++) for (let x = 0; x < N[0]; x++, i++) if (x * h < 0.4 && z * h > 0.4 && z * h < ball(x * h, y * h) && !inside([x * h, y * h, z * h], [POST])) G.field[i] = -0.03;
  assert.ok(takeSeat(G, [0, 0, 1])); const foot = []; for (let x = 14; x < 40; x++) for (let y = 14; y < 56; y++) { let z = 20; while (z < 80 && G.field[x + N[0] * (y + N[1] * z)] <= 0) z++; foot.push(z); }
  const low = Math.min(...foot), flat = foot.filter(z => z <= low + 1).length; assert.ok(flat > 0.35 * foot.length, `${flat} of ${foot.length} level`);
});
test('hollow between the legs and higher at the back, not one sagging bowl', () => {
  const G = make([...LEGS, ...TOP, POST]); assert.ok(takeSeat(G, [0, 0, 1])); const foot = (x, y) => { let z = 0.3; while (z < 0.8 && !at(G, x, y, z)) z += h; return z; };
  const under = foot(0.32, 0.2); assert.ok(foot(0.32, 0.35) > under + 0.03, 'as low between the legs as under them'); assert.ok(foot(0.14, 0.2) > under + 0.03, 'the back hangs as low as the seat'); assert.ok(foot(0.32, 0.5) < under + 0.02, 'the two sides differ');
});
