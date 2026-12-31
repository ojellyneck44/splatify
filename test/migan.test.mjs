import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLowMemoryDevice,
  shouldUseMigan,
  packMiganInputs,
  unpackMiganOutput,
  findHoleBoxes,
  filterSafeHoles,
  MIGAN_PARTS,
  MIGAN_TILE,
} from '../public/js/migan.js';
import { statSync } from 'node:fs';

test('migan split model files exist and are each under Cloudflare Pages 25 MB limit', () => {
  assert.equal(MIGAN_PARTS.length, 2);
  let total = 0;
  for (const p of MIGAN_PARTS) {
    const sz = statSync(new URL(`../public${p}`, import.meta.url)).size;
    assert.ok(sz > 1_000_000 && sz < 25 * 1024 * 1024, `${p} size ${sz} out of range`);
    total += sz;
  }
  assert.ok(total > 20_000_000 && total < 32_000_000, `unexpected total size ${total}`);
});

test('iPhone / low-memory detection forces WASM fallback to prevent second WebGPU device crash', () => {
  const iphone = detectLowMemoryDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', maxTouchPoints: 5 });
  assert.equal(iphone.ios, true);
  assert.equal(iphone.preferWasm, true);

  const mac = detectLowMemoryDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', maxTouchPoints: 0, deviceMemory: 16 });
  assert.equal(mac.ios, false);
  assert.equal(mac.preferWasm, false);

  const lowRam = detectLowMemoryDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', deviceMemory: 4 });
  assert.equal(lowRam.lowMem, true);
  assert.equal(lowRam.preferWasm, true);

  assert.equal(shouldUseMigan({ deviceMemory: 1 }), false);
  assert.equal(shouldUseMigan({ deviceMemory: 2 }), true);
  assert.equal(shouldUseMigan({}), true);
});

test('packMiganInputs and unpackMiganOutput preserve known pixels and fill only holes', () => {
  const w = 2, h = 2, n = w * h;
  const rgba = new Uint8Array([
    10, 20, 30, 255,   40, 50, 60, 255,
    70, 80, 90, 255,   100, 110, 120, 255,
  ]);
  const holeMask = new Uint8Array([0, 1, 0, 1]);
  const { image, mask } = packMiganInputs(rgba, holeMask, w, h);

  assert.deepEqual([...mask], [255, 0, 255, 0]); // 255 = keep, 0 = hole
  assert.equal(image[0], 10); assert.equal(image[n], 20); assert.equal(image[2 * n], 30);
  // Holes pre-filled with known-pixel mean ((10+70)/2=40, (20+80)/2=50, (30+90)/2=60) to avoid dark seam rings
  assert.equal(image[1], 40); assert.equal(image[n + 1], 50); assert.equal(image[2 * n + 1], 60);

  const fakeResult = new Uint8Array([
    200, 201, 202, 203,
    210, 211, 212, 213,
    220, 221, 222, 223,
  ]);
  const filled = unpackMiganOutput(fakeResult, rgba, holeMask, w, h);
  assert.equal(filled, 2);
  // Known pixels untouched
  assert.deepEqual([...rgba.slice(0, 4)], [10, 20, 30, 255]);
  assert.deepEqual([...rgba.slice(8, 12)], [70, 80, 90, 255]);
  // Hole pixels filled
  assert.deepEqual([...rgba.slice(4, 8)], [201, 211, 221, 255]);
  assert.deepEqual([...rgba.slice(12, 16)], [203, 213, 223, 255]);
});

test('findHoleBoxes bounds crops to <= MIGAN_TILE and skips empty tiles', () => {
  const w = 800, h = 600;
  const mask = new Uint8Array(w * h);
  for (let y = 100; y < 140; y++) for (let x = 200; x < 240; x++) mask[y * w + x] = 1;
  const boxes = findHoleBoxes(mask, w, h, { maxTile: MIGAN_TILE, pad: 16 });
  assert.equal(boxes.length, 1);
  assert.ok(boxes[0].w <= MIGAN_TILE && boxes[0].h <= MIGAN_TILE);
  assert.ok(boxes[0].x <= 200 && boxes[0].x + boxes[0].w >= 240);
  assert.ok(boxes[0].y <= 100 && boxes[0].y + boxes[0].h >= 140);
});

test('filterSafeHoles keeps thin cracks and spotted gaps while dropping deep solid chunks', () => {
  const w = 100, h = 100, mask = new Uint8Array(w * h);
  // Thin 6-px horizontal crack
  for (let y = 10; y < 16; y++) for (let x = 10; x < 80; x++) mask[y * w + x] = 1;
  // Deep 50x50 solid block
  for (let y = 40; y < 90; y++) for (let x = 40; x < 90; x++) mask[y * w + x] = 1;
  const safe = filterSafeHoles(mask, w, h, { maxRadius: 10 });
  // Thin crack kept 100%
  assert.equal(safe[13 * w + 45], 1);
  // Center of deep solid block dropped
  assert.equal(safe[65 * w + 65], 0);
  // Edge ring of deep block kept within maxRadius
  assert.equal(safe[41 * w + 41], 1);
});
