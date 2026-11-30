import assert from 'node:assert/strict';
import { deblurPicks } from '../public/js/deblur.js';

// 30 fps: sharp frames (focus 100) with a 1 s badly smeared stretch (focus 30) and a single dip (focus 80).
const frames = Array.from({ length: 300 }, (_, i) => ({ t: i / 30, focus: i >= 100 && i < 130 ? 30 : i === 200 ? 80 : 100 }));
const r = deblurPicks(frames, [50, 115, 200, 250], { minFrames: 0 }); // 115 is >0.4 s from any sharp frame
assert.ok(r.picks.includes(50) && r.picks.includes(250), 'sharp picks stay');
assert.ok(!r.picks.includes(200) && r.picks.some(i => Math.abs(i - 200) <= 8), 'a mild dip (80%) is swapped for a sharp neighbour');
assert.ok(!r.picks.includes(115), 'a pick inside a long smeared stretch with no sharp frame nearby is dropped');
assert.equal(r.swapped, 1); assert.equal(r.dropped, 1); assert.equal(r.after, 0);
assert.equal(deblurPicks(frames, [115, 116, 117], { minFrames: 3 }).picks.length, 3, 'never fewer than minFrames');
const mild = Array.from({ length: 300 }, (_, i) => ({ t: i / 30, focus: i >= 100 && i < 130 ? 45 : 100 }));
assert.ok(deblurPicks(mild, [115], { minFrames: 0 }).picks.includes(115), 'a mild stretch (above the 40% floor) is kept: coverage beats a small blur');
console.log('deblur ok');
