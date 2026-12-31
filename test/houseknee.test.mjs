import test from 'node:test'; import assert from 'node:assert/strict';
import { stripe, opened, inRooms, kneed } from '../public/js/houseknee.js'; import { closedRooms, noStubs, stripClosed } from '../public/js/houseclosed.js'; import { asideOf, standing, thinly, stairLooks } from '../public/js/scaffold.js';

const W = 160, H = 116, wall = f => ({ W, H, G: Float32Array.from({ length: W * H }, (_, i) => f(i % W, Math.floor(i / W))) });
test('the slanted cap of a stair wall is found, a blind\'s slats are not', () => {
  const s = stripe(wall((x, y) => (Math.abs(y - (40 + 0.7 * x)) < 2.5 ? 190 : 150))); assert.ok(s); assert.ok(Math.abs(s.k - 0.7) < 0.08, `${s.k}`); assert.ok(Math.abs(s.c + s.k * 1 - (1 + 0.7)) < 0.12, `${s.c}`);
  const b = stripe(wall((x, y) => (y % 8 < 3 ? 200 : 140))); assert.ok(!b, JSON.stringify(b)); assert.ok(!stripe(wall(() => 150)));
});
const box = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]], sides = (a, b, c, d) => [[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]], len = E => E.reduce((s, e) => s + Math.hypot(e[2] - e[0], e[3] - e[1]), 0);
test('a stairwell opens the wall it stands behind', () => {
  const h = opened({ u: 1, cells: [box(0, 0, 4, 4)], edges: sides(0, 0, 4, 4), inner: [], things: [] }, [4, 1, 5, 3]); assert.ok(inRooms(h, 4.5, 2)); assert.ok(Math.abs(len(h.edges) - 18) < 0.05, `${len(h.edges)}`); // 16 round the room, less 2, and 4 round the well
});
// a room, a hall and a wing round a space that is open on one side
const L = { u: 1, cells: [box(0, 0, 6, 3), box(0, 3, 2, 6), box(0, 6, 6, 8)], edges: [[0, 0, 6, 0], [6, 0, 6, 3], [6, 3, 2, 3], [2, 3, 2, 6], [2, 6, 6, 6], [6, 6, 6, 8], [6, 8, 0, 8], [0, 8, 0, 0]], inner: [[0, 3, 0.25, 3], [3, 3, 3, 1.5], [1, 0, 1, 0.2, 1, 2]], things: [] };
test('a space closed in on three sides is a room nobody filmed; one on two sides is outdoors', () => {
  const h = closedRooms(L); assert.equal(h.closed.length, 1); const [a, b, c, d] = h.closed[0]; assert.ok(a > 2.1 && b > 3.1 && c < 5.95 && d < 5.9, `${h.closed}`); assert.equal(h.cells.length, 4);
  const clean = stripClosed(h); assert.equal(clean.closed, undefined); assert.equal(clean.cells.length, L.cells.length); assert.equal(clean.edges.length, L.edges.length);
  const open = { u: 1, cells: [box(0, 0, 6, 3), box(0, 3, 2, 6)], edges: [[0, 0, 6, 0], [6, 0, 6, 3], [6, 3, 2, 3], [2, 3, 2, 6], [2, 6, 0, 6], [0, 6, 0, 0]], inner: [], things: [] }; assert.equal(closedRooms(open), open);
});
test('a stub of wall that ends in the open goes, a real one stays', () => assert.deepEqual(noStubs(L).inner, L.inner.slice(1)));
test('views aside of the filming stand in filmed rooms only', () => {
  const h = closedRooms(L), I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], cam = { R: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [-3, 1.4, 1.5] }, V = asideOf({ ax: I, house: h }, [cam], 40, 0); assert.equal(V.length, 40);
  for (const { R, t } of V) { const X = [0, 1, 2].map(i => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2])); assert.ok(standing(h, X[0], X[2])); } assert.ok(!standing(h, 4, 4.5)); assert.ok(standing(h, 3.6, 1.5));
});

test('model views go where the rooms were filmed least, not where nobody filmed', () => {
  const h = { u: 1, cells: [[[0, 0], [8, 0], [8, 3], [0, 3]]], edges: [[0, 0, 8, 0], [8, 0, 8, 3], [8, 3, 0, 3], [0, 3, 0, 0]], inner: [[4, 0, 4, 2]], things: [] }, T = thinly(h);
  for (let i = 0; i < 40; i++) T.add([0.3, 1.5, 1.5], [1, 0, 0]); T.add([7.8, 1.5, 0.8], [-1, 0, 0]); // the left half forty times, the right one once
  const left = T.worth([0.3, 1.5, 1.5], [1, 0, 0]), right = T.worth([7.8, 1.5, 0.8], [-1, 0, 0]); assert.ok(right > 5 * left, `${right} ${left}`);
  T.at.forEach(([x, z], i) => { if (x > 4.2 && x < 5 && z < 1) assert.ok(T.all[i] <= 1, 'seen through the wall'); });
  const U = thinly(h); assert.equal(U.worth([0.3, 1.5, 1.5], [1, 0, 0]), 0);
});

test('stairs are looked at from before their foot, up the flight', () => {
  const blocks = [0, 1, 2, 3].map(i => ({ x: 0, z: 2 + 0.15 * i, w: 1, d: 1.2 - 0.3 * i, h: 0.18 * (i + 1) })), L = stairLooks({ u: 1, things: [{ kind: 'stairs', name: 'Stairs', blocks }, { name: 'Sofa', blocks }] }, 30, Math.random);
  assert.equal(L.length, 30); for (const { x, z, yaw } of L) { assert.ok(z < 2 - 0.6 * 0.7, `${z}`); assert.ok(Math.sin(yaw) > 0.5, 'up the flight'); assert.ok(Math.abs(x) < 1.5); }
});

test('a slant in the photos never makes stairs where none were found', async () => {
  const S = { house: { u: 1, things: [{ kind: 'sofa' }], edges: [[0, 0, 0, 3]] } }, seen = { load: () => { throw new Error('looked'); } };
  assert.equal((await kneed(S, [seen], { maps: [] })).shape, S);
});
