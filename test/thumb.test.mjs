// A splat's own picture for the lists (js/thumb.js), and the trainer never leaving a head out of every picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawThumb, headOf } from '../public/js/thumb.js';
import { lookAt } from '../public/js/texture.js';
import { GSTrainer } from '../public/vendor/splatjs-a84620c/gs/trainer.js';

// A head: a ball of splats at (1, -1.6, 0.5), skin on its +x side, dark hair on the rest; 12 head photos round it
const C = [1, -1.6, 0.5], r = 0.15;
const at = (a, d) => [C[0] + d * Math.cos(a), C[1], C[2] + d * Math.sin(a)];
const faces = Array.from({ length: 12 }, (_, i) => lookAt(at(i * Math.PI / 6 + Math.PI, 2), C, [0, -1, 0], { w: 210, h: 210, f: 1000 })); // 1.4 r to a side at distance 2
const n = 3000, s = { n, pos: new Float32Array(3 * n), scale: new Float32Array(3 * n).fill(0.012), rot: new Float32Array(4 * n), rgb: new Float32Array(3 * n), alpha: new Float32Array(n).fill(0.95) };
for (let i = 0; i < n; i++) {
  const y = 1 - 2 * (i + 0.5) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996, d = [q * Math.cos(a), y, q * Math.sin(a)];
  for (let k = 0; k < 3; k++) { s.pos[3 * i + k] = C[k] + r * d[k]; s.rgb[3 * i + k] = (d[0] > 0.3 ? [0.85, 0.62, 0.5] : [0.12, 0.1, 0.1])[k]; }
  s.rot[4 * i] = 1;
}

test('the head is found from its photos, and the picture shows the face though the filming began behind', () => {
  const h = headOf(faces);
  assert.ok(Math.hypot(...h.c.map((v, a) => v - C[a])) < 0.01); assert.ok(Math.abs(h.r - r) < 0.01);
  const T = drawThumb(s, { up: [0, -1, 0], cams: faces, faces }), mid = 4 * (T.w * (T.h >> 1) + (T.w >> 1));
  assert.equal(T.w, 480); assert.equal(T.h, 360);
  assert.ok(T.rgba[mid] > 180, 'skin in the middle'); assert.ok(T.rgba[0] < 40, 'nothing at the corner');
  assert.equal(drawThumb(s, {}), null);
});

// GSTrainer.setup up to its first buffer: what each target holds
function targets(names) {
  const t = Object.create(GSTrainer.prototype), images = names.map(name => ({ name, tw: 40, th: 40, rgb: new Float32Array(4800).fill(0.5) }));
  Object.assign(t, { opts: { headMask: { C: [0, 0, 0], r: 0.4 } }, device: { limits: { maxStorageBufferBindingSize: 1e9 } } });
  const log = console.log; console.log = () => {};
  try { t.setup({ n: 0 }, images.map((_, imgIdx) => ({ imgIdx, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 2], f: 40, cx: 20, cy: 20 })), images, 40, 40, 1); } catch { /* no GPU here */ } finally { console.log = log; }
  return t;
}
test('a head close-up counts as one by its name alone, and the head is only left out of frames when there are close-ups', () => {
  const both = targets(['0001.jpg', '0001-head.jpg']); // unflagged, as they reached the trainer on an iPhone (2026-12-22)
  assert.deepEqual(both.camMeta.map(m => !!m.crop), [false, true]);
  assert.ok(both.headStats.maskPx > 100 && both.headStats.maskPx < 1600); assert.match(both.headStats.crops[0], /blank 0%/);
  assert.equal(targets(['0001.jpg', '0002.jpg']).headStats.maskPx, 0);
});
