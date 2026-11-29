// Renders a textured test scene from an orbit of cameras, so the Mac pipeline can be tested without a phone.
// Usage: node test/make-scene.mjs <outDir> [frames=48]   (writes .ppm; convert with ffmpeg)
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] || 'test/scene';
const N = +(process.argv[3] || 48);
const W = 960, H = 720, FOV = 55 * Math.PI / 180;
mkdirSync(out, { recursive: true });

// Hash-based value noise gives every surface plenty of trackable texture.
const hash = (x, y, s) => { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); };
function noise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, s) => noise(x, y, s) * .5 + noise(x * 2.1, y * 2.1, s + 1) * .3 + noise(x * 4.3, y * 4.3, s + 2) * .2;

const boxes = [
  { min: [-1.6, 0, -0.6], max: [-0.4, 1.4, 0.6], col: [220, 120, 70], s: 3 },
  { min: [0.3, 0, -1.2], max: [1.5, 0.8, 0.0], col: [70, 170, 200], s: 7 },
  { min: [-0.2, 0, 0.6], max: [0.8, 2.0, 1.4], col: [200, 200, 90], s: 11 },
];

function hitBox(o, d, b) {
  let t0 = 1e-4, t1 = 1e9, axis = -1;
  for (let i = 0; i < 3; i++) {
    const inv = 1 / d[i];
    let ta = (b.min[i] - o[i]) * inv, tb = (b.max[i] - o[i]) * inv;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) { t0 = ta; axis = i; }
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return axis < 0 ? null : { t: t0, axis };
}

function shade(o, d) {
  let best = null;
  for (const b of boxes) { const h = hitBox(o, d, b); if (h && (!best || h.t < best.t)) best = { ...h, b }; }
  const tg = d[1] < 0 ? -o[1] / d[1] : Infinity;
  if (best && best.t < tg) {
    const p = o.map((v, i) => v + d[i] * best.t);
    const [u, v] = best.axis === 0 ? [p[1], p[2]] : best.axis === 1 ? [p[0], p[2]] : [p[0], p[1]];
    const n = fbm(u * 6, v * 6, best.b.s + best.axis), light = [0.75, 1, 0.9][best.axis];
    return best.b.col.map(c => Math.min(255, c * (0.35 + n) * light));
  }
  if (tg < 40) {
    const x = o[0] + d[0] * tg, z = o[2] + d[2] * tg;
    const n = fbm(x * 3, z * 3, 1), check = (Math.floor(x) + Math.floor(z)) & 1 ? 1 : 0.8;
    return [150 * n * check + 40, 140 * n * check + 40, 120 * n * check + 35];
  }
  const n = fbm(d[0] * 8 + 50, d[2] * 8, 5) * 40;
  return [120 + n, 150 + n, 190 + n];
}

const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

for (let f = 0; f < N; f++) {
  const a = (f / N) * Math.PI * 2, r = 5.5, eye = [Math.cos(a) * r, 2.2 + Math.sin(a * 2) * 0.4, Math.sin(a) * r];
  const fwd = norm([-eye[0], 0.7 - eye[1], -eye[2]]), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
  const k = Math.tan(FOV / 2), buf = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = ((x + 0.5) / W * 2 - 1) * k * W / H, py = (1 - (y + 0.5) / H * 2) * k;
    const d = norm(fwd.map((v, i) => v + right[i] * px + up[i] * py));
    const c = shade(eye, d), j = (y * W + x) * 3;
    buf[j] = c[0]; buf[j + 1] = c[1]; buf[j + 2] = c[2];
  }
  writeFileSync(`${out}/${String(f).padStart(4, '0')}.ppm`, Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), buf]));
}
console.log(`wrote ${N} frames to ${out}`);
