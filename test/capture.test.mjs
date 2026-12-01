import assert from 'node:assert/strict';
import { sharpness, shift1d, yawRate, Judge } from '../public/js/capture-analysis.js';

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
assert.ok(j.around > 330 && j.advice(25).key === 'done', 'a full circle at 15°/s takes about 24 s');
assert.deepEqual(j.summary(25), [], 'a good take gets no notes');
console.log('capture ok');
