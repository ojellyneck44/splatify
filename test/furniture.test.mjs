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
