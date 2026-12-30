// colmap.js looselyTied: a group of frames hanging on by a few points is left out; one well tied, or half the video, is not
import assert from 'node:assert/strict';
import { looselyTied, heldFrom } from '../public/js/colmap.js';
const images = Array.from({ length: 10 }, () => ({ registered: true })), pt = (...f) => ({ track: f.map(i => [i, 0]) }), many = (n, ...f) => Array.from({ length: n }, () => pt(...f));
const chain = (from, to, n) => Array.from({ length: to - from }, (_, i) => many(n, from + i, from + i + 1)).flat();
assert.deepEqual([...looselyTied(images, [...chain(0, 6, 40), ...chain(7, 9, 60), ...many(6, 6, 7)])].sort(), [7, 8, 9], 'three frames on 6 points');
assert.equal(looselyTied(images, [...chain(0, 6, 40), ...chain(7, 9, 60), ...many(12, 6, 7)]).size, 0, 'the same on 12');
assert.equal(looselyTied(images, [...chain(0, 4, 40), ...chain(5, 9, 40)]).size, 0, 'two halves: no telling which');
assert.equal(looselyTied(images.map((x, i) => (i === 9 ? { registered: false } : x)), chain(0, 8, 40)).size, 0, 'a frame never placed is not counted');
assert.equal(heldFrom([0, 1, 5, 9, 20, 90], 144, 70), 0); assert.equal(heldFrom([100, 110, 120, 143], 144, 70), 74, 'never past the end'); assert.equal(heldFrom([], 40, 70), 0, 'fewer frames than asked for');
console.log('loosely tied ok');
{ // each frame's most alike far pairs (iPhones): kept if either frame wants it, the rest left out
  const { farBest } = await import('../public/js/colmap.js');
  const p = (a, b, n) => ({ a, b, ia: { length: n } }), got = [...farBest([p(0, 5, 10), p(0, 6, 90), p(0, 7, 50), p(1, 7, 5), p(6, 7, 3)], 1)].map(x => `${x.a}-${x.b}`).sort();
  if (got.join() !== '0-5,0-6,0-7,1-7') throw new Error(`farBest: ${got}`);
}
