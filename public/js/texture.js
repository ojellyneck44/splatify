// A mesh's texture, from the splat itself: the splat is drawn sharp from many cameras around the mesh, each triangle
// takes the picture from the camera that sees it best (most face-on, most pixels), neighbours are nudged onto the same
// camera so the seams are few, and each camera's patches are cut out and packed into one image (an atlas). Detail is
// what the splat holds (a face, the print on a shirt), not what fits in one colour per vertex.
// Also: cameras for splats that kept none (a ring where the video was filmed), and the subject's box for them.
import { renderView, covariances, onlyThese, windowed, blur1, middle, edgesByPoint, inTurn, hueOf } from './mesh.js?v=44';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// A camera at `eye` looking at `at`, `up` up (OpenCV: x right, y down, z forward), w x h pixels, focal f.
export function lookAt(eye, at, up, { w = 1080, h = 1920, f = 0.876 * Math.max(w, h) } = {}) {
  const z = norm(sub(at, eye)), x = norm(cross(up.map(v => -v), z)), y = cross(z, x);
  const R = [...x, ...y, ...z], t = [-dot(x, eye), -dot(y, eye), -dot(z, eye)];
  return { R, t, f, cx: w / 2, cy: h / 2, w, h };
}

// Cameras where a video was filmed, for splats that kept none: n round the view's target at the distance and height of
// its eye (the viewer starts where the filming was), portrait like a phone.
export function ringCams(view, n = 24) {
  const up = norm(view.up || [0, -1, 0]), c = view.target, d = sub(view.eye, c), hgt = dot(d, up), flat = sub(d, up.map(u => u * hgt));
  const r = Math.hypot(...flat) || 1, a = norm(flat), b = cross(up, a);
  return Array.from({ length: n }, (_, k) => {
    const th = 2 * Math.PI * k / n, eye = [0, 1, 2].map(i => c[i] + up[i] * hgt + r * (Math.cos(th) * a[i] + Math.sin(th) * b[i]));
    return lookAt(eye, c, up);
  });
}

// Cameras for the texture: each given camera, narrowed to the window where the mesh falls in its picture and drawn at
// up to `size` pixels on the long side there (closer than the video itself when the mesh is small in the frame), plus
// extra cameras around the mesh from above and below (a hat, a shoe's toe), all looking at it whole.
function textureCams(mesh, cams, { size, extra = 12, up }) {
  const p = mesh.positions, nv = p.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) { const v = p[3 * i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  const c = lo.map((v, a) => (v + hi[a]) / 2), rad = Math.hypot(...sub(hi, lo)) / 2;
  const all = cams.slice();
  if (extra && up) { // two rings, from above and below the middle, at a distance that fits the mesh in the picture
    const u = norm(up), a = norm(cross(u, Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), b = cross(u, a), dist = 2.6 * rad;
    for (let k = 0; k < extra; k++) {
      const th = 2 * Math.PI * (k + 0.5 * (k % 2)) / extra, el = k % 2 ? -0.5 : 0.6;
      const dir = [0, 1, 2].map(i => Math.cos(el) * (Math.cos(th) * a[i] + Math.sin(th) * b[i]) + Math.sin(el) * u[i]);
      all.push({ ...lookAt(c.map((v, i) => v + dist * dir[i]), c, u, { w: 1000, h: 1000, f: 1100 }), extra: true });
    }
  }
  const out = [];
  for (const cam of all) {
    const { R, t } = cam, fy = cam.fy ?? cam.f; let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity, front = 0;
    for (let i = 0; i < nv; i += Math.max(1, (nv / 4000) | 0)) {
      const X = p[3 * i], Y = p[3 * i + 1], Z = p[3 * i + 2], z = R[6] * X + R[7] * Y + R[8] * Z + t[2]; if (z < 1e-3) continue;
      const u = cam.f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / z + cam.cx, v = fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / z + cam.cy;
      front++; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    if (front < 10) continue;
    u0 = Math.max(0, u0 - 4); v0 = Math.max(0, v0 - 4); u1 = Math.min(cam.w, u1 + 4); v1 = Math.min(cam.h, v1 + 4);
    if (u1 - u0 < 16 || v1 - v0 < 16) continue;
    const k = size / Math.max(u1 - u0, v1 - v0);
    out.push({ extra: !!cam.extra, name: cam.name, part: cam.part, k, u0, v0, R, t, f: cam.f * k, fy: fy * k, cx: (cam.cx - u0) * k, cy: (cam.cy - v0) * k, w: Math.ceil((u1 - u0) * k), h: Math.ceil((v1 - v0) * k), C: [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])) });
  }
  return out;
}

// Of a few face photos, the one most like the splat's own face: the splat averages the whole video (eyes open, a neutral
// mouth), and one photo can catch a blink (Gabe's eyes came out shut, 2026-12-05) or a smile. Each photo against the
// splat drawn from its camera, over the middle of the face (eyes, nose, mouth: 0.35 x the face's size round its centre),
// by the correlation of their detail at the best single shift; the more face-on photo wins near-ties.
export function pickFace(s, candidates, hf) {
  const ids = []; for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.02 && Math.hypot(s.pos[3 * i] - hf.centre[0], s.pos[3 * i + 1] - hf.centre[1], s.pos[3 * i + 2] - hf.centre[2]) < 0.8 * hf.size) ids.push(i);
  const cov = covariances(s, ids); let best = null;
  for (const c of candidates) {
    const cam = c.cam, R = cam.R, t = cam.t, X = hf.centre, z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2]; if (z < 1e-3) continue;
    const u = cam.f * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0]) / z + cam.cx, v = (cam.fy ?? cam.f) * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1]) / z + cam.cy, rp = 0.35 * hf.size * cam.f / z;
    // the eyes' band: from 0.35 to 0.05 x the face's size above its middle (the middle sits at the nose; a blink differs only
    // there, and over the whole face the nose and mouth outvoted it)
    const x0 = Math.max(0, Math.round(u - rp)), y0 = Math.max(0, Math.round(v - rp)), w = Math.min(cam.w, Math.round(u + rp)) - x0, h = Math.min(cam.h, Math.round(v - rp / 7)) - y0; if (w < 24 || h < 16) continue;
    const r = renderView(s, ids, cov, { ...cam, cx: cam.cx - x0, cy: cam.cy - y0, w, h }, w), im = c.img, k = im.rgba ? 4 : 3, sc = im.rgba ? 1 / 255 : 1, Q = new Float32Array(3 * w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let ch = 0; ch < 3; ch++) Q[3 * (y * w + x) + ch] = sc * (im.rgba || im.rgb)[k * ((y + y0) * im.w + x + x0) + ch];
    c.eyes = shiftScore(r.rgb, Q, w, h);
  }
  // the most face-on photo, unless another nearly as face-on has clearly better eyes: Gabe's blink 0.874 against 0.928
  // open (cos 0.99 / 0.94); the user's face-on photo 0.886 against a side one's 0.919 (cos 0.89 / 0.82), which left the
  // face's far side showing the background (2026-12-05)
  const scored = candidates.filter(c => c.eyes != null), front = scored.reduce((p, q) => ((q.cos ?? 0) > (p.cos ?? 0) ? q : p), scored[0]);
  if (!front) return candidates[0];
  const alt = scored.filter(c => c !== front && c.eyes >= front.eyes + 0.045 && (c.cos ?? 0) >= (front.cos ?? 0) - 0.08).sort((p, q) => q.eyes - p.eyes)[0];
  best = alt || front; return { ...best, score: best.eyes };
}
// the best correlation of two pictures' detail over single shifts of up to `reach` px (as shiftPhoto)
function shiftScore(S, Q, w, h, reach = 8) {
  const n = w * h, lum = a => { const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = 0.299 * a[3 * i] + 0.587 * a[3 * i + 1] + 0.114 * a[3 * i + 2]; return L; };
  const band = L => { const a = blur1(L, w, h, 1.5), b = blur1(L, w, h, 6); for (let i = 0; i < n; i++) a[i] -= b[i]; return a; };
  const A = band(lum(S)), B = band(lum(Q)); let best = -1;
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    let sab = 0, sbb = 0, saa = 0;
    for (let y = reach; y < h - reach; y++) for (let x = reach; x < w - reach; x++) { const a = A[y * w + x], b = B[(y + dy) * w + x + dx]; sab += a * b; sbb += b * b; saa += a * a; }
    best = Math.max(best, sab / Math.sqrt(saa * sbb || 1));
  }
  return best;
}

// The face photo lined up with the splat's drawing S as one piece: the single shift (up to `reach` px) at which their
// detail (a 1.5-6 px band of luminance) correlates best, applied to the whole photo Q. No warping: a face is one solid
// picture. rgb 0..1, w x h; returns the shifted photo.
export function shiftPhoto(S, Q, w, h, { reach = 12 } = {}) {
  const n = w * h, lum = a => { const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = 0.299 * a[3 * i] + 0.587 * a[3 * i + 1] + 0.114 * a[3 * i + 2]; return L; };
  const band = L => { const a = blur1(L, w, h, 1.5), b = blur1(L, w, h, 6); for (let i = 0; i < n; i++) a[i] -= b[i]; return a; };
  const A = band(lum(S)), B = band(lum(Q));
  let best = -Infinity, bx = 0, by = 0;
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    let sab = 0, sbb = 0, saa = 0;
    for (let y = reach; y < h - reach; y += 2) for (let x = reach; x < w - reach; x += 2) { const a = A[y * w + x], b = B[(y + dy) * w + x + dx]; sab += a * b; sbb += b * b; saa += a * a; }
    const ncc = sab / Math.sqrt(saa * sbb || 1); if (ncc > best) { best = ncc; bx = dx; by = dy; }
  }
  const out = new Float32Array(3 * n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = Math.min(w - 1, Math.max(0, x + bx)), sy = Math.min(h - 1, Math.max(0, y + by)); for (let c = 0; c < 3; c++) out[3 * (y * w + x) + c] = Q[3 * (sy * w + sx) + c]; }
  return out;
}

// A photo's fine detail on the splat's own colour: S, the splat drawn from the photo's camera, and Q, the photo sampled
// on the same pixels (rgb 0..1, w x h). The photo is lined up with the drawing block by block first (each 32 px block
// shifted up to `reach` px to match the drawing's fine detail, the shifts smoothed), because the mesh and each frame
// never quite agree (a frame's pose is a little off, the body moved). Then out = the drawing blurred by `sigma` px (the
// splat's colour, the same from every camera: no quilt of light and dark frames) + the lined-up photo minus its own blur
// (its detail: letters, seams, folds), scaled to the drawing's brightness there. Blocks that don't match (the arm moved,
// a hand came out different) keep the drawing. Returns { rgb, matched (share of textured blocks lined up) }.
export function photoDetail(S, Q, w, h, { sigma = 6, reach = 6, block = 32, minNcc = 0.35, own = 0 } = {}) {
  const n = w * h, lum = a => { const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = 0.299 * a[3 * i] + 0.587 * a[3 * i + 1] + 0.114 * a[3 * i + 2]; return L; };
  const LS = lum(S), LQ = lum(Q);
  // matched on the middle band of detail, which both have (the drawing is soft: its finest detail is near nothing, and
  // the photo's fine detail would swamp the match)
  const band = L => { const a = blur1(L, w, h, 1.5), b = blur1(L, w, h, 6); for (let i = 0; i < n; i++) a[i] -= b[i]; return a; };
  const HS = band(LS), HQ = band(LQ);
  // block shifts by normalised correlation of the fine detail
  const step = block >> 1, BX = Math.max(1, Math.floor((w - block) / step) + 1), BY = Math.max(1, Math.floor((h - block) / step) + 1);
  const DX = new Float32Array(BX * BY), DY = new Float32Array(BX * BY), C = new Float32Array(BX * BY);
  let textured = 0, good = 0;
  for (let by = 0; by < BY; by++) for (let bx = 0; bx < BX; bx++) {
    const x0 = bx * step, y0 = by * step, b = by * BX + bx; let ss = 0;
    for (let y = y0; y < y0 + block && y < h; y++) for (let x = x0; x < x0 + block && x < w; x++) ss += HS[y * w + x] ** 2;
    if (ss / (block * block) < 1e-5) continue; // flat in the drawing: nothing to line up by (it keeps the drawing)
    textured++;
    let best = -1, bdx = 0, bdy = 0; const inside = x0 >= reach && y0 >= reach && x0 + block + reach <= w && y0 + block + reach <= h;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      let sab = 0, sbb = 0;
      if (inside) for (let y = y0; y < y0 + block; y += 2) for (let i = y * w + x0, e = i + block, o = dy * w + dx; i < e; i += 2) { const q = HQ[i + o]; sab += HS[i] * q; sbb += q * q; }
      else for (let y = y0; y < y0 + block && y < h; y += 2) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let x = x0; x < x0 + block && x < w; x += 2) { const xx = x + dx; if (xx < 0 || xx >= w) continue; const a = HS[y * w + x], q = HQ[yy * w + xx]; sab += a * q; sbb += q * q; } }
      const ncc = sab / Math.sqrt(ss / 4 * sbb || 1);
      if (ncc > best) { best = ncc; bdx = dx; bdy = dy; }
    }
    DX[b] = bdx; DY[b] = bdy; C[b] = best; if (best >= minNcc) good++;
  }
  // smooth the shifts: each block takes the median of its 3x3 neighbours' matched shifts; confidence 0..1 from the match
  const MX = new Float32Array(BX * BY), MY = new Float32Array(BX * BY), W8 = new Float32Array(BX * BY);
  for (let by = 0; by < BY; by++) for (let bx = 0; bx < BX; bx++) {
    const xs = [], ys = []; let cs = 0, cn = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = bx + i, Y = by + j; if (X < 0 || Y < 0 || X >= BX || Y >= BY) continue; const b = Y * BX + X; if (C[b] >= minNcc) { xs.push(DX[b]); ys.push(DY[b]); } cs += Math.max(0, C[b]); cn++; }
    const b = by * BX + bx, med = a => a.sort((p, q) => p - q)[a.length >> 1];
    if (xs.length >= 3) { MX[b] = med(xs); MY[b] = med(ys); W8[b] = Math.min(1, Math.max(0, (C[b] >= minNcc ? C[b] : cs / cn) - minNcc + 0.15) / 0.3); }
  }
  // per pixel: bilinear over block centres
  const at = (F, x, y) => { const fx = Math.min(BX - 1, Math.max(0, (x - block / 2) / step)), fy = Math.min(BY - 1, Math.max(0, (y - block / 2) / step)), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(BX - 1, x0 + 1), y1 = Math.min(BY - 1, y0 + 1), ax = fx - x0, ay = fy - y0; return (F[y0 * BX + x0] * (1 - ax) + F[y0 * BX + x1] * ax) * (1 - ay) + (F[y1 * BX + x0] * (1 - ax) + F[y1 * BX + x1] * ax) * ay; };
  const Qw = new Float32Array(3 * n), conf = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(w - 1.001, Math.max(0, x + at(MX, x, y))), sy = Math.min(h - 1.001, Math.max(0, y + at(MY, x, y))), x0 = sx | 0, y0 = sy | 0, ax = sx - x0, ay = sy - y0, o = 3 * (y * w + x);
    for (let c = 0; c < 3; c++) { const i0 = 3 * (y0 * w + x0) + c, i1 = i0 + 3 * w; Qw[o + c] = (Q[i0] * (1 - ax) + Q[i0 + 3] * ax) * (1 - ay) + (Q[i1] * (1 - ax) + Q[i1 + 3] * ax) * ay; }
    conf[y * w + x] = at(W8, x, y);
  }
  const out = new Float32Array(3 * n), sLow = [0, 1, 2].map(c => blur1(chan(S, c, n), w, h, sigma)), qLow = [0, 1, 2].map(c => blur1(chan(Qw, c, n), w, h, sigma));
  for (let i = 0; i < n; i++) {
    const ls = 0.299 * sLow[0][i] + 0.587 * sLow[1][i] + 0.114 * sLow[2][i], lq = 0.299 * qLow[0][i] + 0.587 * qLow[1][i] + 0.114 * qLow[2][i], g = Math.min(2, Math.max(0.5, (ls + 0.02) / (lq + 0.02)));
    for (let c = 0; c < 3; c++) { const d = (1 - own) * (sLow[c][i] + g * (Qw[3 * i + c] - qLow[c][i])) + own * Qw[3 * i + c]; out[3 * i + c] = Math.min(1, Math.max(0, S[3 * i + c] + conf[i] * (d - S[3 * i + c]))); }
  }
  return { rgb: out, matched: textured ? good / textured : 0 };
}
const chan = (a, c, n) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[3 * i + c]; return o; };
// The face photo, sharpened in place (rgb 0..1, w x h): phone video is compressed hard, which softens the eyelids, the
// line of the lips, single hairs; an unsharp mask on luminance alone (no colour fringes) gives them back their edge.
// amount: how much of the detail above `sigma` px is added again; the change per pixel is capped, so a dark eyelash on
// light skin doesn't ring into a halo.
export function sharpenFace(rgb, w, h, { amount = 1, sigma = 1.2, cap = 0.12 } = {}) { // amount 1: 1.6 made hair crunchy (the user's face photo, 2026-12-05)
  const n = w * h, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = 0.299 * rgb[3 * i] + 0.587 * rgb[3 * i + 1] + 0.114 * rgb[3 * i + 2];
  const B = blur1(L, w, h, sigma);
  for (let i = 0; i < n; i++) { const d = Math.max(-cap, Math.min(cap, amount * (L[i] - B[i]))); for (let c = 0; c < 3; c++) rgb[3 * i + c] = Math.min(1, Math.max(0, rgb[3 * i + c] + d)); }
  return rgb;
}

