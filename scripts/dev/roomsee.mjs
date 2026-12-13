// node roomsee.mjs DIR NAME...: the true room (first) and measured models (roommodel.mjs's NAME.bin), from above and from two
// corners, coloured by how far out each place is: grey under 5 mm, green 10, yellow 20, orange 50, red more. DIR/NAME-see.png
import { readFileSync, writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import v8 from 'node:v8'; import { join } from 'node:path'; import { truth } from './roommodel.mjs';
const [DIR, ...NAMES] = process.argv.slice(2), T = JSON.parse(readFileSync(join(DIR, 'truth.json'))), tr = truth(T), W = 640, H = 520, [X, Y, Z] = T.SIZE, cut = Y - 0.14;
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); }, sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const VIEWS = [[0.01, 8.2, 0.01], [-4.2, 6.2, 4.6], [4.2, 6.2, -4.6]].map(eye => { const z = unit(sub([0, 0.6, 0], eye)), x = unit(cross(z, [0, 1, 0.001])), y = cross(z, x); return { eye, x, y, z, f: 1.05 * H }; });
const heat = e => (e < 0.005 ? [200, 200, 205] : e < 0.01 ? [120, 200, 120] : e < 0.02 ? [235, 215, 90] : e < 0.05 ? [240, 150, 60] : [215, 60, 60]), L = unit([0.4, 1, 0.55]), px = (img, o, c, n) => { const k = 0.45 + 0.55 * Math.abs(dot(n, L)); for (let a = 0; a < 3; a++) img[o + a] = Math.min(255, c[a] * k); };
const WT = VIEWS.length * W;
function put(buf, row, img, v) { for (let y = 0; y < H; y++) img.copy(buf, 3 * ((row * H + y) * WT + v * W), 3 * y * W, 3 * (y + 1) * W); }
const out = Buffer.alloc(3 * WT * H * (NAMES.length + 1), 12);
VIEWS.forEach((v, n) => { // the truth: rays marched from where they enter, its ceiling cut away (walls thin as the model's)
  const img = Buffer.alloc(3 * W * H, 12);
  const sdf = p => Math.max(tr.sdf(p), p[1] - cut);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = unit([0, 1, 2].map(k => (x - W / 2) * v.x[k] + (y - H / 2) * v.y[k] + v.f * v.z[k])); let t = (cut + 0.002 - v.eye[1]) / d[1]; if (!(t > 0)) continue; let e = 1, p; for (let i = 0; i < 160 && t < 20; i++) { p = v.eye.map((c, k) => c + t * d[k]); e = sdf(p); if (e < 0.001) break; t += Math.max(e, 0.0005); } if (e >= 0.001) continue; const g = unit([0, 1, 2].map(k => { const a = [...p], b = [...p]; a[k] += 0.002; b[k] -= 0.002; return sdf(a) - sdf(b); })); px(img, 3 * (y * W + x), [200, 200, 205], g); }
  put(out, 0, img, n);
});
NAMES.forEach((name, r) => { const { P, t } = v8.deserialize(readFileSync(join(DIR, `${name}.bin`)));
  VIEWS.forEach((v, n) => { const img = Buffer.alloc(3 * W * H, 12), zb = new Float32Array(W * H).fill(Infinity), N = P.length / 3, S = new Float32Array(3 * N); for (let i = 0; i < N; i++) { const d = [P[3 * i] - v.eye[0], P[3 * i + 1] - v.eye[1], P[3 * i + 2] - v.eye[2]], z = dot(d, v.z); S[3 * i] = W / 2 + v.f * dot(d, v.x) / z; S[3 * i + 1] = H / 2 + v.f * dot(d, v.y) / z; S[3 * i + 2] = z; }
    for (let f = 0; f < t.length; f += 3) { const [a, b, c] = [t[f], t[f + 1], t[f + 2]], x = [S[3 * a], S[3 * b], S[3 * c]], y = [S[3 * a + 1], S[3 * b + 1], S[3 * c + 1]], A = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]); if (!A) continue; let hue = null, nor;
      for (let j = Math.max(0, Math.floor(Math.min(...y))); j <= Math.min(H - 1, Math.ceil(Math.max(...y))); j++) for (let i = Math.max(0, Math.floor(Math.min(...x))); i <= Math.min(W - 1, Math.ceil(Math.max(...x))); i++) { const w1 = ((i - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (j - y[0])) / A, w2 = ((x[1] - x[0]) * (j - y[0]) - (i - x[0]) * (y[1] - y[0])) / A; if (w1 < -0.001 || w2 < -0.001 || w1 + w2 > 1.001) continue; const z = S[3 * a + 2] + w1 * (S[3 * b + 2] - S[3 * a + 2]) + w2 * (S[3 * c + 2] - S[3 * a + 2]); if (z >= zb[j * W + i]) continue; zb[j * W + i] = z;
        if (!hue) { const q = k => [P[3 * k], P[3 * k + 1], P[3 * k + 2]], [p, u, w] = [q(a), q(b), q(c)], m = p.map((s, k) => (s + u[k] + w[k]) / 3); nor = unit(cross(sub(u, p), sub(w, p)).map(s => s || 1e-9)); hue = m[1] > cut - 0.02 || Math.abs(m[0]) > X / 2 + 0.05 || Math.abs(m[2]) > Z / 2 + 0.05 ? [110, 110, 125] : heat(Math.abs(tr.sdf(m))); } px(img, 3 * (j * W + i), hue, nor); } }
    put(out, r + 1, img, n); }); });
writeFileSync(join(DIR, 'see.rgb'), out); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${WT}x${H * (NAMES.length + 1)}`, '-i', join(DIR, 'see.rgb'), '-update', '1', join(DIR, `${NAMES.at(-1)}-see.png`)]); console.log(join(DIR, `${NAMES.at(-1)}-see.png`));
