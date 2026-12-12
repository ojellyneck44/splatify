import assert from 'node:assert/strict';
import { sharpness, shift1d, yawRate, Judge, clockAt, lapOf } from '../public/js/capture-analysis.js';

// A checkerboard is sharp; a flat grey isn't.
const w = 16, h = 16, flat = new Float32Array(w * h).fill(128), check = flat.map((_, i) => ((i % w) + Math.floor(i / w)) % 2 ? 255 : 0);
assert.ok(sharpness(check, w, h) > 1000 && sharpness(flat, w, h) === 0, 'sharpness');
// A picture slid 3 samples to the right reads as a shift of 3.
const a = Float32Array.from({ length: 40 }, (_, i) => Math.sin(i / 3) * 50), b = Float32Array.from({ length: 40 }, (_, i) => Math.sin((i - 3) / 3) * 50);
assert.equal(shift1d(a, b, 8), 3, 'slide');
// Upright phone (gravity along y), turning about the vertical at 20°/s.
assert.equal(Math.round(yawRate({ alpha: 0, beta: 0, gamma: 20 }, { x: 0, y: 9.8, z: 0 })), 20, 'yaw');

const sample = (t, o = {}) => ({ t, lum: 120, sharp: 100, sharpCenter: 30, sharpEdge: 30, slide: 0.2, turn: 15, yaw: 15, ...o });
let j = new Judge();
assert.equal(j.push(sample(0)).key, 'good');
for (let t = 0.1; t < 2; t += 0.1) j.push(sample(t, { lum: 20 }));
assert.equal(j.advice(2).key, 'dark', 'too dark');
j = new Judge();
for (let t = 0; t < 2; t += 0.1) j.push(sample(t, { slide: 0.9 }));
assert.equal(j.advice(2).key, 'fast', 'too fast');
j = new Judge();
for (let t = 0; t < 25; t += 0.1) j.push(sample(t));
assert.ok(j.around > 330 && j.advice(25).key === 'lap2', 'a full circle at 15°/s takes about 24 s, then the high lap');
assert.ok(j.summary(25).some(n => n.includes('held high')), 'one lap: the review asks for a high and a low one');
for (let t = 25; t < 49; t += 0.1) j.push(sample(t));
assert.equal(j.advice(49).key, 'lap3', 'two laps: the low one next');
for (let t = 49; t < 73; t += 0.1) j.push(sample(t));
assert.equal(j.advice(73).key, 'done', 'three laps: done');
assert.deepEqual(j.summary(73), [], 'three good laps get no notes');
assert.ok(j.coverage.every(c => c === 'good') && j.gaps.length === 0, 'a steady full circle fills the whole ring');
// Coverage: walking either way round, a blurry stretch from 90° to 135° shows as amber and is named as a clock position.
for (const dir of [1, -1]) {
  j = new Judge();
  for (let t = 0; t < 26; t += 0.1) { const deg = j.around; j.push(sample(t, { yaw: dir * 15, sharp: deg >= 90 && deg < 135 ? 5 : 100 })); }
  assert.deepEqual(j.gaps.map(g => [g.kind, g.clock]), [['weak', "4 o'clock"]], `blurry stretch found walking ${dir > 0 ? 'one way' : 'the other'}`);
  assert.equal(j.advice(26).key, 'gaps', 'after a full circle with an amber stretch: go back over it');
  assert.ok(j.summary(26).some(n => n.includes("4 o'clock")), 'the review names where to film again');
}
// Half way round: the rest isn't a gap yet, it's still to come.
j = new Judge();
for (let t = 0; t < 12; t += 0.1) j.push(sample(t));
assert.deepEqual(j.gaps, [], 'the unwalked half is not a gap');
assert.equal(j.coverage.filter(c => c === 'none').length, 12, 'half the ring still grey');
assert.equal(clockAt(0, 0), "12 o'clock"); assert.equal(clockAt(0, 1), "12 to 1 o'clock"); assert.equal(clockAt(11, 12), "6 o'clock");
assert.deepEqual([0, 329, 330, 689, 690, 2000].map(lapOf), [1, 1, 2, 2, 3, 3], 'laps');
// a room: the same laps, tilted up then down, in its own words
j = new Judge({ room: true });
for (let t = 0; t < 25; t += 0.1) j.push(sample(t));
assert.match(j.advice(25).text, /ceiling/, 'a room: lap 2 tilted up at the ceiling');
for (let t = 25; t < 49; t += 0.1) j.push(sample(t));
assert.match(j.advice(49).text, /floor/, 'a room: lap 3 tilted down at the floor');
console.log('capture ok');

import { isInterlaced, deinterlace } from '../public/js/frames.js';
{
  const gw = 32, gh = 32, prog = new Uint8ClampedArray(gw * gh * 4), comb = new Uint8ClampedArray(gw * gh * 4);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = (y * gw + x) * 4;
    const vp = x < 16 ? 40 : 200; // clean vertical edge: progressive
    const vc = (y % 2 ? x < 14 : x < 18) ? 40 : 200; // alternating odd/even rows: interlaced comb
    prog[i] = prog[i + 1] = prog[i + 2] = vp; prog[i + 3] = 255;
    comb[i] = comb[i + 1] = comb[i + 2] = vc; comb[i + 3] = 255;
  }
  assert.equal(isInterlaced([{ w: gw, h: gh, data: prog }]), false, 'progressive edge not flagged');
  assert.equal(isInterlaced([{ w: gw, h: gh, data: comb }]), true, 'interlaced comb detected');
  deinterlace(comb, gw, gh);
  assert.equal(isInterlaced([{ w: gw, h: gh, data: comb }]), false, 'deinterlace removes combing');
  console.log('interlace ok');
}