// Gentle, edge-preserving bilateral smoothing on skin tones only (headOnly exports).
// Evens out blotchy lighting/splat speckles on forehead, cheeks and neck while leaving
// sharper edges (eyes, brows, lips, stubble) intact.
export function evenSkinTone(rgb, w, h, { amount = 0.35, radius = 2, rangeSigma = 0.075 } = {}) {
  const src = Float32Array.from(rgb), inv2r = 1 / (2 * rangeSigma * rangeSigma);
  const isSkin = (r, g, b) => r > 0.22 && g > 0.12 && b > 0.08 && r > g * 1.03 && r > b * 1.12 && (r - Math.min(g, b)) > 0.06;
  for (let y = radius; y < h - radius; y++) {
    for (let x = radius; x < w - radius; x++) {
      const i = 3 * (y * w + x), r0 = src[i], g0 = src[i + 1], b0 = src[i + 2];
      if (!isSkin(r0, g0, b0)) continue;
      let sr = 0, sg = 0, sb = 0, sw = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const j = 3 * ((y + dy) * w + (x + dx)), r1 = src[j], g1 = src[j + 1], b1 = src[j + 2];
          const dr = r1 - r0, dg = g1 - g0, db = b1 - b0;
          const wt = Math.exp(-(dr * dr + dg * dg + db * db) * inv2r);
          sr += r1 * wt; sg += g1 * wt; sb += b1 * wt; sw += wt;
        }
      }
      if (sw > 0) {
        rgb[i] = r0 + amount * (sr / sw - r0);
        rgb[i + 1] = g0 + amount * (sg / sw - g0);
        rgb[i + 2] = b0 + amount * (sb / sw - b0);
      }
    }
  }
  return rgb;
}

// { uv (2 per triangle corner, 0..1 from the image's top left), atlas { w, h, rgba }, colors (per vertex, from the
// texture) } for a mesh { positions, indices, colors } (the splat's own units). cams: where to draw it from (filming
// cameras or ringCams). size: pixels on each picture's long side; atlasSize: the texture's side.
// Lighting evened round the subject: filmed outdoors, the side towards the sun is bright and the other in shade, and the
// texture kept it (the user's figurine came back with light blue jeans in front and dark grey behind: the model's back was 40%
// darker, and a colour printer darkens mid-tones further, 2026-12-19). Each picture's brightness where it shows the subject,
// against where round the subject it looks from, is fitted with a smooth curve (log brightness = c0 + c1 cos + c2 sin of the
// direction): what one side has more of is the light, not the clothes. All are brought to one level (at most 1.8x):
// a little over their average, or the brightest side's for a print; a difference under 15% is left alone. In place; returns { gain, before } or null.
// How blue a picture's greyish cloth is, log(blue / red): skin (redder by over 15%) and coloured cloth are left out; null where there's little of it.
function blueOf({ rgb, depth }, n) {
  const K = new Float32Array(depth.length); let m = 0;
  for (let i = 0; i < depth.length; i++) { if (!(depth[i] > 0 && depth[i] < Infinity)) continue; const r = rgb[3 * i], g = rgb[3 * i + 1], b = rgb[3 * i + 2], hi = Math.max(r, b), lo = Math.min(r, b); if (hi > 0.2 && hi < 0.98 && (b >= r ? b - r < 0.35 * b : r - b < 0.15 * r) && Math.abs(g - (r + b) / 2) < 0.08 * hi) K[m++] = Math.log(b / r); }
  return m >= 200 && m >= 0.1 * n ? middle(K, m) : null;
}
export function evenLight(pics, up, mid, level = 0.3) {
  const u = norm(up), a = norm(cross(u, Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), b = cross(u, a), rows = [];
  for (const q of pics) {
    if (!q.C || !q.depth) continue;
    const L = new Float32Array(q.depth.length); let n = 0; for (let i = 0; i < q.depth.length; i++) if (q.depth[i] > 0 && q.depth[i] < Infinity) L[n++] = (0.299 * q.rgb[3 * i] + 0.587 * q.rgb[3 * i + 1] + 0.114 * q.rgb[3 * i + 2]);
    if (n < 200) continue;
    const d = sub(q.C, mid), th = Math.atan2(dot(d, b), dot(d, a));
    rows.push({ q, th, y: Math.log(Math.max(0.16, middle(L, n))) /* darker than this is black cloth, not shade: with 0.02 the back of someone all in black was lifted by 59%, to navy (2026-12-29) */, blue: blueOf(q, n) });
  }
  if (rows.length < 6) return null;
  const fit = (rows, y) => { // y = c0 + c1 cos + c2 sin
    const M = new Float64Array(9), g = new Float64Array(3);
    for (const r of rows) { const f = [1, Math.cos(r.th), Math.sin(r.th)]; for (let i = 0; i < 3; i++) { g[i] += f[i] * y(r); for (let j = 0; j < 3; j++) M[3 * i + j] += f[i] * f[j]; } }
    const det3 = m => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]), D = det3(M); if (Math.abs(D) < 1e-9) return null;
    return [0, 1, 2].map(k => { const m = Float64Array.from(M); for (let i = 0; i < 3; i++) m[3 * i + k] = g[i]; return det3(m) / D; });
  };
  const c = fit(rows, r => r.y); if (!c) return null; const amp = Math.hypot(c[1], c[2]);
  if (amp < Math.log(1.15) / 2) return null; // the brightest and darkest sides within 15%
  const at = th => c[0] + c[1] * Math.cos(th) + c[2] * Math.sin(th), top = c[0] + level * amp; // a little over the average of all sides: at the brightest side's level a white hoodie lost its camouflage (the owner's two scans, 2026-12-26)
  // the side in shade is lit by the sky: bluer as well as darker (a grey T-shirt came out light blue behind, the owner's backyard scan, 2026-12-26). Brought to the sunny side's colour (at the middle of the two a face went pale), and only where bluer and darker go together, or it may be the clothes
  const grey = rows.filter(r => r.blue != null), e = grey.length >= 6 && grey.length >= 0.8 * rows.length ? fit(grey, r => r.blue) : null, tint = e ? Math.hypot(e[1], e[2]) : 0, cool = tint > 0.02 && (e[1] * c[1] + e[2] * c[2]) / (tint * amp) < -0.5 ? th => Math.min(0.2, tint + e[1] * Math.cos(th) + e[2] * Math.sin(th)) : () => 0;
  for (const q of pics) {
    if (!q.C) continue;
    const d = sub(q.C, mid), th = Math.atan2(dot(d, b), dot(d, a)), k = Math.min(1.8, Math.exp(top - at(th))), w = cool(th) / 2, lift = v => { const x = v * k; return x < 0.8 ? x : 1 - 0.2 * Math.exp((0.8 - x) / 0.2); }; if (Math.abs(k - 1) < 0.01 && w < 0.005) continue; // lift: near white it bends over instead of clipping
    // skin is warm already: a third of it, or bare arms came out orange from behind
    const all = p => { for (let i = 0; i < p.length; i += 3) { const r = p[i], b = p[i + 2], m = w && Math.exp(w * (1 - 0.7 * Math.min(1, Math.max(0, (r - b) / (r || 1) / 0.2 - 0.25)))); p[i] = lift(m ? r * m : r); p[i + 1] = lift(p[i + 1]); p[i + 2] = lift(m ? b / m : b); } };
    all(q.rgb);
    // a face photo is matched to the splat's own drawing from its camera (textureMesh): lifted with it, or the face came out at the
    // unlifted level inside lifted skin, a pink face on a pale neck with a jagged edge (the owner's figurine, 2026-12-21)
    if (q.splatRgb) all(q.splatRgb);
  }
  return { gain: +Math.min(1.8, Math.exp(2 * amp)).toFixed(2), before: +Math.exp(2 * amp).toFixed(2), blue: +cool(Math.atan2(-c[2], -c[1])).toFixed(3) };
}

