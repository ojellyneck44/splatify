// A backing for a room's floor, for looking down on it (2026-12-24). A floor filmed at a slant is learnt as many thin layers: solid along
// the camera's slanting line, but from straight above it covers half or less, and the black behind showed through as dark blotches
// (the owner's first floor). Flat discs go under those layers, only where the floor is thin and inside its edges, each in the colour the
// floor has there. The viewer shows them only from outside or above the room (viewer.js): from where it was filmed, a piano's foot
// and a wall's base are thin too, and the backing came through them. The splat's own file is unchanged.
import { covariances, renderView } from './mesh.js?v=29';
const SH_C0 = 0.28209479177387814;

// s: as readSplats gives it, shape: { ax: [side, up, side], planes }. Returns { at: [[x, y, z]], rgb: [[r, g, b]], rot (w x y z), wide, thin } or null.
export function floorBacking(s, shape, { cell = 0.03 } = {}) {
  const { ax, planes } = shape, pl = (a, side) => planes.find(p => p.axis === a && p.side === side), F = pl(1, -1), T = pl(1, 1); if (!F?.n || !T) return null;
  const m = (T.at - F.at) / 2.5, on = (a, i) => ax[a][0] * s.pos[3 * i] + ax[a][1] * s.pos[3 * i + 1] + ax[a][2] * s.pos[3 * i + 2]; if (!(m > 0)) return null; // m: a metre, floor to ceiling taken as 2.5
  const E = [0, 2].map(a => { const v = [pl(a, -1)?.at, pl(a, 1)?.at]; if (v.some(x => x == null)) { const h = []; for (let i = 0; i < s.n; i += 7) h.push(on(a, i)); h.sort((x, y) => x - y); v[0] ??= h[Math.floor(0.02 * h.length)]; v[1] ??= h[Math.floor(0.98 * h.length)]; } return v; });
  const ids = []; for (let i = 0; i < s.n; i++) { const h = (on(1, i) - F.at) / m; if (h > -0.3 && h < 0.06 && Math.max(s.scale[3 * i], s.scale[3 * i + 1], s.scale[3 * i + 2]) < 0.25 * m) ids.push(i); } // big blurs lie outside the house
  if (ids.length < 500) return null;
  // the floor alone, from so high above that it's a plan
  const c = cell * m, nx = Math.ceil((E[0][1] - E[0][0]) / c), nz = Math.ceil((E[1][1] - E[1][0]) / c), far = 200 * m, dn = ax[1].map(v => -v), x = ax[0], y = [dn[1] * x[2] - dn[2] * x[1], dn[2] * x[0] - dn[0] * x[2], dn[0] * x[1] - dn[1] * x[0]];
  if (!(nx > 4 && nz > 4 && nx * nz < 4e6)) return null;
  const mid = [(E[0][0] + E[0][1]) / 2, (E[1][0] + E[1][1]) / 2], C = [0, 1, 2].map(k => mid[0] * ax[0][k] + mid[1] * ax[2][k] + (F.at + far) * ax[1][k]), R = [...x, ...y, ...dn], t = [0, 1, 2].map(r => -(R[3 * r] * C[0] + R[3 * r + 1] * C[1] + R[3 * r + 2] * C[2]));
  const v = renderView(s, ids, covariances(s, ids), { R, t, f: far / c, cx: nx / 2, cy: nz / 2, w: nx, h: nz }, nx, { maxRad: 200 }), N = nx * nz;
  // sums over squares, for averages at any size
  const table = f => { const S = new Float64Array((nx + 1) * (nz + 1)); for (let j = 0; j < nz; j++) for (let i = 0, row = 0; i < nx; i++) { row += f(j * nx + i); S[(j + 1) * (nx + 1) + i + 1] = S[j * (nx + 1) + i + 1] + row; } return (i, j, r) => { const a = Math.max(0, i - r), b = Math.min(nx, i + r + 1), d = Math.max(0, j - r), e = Math.min(nz, j + r + 1); return S[e * (nx + 1) + b] - S[d * (nx + 1) + b] - S[e * (nx + 1) + a] + S[d * (nx + 1) + a]; }; };
  // a tile's joints are covered best, and counted for more they came out fat: past 0.3 all count the same
  const cover = table(p => 1 - v.T[p]), even = p => Math.min(0.3, 1 - v.T[p]), some = table(even), col = [0, 1, 2].map(a => table(p => v.rgb[3 * p + a] * even(p))), r0 = Math.round(0.25 / cell), area = (2 * r0 + 1) ** 2;
  const is = new Uint8Array(N); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) is[j * nx + i] = cover(i, j, r0) > 0.3 * area ? 1 : 0; // floor all round, on average
  const at = [], rgb = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const p = j * nx + i; if (!is[p] || v.T[p] < 0.04) continue;
    let r = 2; while (r < r0 && some(i, j, r) < 3) r++; const w = some(i, j, r); if (!(w > 0.5)) continue;
    const a = (i + 0.5 - nx / 2) * c, b = (j + 0.5 - nz / 2) * c, h = F.at - 0.2 * m; // under the thick of it
    const o = [0, 1, 2].map(k => mid[0] * ax[0][k] + mid[1] * ax[2][k] + h * ax[1][k] + a * x[k] + b * y[k]);
    at.push(o); rgb.push(col.map(f => Math.max(0, Math.min(1, f(i, j, r) / w))));
  }
  return at.length ? { at, rgb, rot: turn(x, ax[1], [x[1] * ax[1][2] - x[2] * ax[1][1], x[2] * ax[1][0] - x[0] * ax[1][2], x[0] * ax[1][1] - x[1] * ax[1][0]]), wide: 0.6 * c, thin: 0.004 * m } : null;
}

// the turn (w, x, y, z) whose columns are a, b, c
function turn(a, b, c) {
  const M = [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]], t = M[0] + M[4] + M[8], k = [t, M[0] - M[4] - M[8], M[4] - M[0] - M[8], M[8] - M[0] - M[4]], big = k.indexOf(Math.max(...k)), s = 2 * Math.sqrt(1 + k[big]);
  const [d, e, f] = [M[7] - M[5], M[2] - M[6], M[3] - M[1]], [g, h, l] = [M[1] + M[3], M[2] + M[6], M[5] + M[7]];
  return [[s * s / 4, d, e, f], [d, s * s / 4, g, h], [e, g, s * s / 4, l], [f, h, l, s * s / 4]][big].map(v => v / s);
}

// The discs as a splat file of their own.
export function backingPly({ at, rgb, rot, wide, thin }) {
  const props = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const rows = Float32Array.from(at.flatMap((q, k) => [...q, ...rgb[k].map(v => (v - 0.5) / SH_C0), 3.5, Math.log(wide), Math.log(thin), Math.log(wide), ...rot]));
  return new Blob([`ply\nformat binary_little_endian 1.0\nelement vertex ${at.length}\n${props.map(p => `property float ${p}\n`).join('')}end_header\n`, rows]);
}
