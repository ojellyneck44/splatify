import test from 'node:test'; import assert from 'node:assert/strict';
import { addSoles, soleShade } from '../public/js/shoe.js';
import { roundGrassSoles } from '../public/js/mesh.js';
test('a sole is built where the shoe stands: up at toe and heel, grooved, and nothing of the old block left under its rim', () => {
  const NX = 80, NY = 50, NZ = 46, h = 1 / 60, lo = [-0.17, -0.4, -0.08], field = new Float32Array(NX * NY * NZ).fill(3 * h), at = (x, y, z) => field[Math.round((x - lo[0]) / h) + Math.round((y - lo[1]) / h) * NX + Math.round((z - lo[2]) / h) * NX * NY]; // a solid block, as wide trousers filled straight down made it
  const shoes = [{ heel: [0, 0, 0], toe: [1, 0, 0], side: 1 }], up = [0, 0, 1]; addSoles({ field, NX, NY, NZ, lo, h }, shoes, up);
  assert.ok(at(0.3, 0, 0.12) > 0, 'solid in the middle'); assert.ok(at(0.99, 0, 0.05) < 0 && at(0.01, 0, 0.05) < 0, 'lifted at both ends'); assert.ok(at(0.3, 0.36, 0.05) < 0, 'the block beside it gone');
  let on = 0, off = 0; for (let l = 0.2; l < 0.38; l += h) (at(l, 0, 0.012) > 0 ? on++ : off++); assert.ok(on && off, 'blocks and grooves underneath');
  const shade = soleShade(shoes, up); assert.equal(shade(0.3, 0, 0.9), null); assert.ok(shade(0.3, 0, 0.001) > shade(0.3, 0, 0.03), 'darker in the grooves');
});
test('roundGrassSoles fills missing lower shoe from its own footprint with a rounded bottom rim, never a straight brick', () => {
  const NX = 40, NY = 24, NZ = 30, h = 0.01, lo = [-0.2, 0, -0.15], tau = 3 * h;
  const src = new Float32Array(NX * NY * NZ).fill(-tau);
  const idx = (x, y, z) => x + y * NX + z * NX * NY;
  // Visible shoe upper floating above grass (y in [0.07, 0.10]), x in [-0.10, 0.10], z in [-0.05, 0.05]
  for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
    const X = lo[0] + x * h, Y = lo[1] + y * h, Z = lo[2] + z * h;
    if (Y >= 0.07 && Y <= 0.10 && Math.abs(X) <= 0.10 && Math.abs(Z) <= 0.05) src[idx(x, y, z)] = tau;
  }
  const field = src.slice();
  roundGrassSoles({ field, src, NX, NY, NZ, lo, h, tau, u: [0, 1, 0], c: [0, 0, 0], top: 0.12, bottom: 0.01, H: 1.7, round: () => true });
  // Center is solid down to bottom (y=0.02) and empty below bottom (y=0.00)
  assert.ok(field[idx(20, 2, 15)] > 0, 'solid in middle above ground');
  assert.ok(field[idx(20, 0, 15)] < 0, 'empty below flat ground plane');
  // Outer rim near the top of the missing sole (y=0.06) stays full width; right at ground (y=0.01) it curves inward
  const edgeHigh = field[idx(10, 6, 15)], edgeLow = field[idx(10, 1, 15)];
  assert.ok(edgeHigh > edgeLow, `rim curves inward at bottom (${edgeHigh.toFixed(4)} > ${edgeLow.toFixed(4)})`);
  assert.ok(edgeLow < 0, 'bottom outer corner is rounded off, not a square brick');
});