const evenly = (a, n) => (a.length <= n ? a : Array.from({ length: n }, (_, k) => a[Math.round(k * (a.length - 1) / (n - 1))]));
// Which of the body photos it's painted from: 24, for memory. Of someone sitting every whole photo, as their fingers are read from the best of
// them (js/fingers.js): painted from its neighbours, a few mm off, they had ragged grey edges
export const painted = (cams, sat) => { const own = cams.filter(c => !/-head\.jpg$/.test(c.name)), heads = c => c.part === 'head'; return sat ? [...own.filter(c => !heads(c)), ...evenly(own.filter(heads), 12)] : evenly(own, 24); };
// The pictures a model is painted from: what the splat looks like from the filming cameras, with the photos' detail on it. Steps, so helpers
// can share them (js/hands.js); a person's are drawn while the hair is still being made, from the mesh without it.
export function* drawSteps(s, mesh, cams, { up = null, size = 1024, maxViews = 36, photos = null, face = null, healed = null, sat = false, onProgress = () => {} } = {}) {
  const P = mesh.positions, nv = P.length / 3;
  // photoOwn: how much of a body photo's own colour goes on, not only its detail on the splat's colour (photoDetail). A sparse splat
  // (a phone's) draws skin blotchy, and its models' cheeks and neck came out patched pink (the owner's Splat 24, 2026-12-22): 60% the
  // photos' own colour there cleans them without the seams of whole photos (100% left a band on the hoodie where two frames met)
  const photoOwn = s.n < 300000 ? 0.6 : 0;
  // photos: Map(camera name -> { w, h, rgb (0..1) or rgba (bytes) }), the frames as filmed: below the head the texture
  // takes their pixels instead of the splat's drawing of them (sharper hair edges, prints, folds). The head keeps the
  // splat's drawing: photos never quite line up on a face (the mesh sits a little off it, each frame's exposure differs),
  // and Thomas's and Gabe's faces came out as quilts of light and dark patches (2026-12-04).
  const withPhoto = photos ? cams.filter(c => photos.has(c.name)) : [];
  const pick = withPhoto.length ? painted(withPhoto, sat) : evenly(cams, maxViews - 12);
  const views = textureCams(mesh, pick, { size, up });
  // face: { cam, img: { w, h, rgba }, weight (per vertex, 0..1) }: one photo of the head (js/phone.js keeps a few, the
  // mesh worker picks the most face-on and sharpest) that the face takes all its colour from. A face blended from the
  // splat's drawings is soft, and a smile in some frames smeared it (2026-12-05).
  if (face?.candidates?.length > 1 && mesh.face) { const pk = pickFace(s, face.candidates, mesh.face); face.cam = pk.cam; face.img = pk.img; face.picked = pk.score; }
  const facePics = face ? [{ cam: face.cam, img: face.img }] : []; // one photo for the whole face: two left a seam down it (the user, 2026-12-05)
  facePics.forEach((fp, n) => { const c = fp.cam, R = c.R, t = c.t; views.push({ extra: false, face: true, fn: n, name: c.file, k: 1, u0: 0, v0: 0, R, t, f: c.f, fy: c.fy ?? c.f, cx: c.cx, cy: c.cy, w: c.w, h: c.h, C: [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])) }); });
  // the splats near the mesh (a margin of a twentieth of its size), drawn sharp from each camera
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) { const v = P[3 * i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  const m = 0.05 * Math.hypot(...sub(hi, lo)), ids = [];
  for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.02 && [0, 1, 2].every(a => s.pos[3 * i + a] > lo[a] - m && s.pos[3 * i + a] < hi[a] + m)) ids.push(i);
  const cov = covariances(s, ids);
  // a camera with a photo is drawn once, the photo's detail on the drawing (photoDetail): the whole model, head too,
  // takes the photos (before photoDetail the head kept plain drawings, as raw photos made faces a quilt of light and
  // dark, 2026-12-04; then the hair came out a jigsaw of drawings round the photo face, 2026-12-05)
  const both = views.map(v => ({ ...v, photo: !!(v.name && photos?.get(v.name)) }));
  return yield { fn: 'paintView', shared: { ...onlyThese(s, ids), cov, photoOwn, healed }, jobs: both.map(v => { const { w, h, rgba, rgb } = (v.face ? facePics[v.fn].img : v.photo && photos.get(v.name)) || {}; return { v, ph: w ? { w, h, rgba, rgb } : null }; }), each: k => onProgress(k / both.length) };
}
// Spots touched up by hand ([x, y, z, r], js/heal.js): is a place in one? The photos still show what was painted out there
export function inSpots(spots) {
  if (!spots?.length) return () => false;
  const lo = [0, 1, 2].map(a => Math.min(...spots.map(q => q[a] - q[3]))), hi = [0, 1, 2].map(a => Math.max(...spots.map(q => q[a] + q[3])));
  return (x, y, z) => x > lo[0] && y > lo[1] && z > lo[2] && x < hi[0] && y < hi[1] && z < hi[2] && spots.some(q => (x - q[0]) ** 2 + (y - q[1]) ** 2 + (z - q[2]) ** 2 < q[3] * q[3]);
}
const HALF = typeof Float16Array === 'function' && /iPhone|iPad|iPod|Android/.test(globalThis.navigator?.userAgent || '');
export function paintView({ s, ids, cov, photoOwn, healed }, { v, ph }) {
  const r = renderView(s, ids, cov, v, v.w);
  if (v.face) r.splatRgb = r.rgb.slice(); // the splat's own drawing from the photo's camera: does the photo agree with it?
  const drawn = ph ? r.rgb.slice() : null; // a photo adds its detail to this drawing (photoDetail): lined up, on the splat's colour
  if (ph) { // the photo's pixels where the splat drew (the window v is a scaled crop of the photo's camera), bilinear
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const su = Math.min(ph.w - 1.001, Math.max(0, v.u0 + (x + 0.5) / v.k - 0.5)), sv = Math.min(ph.h - 1.001, Math.max(0, v.v0 + (y + 0.5) / v.k - 0.5));
      const x0 = su | 0, y0 = sv | 0, fx = su - x0, fy = sv - y0, o = 3 * (y * r.w + x);
      // rgb 0..1 (3 a pixel) or, as a browser decodes it, rgba bytes (4 a pixel)
      const p = ph.rgba || ph.rgb, k = ph.rgba ? 4 : 3, sc = ph.rgba ? 1 / 255 : 1;
      for (let c = 0; c < 3; c++) {
        const i0 = k * (y0 * ph.w + x0) + c, i1 = i0 + k * ph.w;
        r.rgb[o + c] = sc * ((p[i0] * (1 - fx) + p[i0 + k] * fx) * (1 - fy) + (p[i1] * (1 - fx) + p[i1 + k] * fx) * fy);
      }
    }
  }
  if (drawn && v.face) { r.rawRgb = r.rgb.slice(); r.rgb = shiftPhoto(drawn, r.rgb, r.w, r.h); } // the face: the photo whole, moved as one piece (no warping); rawRgb for the agreement check below
  else if (drawn) { const d = photoDetail(drawn, r.rgb, r.w, r.h, { own: photoOwn }); r.rgb = d.rgb; r.matched = d.matched; }
  if (drawn && healed?.length) { const inside = inSpots(healed), { R, t } = r; for (let y = 0, i = 0; y < r.h; y++) for (let x = 0; x < r.w; x++, i++) { const z = r.depth[i]; if (!(z > 0 && z < Infinity)) continue; const a = (x + 0.5 - r.cx) / r.fx * z - t[0], b = (y + 0.5 - r.cy) / r.fy * z - t[1], c = z - t[2]; if (inside(R[0] * a + R[3] * b + R[6] * c, R[1] * a + R[4] * b + R[7] * c, R[2] * a + R[5] * b + R[8] * c)) for (let k = 3 * i; k < 3 * i + 3; k++) r.rgb[k] = drawn[k]; } }
  if (HALF) r.rgb = new Float16Array(r.rgb); // 140 MB less for 41 pictures, and still finer than the photos' own 8 bits
  delete r.T; // the light left: nobody asks, and 41 pictures of it were 75 MB
  return { ...v, ...r };
}

