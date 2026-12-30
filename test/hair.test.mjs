import test from 'node:test'; import assert from 'node:assert/strict'; import { finer, locksIn } from '../public/js/hair.js';
test('splitting part of a closed surface leaves it closed, and carries the colours along', () => {
  const P = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1], T = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5]; // an octahedron
  const m = finer({ positions: Float32Array.from(P), colors: Float32Array.from(P), indices: Uint32Array.from(T), cell: 1 }, (x, y, z) => z > -0.5, 0.3), e = new Map(); let long = 0;
  for (let f = 0; f < m.indices.length; f += 3) for (let k = 0; k < 3; k++) { const a = m.indices[f + k], b = m.indices[f + (k + 1) % 3], q = a < b ? `${a},${b}` : `${b},${a}`; e.set(q, (e.get(q) || 0) + 1); if (m.positions[3 * a + 2] > 0 && m.positions[3 * b + 2] > 0) long = Math.max(long, Math.hypot(...[0, 1, 2].map(i => m.positions[3 * a + i] - m.positions[3 * b + i]))); }
  for (const n of e.values()) assert.equal(n, 2); assert.ok(long <= 0.36, `longest ${long}`); assert.deepEqual(m.colors, m.positions); assert.equal(m.cell, 1);
});
test('a close-up says which way locks run, and which are light', () => {
  const w = 96, h = 96, rgba = new Uint8Array(4 * w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.fill(80 + 40 * Math.sin(x * 2 * Math.PI / 12), 4 * (y * w + x), 4 * (y * w + x) + 3); // locks straight down
  const { S, xx, xy, yy } = locksIn(null, { w, h, rgba, p: 2, k: 1 }), o = 48 * w; let light = 0, dark = 0; for (let x = 24; x < 72; x++) { const v = Math.sin(x * 2 * Math.PI / 12); if (v > 0.9) light += S[o + x]; if (v < -0.9) dark += S[o + x]; }
  assert.ok(xx[o + 48] > 50 * (yy[o + 48] + Math.abs(xy[o + 48]))); assert.ok(light > 0 && dark < 0);
});

test('long hair is followed from the crown down, and a shirt of the same colour under a bare neck is not', async () => {
  const { longHair } = await import('../public/js/hair.js');
  // a closed upright tube, 4 rings a unit; hair colour by height, seen by eight cameras round it
  const mm = 0.01, W = 48, R = 120, P = [], T = []; for (let r = 0; r < R; r++) for (let a = 0; a < W; a++) P.push(Math.cos(a / W * 2 * Math.PI), 1 - r * 0.05, Math.sin(a / W * 2 * Math.PI));
  for (let r = 0; r + 1 < R; r++) for (let a = 0; a < W; a++) { const p = r * W + a, q = r * W + (a + 1) % W; T.push(p, q, p + W, q, q + W, p + W); }
  const cams = paint => Array.from({ length: 8 }, (_, k) => { const y = k * Math.PI / 4, c = Math.cos(y), s = Math.sin(y), w = 200, h = 300, f = 200, rgba = new Uint8ClampedArray(4 * w * h); // looks at the tube's middle from 6 away, y down in the picture
    for (let j = 0; j < h; j++) { const at = 1 - 3 - (j - 150) * 5 / f; for (let i = 0; i < w; i++) rgba.set(paint(at) ? [60, 40, 30, 255] : [220, 170, 150, 255], 4 * (j * w + i)); }
    return { R: [c, 0, s, 0, -1, 0, s, 0, -c], t: [0, -2, 6], f, cx: 100, cy: 150, w, h, rgba }; });
  const mesh = { positions: Float32Array.from(P), indices: Uint32Array.from(T) }, high = i => mesh.positions[3 * i + 1], isHair = c => (c[0] < 140 ? 1 : 0);
  assert.ok(longHair(mesh, cams(y => y > -1.5), high, isHair, mm)?.hair, 'hair to y -1.5 found');
  assert.equal(longHair(mesh, cams(() => true), high, isHair, mm)?.hair ?? null, null, 'black clothes all the way down, joined to black hair by a hood, are no hair');
  assert.equal(longHair(mesh, cams(y => y > 0 || y < -1), high, isHair, mm)?.hair ?? null, null, 'a dark shirt under a neck left alone');
});
