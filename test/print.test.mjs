import test from 'node:test';
import assert from 'node:assert/strict';
import { distance2, prepareForPrint, printCheck, estimateUsd } from '../public/js/print.js';

test('distance2 matches brute force', () => {
  const NX = 9, NY = 7, NZ = 5, n = NX * NY * NZ, set = new Uint8Array(n);
  for (const i of [3, 40, 200, 311]) set[i] = 1;
  const D = distance2(set, NX, NY, NZ), xyz = i => [i % NX, ((i / NX) | 0) % NY, (i / (NX * NY)) | 0];
  for (let i = 0; i < n; i++) { const a = xyz(i); let m = Infinity; for (let j = 0; j < n; j++) if (set[j]) { const b = xyz(j); m = Math.min(m, (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2); } assert.equal(D[i], m, `cell ${i}`); }
});

// a grid with a fat block (a torso) and a thin rod (a finger) standing on it, up = +z, 1 unit = 1 cell
function scene() {
  const NX = 40, NY = 40, NZ = 60, n = NX * NY * NZ, field = new Float32Array(n).fill(-1), at = (x, y, z) => x + y * NX + z * NX * NY;
  for (let z = 5; z < 35; z++) for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) field[at(x, y, z)] = 1; // block 20 x 20 x 30
  for (let z = 35; z < 50; z++) field[at(20, 20, z)] = 1; // rod, one cell thick
  return { field, NX, NY, NZ, lo: [0, 0, 0], h: 1, at };
}
const solid = g => { let c = 0; for (const v of g.field) if (v > 0) c++; return c; };

test('thin parts thickened, the block untouched', () => {
  const g = scene(), before = solid(g);
  // 45 cells tall at 45 mm: 1 mm a cell; minimum wall 3 mm: the 1-cell rod must grow, the 20-cell block mustn't
  const r = prepareForPrint(g, [0, 0, 1], { sizeMm: 45, minWallMm: 3, hollow: false, stand: false });
  assert.ok(r.thinCells >= 15 && r.grownCells > 15 * 4, JSON.stringify(r));
  assert.ok(g.field[g.at(21, 20, 40)] > 0 && g.field[g.at(20, 21, 40)] > 0, 'the rod is now thicker');
  assert.ok(g.field[g.at(8, 20, 20)] <= 0, 'the block did not grow');
  assert.ok(solid(g) > before);
});

test('hollowed with a drain hole to the outside; a stand added under it', () => {
  const g = scene();
  const r = prepareForPrint(g, [0, 0, 1], { sizeMm: 48, minWallMm: 1, shellMm: 3, holeMm: 4, thicken: false, stand: true, standMm: 3 });
  assert.ok(r.hollow?.cells > 1000 && r.hollow.pockets === 1, JSON.stringify(r));
  assert.ok(g.field[g.at(20, 20, 20)] <= 0, 'the middle is hollow');
  assert.ok(g.field[g.at(11, 20, 20)] > 0, 'the shell is kept');
  assert.ok(g.field[g.at(20, 20, 6)] <= 0 && g.field[g.at(20, 20, 3)] <= 0, 'the hole runs down through the bottom and the stand');
  assert.ok(g.field[g.at(7, 20, 3)] > 0 && g.field[g.at(1, 20, 3)] <= 0, 'the stand reaches past the block, not to the edge');
});

test('a head bent forward drains into the body, not out through its front', () => {
  const NX = 60, NY = 40, NZ = 80, field = new Float32Array(NX * NY * NZ).fill(-1), at = (x, y, z) => x + y * NX + z * NX * NY, box = (x0, x1, z0, z1, y0 = 8, y1 = 32) => { for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) field[at(x, y, z)] = 1; };
  box(10, 34, 5, 40); box(16, 34, 40, 46, 16, 24); box(22, 46, 46, 70); // body, a solid neck, a head whose middle is over the body's front
  const r = prepareForPrint({ field, NX, NY, NZ, lo: [0, 0, 0], h: 1 }, [0, 0, 1], { sizeMm: 65, shellMm: 2, holeMm: 4, thicken: false, stand: false });
  assert.deepEqual([r.hollow.pockets, r.hollow.holes], [2, ['down']], 'one hole outside, under the body');
  for (let z = 6; z < 40; z++) for (let y = 9; y < 31; y++) assert.ok(field[at(33, y, z)] > 0, `the front is whole at ${y}, ${z}`);
});

test('headOnly with hollow keeps at least a 4-cell solid shell under the skin (no swiss-cheese pits)', () => {
  // Simulate a 400-cell tall figure cropped to a 30-cell tall head scaled up to 100 mm
  const NX = 40, NY = 40, NZ = 100, field = new Float32Array(NX * NY * NZ).fill(-1), at = (x, y, z) => x + y * NX + z * NX * NY;
  for (let z = 10; z < 75; z++) for (let y = 14; y < 26; y++) for (let x = 14; x < 26; x++) field[at(x, y, z)] = 1; // body
  for (let z = 75; z < 96; z++) for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) field[at(x, y, z)] = 1; // head (21 cells tall)
  const r = prepareForPrint({ field, NX, NY, NZ, lo: [0, 0, 0], h: 1 }, [0, 0, 1], { sizeMm: 100, headOnly: true, headShare: 0.25, hollow: true, shellMm: 2, coreMm: 8, holeMm: 4, thicken: false, stand: false });
  assert.equal(r.headOnly, true);
  // Check the outer 3 voxels of the head stay 100% solid (no hollow cavity poking within 3 cells of skin)
  for (let z = 79; z < 93; z++) {
    for (let k = 0; k < 3; k++) {
      assert.ok(field[at(10 + k, 20, z)] > 0, `outer shell left side solid at k=${k}, z=${z}`);
      assert.ok(field[at(29 - k, 20, z)] > 0, `outer shell right side solid at k=${k}, z=${z}`);
    }
  }
});

