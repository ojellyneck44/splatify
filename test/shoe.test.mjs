import test from 'node:test'; import assert from 'node:assert/strict';
import { addSoles, soleShade } from '../public/js/shoe.js';
test('a sole is built where the shoe stands: up at toe and heel, grooved, and nothing of the old block left under its rim', () => {
  const NX = 80, NY = 50, NZ = 46, h = 1 / 60, lo = [-0.17, -0.4, -0.08], field = new Float32Array(NX * NY * NZ).fill(3 * h), at = (x, y, z) => field[Math.round((x - lo[0]) / h) + Math.round((y - lo[1]) / h) * NX + Math.round((z - lo[2]) / h) * NX * NY]; // a solid block, as wide trousers filled straight down made it
  const shoes = [{ heel: [0, 0, 0], toe: [1, 0, 0], side: 1 }], up = [0, 0, 1]; addSoles({ field, NX, NY, NZ, lo, h }, shoes, up);
  assert.ok(at(0.3, 0, 0.12) > 0, 'solid in the middle'); assert.ok(at(0.99, 0, 0.05) < 0 && at(0.01, 0, 0.05) < 0, 'lifted at both ends'); assert.ok(at(0.3, 0.36, 0.05) < 0, 'the block beside it gone');
  let on = 0, off = 0; for (let l = 0.2; l < 0.38; l += h) (at(l, 0, 0.012) > 0 ? on++ : off++); assert.ok(on && off, 'blocks and grooves underneath');
  const shade = soleShade(shoes, up); assert.equal(shade(0.3, 0, 0.9), null); assert.ok(shade(0.3, 0, 0.001) > shade(0.3, 0, 0.03), 'darker in the grooves');
});
