import test from 'node:test'; import assert from 'node:assert/strict'; import { furniture } from '../public/js/room-mesh.js';
const NX = 200, NZ = 160, cell = 0.03, room = (...boxes) => { const top = new Float32Array(NX * NZ); for (const [x0, z0, x1, z1, h] of boxes) for (let z = Math.round(z0 / cell); z < z1 / cell; z++) for (let x = Math.round(x0 / cell); x < x1 / cell; x++) top[x + z * NX] = h; return top; };
test('a sofa against a wall, a chair touching the sofa by a corner, and a table are four things, the wall marked as one', () => {
  const top = room([1, 0.5, 4, 0.7, 1.87], [1.2, 0.7, 3, 1.5, 0.8], [2.95, 1.45, 3.7, 2.2, 0.9], [4, 3, 5.2, 4, 0.45]), { list, of } = furniture(top, NX, NZ, cell);
  assert.equal(list.length, 4); assert.deepEqual(list.map(t => t.wall), [false, false, true, false]); const at = (x, z) => of[Math.round(x / cell) + Math.round(z / cell) * NX];
  assert.equal(new Set([at(2, 1.1), at(3.4, 1.9), at(2, 0.6), at(4.6, 3.5)]).size, 4); assert.equal(at(5.5, 1), 0); const sofa = list[at(2, 1.1) - 1]; assert.ok(Math.abs(sofa.w - 1.8) < 0.15 && Math.abs(sofa.d - 0.8) < 0.1 && Math.abs(sofa.tall - 0.8) < 0.01);
});
test('floor seen through a glass table is table, and dust on the floor is nothing', () => {
  const top = room([2, 2, 3.2, 3.2, 0.45], [5, 1, 5.09, 1.09, 0.3]); for (let z = Math.round(2.4 / cell); z < 2.8 / cell; z++) for (let x = Math.round(2.4 / cell); x < 2.8 / cell; x++) top[x + z * NX] = 0;
  const { list, of } = furniture(top, NX, NZ, cell); assert.equal(list.length, 1); assert.equal(of[Math.round(2.6 / cell) + Math.round(2.6 / cell) * NX], 1); assert.ok(Math.abs(top[Math.round(2.6 / cell) * (NX + 1)] - 0.45) < 1e-6);
});
test('a glass top over a shelf is filled to the top; a sofa keeps its seat and a counter its sink', () => {
  const at = (x, z) => Math.round(x / cell) + Math.round(z / cell) * NX, top = room([2, 2, 3.2, 3.2, 0.45], [0.5, 0.5, 2.5, 1.4, 0.8], [0.7, 0.7, 2.3, 1.4, 0.42], [4, 1, 5.6, 1.6, 0.9]), put = (x0, z0, x1, z1, h) => { for (let z = Math.round(z0 / cell); z < z1 / cell; z++) for (let x = Math.round(x0 / cell); x < x1 / cell; x++) top[x + z * NX] = h; };
  put(2.3, 2.3, 2.9, 2.9, 0.2); put(4.5, 1.15, 5, 1.45, 0.7); furniture(top, NX, NZ, cell);
  assert.ok(Math.abs(top[at(2.6, 2.6)] - 0.45) < 1e-6); assert.ok(Math.abs(top[at(1.5, 1.1)] - 0.42) < 1e-6); assert.ok(Math.abs(top[at(4.7, 1.3)] - 0.7) < 1e-6);
});
test('a ceiling is closed, fits the printer in tiles, and faces outward in its file whichever way the room\'s axes run', async () => {
  const { lidOf } = await import('../public/js/room-print.js'), { placeMesh, toStl } = await import('../public/js/mesh.js'), { printCheck } = await import('../public/js/print.js');
  for (const s of [1, -1]) {
    const ax = [[1, 0, 0], [0, -1, 0], [0, 0, s]], tiles = lidOf({ ax, ends: [[-3, 3], [0, 2.5], [-2, 2]], wall: 0.1 }, 1000 / 24, [180, 180]); assert.equal(tiles.length, 4); // 258 x 175 mm on a bed good for 174
    for (const { mesh } of tiles) {
      const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up: ax[1], along: ax[0], zUp: true, mmPer: 1000 / 24 }), c = printCheck(placed); assert.deepEqual([c.pieces, c.openEdges, c.pinchedEdges], [1, 0, 0]); assert.ok(Math.max(c.size[0], c.size[1]) <= 180 && c.size[2] < 5);
      const d = new DataView(await toStl(placed, 'lid').arrayBuffer()); let vol = 0; for (let t = 0, o = 96; t < d.getUint32(80, true); t++, o += 50) { const [a, b, e] = [0, 1, 2].map(k => [0, 1, 2].map(i => d.getFloat32(o + 12 * k + 4 * i, true))); vol += (a[0] * (b[1] * e[2] - b[2] * e[1]) - a[1] * (b[0] * e[2] - b[2] * e[0]) + a[2] * (b[0] * e[1] - b[1] * e[0])) / 6; } assert.ok(vol > 0, `inside out (${vol})`);
    }
  }
});
