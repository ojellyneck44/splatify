import assert from 'node:assert/strict'; import { FITS, makeJoints } from '../public/js/room-joints.js'; import { roomPieces } from '../public/js/room-pieces.js'; import { printCheck } from '../public/js/print.js';
// The corner of a room, 110 x 80 mm with walls 40 high on three sides, cut once by a wavy line across two of them: do the two
// parts go together straight down, and then hold against a pull any way but up? In mm.
for (const [fit, J] of Object.entries(FITS)) {
  const h = 1, ends = Object.assign([[0, 110], [0, 46], [0, 80]], { top: 40 }), lo = [-12, -12, -12], [NX, NY, NZ] = [134, 60, 104], field = new Float32Array(NX * NY * NZ), T = J.T;
  for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x = lo[0] + i, y = lo[1] + j, z = lo[2] + k; field[i + j * NX + k * NX * NY] = Math.min(Math.min(x + T, 110 + T - x, y + T, 40 - y, z + T, 80 + T - z), Math.max(-x, x - 110, -y, -z, z - 80)); }
  const way = new Float64Array(NZ); for (let k = 0; k < NZ; k++) way[k] = 12 + 55 + 5 * Math.sin((lo[2] + k) / 9); const mask = new Uint8Array(NX * NZ).fill(1), ma = mask.map((_, i) => (i % NX <= way[(i / NX) | 0] ? 1 : 0)), mb = ma.map(v => 1 - v);
  const tree = { axis: 0, way, mask, a: { box: [0, 0, 75, NZ - 1], mask: ma, y: [0, NY - 1] }, b: { box: [55, 0, NX - 1, NZ - 1], mask: mb, y: [0, NY - 1] } }, grid = { field, NX, NY, NZ, lo, h };
  const { side, cuts } = makeJoints(grid, tree, ends, 1, J); assert.ok(cuts[0].tabs.length >= 1, `${fit}: a tab under the floor (${cuts[0].tabs.length})`);
  const base = (x, y, z) => Math.min(Math.min(x + T, 110 + T - x, y + T, 40 - y, z + T, 80 + T - z), Math.max(-x, x - 110, -y, -z, z - 80)), A = (x, y, z) => { const [e, g] = side(tree, x, y, z); return Math.min(base(x, y, z), e - g); }, B = (x, y, z) => { const [e, g] = side(tree, x, y, z); return Math.min(base(x, y, z), -e - g); };
  // how much of the second part is inside the first when it's moved by (dx, dy, dz), mm3
  const clash = (dx, dy, dz, s = 0.5) => { let n = 0; for (let x = 35; x < 80; x += s) for (let z = -T; z < 80 + T; z += s) for (let y = -T; y < 40; y += s) if (B(x - dx, y - dy, z - dz) > 0.02 && A(x, y, z) > 0.02) n++; return n * s ** 3; };
  assert.equal(clash(0, 0, 0), 0, `${fit}: together, nothing overlaps`);
  const click = J.ridge ? 12 : 0.01; for (const up of [0.6, 2, 5, 9, 14, 22, 33]) { const c = clash(0, up, 0); assert.ok(c <= click, `${fit}: goes in from above (${c.toFixed(1)} mm3 in the way ${up} mm up)`); }
  const pulls = [[1, 0, 0], [0, 0, 1], [0, 0, -1], [-1, 0, 0], [0.7, 0, 0.7]].map(d => [d, clash(...d)]); for (const [d, c] of pulls) assert.ok(c > 15, `${fit}: holds against a pull of 1 mm ${d} (${c.toFixed(1)} mm3 in the way)`);
  const ps = roomPieces(grid, tree, { ends, mm: 1, J, least: 500 }); assert.equal(ps.length, 2); for (const p of ps) { const c = printCheck(p.mesh); assert.deepEqual([c.pieces, c.openEdges, c.pinchedEdges], [1, 0, 0], `${fit}: piece ${p.name} closed`); }
  console.log(fit, 'tabs', cuts[0].tabs.length, '| pull away', pulls[0][1].toFixed(0), 'mm3 | along the seam', pulls[1][1].toFixed(0), '| click', [5, 14].map(u => clash(0, u, 0).toFixed(1)).join(', '));
}
console.log('room joints ok');
