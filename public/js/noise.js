// Noise infill for rooms (2026-12-21): see-through floors. From "noise guided splatting" (arXiv 2510.15736), as LichtFeld Studio
// uses it: opaque splats inside something solid, a new random colour every training step. Wherever the surface in front is
// see-through the noise shows in the render, the picture doesn't, and training makes the surface opaque instead. In a room the one
// place sure to be solid is under the floor, so two thin layers go there, under where the filming walked. They're never moved,
// grown from or culled, are invisible for the first 30% of training (the floor forms first), and are taken out before saving.
import { roomPlanes } from './room.js?v=15';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const centre = c => [0, 1, 2].map(j => -(c.R[j] * c.t[0] + c.R[3 + j] * c.t[1] + c.R[6 + j] * c.t[2]));
const LOGIT = 3.9; // sigmoid(3.9) = 0.98: a pure colour in the trainer's colour convention

// cams: [{ R, t }], points: [[x, y, z]] or [{ X }]. Returns { data: Float32Array (n * 16), n, note } or null (no floor and ceiling found).
export function floorNoise(cams, points, { cellM = 0.08, reachM = 1.6, depthsM = [0.06, 0.14] } = {}) {
  const X = points.map(p => p.X || p), g = roomPlanes(cams, X);
  if (!g) return null;
  const floor = g.planes.find(p => p.axis === 1 && p.side < 0 && p.n > 0), ceil = g.planes.find(p => p.axis === 1 && p.side > 0);
  if (!floor || !ceil) return null;
  const metre = Math.abs(ceil.at - floor.at) / 2.5; // floor to ceiling taken as 2.5 m (viewer-controls.js roomMetre)
  if (!(metre > 0)) return null;
  const [a0, up, a2] = g.ax, cell = cellM * metre, reach = reachM * metre;
  // under the floor = further from the ceiling than the floor is. The floor's height from its own points: room.js's plane can sit
  // 10-20 cm off, and noise above the real floor would make training build a raised floor over it. Under the lowest tenth of the
  // points within 25 cm of that plane.
  const down = Math.sign(floor.at - ceil.at), C = cams.map(centre).map(c => [dot(c, a0), dot(c, a2)]);
  const near = X.map(p => down * dot(p, up)).filter(h => Math.abs(h - down * floor.at) < 0.25 * metre).sort((p, q) => q - p);
  const floorAt = near.length >= 20 ? down * near[Math.floor(0.1 * near.length)] : floor.at;
  const lo = [Math.min(...C.map(c => c[0])) - reach, Math.min(...C.map(c => c[1])) - reach], hi = [Math.max(...C.map(c => c[0])) + reach, Math.max(...C.map(c => c[1])) + reach];
  const nx = Math.ceil((hi[0] - lo[0]) / cell), nz = Math.ceil((hi[1] - lo[1]) / cell), under = new Uint8Array(nx * nz), r = Math.ceil(reach / cell);
  for (const c of C) { const cx = Math.floor((c[0] - lo[0]) / cell), cz = Math.floor((c[1] - lo[1]) / cell); for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { if (dx * dx + dz * dz > r * r) continue; const x = cx + dx, z = cz + dz; if (x >= 0 && z >= 0 && x < nx && z < nz) under[x + z * nx] = 1; } }
  const cells = []; for (let i = 0; i < under.length; i++) if (under[i]) cells.push(i);
  const n = cells.length * depthsM.length, data = new Float32Array(n * 16), ls = Math.log(0.6 * cell);
  let k = 0;
  for (const dm of depthsM) for (const i of cells) {
    const u = lo[0] + (i % nx + 0.5) * cell, w = lo[1] + (Math.floor(i / nx) + 0.5) * cell, h = floorAt + down * dm * metre, b = 16 * k++;
    for (let j = 0; j < 3; j++) data[b + j] = u * a0[j] + h * up[j] + w * a2[j];
    data[b + 3] = data[b + 4] = data[b + 5] = ls; data[b + 6] = 1; // round, no turn
  }
  return { data, n, note: `noise under the floor: ${n} splats, ${(cells.length * cellM * cellM).toFixed(0)} m² at ${depthsM.map(d => `${d * 100} cm`).join(' and ')} down` };
}

// The rows [from, to) of session.trainer are the noise: rewritten before every step (place, size, a new pure colour each, opacity 0
// before `visibleAt` of the run and 0.99 after), and left out of whatever readGaussians returns (saving, clean-up, checkpoints).
export function attachNoise(trainer, from, rows, { horizon = 20000, visibleAt = 0.3, rand = Math.random } = {}) {
  const n = rows.length / 16, d = trainer.device, step = trainer.stepOnce.bind(trainer), read = trainer.readGaussians.bind(trainer);
  const shK = trainer.shK || 0, shZero = shK ? new Float32Array(n * shK * 3) : null;
  trainer.protect = { from, to: from + n, until: Infinity }; // not relocated, not grown from, not culled (gs/trainer.js refine)
  trainer.stepOnce = (...a) => {
    const on = trainer.iter >= visibleAt * horizon, op = on ? 4.6 : -12;
    for (let k = 0; k < n; k++) { const b = 16 * k, c = 1 + Math.floor(rand() * 6); rows[b + 10] = c & 1 ? LOGIT : -LOGIT; rows[b + 11] = c & 2 ? LOGIT : -LOGIT; rows[b + 12] = c & 4 ? LOGIT : -LOGIT; rows[b + 13] = op; } // red, green, yellow, blue, magenta, cyan
    d.queue.writeBuffer(trainer.bufParams, from * 64, rows.buffer, rows.byteOffset, rows.byteLength);
    if (shZero && trainer.iter % 25 === 0) d.queue.writeBuffer(trainer.bufSH, from * shK * 12, shZero); // view-dependent colour would let a see-through surface hide the noise
    return step(...a);
  };
  trainer.readGaussians = async (...a) => {
    const g = await read(...a); if (!g?.data || g.n < from + n) return g;
    const S = trainer.stride || 16, data = new Float32Array((g.n - n) * S); data.set(g.data.subarray(0, from * S)); data.set(g.data.subarray((from + n) * S, g.n * S), from * S);
    const out = { ...g, data, n: g.n - n };
    if (g.sh && shK) { const W = shK * 3, sh = new Float32Array((g.n - n) * W); sh.set(g.sh.subarray(0, from * W)); sh.set(g.sh.subarray((from + n) * W, g.n * W), from * W); out.sh = sh; }
    return out;
  };
  return n;
}