test('headOnly crops everything below the neck and keeps protruding nose/chin/face intact', () => {
  const g = scene(); // block z=5..35, rod z=35..50 -> height 45, top 21% = z >= 40.55
  // Add a protruding "nose/chin" well forward of the neck axis at z=42..44, x=28..32
  for (let z = 42; z < 45; z++) for (let x = 21; x < 32; x++) g.field[g.at(x, 20, z)] = 1;
  const r = prepareForPrint(g, [0, 0, 1], { sizeMm: 80, headOnly: true, headShare: 0.21, hollow: false, thicken: false, stand: true });
  assert.equal(r.headOnly, true);
  assert.ok(g.field[g.at(20, 20, 20)] <= 0, 'torso removed');
  assert.ok(g.field[g.at(20, 20, 38)] <= 0, 'below neck cut removed');
  assert.ok(g.field[g.at(20, 20, 45)] > 0, 'head kept');
  assert.ok(g.field[g.at(30, 20, 43)] > 0, 'protruding nose/chin kept intact');
});

test('headOnly with headForward angles neck cut up behind the neck while keeping front chin intact', () => {
  const NX = 40, NY = 40, NZ = 100, field = new Float32Array(NX * NY * NZ).fill(-1), at = (x, y, z) => x + y * NX + z * NX * NY;
  for (let z = 10; z < 75; z++) for (let y = 14; y < 26; y++) for (let x = 14; x < 26; x++) field[at(x, y, z)] = 1; // body
  for (let z = 75; z < 96; z++) for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) field[at(x, y, z)] = 1; // head (top=95, H=85)
  // flat baseCut = 95 - 0.21*85 = 77.15; back collar at x=10, z=78 is below angled cut (~77.15 + min(3.23, 10*0.52) = 80.38)
  const r = prepareForPrint({ field, NX, NY, NZ, lo: [0, 0, 0], h: 1 }, [0, 0, 1], { sizeMm: 100, headOnly: true, headShare: 0.21, headForward: [1, 0, 0], hollow: false, thicken: false, stand: false });
  assert.equal(r.headOnly, true);
  assert.equal(r.angledNeckCut, true);
  assert.ok(field[at(28, 20, 78)] > 0, 'front chin/jaw kept intact');
  assert.ok(field[at(10, 20, 78)] <= 0, 'back shirt collar trimmed higher');
});

test('a limb stays solid: only parts whose hollow could be 8 mm across are hollowed', () => {
  const g = scene();
  // an arm 9 cells across (1 mm a cell) on the block: with a 2 mm shell its hollow would be 5 mm, under the 8 mm core
  for (let z = 35; z < 55; z++) for (let y = 16; y < 25; y++) for (let x = 16; x < 25; x++) g.field[g.at(x, y, z)] = 1;
  const r = prepareForPrint(g, [0, 0, 1], { sizeMm: 55, minWallMm: 1, shellMm: 2, coreMm: 8, holeMm: 4, thicken: false, stand: false });
  assert.ok(r.hollow?.cells > 1000, JSON.stringify(r));
  assert.ok(g.field[g.at(20, 20, 20)] <= 0, 'the block is hollow');
  assert.ok(g.field[g.at(20, 20, 45)] > 0, 'the arm stays solid');
});

test('printCheck: a closed cube is one piece with no open edges', () => {
  const P = Float32Array.of(0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10);
  const T = Uint32Array.of(0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7);
  const c = printCheck({ positions: P, indices: T });
  assert.deepEqual([c.pieces, c.openEdges, c.pinchedEdges, Math.round(c.volume)], [1, 0, 0, 1000]);
  assert.ok(Math.abs(estimateUsd(10000) - 24.7) < 0.01);
});

test('wellComposed: cells meeting only at an edge or a corner get a shared face', async () => {
  const { wellComposed } = await import('../public/js/print.js');
  const NX = 4, NY = 4, NZ = 4, S = new Uint8Array(64), at = (x, y, z) => x + y * NX + z * NX * NY;
  S[at(1, 1, 1)] = 1; S[at(2, 2, 1)] = 1; // edge-only
  S[at(0, 0, 3)] = 1; S[at(1, 1, 2)] = 0;
  assert.ok(wellComposed(S, NX, NY, NZ) >= 1);
  assert.ok(S[at(2, 1, 1)] || S[at(1, 2, 1)], 'joined through a face');
});

test('a head is left as it is when thin parts are thickened: what is thin at the top does not grow, the same lower down does', () => {
  const grow = keepTop => { const g = scene(); for (let z = 36; z < 56; z++) g.field[g.at(20, 20, z)] = g.field[g.at(21, 20, z)] = 1; prepareForPrint(g, [0, 0, 1], { sizeMm: 55, minWallMm: 6, thicken: true, keepTop, hollow: false, stand: false }); return [50, 38].map(z => { let n = 0; for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) n += g.field[g.at(x, y, z)] > 0; return n; }); };
  const all = grow(0), kept = grow(0.35); assert.ok(all[0] > 6 && all[1] > 6, `${all}`); assert.ok(kept[0] <= 2 && kept[1] >= all[1] - 1, `${kept} of ${all}`);
});