export function textureMesh(s, mesh, cams, { up = null, size = 1024, atlasSize = 4096, maxViews = 36, cell = 0, agree = null, front = 0.5, photos = null, face = null, plain = null, crisp = 0, /* for a print this many mm tall: its colours sharpened by what the printer will blur */ sharpenViews = false, /* headOnly with no head frames: sharpen rendered splat views */ smoothSkin = false, /* headOnly: gentle bilateral skin-tone evenness before sharpening */ pics: given = null, drawn = null, /* the pictures, if already drawn (drawSteps) */ picsOnly = false, /* a room's pieces share the pictures drawn for the whole */ smooth = photos ? 2.5 : 0.8, feather = 0.025, debug = false, onProgress = () => {} } = {}) {
  // was (fingers.js): the surface before the gaps between the fingers went in. The photos show each finger where it lay on that one
  const P = mesh.was || mesh.positions, T = mesh.indices, nt = T.length / 3, nv = P.length / 3;
  // agree: how far a picture's colour may be from the others' (below). Photos carry detail the others lack (a letter seen
  // sharp in one photo is a blur or a pixel off in the next), so they get more room: at 0.12 the user's trouser lettering
  // came out as a jigsaw of photos (2026-12-05)
  agree ??= photos ? 0.25 : 0.12;
  const pics = given || drawn || inTurn(drawSteps(s, mesh, cams, { up, size, maxViews, photos, face, onProgress: p => onProgress(0.5 * p) }), { paintView });
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) { const v = P[3 * i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  if (picsOnly) return pics;
  const lit = !given && !plain && up ? evenLight(pics, up, [0, 1, 2].map(a => (lo[a] + hi[a]) / 2), crisp ? 1 : 0.3) : null;
  // a colour print blurs about 0.3 mm, 5 mm of a person on a 10 cm figurine: prints on cloth, seams and folds came out soft ("negate some of the
  // blur from the printing", the owner, 2026-12-26). Edges of that size are made stronger beforehand; skin and the face photo less, or pores show
  if (smoothSkin && !given) for (const q of pics) if (!q.photo && !q.face) evenSkinTone(q.rgb, q.w, q.h, { amount: 0.35, radius: 2, rangeSigma: 0.075 });
  if (sharpenViews && !given) for (const q of pics) if (!q.photo && !q.face) sharpenFace(q.rgb, q.w, q.h, { amount: 0.9, sigma: 1.0, cap: 0.14 });
  if (crisp && up && !given) { const u = norm(up); let a = Infinity, b = -Infinity; for (let i = 0; i < nv; i++) { const h = P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2]; a = Math.min(a, h); b = Math.max(b, h); }
    const blur = 0.3 / crisp * (b - a), at = [0, 1, 2].map(a => (lo[a] + hi[a]) / 2); for (const q of pics) if (q.photo && !q.face) { const px = q.fx * blur / Math.hypot(...sub(q.C, at)), k = q.part === 'head' ? 0.5 : 1; sharpenFace(q.rgb, q.w, q.h, { amount: 1.1 * k, sigma: Math.min(6, Math.max(1, 0.7 * px)), cap: 0.16 * k }); } }

  // each triangle: its normal (made to point out of the mesh), and how well each picture sees it (projected area x how
  // face-on, 0 when hidden or facing away)
  const eps = 3 * (cell || mesh.cell || 0.01 * Math.hypot(...sub(hi, lo))), N = new Float32Array(3 * nt), G = new Float32Array(3 * nt);
  const mid = lo.map((v, a) => (v + hi[a]) / 2); let out = 0;
  for (let f = 0; f < nt; f++) {
    const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2], A0 = [P[3 * a], P[3 * a + 1], P[3 * a + 2]], B0 = [P[3 * b], P[3 * b + 1], P[3 * b + 2]], C0 = [P[3 * c], P[3 * c + 1], P[3 * c + 2]];
    const n = cross(sub(B0, A0), sub(C0, A0)), g = [0, 1, 2].map(i => (A0[i] + B0[i] + C0[i]) / 3), nn = norm(n);
    N.set(nn, 3 * f); G.set(g, 3 * f); out += dot(n, sub(g, mid));
  }
  if (mesh.outward != null ? !mesh.outward : out < 0) for (let i = 0; i < N.length; i++) N[i] = -N[i]; // a room's walls face in: the grid knows
  const proj = new Float32Array(2 * nv * pics.length), score = new Float32Array(nt * pics.length);
  // the head, as the face rules below take it: a ball 0.65 x the face's size across, 0.45 x its size behind its middle
  // r 0.85 (was 0.65): the chin sits about 0.67 of the face's size from the ball's middle, so the jaw fell outside it and
  // took the photos posed for the body; Hank's head had turned, and those showed the sky past his jaw: a pale patch with a
  // jagged edge along it in profile (2026-12-08)
  // a sparse splat (a phone's, under 300k) gets the face photo's smooth overlay too, though its photos carry no head poses (iPhones
  // train without head free, js/phone.js): without it the photo was decided triangle by triangle and its edge left jagged islands
  // of skin, hair and background along the hairline, ear and jaw (the owner's iPhone scans, 2026-12-22)
  const sparseFace = !!mesh.face && s.n < 300000;
  const hb = mesh.face && (pics.some(q => q.part) || sparseFace) ? { c: [0, 1, 2].map(i => mesh.face.centre[i] - 0.45 * mesh.face.size * mesh.face.forward[i]), r: 0.85 * mesh.face.size } : null;
  const inHeadBall = hb && (f => Math.hypot(G[3 * f] - hb.c[0], G[3 * f + 1] - hb.c[1], G[3 * f + 2] - hb.c[2]) < hb.r);
  pics.forEach((q, k) => {
    onProgress(0.5 + 0.3 * k / pics.length); const R = q.R, t = q.t, zv = new Float32Array(nv), o = 2 * k * nv;
    for (let i = 0; i < nv; i++) {
      const X = P[3 * i], Y = P[3 * i + 1], Z = P[3 * i + 2], z = R[6] * X + R[7] * Y + R[8] * Z + t[2];
      proj[o + 2 * i] = q.fx * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / z + q.cx; proj[o + 2 * i + 1] = q.fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / z + q.cy; zv[i] = z;
    }
    // what the mesh itself hides: its own depth from this camera, at up to 512 px (the splat's depth disagreed with
    // the smoothed surface by more than any fixed margin on a face, and the face lost its front camera, 2026-12-03)
    const ds = Math.min(1, 512 / Math.max(q.w, q.h)), DW = Math.ceil(q.w * ds), DH = Math.ceil(q.h * ds), zb = new Float32Array(DW * DH).fill(Infinity);
    for (let f = 0; f < nt; f++) {
      const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2]; if (zv[a] < 1e-3 || zv[b] < 1e-3 || zv[c] < 1e-3) continue;
      const x0 = proj[o + 2 * a] * ds, y0 = proj[o + 2 * a + 1] * ds, x1 = proj[o + 2 * b] * ds, y1 = proj[o + 2 * b + 1] * ds, x2 = proj[o + 2 * c] * ds, y2 = proj[o + 2 * c + 1] * ds;
      const ar = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (!ar) continue;
      const mx = Math.max(0, Math.floor(Math.min(x0, x1, x2))), Mx = Math.min(DW - 1, Math.ceil(Math.max(x0, x1, x2))), my = Math.max(0, Math.floor(Math.min(y0, y1, y2))), My = Math.min(DH - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let y = my; y <= My; y++) for (let x = mx; x <= Mx; x++) {
        const px = x + 0.5, py = y + 0.5, w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / ar, w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / ar, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * zv[a] + w1 * zv[b] + w2 * zv[c], p = y * DW + x; if (z < zb[p]) zb[p] = z;
      }
    }
    for (let f = 0; f < nt; f++) {
      const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2], tx = q.C[0] - G[3 * f], ty = q.C[1] - G[3 * f + 1], tz = q.C[2] - G[3 * f + 2], cos = (N[3 * f] * tx + N[3 * f + 1] * ty + N[3 * f + 2] * tz) / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
      if (cos < 0.15) continue; // facing away: asked first, as it is half of them
      let seen = 0, nearly = 0;
      for (let j = 0; j < 3; j++) { const v = T[3 * f + j]; // each corner (nudged a third of the way to the middle) in front of whatever else is there
        const u = (2 * proj[o + 2 * v] + proj[o + 2 * a] / 3 + proj[o + 2 * b] / 3 + proj[o + 2 * c] / 3) / 3, w = (2 * proj[o + 2 * v + 1] + proj[o + 2 * a + 1] / 3 + proj[o + 2 * b + 1] / 3 + proj[o + 2 * c + 1] / 3) / 3;
        if (zv[v] < 1e-3 || u < 1 || w < 1 || u >= q.w - 1 || w >= q.h - 1) { seen = nearly = -9; break; }
        const zc = (2 * zv[v] + (zv[a] + zv[b] + zv[c]) / 3) / 3, zz = zb[((w * ds) | 0) * DW + ((u * ds) | 0)], zs = q.depth[(w | 0) * q.w + (u | 0)];
        // and in front of what the splat itself drew there, by a wide margin: the mesh's arms come out thinner than the
        // splat's, so the shirt beside an arm passed the mesh's own test in pictures where the arm covers it (skin painted
        // down the shirt's sides, 2026-12-03); the margin is wide because a smoothed face sits a little off the splat's
        if (zc <= zz + eps) { if (!(zs > 0 && zs < zc - front * eps)) seen++; if (!(zs > 0 && zs < zc - 3 * eps)) nearly++; }
      }
      if (nearly < 2) continue;
      const ax = proj[o + 2 * a], ay = proj[o + 2 * a + 1];
      const area = Math.abs(0.5 * ((proj[o + 2 * b] - ax) * (proj[o + 2 * c + 1] - ay) - (proj[o + 2 * c] - ax) * (proj[o + 2 * b + 1] - ay)));
      // face-on counts twice (a slanted view smears the texture); the extra cameras above and below only fill in what the
      // filming cameras never saw: the mesh is never quite the splat's surface, so a picture from a direction nobody
      // looks from lands a little off (a face went to them and came out scrambled, 2026-12-03)
      score[f * pics.length + k] = area * cos * cos * (q.extra ? 0.05 : 1) * (seen < 2 ? -1 : 1); // below 0: nearly seen, for the pass below
      // head free (a body photo as two views, its frame's pose and its head's): each on its own part, the head ball
      if (q.part && inHeadBall && (q.part === 'head') !== inHeadBall(f)) score[f * pics.length + k] = 0;
    }
  });
  // where the solid came out sunk behind the splat's own surface (phone scans' foreheads and throats), the margin above hid it from every
  // picture and it was painted one flat patch (the owner's hoodie scan, 2026-12-23). A triangle no picture sees takes those that nearly do,
  // and the face photo counts wherever it nearly does: beside it the body photos' paler skin and second eyebrow showed
  for (let f = 0, V = pics.length; f < nt; f++) { let any = false; for (let k = 0; k < V && !any; k++) any = score[f * V + k] > 0; for (let k = 0; k < V; k++) if (score[f * V + k] < 0) score[f * V + k] = any && !pics[k].face ? 0 : -score[f * V + k]; }
  const seenAt = () => { const o = new Uint8Array(score.length); for (let i = 0; i < o.length; i++) if (score[i] > 0) o[i] = 1; return o; }, sees = seenAt(); // which pictures see each triangle at all, before the face's rules: the seams blend between them (feathered seams, below)
  // the face from its photo alone wherever the photo sees it, and nothing else from the photo; the photo's colours scaled
  // to the splat's around it (each channel's mean over the face), so no seam shows where the face meets the head
  const overlay = pics.some(q => q.part === 'head') || sparseFace; let overlayK = null;
  if (face) {
    const Vp = pics.length, W = face.weight, hf = mesh.face, kfs = pics.map((q, k) => (q.face ? k : -1)).filter(k => k >= 0), match = [];
    // The photo is used only where it agrees with the splat's own drawing from the same camera (luminance correlation over
    // the face, 0.80 or more): a head that moved while filming is somewhere else in that one photo, and Nick's (tilted up
    // in some frames) came out with two pairs of glasses at the seam (0.79; Gabe 0.95, Nick inside 0.95, the user 0.88,
    // 2026-12-05). Then the face keeps the splat's drawings, as before. Checked on the photo as filmed (rawRgb).
    const soft = [];
    for (const kf of kfs) {
      const q = pics[kf], o = 2 * kf * nv, a = [], b2 = [], as = [];
      const Lr = new Float32Array(q.w * q.h); for (let i = 0; i < q.w * q.h; i++) Lr[i] = q.rawRgb[3 * i] + q.rawRgb[3 * i + 1] + q.rawRgb[3 * i + 2]; const Lb = blur1(Lr, q.w, q.h, 3);
      for (let f = 0; f < nt; f++) { const i0 = T[3 * f], i1 = T[3 * f + 1], i2 = T[3 * f + 2]; if (!(score[f * Vp + kf] > 0 && W[i0] > 0.5 && W[i1] > 0.5 && W[i2] > 0.5)) continue;
        const x = Math.min(q.w - 1, Math.max(0, ((proj[o + 2 * i0] + proj[o + 2 * i1] + proj[o + 2 * i2]) / 3) | 0)), y = Math.min(q.h - 1, Math.max(0, ((proj[o + 2 * i0 + 1] + proj[o + 2 * i1 + 1] + proj[o + 2 * i2 + 1]) / 3) | 0)), p = 3 * (y * q.w + x);
        a.push(q.rawRgb[p] + q.rawRgb[p + 1] + q.rawRgb[p + 2]); b2.push(q.splatRgb[p] + q.splatRgb[p + 1] + q.splatRgb[p + 2]); as.push(Lb[p / 3]); }
      const n = a.length, ma = a.reduce((x, y) => x + y, 0) / (n || 1), mb = b2.reduce((x, y) => x + y, 0) / (n || 1);
      let sab = 0, saa = 0, sbb = 0; for (let k = 0; k < n; k++) { sab += (a[k] - ma) * (b2[k] - mb); saa += (a[k] - ma) ** 2; sbb += (b2[k] - mb) ** 2; }
      match.push(n > 50 ? sab / Math.sqrt(saa * sbb || 1) : 0);
      { const ms = as.reduce((x, y) => x + y, 0) / (n || 1); let s1 = 0, s2 = 0, s3 = 0; for (let k = 0; k < n; k++) { s1 += (as[k] - ms) * (b2[k] - mb); s2 += (as[k] - ms) ** 2; s3 += (b2[k] - mb) ** 2; } soft.push(n > 50 ? s1 / Math.sqrt(s2 * s3 || 1) : 0); }
      // 0.80 since photoDetail lines each photo up block by block (it was 0.85, set before that): Nick's moved head (0.79)
      // still stays out; the user's second, side photo (0.84) comes in
      // a sparse splat (a phone's, under 300k) draws the face soft, so a sharp photo of the same face agreed with it less: the owner's
      // hoodie scan from the iPhone route 0.73, its face photo good and lined up, the face left as the splat's blur (2026-12-22). There
      // the photo is softened to the splat's blur first (3 px) and taken from 0.75 (that scan 0.785; Gabe's phone scan 0.92,
      // Matthew's desktop 0.96). Computers' splats keep 0.80 on the photo as filmed.
      const sparse = s.n < 300000, agrees = sparse ? soft[soft.length - 1] >= 0.75 : match[match.length - 1] >= 0.8;
      if (!agrees) for (let f = 0; f < nt; f++) score[f * Vp + kf] = 0;
    }
    face.match = match[0] ?? 0; face.matches = match; face.soft = soft;
    const ok = kfs.filter(k => score.some((v, i) => i % Vp === k && v > 0));
    // the photo's colour matched to the splat's drawing from its own camera, each channel's mean over the face: one gain
    // for the whole photo, so it stays one solid picture and meets the body without a colour step
    for (const kf of ok) {
      const q = pics[kf], sp = [0, 0, 0], ss = [0, 0, 0];
      for (let i = 0; i < q.w * q.h; i++) if (q.depth[i] > 0) for (let ch = 0; ch < 3; ch++) { sp[ch] += q.rgb[3 * i + ch]; ss[ch] += q.splatRgb[3 * i + ch]; }
      const gain = [0, 1, 2].map(ch => (sp[ch] > 0 ? Math.min(1.6, Math.max(0.6, ss[ch] / sp[ch])) : 1));
      for (let i = 0; i < q.rgb.length; i++) q.rgb[i] = Math.min(1, q.rgb[i] * gain[i % 3]);
      sharpenFace(q.rgb, q.w, q.h);
    }
    // head free (the other photos carry the head's own pose, so they line up with it): the face photo claims no triangles;
    // it's laid over the head afterwards with a smooth weight (below), so it fades into the rest instead of stopping at a
    // jagged edge decided triangle by triangle, a mosaic on the far cheek (Gabe, 2026-12-06)
    if (overlay && ok.length === 1) {
      overlayK = ok[0];
      for (let f = 0; f < nt; f++) for (const kf of kfs) score[f * Vp + kf] = 0;
    } else {
      const before = seenAt(), pick = new Int32Array(nt).fill(-2); // pick: the face photo or -1 per triangle near the face, -2 elsewhere
      for (let f = 0; f < nt; f++) {
        const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2];
        // the face and the rest of the head (forehead, fringe, ears) from the one face photo wherever it sees them at all
        // (cos > 0.1): one solid picture, no seam. Two photos left a seam down the face; one photo stopping at cos 0.6 split
        // it; body photos round its edge flecked the fringe, as the hair moved between them (the user, 2026-12-05). The far
        // side is the photo slanted, not torn: the photo moves as one piece, never warped. The head: a ball 0.65 x the
        // face's size (20 cm) across, centred 0.45 x behind its middle.
        const onFace = W[a] > 0.5 && W[b] > 0.5 && W[c] > 0.5, inHead = hf && Math.hypot(...[0, 1, 2].map(i => G[3 * f + i] - (hf.centre[i] - 0.45 * hf.size * hf.forward[i]))) < 0.65 * hf.size;
        if (!onFace && !inHead) { for (const kf of kfs) score[f * Vp + kf] = 0; continue; }
        let bk = -1;
        for (const kf of ok) {
          if (!(score[f * Vp + kf] > 0)) continue; const q = pics[kf], o = 2 * kf * nv, toCam = norm(sub(q.C, [G[3 * f], G[3 * f + 1], G[3 * f + 2]])), cos = N[3 * f] * toCam[0] + N[3 * f + 1] * toCam[1] + N[3 * f + 2] * toCam[2];
          if (!(cos > 0.1)) continue;
          // and where the photo shows this spot at all: near the face's edge in the photo (the far cheek, the jaw) it sees past
          // it, and the background came out as a dark patch on the jaw (the user, 2026-12-05). The photo's colour round the
          // spot (9 x 9 px) against the splat's drawing there, both from the photo's camera: far apart, the photo isn't used
          const x = Math.min(q.w - 1, Math.max(0, ((proj[o + 2 * a] + proj[o + 2 * b] + proj[o + 2 * c]) / 3) | 0)), y = Math.min(q.h - 1, Math.max(0, ((proj[o + 2 * a + 1] + proj[o + 2 * b + 1] + proj[o + 2 * c + 1]) / 3) | 0));
          let d = 0; for (let ch = 0; ch < 3; ch++) { let pa = 0, pb = 0; for (let j = -4; j <= 4; j += 4) for (let i = -4; i <= 4; i += 4) { const p = 3 * (Math.min(q.h - 1, Math.max(0, y + j)) * q.w + Math.min(q.w - 1, Math.max(0, x + i))) + ch; pa += q.rgb[p]; pb += q.splatRgb[p]; } d += ((pa - pb) / 9) ** 2; }
          if (cos > 0.45 || Math.sqrt(d) < 0.2) bk = kf; // seen squarely it's the face itself; the check is for the edge (small patches of other photos inside the face otherwise)
        }
        for (const kf of kfs) if (kf !== bk) score[f * Vp + kf] = 0;
        if (bk >= 0) for (let k = 0; k < Vp; k++) if (k !== bk) score[f * Vp + k] = 0;
        pick[f] = bk;
      }
      // The face photo's edge as a clean line: decided a triangle at a time, the colour check at the jaw's underside (in the
      // shadow there) flipped from triangle to triangle and the chin's edge came out a jagged mosaic (the user, 2026-12-05).
      // A few rounds of majority among each triangle's neighbours near the face; a triangle joins the face photo only where
      // that photo sees it.
      if (ok.length === 1) {
        const kf = ok[0], em = new Map(), tn = new Int32Array(3 * nt).fill(-1);
        for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) {
          const a = T[3 * f + j], b = T[3 * f + (j + 1) % 3], key = a < b ? a * nv + b : b * nv + a, g = em.get(key);
          if (g == null) em.set(key, 3 * f + j); else { tn[3 * f + j] = (g / 3) | 0; tn[g] = f; em.delete(key); }
        }
        for (let it = 0; it < 4; it++) {
          let flips = 0;
          for (let f = 0; f < nt; f++) {
            if (pick[f] === -2) continue;
            let same = 0, other = 0; for (let j = 0; j < 3; j++) { const g = tn[3 * f + j]; if (g < 0 || pick[g] === -2) continue; if ((pick[g] === kf) === (pick[f] === kf)) same++; else other++; }
            if (other < 2 || other <= same) continue;
            if (pick[f] === kf) { pick[f] = -1; flips++; } else if (before[f * Vp + kf] > 0) { pick[f] = kf; flips++; }
          }
          if (!flips) break;
        }
        for (let f = 0; f < nt; f++) {
          if (pick[f] === -2) continue;
          if (pick[f] === kf) { for (let k = 0; k < Vp; k++) score[f * Vp + k] = k === kf ? before[f * Vp + kf] : 0; }
          else { for (let k = 0; k < Vp; k++) score[f * Vp + k] = pics[k].face ? 0 : before[f * Vp + k]; }
        }
      }
    }
  }
  // Each triangle's colour as most pictures see it (the median of the pictures that see it), and pictures that disagree
  // by more than `agree` dropped for it: the mesh is never quite the splat's surface, so a picture can see something in
  // front that the mesh lacks there (an arm's skin painted on the shirt's side beside it, 2026-12-03). Also the colour for
  // triangles no picture sees.
  const Vn = pics.length, med = new Float32Array(3 * nt).fill(-1), cs = [0, 1, 2].map(() => new Float64Array(Vn)), ks = new Int32Array(Vn), tmp = new Float64Array(Vn), md = [0, 0, 0];
  for (let f = 0; f < nt; f++) {
    let n = 0;
    for (let k = 0; k < Vn; k++) {
      if (!(score[f * Vn + k] > 0)) continue;
      const q = pics[k], o = 2 * k * nv, a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2];
      const x = Math.min(q.w - 1, Math.max(0, ((proj[o + 2 * a] + proj[o + 2 * b] + proj[o + 2 * c]) / 3) | 0)), y = Math.min(q.h - 1, Math.max(0, ((proj[o + 2 * a + 1] + proj[o + 2 * b + 1] + proj[o + 2 * c + 1]) / 3) | 0));
      // the colour round the triangle (a 9 x 9 px neighbourhood, 9 samples), not its one pixel: on a thin letter the views a
      // pixel off see the trousers beside it, outvote the one that sees the stroke, and the lettering came out as a jigsaw of
      // views (the user's track pants, 2026-12-05)
      let r = 0, g = 0, bl = 0; const P9 = q.rgb;
      for (let j = -4; j <= 4; j += 4) { const row = Math.min(q.h - 1, Math.max(0, y + j)) * q.w; for (let i = -4; i <= 4; i += 4) { const p = 3 * (row + Math.min(q.w - 1, Math.max(0, x + i))); r += P9[p]; g += P9[p + 1]; bl += P9[p + 2]; } }
      cs[0][n] = r / 9; cs[1][n] = g / 9; cs[2][n] = bl / 9; ks[n++] = k;
    }
    if (!n) continue;
    for (let ch = 0; ch < 3; ch++) { tmp.set(cs[ch]); med[3 * f + ch] = md[ch] = middle(tmp, n); }
    if (n >= 3) for (let j = 0; j < n; j++) if (Math.sqrt((cs[0][j] - md[0]) ** 2 + (cs[1][j] - md[1]) ** 2 + (cs[2][j] - md[2]) ** 2) > agree) score[f * Vn + ks[j]] = 0;
  }
  // best picture per triangle, then neighbours pulled onto the same picture (fewer, larger patches: fewer seams)
  const V = pics.length, label = new Int32Array(nt).fill(-1), best = new Float32Array(nt);
  // the 7 x 7 px of a picture, its own if none is named, round a face's middle
  const patch = (f, k = label[f]) => { const q = pics[k], o = 2 * k * nv, mid = c => ((proj[o + 2 * T[3 * f] + c] + proj[o + 2 * T[3 * f + 1] + c] + proj[o + 2 * T[3 * f + 2] + c]) / 3) | 0, x = mid(0), y = mid(1), m = [0, 0, 0];
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const p = 3 * (Math.min(q.h - 1, Math.max(0, y + j)) * q.w + Math.min(q.w - 1, Math.max(0, x + i))); for (let c = 0; c < 3; c++) m[c] += q.rgb[p + c] / 49; } return m; };
  // hand (fingers.js): a hand and the cloth round it from the photo its fingers were read from, the next only where that one can't see: two photos a few
  // mm apart left a ragged dark rim all round it (the owner's figurine, 2026-12-29)
  let handTone = null; const handy = new Uint8Array(nt); if (mesh.hand) (() => { /* a function: its lists go when it's done */ const at = new Map(pics.map((q, k) => [q.face || q.part === 'head' ? null : q.name, k]));
    const flesh = f => (mesh.flesh[T[3 * f]] + mesh.flesh[T[3 * f + 1]] + mesh.flesh[T[3 * f + 2]]) / 3, near = []; for (let f = 0; f < nt; f++) { const l = mesh.hand(G[3 * f], G[3 * f + 1], G[3 * f + 2]); if (!l) continue; handy[f] = 1; for (let j = 0; j < V; j++) score[f * V + j] = 0;
      near.push([f, l.map(n => at.get(n)).map((k, r) => { if (k == null || !(sees[f * V + k] > 0)) return null; const v = sub(pics[k].C, G.subarray(3 * f, 3 * f + 3)), c = dot(v, N.subarray(3 * f, 3 * f + 3)) / Math.hypot(...v); return { k, r, c, s: (0.02 + Math.min(1, Math.max(0, (c - 0.35) / 0.3))) * 0.7 ** r }; }).filter(Boolean)]); } // skimmed, it's teeth
    // where the first doesn't see the cloth squarely, not another that has the hand a little off and shows skin there: how far its colour lies from the cloth's to the skin's
    const usual = ok => { const c = near.filter(([f, q]) => ok(flesh(f)) && q[0]?.c > 0.6).map(([f, q]) => patch(f, q[0].k)); return c.length > 30 ? [0, 1, 2].map(a => middle(Float32Array.from(c, v => v[a]), c.length)) : null; }, cloth = usual(v => v < 0.05), skin = usual(v => v > 0.95), way = cloth && skin && sub(skin, cloth); if (way) handTone = { cloth, skin, way };
    for (const [f, q] of near) { let l = q; if (way && flesh(f) < 0.2 && q.length && !(q[0].r === 0 && q[0].c > 0.5)) { const off = q.map(({ k }) => dot(sub(patch(f, k), cloth), way) / dot(way, way)), least = Math.min(...off); l = least > 0.12 ? [] : q.filter((_, i) => off[i] < Math.max(0.12, least + 0.03)); } for (const { k, s } of l) score[f * V + k] = s; } })();
  for (let f = 0; f < nt; f++) for (let k = 0; k < V; k++) { const sc = score[f * V + k]; if (sc > best[f]) { best[f] = sc; label[f] = k; } }
  const nb = new Int32Array(3 * nt).fill(-1), E = edgesByPoint(T, nv);
  for (let v = 0; v < nv; v++) for (let i = E.start[v]; i < E.start[v + 1]; i++) { const e = E.item[i], b = E.high(e); if (nb[e] < 0) for (let q = i + 1; q < E.start[v + 1]; q++) { const g = E.item[q]; if (nb[g] < 0 && E.high(g) === b) { nb[g] = (e / 3) | 0; nb[e] = (g / 3) | 0; break; } } }
  // each triangle's cost for a picture: how much worse it sees it than the best (0..1), plus SMOOTH for each neighbour on
  // another picture; lowered a triangle at a time from the pictures it and its neighbours use (a face from one view,
  // not a quilt of them: the seams ran through a face when each triangle took its own best, 2026-12-03)
  // photos line up less well with each other than the splat's own drawings (each frame's exposure, the mesh a little off
  // the real surface), so they're pulled into larger patches (a face from one or two frames, not a quilt of them)
  const SMOOTH = smooth, cand = [0, 0, 0, 0];
  for (let it = 0; it < 12; it++) {
    let changed = 0;
    for (let f = 0; f < nt; f++) {
      if (label[f] < 0) continue;
      let nc = 1; cand[0] = label[f]; for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (!(g >= 0 && label[g] >= 0)) continue; let fresh = true; for (let i = 0; i < nc; i++) if (cand[i] === label[g]) fresh = false; if (fresh) cand[nc++] = label[g]; } // no Set: millions of them piled up
      let bl = label[f], bc = Infinity;
      for (let i = 0; i < nc; i++) { const l = cand[i];
        const sc = score[f * V + l]; if (!(sc > 0)) continue;
        let c = 1 - sc / best[f]; for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g >= 0 && label[g] >= 0 && label[g] !== l) c += SMOOTH; }
        if (c < bc) { bc = c; bl = l; }
      }
      if (bl !== label[f]) { label[f] = bl; changed++; }
    }
    if (!changed) break;
  }
  // a phone's scan of a person: islands of a few triangles inside another patch (under 1% of the face's size squared) came out as pale specks at the
  // sideburn and jaw, wall seen past the cheek (Splat 28, 2026-12-22). They take the picture round them that
  // sees most of them, or stay: given the plain colour of unseen faces instead, one island turned the next plain and a shoulder went blotchy
  if (sparseFace) for (let it = 0; it < 3; it++) {
    const done = new Uint8Array(nt), small = 0.01 * mesh.face.size ** 2;
    for (let f0 = 0; f0 < nt; f0++) {
      if (done[f0]) continue; done[f0] = 1; const isle = [f0], round = new Map(); let area = 0;
      for (let i = 0; i < isle.length; i++) { const f = isle[i], [A0, B0, C0] = [0, 1, 2].map(j => [0, 1, 2].map(c => P[3 * T[3 * f + j] + c])); area += Math.hypot(...cross(sub(B0, A0), sub(C0, A0))) / 2; for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g < 0) continue; if (label[g] !== label[f0]) round.set(label[g], (round.get(label[g]) || 0) + 1); else if (!done[g]) { done[g] = 1; isle.push(g); } } }
      if (area > small || !round.size) continue;
      let l = -1, most = 0; for (const [k, edge] of round) { if (k < 0) continue; let c = 0; for (const f of isle) if (sees[f * V + k] > 0) c++; if (c * 1000 + edge > most && c) { most = c * 1000 + edge; l = k; } }
      if (l >= 0) for (const f of isle) if (sees[f * V + l] > 0) label[f] = l;
    }
  }
  onProgress(0.8);

  // plain: { of (a triangle's number) => whether it's just painted, rgb }: the outside of a room's walls, which no one filmed
  // plain.hide: a face inside a joint, which takes the colour of what's next to it (as any unseen face does, below)
  if (plain) for (let f = 0; f < nt; f++) if (plain.of(f) || plain.hide?.(f)) label[f] = -1;
  // grassLine (mesh.js, Shoes in grass): the shoes' sides built under the grass, which every picture shows as grass. They take
  // the colour of the shoe above them, as unseen faces do (below); up-facing faces (the shoes' tops) keep their pictures
  const gl = mesh.grassLine, hid = []; // hid: evened out below, or it's patches of one shade
  if (gl) {
    // blades stand over that line here and there and lent their colour to the whole sole: what's as near the ground's colour as the shoe's goes too
    const low = []; for (let f = 0; f < nt; f++) { const h = dot(G.subarray(3 * f, 3 * f + 3), gl.up); if (h >= gl.rim) continue; if (h < gl.at && dot(N.subarray(3 * f, 3 * f + 3), gl.up) < 0.5) { label[f] = -1; med[3 * f] = -1; hid.push(f); } else if (label[f] >= 0 && gl.unlike) low.push([f, gl.unlike(...patch(f))]); }
    if (low.length) { const t = Math.max(1.5, 0.4 * low.map(q => q[1]).sort((a, b) => a - b)[low.length >> 1]); for (const [f, d] of low) if (d < t) { label[f] = -1; med[3 * f] = -1; hid.push(f); } }
  }

  // sole (js/shoe.js): built, not filmed, so no picture lies on it. One rubber, the middle of what the pictures show of the real one, darker between its blocks
  let tone = null; if (mesh.sole) {
    const on = []; for (let f = 0; f < nt; f++) { const k = mesh.sole(...G.subarray(3 * f, 3 * f + 3)); if (k != null) on.push([f, k]); }
    // a little darker than the upper it belongs to: what shows of the real sole in the pictures is half grass
    const seen = []; for (let f = 0; f < nt; f++) if (label[f] >= 0 && med[3 * f] >= 0 && med[3 * f + 2] >= med[3 * f] && mesh.sole.front(...G.subarray(3 * f, 3 * f + 3))) seen.push(f);
    const rubber = [0, 1, 2].map(c => (seen.length ? middle(Float32Array.from(seen, f => med[3 * f + c]), seen.length) : 0.24)), grey = 0.3 * rubber[0] + 0.59 * rubber[1] + 0.11 * rubber[2]; tone = [grey, rubber.map(v => 0.8 * (0.3 * v + 0.7 * grey))];
    for (const [f, k] of on) { label[f] = -1; for (let c = 0; c < 3; c++) med[3 * f + c] = Math.min(1, tone[1][c] * k); }
    // grass before the uppers left its colour on them: what's yellowish takes the shoe's round it
    for (let f = 0; f < nt; f++) if (label[f] >= 0 && med[3 * f] >= 0 && med[3 * f] - med[3 * f + 2] > 0.02 && mesh.sole.upper(...G.subarray(3 * f, 3 * f + 3))) { label[f] = -1; med[3 * f] = -1; hid.push(f); }
    for (let i = hid.length; i--;) if (mesh.sole(...G.subarray(3 * hid[i], 3 * hid[i] + 3)) != null) hid.splice(i, 1);
  }

  // worn (mesh.js shoesOf): round the soles the pictures show grass over the shoes. What was filled in under it, and any face at the rim whose picture has the
  // ground's colour there (7 x 7 px), takes the colour of the shoe above it, as unseen faces do
  const sh = mesh.worn;
  if (sh) for (let f = 0; f < nt; f++) {
    const at = G.subarray(3 * f, 3 * f + 3); if (!sh.low(...at)) continue; let off = sh.hid(...at, N.subarray(3 * f, 3 * f + 3));
    if (!off && label[f] >= 0 && sh.rim(...at)) {
      off = sh.like(...patch(f)) < 1.5; // 2.5 took a white stripe for pale grass
    }
    if (off) { label[f] = -1; med[3 * f] = -1; }
  }

  // seat (js/seat.js): where they touched what they sat on, the pictures show that, or its edge: those faces take the colour of the trousers round them
  const sat = mesh.seat;
  if (sat) for (let f = 0; f < nt; f++) if (sat.near(G[3 * f], G[3 * f + 1], G[3 * f + 2])) { label[f] = -1; med[3 * f] = -1; }
  // their soles were never filmed: the pictures have grass there. They take the shoe's colour
  if (sat?.took && up) { const u = norm(up), high = i => P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2]; let a = Infinity, b = -Infinity; for (let i = 0; i < nv; i++) { const h = high(i); a = Math.min(a, h); b = Math.max(b, h); }
    for (let f = 0; f < nt; f++) { const h = (dot(G.subarray(3 * f, 3 * f + 3), u) - a) / (b - a); if (h < 0.008 || (h < 0.05 && dot(N.subarray(3 * f, 3 * f + 3), u) < -0.3)) { label[f] = -1; med[3 * f] = -1; } } }
  // behind the legs the seat hid them from most pictures, and what's left are edges with the ground's colour on them: pale specks on black trousers
  if (sat?.round) { const by = [], pale = f => 0.3 * med[3 * f] + 0.59 * med[3 * f + 1] + 0.11 * med[3 * f + 2]; for (let f = 0; f < nt; f++) if (label[f] >= 0 && sat.round(G[3 * f], G[3 * f + 1], G[3 * f + 2])) by.push(f);
    if (by.length) { const m = middle(Float32Array.from(by, pale), by.length), wide = middle(Float32Array.from(by, f => Math.abs(pale(f) - m)), by.length), off = by.filter(f => pale(f) > m + Math.max(0.05, 4 * wide)); for (const f of off) for (const g of [f, nb[3 * f], nb[3 * f + 1], nb[3 * f + 2]]) if (g >= 0) { label[g] = -1; med[3 * g] = -1; } } }

  // the same on an inner arm or the underside of a thigh, which every camera only skimmed: flecks the colour of the grass behind (paler than what's within
  // a hand's breadth, and as green as red: skin isn't). Looked for in the picture itself: the median over the pictures often has the cloth right
  if (sat?.took) { const g = 0.055 * sat.high, of = f => `${Math.floor(G[3 * f] / g)},${Math.floor(G[3 * f + 1] / g)},${Math.floor(G[3 * f + 2] / g)}`, cells = new Map(), shown = new Float32Array(3 * nt), off = [], pale = f => 0.3 * shown[3 * f] + 0.59 * shown[3 * f + 1] + 0.11 * shown[3 * f + 2];
    for (let f = 0; f < nt; f++) if (label[f] >= 0 && !handy[f]) { /* pale skin on black cloth passed for grass */ const q = pics[label[f]], o = 2 * label[f] * nv, at = c => ((proj[o + 2 * T[3 * f] + c] + proj[o + 2 * T[3 * f + 1] + c] + proj[o + 2 * T[3 * f + 2] + c]) / 3) | 0, i = 3 * (at(1) * q.w + at(0)); for (let c = 0; c < 3; c++) shown[3 * f + c] = q.rgb[i + c]; const k = of(f); (cells.get(k) || cells.set(k, []).get(k)).push(f); }
    for (const F of cells.values()) { const m = middle(Float32Array.from(F, pale), F.length), wide = middle(Float32Array.from(F, f => Math.abs(pale(f) - m)), F.length); for (const f of F) { const [r, y, b] = shown.subarray(3 * f, 3 * f + 3); if (!(pale(f) > m + Math.max(0.045, 3 * wide) || (r - b > 0.02 && pale(f) > m + 0.02)) || y < 0.82 * r || b > r + 0.01 || mesh.sole?.upper(G[3 * f], G[3 * f + 1], G[3 * f + 2])) continue;
      const C = pics[label[f]].C, v = [0, 1, 2].map(a => C[a] - G[3 * f + a]); if (Math.abs(dot(v, N.subarray(3 * f, 3 * f + 3))) < 0.6 * Math.hypot(...v)) off.push(f); } }
    let edge = off; for (let k = 0; k < 3; k++) { const next = []; for (const f of edge) { if (label[f] >= 0) { label[f] = -1; med[3 * f] = -1; } for (let j = 0; j < 3; j++) { const q = nb[3 * f + j]; if (q >= 0 && label[q] >= 0) { label[q] = -1; med[3 * q] = -1; next.push(q); } } } edge = next; } }

  // stood (mesh.js standsOn): beside a cushion taken off the model, a shoe's side is the cushion's colour or black in the pictures, as the
  // cushion hid it (red smudges on both heels, 2026-12-24). Those faces and the ones touching them take the colour of the shoe round them
  const st = mesh.stood;
  if (st) {
    const g = st.reach, key = (x, y, z) => `${Math.floor(x / g)},${Math.floor(y / g)},${Math.floor(z / g)}`, cells = new Set(), hues = new Set(st.hues.flatMap(k => [-33, -32, -31, -1, 0, 1, 31, 32, 33].map(d => k + d)));
    for (let i = 0; i < st.at.length; i += 3) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) cells.add(key(st.at[i] + x * g, st.at[i + 1] + y * g, st.at[i + 2] + z * g));
    const by = f => cells.has(key(G[3 * f], G[3 * f + 1], G[3 * f + 2])), bad = (r, q, b, low) => { const k = hueOf(r, q, b); return k < 0 ? low : hues.has(k); }; // black only at the shoes: higher up it's a fold in the trousers
    let off = []; for (let f = 0; f < nt; f++) {
      if (label[f] < 0 || !by(f)) continue; const q = pics[label[f]], o = 2 * label[f] * nv, at = c => (proj[o + 2 * T[3 * f] + c] + proj[o + 2 * T[3 * f + 1] + c] + proj[o + 2 * T[3 * f + 2] + c]) / 3, i = 3 * ((at(1) | 0) * q.w + (at(0) | 0));
      const low = dot(G.subarray(3 * f, 3 * f + 3), st.up) < st.shoe; if (bad(q.rgb[i], q.rgb[i + 1], q.rgb[i + 2], low) || bad(med[3 * f], med[3 * f + 1], med[3 * f + 2], low)) off.push(f);
    }
    for (let it = 0; it < 3; it++) { const next = []; for (const f of off) { if (label[f] < 0) continue; label[f] = -1; med[3 * f] = -1; hid.push(f); for (let j = 0; j < 3; j++) if (nb[3 * f + j] >= 0 && label[nb[3 * f + j]] >= 0) next.push(nb[3 * f + j]); } off = next; }
  }

  // patches: triangles joined across shared edges when they use the same picture
  const parent = Int32Array.from({ length: nt }, (_, i) => i), find = a => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (let f = 0; f < nt; f++) if (label[f] >= 0) for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g > f && label[g] === label[f]) parent[find(g)] = find(f); }
  const charts = new Map();
  for (let f = 0; f < nt; f++) {
    if (label[f] < 0) continue;
    const r = find(f); let ch = charts.get(r);
    if (!ch) charts.set(r, ch = { k: label[f], faces: [], u0: Infinity, v0: Infinity, u1: -Infinity, v1: -Infinity });
    ch.faces.push(f);
    const o = 2 * label[f] * nv;
    for (let j = 0; j < 3; j++) { const v = T[3 * f + j], u = proj[o + 2 * v], w = proj[o + 2 * v + 1]; if (u < ch.u0) ch.u0 = u; if (u > ch.u1) ch.u1 = u; if (w < ch.v0) ch.v0 = w; if (w > ch.v1) ch.v1 = w; }
  }
  const list = [...charts.values()], PAD = 3;
  for (const ch of list) { ch.u0 = Math.floor(ch.u0) - PAD; ch.v0 = Math.floor(ch.v0) - PAD; ch.u1 = Math.ceil(ch.u1) + PAD; ch.v1 = Math.ceil(ch.v1) + PAD; }
  const unseen = []; for (let f = 0; f < nt; f++) if (label[f] < 0 && !plain?.of(f)) unseen.push(f);
  // by a hand, what no photo sees goes by what the fingers step made of it, not by what lies nearest: behind a thumb the cloth came out as a lump of skin (the owner, 2026-12-30)
  if (handTone) for (const f of unseen) if (handy[f]) { const { cloth, skin, way } = handTone, v = (mesh.flesh[T[3 * f]] + mesh.flesh[T[3 * f + 1]] + mesh.flesh[T[3 * f + 2]]) / 3, is = med[3 * f] < 0 ? -1 : dot(sub(med.subarray(3 * f, 3 * f + 3), cloth), way) / dot(way, way);
    if (v > 0.5 ? is < 0.5 : is < 0 || is > 0.12) for (let c = 0; c < 3; c++) med[3 * f + c] = v > 0.5 ? 0.8 * skin[c] : cloth[c]; }

  // pack: shelves, tallest first, everything scaled down together until it fits (with room for the unseen cells)
  const A = atlasSize, CELL = 4, cellRows = Math.ceil((unseen.length + 1) / Math.floor(A / CELL)) * CELL;
  list.sort((a, b) => (b.v1 - b.v0) - (a.v1 - a.v0));
  const areaSum = list.reduce((s, c) => s + (c.u1 - c.u0) * (c.v1 - c.v0), 0);
  let sc = Math.min(1, Math.sqrt(0.8 * A * (A - cellRows) / Math.max(1, areaSum))), placed = false;
  while (!placed && sc > 0.02) {
    let x = 0, y = 0, rowH = 0; placed = true;
    for (const ch of list) {
      const w = Math.ceil((ch.u1 - ch.u0) * sc) + 1, h = Math.ceil((ch.v1 - ch.v0) * sc) + 1;
      if (w > A) { placed = false; break; }
      if (x + w > A) { x = 0; y += rowH; rowH = 0; }
      if (y + h > A - cellRows) { placed = false; break; }
      ch.ax = x; ch.ay = y; ch.aw = w; ch.ah = h; x += w; rowH = Math.max(rowH, h);
    }
    if (!placed) sc *= 0.92;
  }
  // the atlas: each patch's window of its picture (bilinear), so the edges carry the picture's own neighbours as padding.
  // Texel x's centre is at u0 + (x + 0.5) / sc in the picture, whose pixel i is centred at i + 0.5: sampled at u0 + x / sc
  // - 0.5 before, each texel fell between four pixels and averaged them, a 2 x 2 blur on every photo (faces, 2026-12-05).
  const rgba = new Uint8ClampedArray(4 * A * A);
  for (const ch of list) {
    const q = pics[ch.k];
    for (let y = 0; y < ch.ah; y++) for (let x = 0; x < ch.aw; x++) {
      const su = Math.min(q.w - 1.001, Math.max(0, ch.u0 + (x + 0.5) / sc - 0.5)), sv = Math.min(q.h - 1.001, Math.max(0, ch.v0 + (y + 0.5) / sc - 0.5));
      const x0 = su | 0, y0 = sv | 0, fx = su - x0, fy = sv - y0, o = 4 * ((ch.ay + y) * A + ch.ax + x);
      for (let c = 0; c < 3; c++) {
        const p00 = q.rgb[3 * (y0 * q.w + x0) + c], p10 = q.rgb[3 * (y0 * q.w + x0 + 1) + c], p01 = q.rgb[3 * ((y0 + 1) * q.w + x0) + c], p11 = q.rgb[3 * ((y0 + 1) * q.w + x0 + 1) + c];
        rgba[o + c] = 255 * ((p00 * (1 - fx) + p10 * fx) * (1 - fy) + (p01 * (1 - fx) + p11 * fx) * fy);
      }
      rgba[o + 3] = 255;
    }
  }
  const uv = new Float32Array(6 * nt);
  for (const ch of list) {
    const o = 2 * ch.k * nv;
    for (const f of ch.faces) for (let j = 0; j < 3; j++) {
      const v = T[3 * f + j];
      uv[6 * f + 2 * j] = (ch.ax + (proj[o + 2 * v] - ch.u0) * sc) / A; uv[6 * f + 2 * j + 1] = (ch.ay + (proj[o + 2 * v + 1] - ch.v0) * sc) / A;
    }
  }
  // Feathered seams: within `feather` (a share of the mesh's size) of where one picture's patch meets another's, the
  // texture blends from one picture to the other instead of switching on a triangle's edge (hard seams down the user's
  // neck and across his far cheek, 2026-12-05). Each vertex near a seam weighs each neighbouring picture by how close its
  // patch is (1 at the patch, 0 at `feather` away); a triangle's texels are redrawn from the pictures that see it, each
  // weighted by its corners' weights. Patch interiors (a face from one photo) are left as they are.
  if (feather > 0 && V > 1) {
    const R = feather * Math.hypot(...sub(hi, lo)), adjAt = new Uint32Array(nv + 1); // each point's neighbours, as [point, distance] pairs
    for (let i = 0; i < T.length; i++) adjAt[T[i] + 1] += 4; for (let v = 0; v < nv; v++) adjAt[v + 1] += adjAt[v];
    const adj = new Float32Array(adjAt[nv]), end = adjAt.slice();
    for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) { const a = T[3 * f + j], b = T[3 * f + (j + 1) % 3], d = Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]); adj[end[a]++] = b; adj[end[a]++] = d; adj[end[b]++] = a; adj[end[b]++] = d; }
    // each vertex's labels (the pictures of the triangles round it), then, per label, the distance out from its patch
    const one = new Int32Array(nv).fill(-1), more = new Map(), on = (v, l) => one[v] === l || !!more.get(v)?.has(l); // its first, and all of them where there are several: the seams
    for (let f = 0; f < nt; f++) if (label[f] >= 0) for (let j = 0; j < 3; j++) { const v = T[3 * f + j], l = label[f]; if (one[v] < 0) one[v] = l; else if (one[v] !== l) { let m = more.get(v); if (!m) more.set(v, m = new Set([one[v]])); m.add(l); } }
    // vertex -> its [label, weight]s, only vertices within R of a patch not their own; as lists in plain arrays: a Map for each point took hundreds of MB
    const first = new Int32Array(nv).fill(-1), last = new Int32Array(nv).fill(-1); let ls3 = new Int32Array(1 << 18), wt3 = new Float64Array(1 << 17), items = 0; // ls3: label, next
    const near = { has: v => first[v] >= 0, at: (v, l) => { for (let i = first[v]; i >= 0; i = ls3[2 * i + 1]) if (ls3[2 * i] === l) return wt3[i]; return 0; }, labels: (v, on) => { for (let i = first[v]; i >= 0; i = ls3[2 * i + 1]) on(ls3[2 * i]); },
      put: (v, l, w) => { const e = last[v]; if (e >= 0 && ls3[2 * e] === l) { if (w > wt3[e]) wt3[e] = w; return; } if (items === wt3.length) { const a = new Int32Array(4 * items), b = new Float64Array(2 * items); a.set(ls3); b.set(wt3); ls3 = a; wt3 = b; } ls3[2 * items] = l; ls3[2 * items + 1] = -1; wt3[items] = Math.max(0, w); if (e < 0) first[v] = items; else ls3[2 * e + 1] = items; last[v] = items++; } };
    const seamLabels = new Set(); for (const m of more.values()) for (const l of m) seamLabels.add(l);
    const dist = new Float64Array(nv).fill(Infinity), reached = []; let hd = new Float64Array(4096), hv = new Int32Array(4096), hn = 0; // a binary heap of distances and their points
    const push = (d, v) => { if (hn === hd.length) { const a = new Float64Array(2 * hn), b = new Int32Array(2 * hn); a.set(hd); b.set(hv); hd = a; hv = b; } let i = hn++; while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= d) break; hd[i] = hd[p]; hv[i] = hv[p]; i = p; } hd[i] = d; hv[i] = v; };
    const drop = () => { const d = hd[--hn], v = hv[hn]; let i = 0; for (;;) { let m = 2 * i + 1; if (m >= hn) break; if (m + 1 < hn && hd[m + 1] < hd[m]) m++; if (hd[m] >= d) break; hd[i] = hd[m]; hv[i] = hv[m]; i = m; } hd[i] = d; hv[i] = v; };
    for (const l of seamLabels) {
      for (const [v, m] of more) if (m.has(l)) { dist[v] = 0; reached.push(v); push(0, v); }
      while (hn) {
        const d = hd[0], v = hv[0]; drop(); if (d > dist[v]) continue;
        if (!on(v, l) || more.has(v)) near.put(v, l, 1 - d / R);
        for (let i = adjAt[v]; i < adjAt[v + 1]; i += 2) { const u = adj[i], nd = d + adj[i + 1]; if (nd < R && nd < dist[u]) { if (dist[u] === Infinity) reached.push(u); dist[u] = nd; push(nd, u); } }
      }
      for (const v of reached) dist[v] = Infinity; reached.length = 0;
    }
    onProgress(0.88);
    // The broad colour of a picture (over about 12 px, of what the splat drew only), a quarter its size: on hair only this is blended widely across a seam. Whole
    // pictures blended were a mush of locks a little apart, as on bumpy hair the picture changes every centimetre or two (the owner, 2026-12-26)
    const broad = q => {
      if (q.broad) return q.broad; const w = Math.ceil(q.w / 4), h = Math.ceil(q.h / 4), M = new Float32Array(w * h), L = [0, 1, 2].map(() => new Float32Array(w * h));
      for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) { const i = y * q.w + x; if (!(q.depth[i] > 0 && q.depth[i] < Infinity)) continue; const o = (y >> 2) * w + (x >> 2); M[o]++; for (let c = 0; c < 3; c++) L[c][o] += q.rgb[3 * i + c]; }
      const m = blur1(M, w, h, 3); return q.broad = { w, h, L: L.map(a => { const b = blur1(a, w, h, 3); for (let i = 0; i < b.length; i++) b[i] = m[i] > 0.05 ? b[i] / m[i] : 0; return b; }), m };
    };
    const sampleBroad = (q, X, Y, Z, out, wt) => {
      const R2 = q.R, t2 = q.t, z = R2[6] * X + R2[7] * Y + R2[8] * Z + t2[2]; if (z < 1e-3) return 0;
      const B = broad(q), u = (q.fx * (R2[0] * X + R2[1] * Y + R2[2] * Z + t2[0]) / z + q.cx) / 4 - 0.5, v = (q.fy * (R2[3] * X + R2[4] * Y + R2[5] * Z + t2[1]) / z + q.cy) / 4 - 0.5; if (u < 0 || v < 0 || u >= B.w - 1 || v >= B.h - 1) return 0;
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i = y0 * B.w + x0; if (Math.min(B.m[i], B.m[i + 1], B.m[i + B.w], B.m[i + B.w + 1]) <= 0.05) return 0;
      for (let c = 0; c < 3; c++) { const a = B.L[c]; out[c] += wt * ((a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + B.w] * (1 - fx) + a[i + B.w + 1] * fx) * fy); } return wt;
    };
    const fine = [0, 0, 0], base = [0, 0, 0], whole = [0, 0, 0], low = [0, 0, 0], hairy = mesh.locks?.length === nv ? mesh.locks : null; // how much each point is hair (hair.js)
    // redraw the texels of triangles near a seam
    const sample = (q, X, Y, Z, out, w) => {
      const R2 = q.R, t2 = q.t, z = R2[6] * X + R2[7] * Y + R2[8] * Z + t2[2]; if (z < 1e-3) return 0;
      const u = q.fx * (R2[0] * X + R2[1] * Y + R2[2] * Z + t2[0]) / z + q.cx - 0.5, v = q.fy * (R2[3] * X + R2[4] * Y + R2[5] * Z + t2[1]) / z + q.cy - 0.5;
      if (u < 0 || v < 0 || u >= q.w - 1 || v >= q.h - 1) return 0;
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
      if (q.face) { // the face photo near its edge sees past the face (background): not where it's far from the splat's drawing
        let d = 0; for (let c = 0; c < 3; c++) d += (q.rgb[3 * (y0 * q.w + x0) + c] - q.splatRgb[3 * (y0 * q.w + x0) + c]) ** 2;
        if (Math.sqrt(d) > 0.2) return 0;
      }
      for (let c = 0; c < 3; c++) { const i0 = 3 * (y0 * q.w + x0) + c, i1 = i0 + 3 * q.w; out[c] += w * ((q.rgb[i0] * (1 - fx) + q.rgb[i0 + 3] * fx) * (1 - fy) + (q.rgb[i1] * (1 - fx) + q.rgb[i1 + 3] * fx) * fy); }
      return w;
    };
    const acc = [0, 0, 0];
    for (let f = 0; f < nt; f++) {
      const own = label[f]; if (own < 0 || pics[own].face) continue; // the face photo's own patch is never blended: one solid face
      const vs = [T[3 * f], T[3 * f + 1], T[3 * f + 2]]; if (!near.has(vs[0]) && !near.has(vs[1]) && !near.has(vs[2])) continue;
      const others = new Set(); for (const v of vs) near.labels(v, l => { if (l !== own && sees[f * V + l] > 0 && !(pics[l].face && face?.match < 0.8)) others.add(l); });
      if (!others.size) continue;
      // next to the face photo's patch the blend is one-sided: all face at its edge, the triangle's own picture by `feather`
      // away (the face's side is never blended, so an even 50/50 at the edge would leave a step)
      const fl = [...others].find(l => pics[l].face), ls = [own, ...others];
      const wv = ls.map(l => vs.map(v => (l === own ? (fl != null ? 1 - near.at(v, fl) : 1) : near.at(v, l))));
      const ax = vs.map((v, j) => uv[6 * f + 2 * j] * A), ay = vs.map((v, j) => uv[6 * f + 2 * j + 1] * A);
      const ar = (ax[1] - ax[0]) * (ay[2] - ay[0]) - (ax[2] - ax[0]) * (ay[1] - ay[0]); if (!ar) continue;
      const x0 = Math.max(0, Math.floor(Math.min(...ax))), x1 = Math.min(A - 1, Math.ceil(Math.max(...ax))), y0 = Math.max(0, Math.floor(Math.min(...ay))), y1 = Math.min(A - 1, Math.ceil(Math.max(...ay)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5, b0 = ((ax[1] - px) * (ay[2] - py) - (ax[2] - px) * (ay[1] - py)) / ar, b1 = ((ax[2] - px) * (ay[0] - py) - (ax[0] - px) * (ay[2] - py)) / ar, b2 = 1 - b0 - b1;
        if (b0 < -0.02 || b1 < -0.02 || b2 < -0.02) continue;
        const X = b0 * P[3 * vs[0]] + b1 * P[3 * vs[1]] + b2 * P[3 * vs[2]], Y = b0 * P[3 * vs[0] + 1] + b1 * P[3 * vs[1] + 1] + b2 * P[3 * vs[2] + 1], Z = b0 * P[3 * vs[0] + 2] + b1 * P[3 * vs[1] + 2] + b2 * P[3 * vs[2] + 2];
        acc[0] = acc[1] = acc[2] = 0; let ws = 0;
        for (let k = 0; k < ls.length; k++) { const wk = wv[k], w = Math.max(0, b0 * wk[0] + b1 * wk[1] + b2 * wk[2]); if (w > 0) ws += sample(pics[ls[k]], X, Y, Z, acc, w * w * (3 - 2 * w)); } // smoothstep: no crease at the band's edge
        if (!(ws > 0)) continue; const o = 4 * (y * A + x); for (let c = 0; c < 3; c++) acc[c] /= ws;
        // hair: the broad colour blended as widely, the detail only over the last sixth of the way
        const hw = hairy ? b0 * hairy[vs[0]] + b1 * hairy[vs[1]] + b2 * hairy[vs[2]] : 0;
        if (hw > 0.01) {
          base[0] = base[1] = base[2] = fine[0] = fine[1] = fine[2] = 0; let wb = 0, wf = 0;
          for (let k = 0; k < ls.length; k++) {
            const q = pics[ls[k]], wk = wv[k], w = Math.max(0, b0 * wk[0] + b1 * wk[1] + b2 * wk[2]); if (!(w > 0) || q.face) continue;
            whole[0] = whole[1] = whole[2] = low[0] = low[1] = low[2] = 0; if (!sample(q, X, Y, Z, whole, 1) || !sampleBroad(q, X, Y, Z, low, 1)) continue;
            const a = w * w * (3 - 2 * w), n = Math.max(0, 6 * w - 5); wb += a; wf += n; for (let c = 0; c < 3; c++) { base[c] += a * low[c]; fine[c] += n * (whole[c] - low[c]); }
          }
          if (wb > 0 && wf > 0) for (let c = 0; c < 3; c++) acc[c] += Math.min(1, hw) * (base[c] / wb + fine[c] / wf - acc[c]);
        }
        for (let c = 0; c < 3; c++) rgba[o + c] = 255 * acc[c];
      }
    }
  }
  onProgress(0.94);
  // The face photo over the head (head free): per vertex, full where the photo sees the head squarely (cos 0.6 and up),
  // none by cos 0.3, smoothstep between; texels blended from what's there towards the photo by that weight, and never
  // where the photo shows something other than the splat's drawing there (past the head's edge, the background).
  if (overlayK != null && inHeadBall) {
    const q = pics[overlayK], VN = new Float32Array(3 * nv), wv = new Float32Array(nv), FW = face.weight || new Float32Array(nv);
    for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) { const v = T[3 * f + j]; VN[3 * v] += N[3 * f]; VN[3 * v + 1] += N[3 * f + 1]; VN[3 * v + 2] += N[3 * f + 2]; }
    for (let v = 0; v < nv; v++) {
      const d = norm(sub(q.C, [P[3 * v], P[3 * v + 1], P[3 * v + 2]])), l = Math.hypot(VN[3 * v], VN[3 * v + 1], VN[3 * v + 2]) || 1;
      const c = (VN[3 * v] * d[0] + VN[3 * v + 1] * d[1] + VN[3 * v + 2] * d[2]) / l, t = Math.min(1, Math.max(0, (c - 0.3) / 0.3));
      // the face itself (eyes, nose, mouth) at full: half and half there showed two faces (the user, 2026-12-06); but not
      // where the photo sees the surface nearly edge-on: there its pixels are the face's edge blended with what's behind
      // (sky), painted at full strength onto the cheek as a pale patch with a sharp edge (Hank in profile, 2026-12-08)
      const g = Math.min(1, Math.max(0, (c - 0.15) / 0.25)), graze = g * g * (3 - 2 * g);
      const own = graze * Math.min(1, Math.max(0, 2 * (FW[v] - 0.25)));
      // only round the eyes, nose and mouth, which need one sharp picture: elsewhere it stood a little off from what it was laid over, as flecks of
      // hood along Gabe's jaw, curls twice on their forehead and a dark mark at the owner's collar (2026-12-26)
      wv[v] = mesh.feat ? own * mesh.feat[v] : Math.max(t * t * (3 - 2 * t), own);
    }
    // each texel the photo goes on: atlas offset, weight, its triangle, its colour; asked twice (the tone, then laid on), as a list of them took 600 MB
    const px3 = [0, 0, 0], laid = on => { for (let f = 0; f < nt; f++) {
      if (!(sees[f * V + overlayK] > 0) || !inHeadBall(f) || label[f] < 0) continue;
      const vs = [T[3 * f], T[3 * f + 1], T[3 * f + 2]]; if (!(wv[vs[0]] + wv[vs[1]] + wv[vs[2]] > 0)) continue;
      // seen squarely the photo can't be showing the background: no check there (along every edge in the face, an eyelid or
      // a curl, it cut thin outlines out of the photo, 2026-12-06); only towards the head's outline
      const toC = norm(sub(q.C, [G[3 * f], G[3 * f + 1], G[3 * f + 2]])), squarely = N[3 * f] * toC[0] + N[3 * f + 1] * toC[1] + N[3 * f + 2] * toC[2] > 0.5;
      const ax = vs.map((v, j) => uv[6 * f + 2 * j] * A), ay = vs.map((v, j) => uv[6 * f + 2 * j + 1] * A);
      const ar = (ax[1] - ax[0]) * (ay[2] - ay[0]) - (ax[2] - ax[0]) * (ay[1] - ay[0]); if (!ar) continue;
      // and the few texels of padding round it: a renderer reads into them at the triangle's edges, and left as they were
      // they showed the old patches' edges as thin lines across the face (2026-12-06)
      const pad = 3, m = Math.min(0.5, pad / Math.sqrt(Math.abs(ar)));
      const xa = Math.max(0, Math.floor(Math.min(...ax)) - pad), xb = Math.min(A - 1, Math.ceil(Math.max(...ax)) + pad), ya = Math.max(0, Math.floor(Math.min(...ay)) - pad), yb = Math.min(A - 1, Math.ceil(Math.max(...ay)) + pad);
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
        const px = x + 0.5, py = y + 0.5, b0 = ((ax[1] - px) * (ay[2] - py) - (ax[2] - px) * (ay[1] - py)) / ar, b1 = ((ax[2] - px) * (ay[0] - py) - (ax[0] - px) * (ay[2] - py)) / ar, b2 = 1 - b0 - b1;
        if (b0 < -m || b1 < -m || b2 < -m) continue;
        const w = b0 * wv[vs[0]] + b1 * wv[vs[1]] + b2 * wv[vs[2]]; if (!(w > 0.002)) continue;
        const X = b0 * P[3 * vs[0]] + b1 * P[3 * vs[1]] + b2 * P[3 * vs[2]], Y = b0 * P[3 * vs[0] + 1] + b1 * P[3 * vs[1] + 1] + b2 * P[3 * vs[2] + 1], Z = b0 * P[3 * vs[0] + 2] + b1 * P[3 * vs[1] + 2] + b2 * P[3 * vs[2] + 2];
        const R2 = q.R, t2 = q.t, z = R2[6] * X + R2[7] * Y + R2[8] * Z + t2[2]; if (z < 1e-3) continue;
        const u = q.fx * (R2[0] * X + R2[1] * Y + R2[2] * Z + t2[0]) / z + q.cx - 0.5, v = q.fy * (R2[3] * X + R2[4] * Y + R2[5] * Z + t2[1]) / z + q.cy - 0.5;
        if (u < 0 || v < 0 || u >= q.w - 1 || v >= q.h - 1) continue;
        const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i0 = 3 * (y0 * q.w + x0);
        // the photo sees past the head here: what the splat has at that pixel is well behind this point (or nothing at
        // all). From a high lap the ground at the feet shows past the jaw, and the splat draws that ground too, so the
        // colour check below let grass onto Hank's jaw as a yellow-green patch (2026-12-08)
        const zs = q.depth[y0 * q.w + x0]; if (!(zs > 0) || zs > 1.06 * z) continue;
        // nor within a few pixels of it: the head's edge is mixed with what's behind there, and left a dark smudge on the owner's jaw (2026-12-26)
        if (!squarely) { const e = Math.max(3, Math.round(q.w / 90)); let past = false; for (const [i, j] of [[e, 0], [-e, 0], [0, e], [0, -e]]) { const d = q.depth[Math.min(q.h - 1, Math.max(0, y0 + j)) * q.w + Math.min(q.w - 1, Math.max(0, x0 + i))]; if (!(d > 0) || d > 1.06 * z) past = true; } if (past) continue; }
        // background past the head's edge: the photo's colour round here (9 x 9 px) far from the splat's drawing there. Round
        // here, not this pixel: a sharp photo always differs from the soft drawing at an eyelash or a strand of hair, and
        // checked pixel by pixel those fell back to what's underneath, a speckle that read as two faces (2026-12-06)
        let dd = 0; for (let c = 0; c < 3; c++) { let pa = 0, pb = 0; for (let j = -4; j <= 4; j += 4) for (let i = -4; i <= 4; i += 4) { const k = 3 * (Math.min(q.h - 1, Math.max(0, y0 + j)) * q.w + Math.min(q.w - 1, Math.max(0, x0 + i))) + c; pa += q.rgb[k]; pb += q.splatRgb[k]; } dd += ((pa - pb) / 9) ** 2; }
        const keep = squarely ? 1 : Math.min(1, Math.max(0, (0.3 - Math.sqrt(dd)) / 0.12)); if (!(keep > 0)) continue;
        const o = 4 * (y * A + x), ww = w * keep;
        for (let c = 0; c < 3; c++) { const j0 = i0 + c, j1 = j0 + 3 * q.w; px3[c] = (q.rgb[j0] * (1 - fx) + q.rgb[j0 + 3] * fx) * (1 - fy) + (q.rgb[j1] * (1 - fx) + q.rgb[j1 + 3] * fx) * fy; } on(o, ww, f, px3);
      }
    } };
    // the photo's tone matched to the skin it's laid over, place by place (2026-12-21): per triangle, what the other views painted
    // there against the photo, that ratio spread smoothly over the head (each triangle the mean of its neighbours', 150 rounds:
    // several centimetres, so only the tone moves, not the eyes or the mouth), and the photo's colour scaled by it. One gain for the
    // whole photo (it was matched to the splat's drawing from its own camera) left Gabe's face (a phone scan, outdoors) lighter than
    // his cheeks and ears, with a line down each cheek where the fitted face meets the head. Per channel, 0.7-1.45.
    const rb = new Float32Array(3 * nt), rp = new Float32Array(3 * nt), has = new Uint8Array(nt);
    laid((o, ww, f, p) => { has[f] = 1; for (let c = 0; c < 3; c++) { rb[3 * f + c] += rgba[o + c] / 255; rp[3 * f + c] += p[c]; } });
    let ratio = new Float32Array(3 * nt), known = new Uint8Array(nt);
    for (let f = 0; f < nt; f++) if (has[f] && rp[3 * f] + rp[3 * f + 1] + rp[3 * f + 2] > 0.05) { known[f] = 1; for (let c = 0; c < 3; c++) ratio[3 * f + c] = Math.min(1.45, Math.max(0.7, rp[3 * f + c] > 1e-4 ? rb[3 * f + c] / rp[3 * f + c] : 1)); }
    const near = []; for (let f = 0; f < nt; f++) if (has[f]) near.push(f);
    for (let it = 0; it < 150; it++) { const next = ratio.slice(); for (const f of near) { let n = known[f] ? 1 : 0; const acc = known[f] ? [ratio[3 * f], ratio[3 * f + 1], ratio[3 * f + 2]] : [0, 0, 0]; for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g >= 0 && known[g]) { n++; for (let c = 0; c < 3; c++) acc[c] += ratio[3 * g + c]; } } if (n) { for (let c = 0; c < 3; c++) next[3 * f + c] = acc[c] / n; known[f] = 1; } } ratio = next; }
    laid((o, ww, f, p) => {
      for (let c = 0; c < 3; c++) rgba[o + c] = rgba[o + c] * (1 - ww) + 255 * Math.min(1, p[c] * (known[f] ? ratio[3 * f + c] : 1)) * ww;
    });
  }
  // triangles no picture sees (under a shoe, inside an armpit, between the legs): a small cell each, of the colour of the
  // nearest seen triangles across the mesh (spread outwards a ring at a time); the mesh's own vertex colours came out
  // near black there (dark patches at the waist, 2026-12-03), and stay only for a piece no picture sees at all
  const mc = mesh.colors;
  for (let ring = unseen.filter(f => med[3 * f] < 0); ring.length;) {
    const next = [], fill = [];
    for (const f of ring) {
      let n = 0; const acc = [0, 0, 0];
      for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g >= 0 && med[3 * g] >= 0) { n++; for (let ch = 0; ch < 3; ch++) acc[ch] += med[3 * g + ch]; } }
      if (n) fill.push([f, acc.map(v => v / n)]); else next.push(f);
    }
    if (!fill.length) break;
    for (const [f, c] of fill) med.set(c, 3 * f);
    ring = next;
  }
  // beside a cushion that was taken off they're evened out: whole patches of one shade showed on the heels
  if (hid.length) { for (let it = 0; it < 60; it++) for (const f of hid) { let n = 0; const acc = [0, 0, 0]; for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g >= 0 && med[3 * g] >= 0) { n++; for (let c = 0; c < 3; c++) acc[c] += med[3 * g + c]; } } if (n) for (let c = 0; c < 3; c++) med[3 * f + c] = acc[c] / n; } }
  const perRow = Math.floor(A / CELL);
  unseen.forEach((f, n) => {
    const cx = (n % perRow) * CELL, cy = A - cellRows + Math.floor(n / perRow) * CELL, col = med[3 * f] >= 0 ? [med[3 * f], med[3 * f + 1], med[3 * f + 2]] : [0, 1, 2].map(c => (mc[3 * T[3 * f] + c] + mc[3 * T[3 * f + 1] + c] + mc[3 * T[3 * f + 2] + c]) / 3);
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) { const o = 4 * ((cy + y) * A + cx + x); rgba[o] = 255 * col[0]; rgba[o + 1] = 255 * col[1]; rgba[o + 2] = 255 * col[2]; rgba[o + 3] = 255; }
    for (let j = 0; j < 3; j++) { uv[6 * f + 2 * j] = (cx + CELL / 2) / A; uv[6 * f + 2 * j + 1] = (cy + CELL / 2) / A; }
  });
  if (plain) { const n = unseen.length, cx = (n % perRow) * CELL, cy = A - cellRows + Math.floor(n / perRow) * CELL; for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) { const o = 4 * ((cy + y) * A + cx + x); for (let c = 0; c < 3; c++) rgba[o + c] = 255 * plain.rgb[c]; rgba[o + 3] = 255; } for (let f = 0; f < nt; f++) if (plain.of(f)) for (let j = 0; j < 3; j++) { uv[6 * f + 2 * j] = (cx + CELL / 2) / A; uv[6 * f + 2 * j + 1] = (cy + CELL / 2) / A; } }
  // the nostrils (face.js) evenly dark: every photo sees into them edge-on, and pieces of three of them came out as little blocks in there (the owner's
  // figurine, 2026-12-26)
  if (mesh.pit) { const D = mesh.pit, W = mesh.faceW, skin = [[], [], []], pitted = new Map(); for (let f = 0; f < nt; f += 3) if (W[T[3 * f]] > 0.9 && !D[T[3 * f]]) { const o = 4 * (Math.floor((uv[6 * f + 1] + uv[6 * f + 3] + uv[6 * f + 5]) / 3 * A) * A + Math.floor((uv[6 * f] + uv[6 * f + 2] + uv[6 * f + 4]) / 3 * A)); for (let c = 0; c < 3; c++) skin[c].push(rgba[o + c]); }
    const dark = skin.map((l, c) => (l.sort((a, b) => a - b)[l.length >> 1] || 0) * [0.38, 0.27, 0.25][c]);
    for (let f = 0; f < nt; f++) { const w = [0, 1, 2].map(j => D[T[3 * f + j]]); if (!(w[0] + w[1] + w[2] > 0.02)) continue; const ax = [0, 1, 2].map(j => uv[6 * f + 2 * j] * A), ay = [0, 1, 2].map(j => uv[6 * f + 2 * j + 1] * A), ar = (ax[1] - ax[0]) * (ay[2] - ay[0]) - (ax[2] - ax[0]) * (ay[1] - ay[0]), pad = 2, m = ar ? Math.min(0.5, pad / Math.sqrt(Math.abs(ar))) : 0;
      if (Math.abs(ar) < 1e-6) { /* a cell of its own */ const o = 4 * (Math.floor(ay[0]) * A + Math.floor(ax[0])), k = (w[0] + w[1] + w[2]) / 3; for (let y = -(CELL >> 1); y < CELL - (CELL >> 1); y++) for (let x = -(CELL >> 1); x < CELL - (CELL >> 1); x++) for (let c = 0; c < 3; c++) { const q = o + 4 * (y * A + x) + c; rgba[q] += k * (dark[c] - rgba[q]); } continue; }
      for (let y = Math.max(0, Math.floor(Math.min(...ay)) - pad); y <= Math.min(A - 1, Math.ceil(Math.max(...ay)) + pad); y++) for (let x = Math.max(0, Math.floor(Math.min(...ax)) - pad); x <= Math.min(A - 1, Math.ceil(Math.max(...ax)) + pad); x++) { const px = x + 0.5, py = y + 0.5, b0 = ((ax[1] - px) * (ay[2] - py) - (ax[2] - px) * (ay[1] - py)) / ar, b1 = ((ax[2] - px) * (ay[0] - py) - (ax[0] - px) * (ay[2] - py)) / ar, b2 = 1 - b0 - b1; if (b0 < -m || b1 < -m || b2 < -m) continue;
        const o = 4 * (y * A + x), k = Math.min(1, Math.max(0, b0 * w[0] + b1 * w[1] + b2 * w[2])), t = Math.min(1, 1.25 * k), k2 = t * t * (3 - 2 * t), done = pitted.get(o) || 0; if (k2 <= done) continue; /* once a texel, however many triangles' edges reach it */ const g = (k2 - done) / (1 - done); pitted.set(o, k2); for (let c = 0; c < 3; c++) rgba[o + c] += g * (dark[c] - rgba[o + c]); } } }
  // the uppers in the rubber's own colour: they shone blue over grey soles, with the grass on one toe (the owner). Their light and dark stay, the shine halved
  if (tone) { const did = new Uint8Array(A * A);
    for (let f = 0; f < nt; f++) { if (!mesh.sole.upper(G[3 * f], G[3 * f + 1], G[3 * f + 2]) || mesh.sole(G[3 * f], G[3 * f + 1], G[3 * f + 2]) != null) continue; const x = [0, 1, 2].map(j => uv[6 * f + 2 * j] * A), y = [0, 1, 2].map(j => uv[6 * f + 2 * j + 1] * A), ar = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]), pad = Math.abs(ar) < 1e-6 ? CELL / 2 - 0.5 : 1;
      for (let v = Math.max(0, Math.floor(Math.min(...y) - pad)); v <= Math.min(A - 1, Math.max(...y) + pad); v++) for (let q = Math.max(0, Math.floor(Math.min(...x) - pad)); q <= Math.min(A - 1, Math.max(...x) + pad); q++) { const o = v * A + q; if (did[o]) continue; did[o] = 1; const l = (0.3 * rgba[4 * o] + 0.59 * rgba[4 * o + 1] + 0.11 * rgba[4 * o + 2]) / 255 / tone[0], k = (l < 1 ? l : 1 + 0.45 * (l - 1)); for (let c = 0; c < 3; c++) rgba[4 * o + c] = 255 * Math.min(1, k * tone[1][c]); } } }
  // vertex colours from the texture too (for the formats without one: .3mf, .amf)
  const colors = new Float32Array(3 * nv), seen = new Uint8Array(nv);
  for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) {
    const v = T[3 * f + j]; if (seen[v]) continue; seen[v] = 1;
    const x = Math.min(A - 1, (uv[6 * f + 2 * j] * A) | 0), y = Math.min(A - 1, (uv[6 * f + 2 * j + 1] * A) | 0), o = 4 * (y * A + x);
    colors[3 * v] = rgba[o] / 255; colors[3 * v + 1] = rgba[o + 1] / 255; colors[3 * v + 2] = rgba[o + 2] / 255;
  }
  onProgress(1);
  return { uv, atlas: { w: A, h: A, rgba }, colors, ...(debug ? { pics } : {}), views: pics.map(q => ({ name: q.name, photo: !!q.photo, extra: !!q.extra, face: !!q.face, matched: q.matched })), stats: { ...(lit ? { evenLight: lit } : {}), views: pics.length, patches: list.length, unseen: unseen.length, scale: +sc.toFixed(3), matched: pics.filter(q => q.matched != null).map(q => +q.matched.toFixed(2)), photoShare: +(label.filter(k => k >= 0 && pics[k].photo).length / Math.max(1, label.filter(k => k >= 0).length)).toFixed(2) }, label, outward: mesh.outward != null ? mesh.outward : out >= 0 };
}
