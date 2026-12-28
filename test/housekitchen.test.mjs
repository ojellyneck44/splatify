// The kitchen's wall: cupboards hung over a worktop with the strip between them, a stove under a microwave, and what makes them touch (js/housekitchen.js, js/house.js)
import { test } from 'node:test'; import assert from 'node:assert/strict'; const JS = process.env.JS || '../public/js', { kitchen } = await import(`${JS}/housekitchen.js`), { behind } = await import(`${JS}/houseplan.js`), { withKitchen, snug } = await import(`${JS}/house.js`);
const u = 1, g = Math.PI / 2, wall = { n: [0, 1], at: 0, a: -4, b: 0, g }, way = { along: (w, x, z) => -x, spot: (w, t, off) => [-t, off], open: () => true };
// what frames see of a front: x from a to b, z out, heights y0 to y1
const front = (kind, a, b, z, y0, y1) => { const pts = []; for (let x = a; x < b; x += 0.04) for (let y = y0; y < y1; y += 0.05) pts.push(x, z, y, 1); return { kind, pts }; };
const real = [front('cabinet', 0.4, 1.6, 0.6, 0.1, 0.85), front('oven', 1.6, 2.4, 0.62, 0.1, 0.85), front('cabinet', 2.4, 3.6, 0.6, 0.1, 0.85), front('cabinet', 0.4, 3.6, 0, 1, 1.3), front('cabinet', 0.4, 1.6, 0.33, 1.42, 2.1), front('oven', 1.6, 2.4, 0.38, 1.4, 1.76), front('cabinet', 1.6, 2.4, 0.33, 1.78, 2.1), front('cabinet', 2.4, 3.6, 0.33, 1.42, 2.1)];
test('cupboards hang over the worktop with nothing between, a microwave over the stove', () => {
  const K = kitchen(real, [wall], u, way), up = K.filter(t => t.hung), low = K.filter(t => !t.hung);
  assert.deepEqual([...new Set(K.map(t => t.name))].sort(), ['Counter', 'Microwave', 'Stove', 'Upper cupboards']);
  for (const t of up) assert.ok(t.blocks[0].from >= 1.3 && t.blocks[0].d < 0.45); for (const t of low) assert.ok(!t.blocks[0].from && t.blocks[0].h < 1);
  const s = low.find(t => t.name === 'Stove'); assert.ok(Math.abs(s.x - 2) < 0.15 && Math.abs(s.w - 0.8) < 0.25, `stove at ${s.x}, ${s.w} wide`);
});
test('cupboards hang from where their fronts end, not from a height taken for granted', () => {
  for (const foot of [1.2, 1.4]) { const low = real.map(t => (t.kind === 'cabinet' && t.pts[1] === 0.33 && t.pts[2] < 1.5 ? front('cabinet', t.pts[0], t.pts[0] + 1.2, 0.33, foot + 0.02, 2.1) : t)), U = kitchen(low, [wall], u, way).filter(t => t.name === 'Upper cupboards' && t.blocks[0].from < 1.7); assert.equal(U.length, 2); for (const t of U) assert.ok(Math.abs(t.blocks[0].from - foot) < 0.06, `from ${t.blocks[0].from}, not ${foot}`); }
});
test('a cupboard from the floor up, or a bookcase, is no kitchen', () => { assert.equal(kitchen([front('cabinet', 0.4, 2, 0.6, 0.1, 2.1)], [wall], u, way).length, 0); });
test('a counter found already is not built twice, and a fridge ends it', () => {
  const kit = kitchen(real, [wall], u, way), fridge = { name: 'Fridge', kind: 'fridge', tall: 1.8, x: 3.2, z: 0.4, w: 0.8, d: 0.8, turn: 0, blocks: [{ h: 1.8, x: 3.2, z: 0.4, w: 0.8, d: 0.8, turn: 0, r: 0 }] }, L = withKitchen([fridge, { name: 'Counter', kind: 'counter', tall: 0.9, blocks: [{ h: 0.9, x: 1, z: 0.3, w: 1.2, d: 0.6, turn: 0, r: 0 }] }], kit, u);
  assert.equal(L.filter(t => t.name === 'Fridge').length, 1); for (const t of L) if (t !== fridge) for (const b of t.blocks) assert.ok(b.x + b.w / 2 < 2.92 || b.x - b.w / 2 > 3.48, `${t.name} runs into the fridge`);
  assert.ok(L.filter(t => t.blocks[0].h < 1).length < 4);
});
test('what stands a hand from the wall or the counter touches it', () => {
  const box = (name, kind, x, z, w, d, h) => ({ name, kind, tall: h, x, z, w, d, turn: 0, blocks: [{ h, x, z, w, d, turn: 0, r: 0 }] }), inside = (x, z) => x > 0 && x < 5 && z > 0 && z < 4, L = snug([box('Fridge', 'fridge', 2, 0.55, 0.8, 0.8, 1.8), box('Counter', 'lower', 3.2, 0.3, 1.4, 0.6, 0.9), box('Chair', 'chair', 1, 0.4, 0.45, 0.45, 0.45)], inside, 1), [f, c, s] = L.map(t => t.blocks[0]);
  assert.ok(Math.abs(f.z - f.d / 2) < 0.04, 'the fridge is against the wall'); assert.ok(Math.abs(c.x - c.w / 2 - f.x - f.w / 2) < 0.04, 'the counter reaches the fridge'); assert.equal(s.z, 0.4);
});

