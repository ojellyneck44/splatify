// colmap.js againPairs: a later pass of a room walk is looked through against the first, and no pair is matched twice
import assert from 'node:assert/strict';
import { againPairs } from '../public/js/colmap.js';
const p = againPairs(30, [{ a: 0, b: 12 }, { a: 3, b: 27 }]), has = (a, b) => p.some(q => q[0] === a && q[1] === b);
assert.ok(has(0, 27) && has(15, 27), 'far apart: looked at'); assert.ok(!has(0, 12) && !has(3, 27), 'matched already'); assert.ok(p.every(([a, b]) => b - a >= 12 && b < 30), 'neighbours are left to filming order');
assert.equal(againPairs(10, []).length, 0);
console.log('places seen twice ok');
