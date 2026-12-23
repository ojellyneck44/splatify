// colmap.js looselyTied: a group of frames hanging on by a few points is left out; one well tied, or half the video, is not
import assert from 'node:assert/strict';
import { looselyTied } from '../public/js/colmap.js';
const images = Array.from({ length: 10 }, () => ({ registered: true })), pt = (...f) => ({ track: f.map(i => [i, 0]) }), many = (n, ...f) => Array.from({ length: n }, () => pt(...f));
const chain = (from, to, n) => Array.from({ length: to - from }, (_, i) => many(n, from + i, from + i + 1)).flat();
assert.deepEqual([...looselyTied(images, [...chain(0, 6, 40), ...chain(7, 9, 60), ...many(6, 6, 7)])].sort(), [7, 8, 9], 'three frames on 6 points');
assert.equal(looselyTied(images, [...chain(0, 6, 40), ...chain(7, 9, 60), ...many(12, 6, 7)]).size, 0, 'the same on 12');
assert.equal(looselyTied(images, [...chain(0, 4, 40), ...chain(5, 9, 40)]).size, 0, 'two halves: no telling which');
assert.equal(looselyTied(images.map((x, i) => (i === 9 ? { registered: false } : x)), chain(0, 8, 40)).size, 0, 'a frame never placed is not counted');
console.log('loosely tied ok');