// what blocks the looks, on a grid of 4 cm (js/housesolid.js)
const { joined, backed, extras } = await import(`${JS}/housesolid.js`), { railed, clear } = await import(`${JS}/house.js`);
const grid = boxes => { const c = 0.04, nx = 125, nz = 125, lo = [0, 0], top = new Float32Array(nx * nz), low = new Uint8Array(nx * nz); for (const [x0, z0, x1, z1, h] of boxes) for (let i = 0; i < top.length; i++) { const x = (i % nx + 0.5) * c, z = (Math.floor(i / nx) + 0.5) * c; if (x > x0 && x < x1 && z > z0 && z < z1) { top[i] = h; low[i] = 3; } } const at = (x, z) => top[Math.floor(z / c) * nx + Math.floor(x / c)] || 0; return [{ top, low, at }, { room: new Uint8Array(nx * nz).fill(1), nx, nz, c, lo }]; };
const one = (name, kind, x, z, w, d, h) => ({ name, kind, x, z, w, d, turn: 0, tall: h, area: w * d, blocks: [{ h, x, z, w, d, turn: 0, r: 0 }] });
test('an island made out in pieces is one, and the bin at its end stays out of it', () => {
  const [S, T] = grid([[2, 1, 3, 3, 0.85], [2.3, 3.08, 2.7, 3.4, 0.55]]), L = joined(S, T, [one('Kitchen island', 'table', 2.3, 1.5, 0.5, 0.8, 0.9), one('Table', 'table', 2.6, 2.6, 0.6, 0.6, 0.7), one('Table', 'table', 1, 4.2, 1.6, 0.8, 0.7)], u);
  const I = L.filter(t => t.name === 'Kitchen island'); assert.equal(I.length, 1); assert.equal(L.length, 2); assert.ok(Math.abs(I[0].w - 1) < 0.15 && I[0].d > 1.7 && I[0].z + I[0].d / 2 < 3.1, `${I[0].w} by ${I[0].d}`);
});
test('the bar along an island, as high as a worktop, is part of it and no table', () => {
  const [S, T] = grid([[1, 1, 2.8, 2.1, 0.95]]), made = h => joined(S, T, [one('Kitchen island', 'table', 1.9, 1.8, 1.8, 0.5, 0.94), one('Table', 'table', 1.9, 1.25, 1.8, 0.6, h)], u);
  const L = made(0.98); assert.equal(L.length, 1); assert.ok(L[0].d > 0.95, `${L[0].d}`); assert.equal(made(0.74).length, 2);
  const chair = { kind: 'chair', name: 'Chair', tall: 0.9, x: 1.9, z: 0.9, blocks: [{ h: 0.45, x: 1.9, z: 0.9, w: 0.45, d: 0.45, turn: 0, r: 0 }, { h: 0.9, x: 1.9, z: 0.72, w: 0.45, d: 0.08, turn: 0, r: 0 }] };
  const M = clear(joined(S, T, [one('Kitchen island', 'table', 1.9, 1.8, 1.8, 0.5, 0.94), one('Table', 'table', 1.9, 1.25, 1.8, 0.6, 0.98), chair], u), u); assert.equal(M.length, 2, 'a chair tucked under it stands at its edge');
});
test('a table with a tall back against the wall is a piano, one without is a table', () => {
  const inside = (x, z) => x > 0 && z > 0 && x < 5 && z < 5, [S] = grid([[0, 1, 0.35, 2.4, 1.3], [0.35, 1, 0.7, 2.4, 0.7]]), t = () => one('Table', 'table', 0.35, 1.7, 0.7, 1.4, 0.7);
  const [p] = backed([t()], S, inside, u); assert.equal(p.name, 'Piano or desk'); assert.equal(p.blocks.length, 2); assert.ok(Math.abs(p.tall - 1.3) < 0.05 && p.blocks[1].x < 0.25);
  assert.equal(backed([t()], grid([[0, 1, 0.7, 2.4, 0.7]])[0], inside, u)[0].name, 'Table');
});
test('what nothing was built for is built, and not twice', () => {
  const [S, T] = grid([[2, 2, 2.6, 2.5, 0.55]]); assert.equal(extras(S, T, [], { u }).length, 1); assert.equal(extras(S, T, [one('Table', 'table', 2.3, 2.25, 0.6, 0.5, 0.55)], { u }).length, 0);
});
test('a stair has its banister on the side that is open, and none without one', () => {
  const blocks = [0, 1, 2, 3].map(i => ({ h: 0.18 * (i + 1), x: 1 + 0.125 * i, z: 1, w: 1 - 0.25 * i, d: 1, turn: 0, r: 0 })); assert.equal(railed({ blocks }, u, true).length, 4);
  for (const look of [true, false]) { const R = railed({ blocks, rail: 1 }, u, look).slice(4); assert.ok(R.length >= 4 && R.every(b => b.z > 1.4 && b.z < 1.5) && Math.max(...R.map(b => b.h)) > 1.4); }
});
test('a counter is as high and as deep as the frames saw it, its back kept at the wall', async () => {
  const { levelled } = await import('../public/js/house.js'), b = { h: 0.92, x: 0, z: 0.315, w: 2, d: 0.63, turn: 0, r: 0 }, kit = [{ kind: 'lower', tall: 0.92, blocks: [b] }];
  levelled((x, y, z) => (y < 0.85 && z < 0.62 /* a surface stops looks from 12 cm before it */ ? [0, 5] : [5, 0]), kit, 1);
  assert.ok(Math.abs(b.h - 0.85) < 0.03 && Math.abs(b.d - 0.5) < 0.04, `${b.h} ${b.d}`); assert.ok(Math.abs(b.z - b.d / 2) < 1e-9);
  const same = [{ kind: 'lower', tall: 0.92, blocks: [{ ...b, h: 0.92, d: 0.63 }] }]; levelled(() => [0, 0], same, 1); assert.equal(same[0].blocks[0].h, 0.92); assert.equal(same[0].blocks[0].d, 0.63); // nobody looked: as it was
});
test('a kitchen wall is put behind its cupboards by where the looks end', () => {
  // the wall was drawn at the upper cupboards' fronts, 0.33 m before the real one; lower fronts stand 0.63 m before it
  const P = []; for (let t = 0.004; t < 2; t += 0.004) P.push([0.02, t, 1], [0.35, t, 2]);
  const deep = (t, y) => ( y < 0.9 ? 0.63 : y > 1.4 ? 0.33 : 0), ends = (o, t, y) => (o + 0.33 > deep(t, y) + 0.12 ? 0 : 1), over = {};
  const g = behind(P, 0, 0, 2, 1, () => {}, ends, over); assert.ok(Math.abs(g + 0.33) < 0.05, `moved ${g}`); assert.ok(over.a === 0 && Math.abs(over.b - 2) < 0.01, `${over.a} to ${over.b}`);
  assert.equal(behind(P.filter(p => p[2] < 2), 0, 0, 2, 1, () => {}, () => 1), 0); // nothing below: an ordinary wall stays
});
test("a fridge the frames look straight over is left out; a real one and the kitchen's fronts stay", async () => {
  const { overlooked } = await import('../public/js/houselook.js'), at = (x, name = 'Fridge') => ({ name, blocks: [{ x, z: 0, w: 0.8, d: 0.8, turn: 0 }] }), L = [at(0), at(5), at(0, 'Table')]; L.fronts = 'kept';
  const F = overlooked((x, y) => (x > 3 ? [3, 1] : y > 1 ? [9, 0] : [1, 2]), L, 1); assert.deepEqual(F.map(t => [t.name, t.blocks[0].x]), [['Fridge', 5], ['Table', 0]]); assert.equal(F.fronts, 'kept');
});
test("no seat stands in an island or pressed against it; one a leg's length off stays", async () => {
  const { clear } = await import('../public/js/house.js'), u = 2, island = { name: 'Kitchen island', kind: 'table', blocks: [{ x: 0, z: 0, w: 1.6 * u, d: 0.9 * u, turn: 0, r: 0 }] }, at = m => ({ kind: 'chair', name: 'Chair', x: (0.8 + m) * u, z: 0, blocks: [] });
  assert.deepEqual(clear([island, at(-0.3), at(0.12), at(0.27)], u).map(t => t.x), [undefined, 1.07 * u]);
});
