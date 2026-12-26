// js/colmap.js dropStrayPieces: a short stretch of frames placed somewhere else (a look-alike room tied to the wrong place) is dropped;
// a walk through several rooms in small steps is kept whole.
import test from 'node:test'; import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null };
const { dropStrayPieces, holdsTogether } = await import('../public/js/colmap.js');
const cam = (x, y = 0) => ({ registered: true, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [-x, -y, 0] });
test('a stretch placed elsewhere is dropped, the walk kept', () => {
  const ims = Array.from({ length: 200 }, (_, i) => cam(0.1 * i));
  for (let i = 90; i < 100; i++) ims[i] = cam(50 + 0.1 * i, 30); // 10 frames tied to the wrong place
  assert.equal(dropStrayPieces(ims), 10);
  assert.equal(ims.filter(im => im.registered).length, 190);
  assert.ok(ims.slice(90, 100).every(im => !im.registered));
});
test('a walk in small steps loses nothing', () => {
  const ims = Array.from({ length: 200 }, (_, i) => cam(Math.cos(i / 10), Math.sin(i / 10) + 0.05 * i));
  assert.equal(dropStrayPieces(ims), 0);
});
test('placed in number but all in short pieces is not a layout to keep', () => {
  const pieces = Array.from({ length: 200 }, (_, i) => cam(0.1 * i + 40 * (Math.floor(i / 10) % 2), 7 * Math.floor(i / 10)));
  assert.equal(holdsTogether(pieces, 200), false); assert.ok(pieces.every(im => im.registered)); // only asked, nothing dropped
  const walk = Array.from({ length: 200 }, (_, i) => cam(0.1 * i)); assert.equal(holdsTogether(walk, 200), true); assert.equal(holdsTogether(walk, 240), false);
});
