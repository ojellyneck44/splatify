// What stands far behind the scene, put there before training (2026-12-24; phones first, computers the same evening). Sky, treetops and houses across the street give the camera
// solve few points or none, and a phone's splat, most of it spent on the person, never grew any: behind Matthew it was black, and the splats
// round his hair smeared into a pale halo to make up for the missing sky. So a dome of splats is hung round the walk, so far out that the
// walk hardly shifts it, each in the colour the frames saw that way. Training sharpens it, and whatever is nearer covers it.
import { center } from './walk.js?v=6';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const middle = a => a.sort((x, y) => x - y)[a.length >> 1], logit = p => Math.log(p / (1 - p));

// cams: { R, t }, points: [x, y, z], views: js/floor.js smallViews. low: how far under level it reaches, in degrees (the ground is nearer there).
// Returns { data, n, far } in the trainer's own layout (session.js appendGaussians), or null.
export function backdrop(cams, points, views, { most = 12000, low = -8 } = {}) {
  if (views.length < 8) return null;
  const C = cams.map(center), m = [0, 1, 2].map(a => C.reduce((s, c) => s + c[a], 0) / C.length), walk = Math.max(...C.map(c => Math.hypot(...c.map((v, a) => v - m[a]))));
  const out = points.map(p => Math.hypot(...p.map((v, a) => v - m[a]))).sort((a, b) => a - b), far = Math.min(30 * walk, Math.max(10 * walk, 1.3 * (out[Math.floor(0.98 * out.length)] || 0)));
  const up = unit([0, 1, 2].map(a => -cams.reduce((s, c) => s + c.R[3 + a], 0))), e1 = unit(cross(up, Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), e2 = cross(up, e1);
  const seen = step => { // the directions some frames saw, `step` radians apart
    const L = []; for (let el = low * Math.PI / 180; el < Math.PI / 2; el += step) for (let k = 0, n = Math.max(1, Math.round(2 * Math.PI * Math.cos(el) / step)); k < n; k++) {
      const az = 2 * Math.PI * k / n, X = [0, 1, 2].map(a => m[a] + far * (Math.cos(el) * (Math.cos(az) * e1[a] + Math.sin(az) * e2[a]) + Math.sin(el) * up[a])), r = [], g = [], b = [];
      for (const { R, t, f, cx, cy, w, h, data } of views) {
        const z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2]; if (z <= 0) continue; const x = f * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0]) / z + cx, y = f * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1]) / z + cy; if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = 4 * ((y | 0) * w + (x | 0)); r.push(data[i]); g.push(data[i + 1]); b.push(data[i + 2]);
      }
      if (r.length) L.push([X, [middle(r), middle(g), middle(b)]]);
    }
    return L;
  };
  let step = 2.5 * Math.PI / 180, L = seen(step); if (L.length < 20) return null;
  step = Math.max(0.8 * Math.PI / 180, step * Math.sqrt(L.length / (0.95 * most))); L = seen(step).slice(0, most);
  const data = new Float32Array(16 * L.length), s = Math.log(0.6 * step * far);
  L.forEach(([X, rgb], i) => data.set([...X, s, s, s, 1, 0, 0, 0, ...rgb.map(v => logit(Math.min(0.98, Math.max(0.02, v / 255)))), logit(0.8)], 16 * i));
  return { data, n: L.length, far, middle: m, note: `a backdrop ${(far / walk).toFixed(0)} times as far as the walk, one every ${(step * 180 / Math.PI).toFixed(1)}°` };
}
