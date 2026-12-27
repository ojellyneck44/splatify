// Sofas, armchairs and beds in the shape the frames saw (2026-12-26): their blocks lose what most frames look straight through, by the depth kept with a house's photos.
// Only soft things: straight furniture came out torn, thin chair backs went altogether, and a glass table was cut to rags, as the depth is a few cm off.
import { inBlock } from './housethings.js?v=1';

export const soft = t => t.kind === 'couch' || t.kind === 'bed' || t.kind === 'beanbag' || /sofa|armchair|bed/i.test(t.name || '');

// grid: the house's solid ({ field (> 0 inside), NX, NY, NZ, lo, h }, in the house's own directions), changed in place; things: its furniture; photos: housepaint.js readPhotos'.
// Returns which places of the grid were moved (null: none).
export function carve({ field, NX, NY, NZ, lo, h }, { ax, house }, floor, things, photos) {
  const u = house.u, NXY = NX * NY, B = things.filter(soft).flatMap(t => t.blocks), id = new Int32Array(field.length).fill(-1), cells = [];
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const X = lo[0] + x * h, Z = lo[2] + z * h; let top = 0; for (const b of B) if (inBlock(b, X, Z)) top = Math.max(top, b.h * u); if (!top) continue;
    for (let y = 0; y < NY; y++) { const over = lo[1] + y * h - floor, i = x + y * NX + z * NXY; if (over < -0.5 * h || over > top + 0.06 * u || field[i] < -1.5 * h) continue; id[i] = cells.length / 3; cells.push(x, y, z); }
  }
  const n = cells.length / 3, thru = new Float32Array(n), all = new Float32Array(n); if (!n) return null;
  for (const v of photos) {
    const [A, C, E] = ax.map(a => [0, 3, 6].map(r => v.R[r] * a[0] + v.R[r + 1] * a[1] + v.R[r + 2] * a[2]));
    for (let c = 0; c < n; c++) {
      const X = lo[0] + cells[3 * c] * h, Y = lo[1] + cells[3 * c + 1] * h, Z = lo[2] + cells[3 * c + 2] * h, q = A[2] * X + C[2] * Y + E[2] * Z + v.t[2]; if (q < 0.3 * u || q > 4 * u) continue;
      const a = v.fx * (A[0] * X + C[0] * Y + E[0] * Z + v.t[0]) / q + v.cx, b = v.fy * (A[1] * X + C[1] * Y + E[1] * Z + v.t[1]) / q + v.cy; if (a < 0 || b < 0 || a >= 1 || b >= 1) continue;
      const d = v.depth[Math.floor(b * v.dh) * v.dw + Math.floor(a * v.dw)], e = 0.07 * u + 0.03 * q, w = 1 / (1 + (q / (2 * u)) ** 2); if (!(d > q - e)) continue; all[c] += w; if (d > q + e) thru[c] += w;
    }
  }
  // how much is looked through, evened over five cells each way; fewer than about 1.5 looks a place: left as it is
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ ? -1 : id[x + y * NX + z * NXY]);
  let v = new Float32Array(n); for (let c = 0; c < n; c++) { let s = 0, m = 0; for (let k = -2; k <= 2; k++) for (let j = -2; j <= 2; j++) for (let l = -2; l <= 2; l++) { const q = at(cells[3 * c] + l, cells[3 * c + 1] + j, cells[3 * c + 2] + k); if (q >= 0) { s += thru[q]; m += all[q]; } } v[c] = m < 180 ? 0.6 : 0.6 - s / m; }
  // near the floor its own depth is as good as the sofa's: there it goes by what is 25 cm up (cells run up each column)
  for (let c = n - 1; c >= 0; c--) if (c + 1 < n && cells[3 * c + 1] + 1 === cells[3 * c + 4] && cells[3 * c] === cells[3 * c + 3] && lo[1] + cells[3 * c + 1] * h - floor < 0.25 * u) v[c] = v[c + 1];
  // and evened again, or where the looks run out it ends in teeth
  for (let pass = 0; pass < 2; pass++) { const w = new Float32Array(n); for (let c = 0; c < n; c++) { let s = 0, m = 0; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) { const q = at(cells[3 * c] + l, cells[3 * c + 1] + j, cells[3 * c + 2] + k); if (q >= 0) { s += v[q]; m++; } } w[c] = s / m; } v = w; }
  const moved = new Uint8Array(field.length); let any = false;
  for (let c = 0; c < n; c++) { const i = cells[3 * c] + cells[3 * c + 1] * NX + cells[3 * c + 2] * NXY, f = Math.max(8 * h * v[c], floor - lo[1] - cells[3 * c + 1] * h); if (f < field[i]) { field[i] = f; moved[i] = 1; any = true; } } // the floor under it stays
  return any ? moved : null;
}
