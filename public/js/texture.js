// A mesh's texture, from the splat itself: the splat is drawn sharp from many cameras around the mesh, each triangle
// takes the picture from the camera that sees it best (most face-on, most pixels), neighbours are nudged onto the same
// camera so the seams are few, and each camera's patches are cut out and packed into one image (an atlas). Detail is
// what the splat holds (a face, the print on a shirt), not what fits in one colour per vertex.
// Also: cameras for splats that kept none (a ring where the video was filmed), and the subject's box for them.
import { renderView, covariances, windowed } from './mesh.js?v=7';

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
    out.push({ extra: !!cam.extra, name: cam.name, k, u0, v0, R, t, f: cam.f * k, fy: fy * k, cx: (cam.cx - u0) * k, cy: (cam.cy - v0) * k, w: Math.ceil((u1 - u0) * k), h: Math.ceil((v1 - v0) * k), C: [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])) });
  }
  return out;
}

// { uv (2 per triangle corner, 0..1 from the image's top left), atlas { w, h, rgba }, colors (per vertex, from the
// texture) } for a mesh { positions, indices, colors } (the splat's own units). cams: where to draw it from (filming
// cameras or ringCams). size: pixels on each picture's long side; atlasSize: the texture's side.
export function textureMesh(s, mesh, cams, { up = null, size = 1024, atlasSize = 4096, maxViews = 36, cell = 0, agree = 0.12, front = 0.5, photos = null, face = null, smooth = photos ? 2.5 : 0.8, onProgress = () => {} } = {}) {
  const P = mesh.positions, T = mesh.indices, nt = T.length / 3, nv = P.length / 3;
  const evenly = (a, n) => (a.length <= n ? a : Array.from({ length: n }, (_, k) => a[Math.round(k * (a.length - 1) / (n - 1))]));
  // photos: Map(camera name -> { w, h, rgb (0..1) or rgba (bytes) }), the frames as filmed: below the head the texture
  // takes their pixels instead of the splat's drawing of them (sharper hair edges, prints, folds). The head keeps the
  // splat's drawing: photos never quite line up on a face (the mesh sits a little off it, each frame's exposure differs),
  // and Thomas's and Gabe's faces came out as quilts of light and dark patches (2026-12-04).
  const withPhoto = photos ? cams.filter(c => photos.has(c.name)) : [];
  const pick = withPhoto.length ? evenly(withPhoto.filter(c => !/-head\.jpg$/.test(c.name)), 24) : evenly(cams, maxViews - 12);
  const views = textureCams(mesh, pick, { size, up });
  // face: { cam, img: { w, h, rgba }, weight (per vertex, 0..1) }: one photo of the head (js/phone.js keeps a few, the
  // mesh worker picks the most face-on and sharpest) that the face takes all its colour from. A face blended from the
  // splat's drawings is soft, and a smile in some frames smeared it (2026-12-05).
  if (face) { const c = face.cam, R = c.R, t = c.t; views.push({ extra: false, face: true, name: c.file, k: 1, u0: 0, v0: 0, R, t, f: c.f, fy: c.fy ?? c.f, cx: c.cx, cy: c.cy, w: c.w, h: c.h, C: [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])) }); }
  // the splats near the mesh (a margin of a twentieth of its size), drawn sharp from each camera
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) { const v = P[3 * i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  const m = 0.05 * Math.hypot(...sub(hi, lo)), ids = [];
  for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.02 && [0, 1, 2].every(a => s.pos[3 * i + a] > lo[a] - m && s.pos[3 * i + a] < hi[a] + m)) ids.push(i);
  const cov = covariances(s, ids);
  const both = views.flatMap(v => (v.name && photos?.get(v.name) ? [{ ...v, photo: true }, { ...v, photo: false }] : [{ ...v, photo: false }]));
  const pics = both.map((v, k) => {
    const r = renderView(s, ids, cov, v, v.w), ph = v.face ? face.img : v.photo && photos.get(v.name);
    if (v.face) r.splatRgb = r.rgb.slice(); // the splat's own drawing from the photo's camera: does the photo agree with it?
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
    onProgress(0.75 * (k + 1) / both.length); return { ...v, ...r };
  });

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
  pics.forEach((q, k) => {
    const R = q.R, t = q.t, zv = new Float32Array(nv), o = 2 * k * nv;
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
      const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2]; let seen = 0;
      for (const v of [a, b, c]) { // each corner (nudged a third of the way to the middle) in front of whatever else is there
        const u = (2 * proj[o + 2 * v] + proj[o + 2 * a] / 3 + proj[o + 2 * b] / 3 + proj[o + 2 * c] / 3) / 3, w = (2 * proj[o + 2 * v + 1] + proj[o + 2 * a + 1] / 3 + proj[o + 2 * b + 1] / 3 + proj[o + 2 * c + 1] / 3) / 3;
        if (zv[v] < 1e-3 || u < 1 || w < 1 || u >= q.w - 1 || w >= q.h - 1) { seen = -9; break; }
        const zc = (2 * zv[v] + (zv[a] + zv[b] + zv[c]) / 3) / 3, zz = zb[((w * ds) | 0) * DW + ((u * ds) | 0)], zs = q.depth[(w | 0) * q.w + (u | 0)];
        // and in front of what the splat itself drew there, by a wide margin: the mesh's arms come out thinner than the
        // splat's, so the shirt beside an arm passed the mesh's own test in pictures where the arm covers it (skin painted
        // down the shirt's sides, 2026-12-03); the margin is wide because a smoothed face sits a little off the splat's
        if (zc <= zz + eps && !(zs > 0 && zs < zc - front * eps)) seen++;
      }
      if (seen < 2) continue;
      const toCam = norm(sub(q.C, [G[3 * f], G[3 * f + 1], G[3 * f + 2]])), cos = N[3 * f] * toCam[0] + N[3 * f + 1] * toCam[1] + N[3 * f + 2] * toCam[2];
      if (cos < 0.15) continue;
      const ax = proj[o + 2 * a], ay = proj[o + 2 * a + 1];
      const area = Math.abs(0.5 * ((proj[o + 2 * b] - ax) * (proj[o + 2 * c + 1] - ay) - (proj[o + 2 * c] - ax) * (proj[o + 2 * b + 1] - ay)));
      // face-on counts twice (a slanted view smears the texture); the extra cameras above and below only fill in what the
      // filming cameras never saw: the mesh is never quite the splat's surface, so a picture from a direction nobody
      // looks from lands a little off (a face went to them and came out scrambled, 2026-12-03)
      score[f * pics.length + k] = area * cos * cos * (q.extra ? 0.05 : 1);
    }
  });
  // with photos: the head (its top 13%) from the splat's drawings only, the rest from the photos only
  if (photos && up) {
    const u = norm(up); let top = -Infinity, bot = Infinity; for (let i = 0; i < nv; i++) { const h = P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2]; if (h > top) top = h; if (h < bot) bot = h; }
    const Vp = pics.length;
    for (let f = 0; f < nt; f++) {
      const head = G[3 * f] * u[0] + G[3 * f + 1] * u[1] + G[3 * f + 2] * u[2] > top - 0.13 * (top - bot);
      for (let k = 0; k < Vp; k++) if (!pics[k].extra && pics[k].name && photos.get(pics[k].name) && pics[k].photo === head) score[f * Vp + k] = 0;
    }
  }
  // the face from its photo alone wherever the photo sees it, and nothing else from the photo; the photo's colours scaled
  // to the splat's around it (each channel's mean over the face), so no seam shows where the face meets the head
  if (face) {
    const Vp = pics.length, kf = pics.findIndex(q => q.face), W = face.weight, q = pics[kf], o = 2 * kf * nv, sumP = [0, 0, 0], sumS = [0, 0, 0];
    // The photo is used only where it agrees with the splat's own drawing from the same camera (luminance correlation over
    // the face, 0.85 or more): a head that moved while filming is somewhere else in that one photo, and Nick's (tilted up
    // in some frames) came out with two pairs of glasses at the seam (0.79; Gabe 0.95, Nick inside 0.95, the user 0.88,
    // 2026-12-05). Then the face keeps the splat's drawings, as before.
    { const a = [], b2 = [];
      for (let f = 0; f < nt; f++) { const i0 = T[3 * f], i1 = T[3 * f + 1], i2 = T[3 * f + 2]; if (!(score[f * Vp + kf] > 0 && W[i0] > 0.5 && W[i1] > 0.5 && W[i2] > 0.5)) continue;
        const x = Math.min(q.w - 1, Math.max(0, ((proj[o + 2 * i0] + proj[o + 2 * i1] + proj[o + 2 * i2]) / 3) | 0)), y = Math.min(q.h - 1, Math.max(0, ((proj[o + 2 * i0 + 1] + proj[o + 2 * i1 + 1] + proj[o + 2 * i2 + 1]) / 3) | 0)), p = 3 * (y * q.w + x);
        a.push(q.rgb[p] + q.rgb[p + 1] + q.rgb[p + 2]); b2.push(q.splatRgb[p] + q.splatRgb[p + 1] + q.splatRgb[p + 2]); }
      const n = a.length, ma = a.reduce((x, y) => x + y, 0) / (n || 1), mb = b2.reduce((x, y) => x + y, 0) / (n || 1);
      let sab = 0, saa = 0, sbb = 0; for (let k = 0; k < n; k++) { sab += (a[k] - ma) * (b2[k] - mb); saa += (a[k] - ma) ** 2; sbb += (b2[k] - mb) ** 2; }
      face.match = n > 50 ? sab / Math.sqrt(saa * sbb || 1) : 0;
    }
    if (face.match < 0.85) for (let f = 0; f < nt; f++) score[f * Vp + kf] = 0;
    else for (let f = 0; f < nt; f++) {
      const a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2];
      // only where the photo looks at the surface fairly squarely: the sides of a face seen from the front came out as
      // streaks stretched across the cheeks (Gabe, 2026-12-05)
      const toCam = norm(sub(q.C, [G[3 * f], G[3 * f + 1], G[3 * f + 2]])), cos = N[3 * f] * toCam[0] + N[3 * f + 1] * toCam[1] + N[3 * f + 2] * toCam[2];
      if (!(W[a] > 0.5 && W[b] > 0.5 && W[c] > 0.5 && score[f * Vp + kf] > 0 && cos > 0.6)) { score[f * Vp + kf] = 0; continue; }
      for (let k = 0; k < Vp; k++) if (k !== kf) score[f * Vp + k] = 0;
      const x = Math.min(q.w - 1, Math.max(0, ((proj[o + 2 * a] + proj[o + 2 * b] + proj[o + 2 * c]) / 3) | 0)), y = Math.min(q.h - 1, Math.max(0, ((proj[o + 2 * a + 1] + proj[o + 2 * b + 1] + proj[o + 2 * c + 1]) / 3) | 0));
      for (let ch = 0; ch < 3; ch++) { sumP[ch] += q.rgb[3 * (y * q.w + x) + ch]; sumS[ch] += (mesh.colors[3 * a + ch] + mesh.colors[3 * b + ch] + mesh.colors[3 * c + ch]) / 3; }
    }
    const gain = [0, 1, 2].map(ch => (sumP[ch] > 0 ? Math.min(1.6, Math.max(0.6, sumS[ch] / sumP[ch])) : 1));
    for (let i = 0; i < q.rgb.length; i++) q.rgb[i] = Math.min(1, q.rgb[i] * gain[i % 3]);
  }
  // Each triangle's colour as most pictures see it (the median of the pictures that see it), and pictures that disagree
  // by more than `agree` dropped for it: the mesh is never quite the splat's surface, so a picture can see something in
  // front that the mesh lacks there (an arm's skin painted on the shirt's side beside it, 2026-12-03). Also the colour for
  // triangles no picture sees.
  const Vn = pics.length, med = new Float32Array(3 * nt).fill(-1), cs = [[], [], []], ks = [];
  for (let f = 0; f < nt; f++) {
    cs[0].length = cs[1].length = cs[2].length = ks.length = 0;
    for (let k = 0; k < Vn; k++) {
      if (!(score[f * Vn + k] > 0)) continue;
      const q = pics[k], o = 2 * k * nv, a = T[3 * f], b = T[3 * f + 1], c = T[3 * f + 2];
      const x = Math.min(q.w - 1, Math.max(0, ((proj[o + 2 * a] + proj[o + 2 * b] + proj[o + 2 * c]) / 3) | 0)), y = Math.min(q.h - 1, Math.max(0, ((proj[o + 2 * a + 1] + proj[o + 2 * b + 1] + proj[o + 2 * c + 1]) / 3) | 0));
      for (let ch = 0; ch < 3; ch++) cs[ch].push(q.rgb[3 * (y * q.w + x) + ch]); ks.push(k);
    }
    if (!ks.length) continue;
    const m = cs.map(a => [...a].sort((p, q) => p - q)[a.length >> 1]); med.set(m, 3 * f);
    if (ks.length >= 3) ks.forEach((k, j) => { if (Math.hypot(cs[0][j] - m[0], cs[1][j] - m[1], cs[2][j] - m[2]) > agree) score[f * Vn + k] = 0; });
  }
  // best picture per triangle, then neighbours pulled onto the same picture (fewer, larger patches: fewer seams)
  const V = pics.length, label = new Int32Array(nt).fill(-1), best = new Float32Array(nt);
  for (let f = 0; f < nt; f++) for (let k = 0; k < V; k++) { const sc = score[f * V + k]; if (sc > best[f]) { best[f] = sc; label[f] = k; } }
  const edgeMap = new Map(), nb = new Int32Array(3 * nt).fill(-1);
  for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) {
    const a = T[3 * f + j], b = T[3 * f + (j + 1) % 3], key = a < b ? a * nv + b : b * nv + a, g = edgeMap.get(key);
    if (g == null) edgeMap.set(key, 3 * f + j); else { nb[3 * f + j] = (g / 3) | 0; nb[g] = f; edgeMap.delete(key); }
  }
  // each triangle's cost for a picture: how much worse it sees it than the best (0..1), plus SMOOTH for each neighbour on
  // another picture; lowered a triangle at a time from the pictures it and its neighbours use (a face from one view,
  // not a quilt of them: the seams ran through a face when each triangle took its own best, 2026-12-03)
  // photos line up less well with each other than the splat's own drawings (each frame's exposure, the mesh a little off
  // the real surface), so they're pulled into larger patches (a face from one or two frames, not a quilt of them)
  const SMOOTH = smooth;
  for (let it = 0; it < 12; it++) {
    let changed = 0;
    for (let f = 0; f < nt; f++) {
      if (label[f] < 0) continue;
      const cand = new Set([label[f]]); for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g >= 0 && label[g] >= 0) cand.add(label[g]); }
      let bl = label[f], bc = Infinity;
      for (const l of cand) {
        const sc = score[f * V + l]; if (!(sc > 0)) continue;
        let c = 1 - sc / best[f]; for (let j = 0; j < 3; j++) { const g = nb[3 * f + j]; if (g >= 0 && label[g] >= 0 && label[g] !== l) c += SMOOTH; }
        if (c < bc) { bc = c; bl = l; }
      }
      if (bl !== label[f]) { label[f] = bl; changed++; }
    }
    if (!changed) break;
  }
  onProgress(0.8);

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
  const unseen = []; for (let f = 0; f < nt; f++) if (label[f] < 0) unseen.push(f);

  // pack: shelves, tallest first, everything scaled down together until it fits (with room for the unseen cells)
  const A = atlasSize, CELL = 4, cellRows = Math.ceil(unseen.length / Math.floor(A / CELL)) * CELL;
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
  // the atlas: each patch's window of its picture (bilinear), so the edges carry the picture's own neighbours as padding
  const rgba = new Uint8ClampedArray(4 * A * A);
  for (const ch of list) {
    const q = pics[ch.k];
    for (let y = 0; y < ch.ah; y++) for (let x = 0; x < ch.aw; x++) {
      const su = Math.min(q.w - 1.001, Math.max(0, ch.u0 + x / sc - 0.5)), sv = Math.min(q.h - 1.001, Math.max(0, ch.v0 + y / sc - 0.5));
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
  const perRow = Math.floor(A / CELL);
  unseen.forEach((f, n) => {
    const cx = (n % perRow) * CELL, cy = A - cellRows + Math.floor(n / perRow) * CELL, col = med[3 * f] >= 0 ? [med[3 * f], med[3 * f + 1], med[3 * f + 2]] : [0, 1, 2].map(c => (mc[3 * T[3 * f] + c] + mc[3 * T[3 * f + 1] + c] + mc[3 * T[3 * f + 2] + c]) / 3);
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) { const o = 4 * ((cy + y) * A + cx + x); rgba[o] = 255 * col[0]; rgba[o + 1] = 255 * col[1]; rgba[o + 2] = 255 * col[2]; rgba[o + 3] = 255; }
    for (let j = 0; j < 3; j++) { uv[6 * f + 2 * j] = (cx + CELL / 2) / A; uv[6 * f + 2 * j + 1] = (cy + CELL / 2) / A; }
  });
  // vertex colours from the texture too (for the formats without one: .3mf, .amf)
  const colors = new Float32Array(3 * nv), seen = new Uint8Array(nv);
  for (let f = 0; f < nt; f++) for (let j = 0; j < 3; j++) {
    const v = T[3 * f + j]; if (seen[v]) continue; seen[v] = 1;
    const x = Math.min(A - 1, (uv[6 * f + 2 * j] * A) | 0), y = Math.min(A - 1, (uv[6 * f + 2 * j + 1] * A) | 0), o = 4 * (y * A + x);
    colors[3 * v] = rgba[o] / 255; colors[3 * v + 1] = rgba[o + 1] / 255; colors[3 * v + 2] = rgba[o + 2] / 255;
  }
  onProgress(1);
  return { uv, atlas: { w: A, h: A, rgba }, colors, stats: { views: pics.length, patches: list.length, unseen: unseen.length, scale: +sc.toFixed(3) }, label, outward: mesh.outward != null ? mesh.outward : out >= 0 };
}
