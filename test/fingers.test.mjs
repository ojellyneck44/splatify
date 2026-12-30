import test from 'node:test';
import assert from 'node:assert/strict';
import { fingersOnto } from '../public/js/fingers.js';

// A flat sheet of black cloth (mm) with a face at one end and a hand painted at the other, seen from straight above
test('a hand is read from the photo that shows its fingers apart; specks and rings are not fingers or gaps', () => {
  const W = 141, H = 61, positions = new Float32Array(3 * W * H), indices = [], faceW = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; positions.set([5 * x, 5 * y, 0], 3 * i); faceW[i] = Math.hypot(5 * x - 100, 5 * y - 150) < 60 ? 1 : 0; if (x && y) { const a = i - W - 1; indices.push(a, i, a + 1, a, i - 1, i); } }
  const skin = (merged, x, y) => Math.hypot(x - 100, y - 150) < 80 || Math.hypot(x - 640, y - 40) < 6 /* a pink speck */ || (x > 470 && x < 540 && y > 100 && y < 200 && Math.hypot(x - 500, y - 150) > 7 /* a ring */) || (x >= 540 && x < 600 && y > 100 && y < 200 && (merged || (y - 100) % 27 < 17));
  const photo = (file, f, merged) => { const w = 720, h = 320, rgba = new Uint8ClampedArray(4 * w * h), z = 1000; for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) rgba.set(skin(merged, 350 + (u + 0.5 - w / 2) * z / f, 150 + (v + 0.5 - h / 2) * z / f) ? [220, 170, 150, 255] : [20, 20, 20, 255], 4 * (v * w + u)); return { file, w, h, f, fy: f, cx: w / 2, cy: h / 2, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [-350, -150, z], rgba }; };
  // the camera looks along +z: the sheet must face it (-z)
  const bodies = [photo('merged.jpg', 1000, true), photo('apart.jpg', 990, false), photo('c.jpg', 980, true), photo('d.jpg', 970, true)], face = { size: 200, centre: [100, 150, 0] };
  const m = fingersOnto({ positions, indices: Uint32Array.from(indices), faceW, face }, bodies);
  assert.ok(m.fingers, 'gaps were found'); assert.equal(m.hand(520, 150, 0)[0], 'apart.jpg');
  const deepest = (x, y, r) => { let d = 0; for (let i = 0; i < m.positions.length; i += 3) if (Math.hypot(m.was[i] - x, m.was[i + 1] - y) < r) d = Math.max(d, Math.abs(m.positions[i + 2] - m.was[i + 2])); return d; };
  assert.ok(deepest(570, 122, 5) > 3, 'the gap between two fingers goes in'); assert.ok(deepest(500, 150, 8) < 1, 'the ring leaves no hole'); assert.ok(deepest(640, 40, 12) < 1, 'nor the speck a pit');
});
