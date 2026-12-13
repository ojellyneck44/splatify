// Empty air over the subject (2026-12-12). A plain sky looks the same from every side, so nothing tells training how far off it
// is, and it stuck patches of it on top of people's heads: where fewer frames looked that high they stood out as a blue funnel
// against the dark (Matthew, the camcorder video). Cutting them off afterwards left rags, since the real sky behind them had
// never been learnt. So nothing may grow there at all: above the subject's top, inside the filming path, away from every point
// the camera solve measured (a branch or a lamp overhead has points; sky has none).
import { isolationBox } from './isolate.js?v=10';
import { center } from './walk.js?v=6';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// cams: { R, t, f?, cx? }, points: [[x, y, z]]. Returns (x, y, z) => whether that's empty air, or null when there's no subject to go by.
// room: share of the subject's height left over its top (hair stands above the highest points measured on it).
export function emptyAir(cams, points, { room = 0.07, near = 0.08 } = {}) {
  const box = isolationBox(cams, points); if (!box) return null;
  const { c, up, r, top } = box, H = top - (box.plane ?? box.floor ?? -r); if (!(H > 0)) return null;
  const at = p => { const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], h = dot(v, up); return [h, Math.hypot(v[0] - h * up[0], v[1] - h * up[1], v[2] - h * up[2])]; };
  const R = cams.map(k => at(center(k))[1]).sort((a, b) => a - b), reach = 0.9 * R[R.length >> 2], low = top + room * H, g = near * H, key = (x, y, z) => `${Math.floor(x / g)},${Math.floor(y / g)},${Math.floor(z / g)}`, real = new Map();
  for (const p of points) { const [h, d] = at(p); if (h > top && d < reach + g) { const k = key(...p); real.set(k, (real.get(k) || 0) + 1); } }
  return (x, y, z) => {
    const [h, d] = at([x, y, z]); if (h < low || d > reach) return false;
    let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) n += real.get(key(x + i * g, y + j * g, z + k * g)) || 0;
    return n < 3; // a point or two alone is a stray
  };
}
