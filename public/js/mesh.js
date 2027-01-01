// A splat as a solid mesh, for 3D apps and printers: .obj (with colour), .stl, .3mf (with colour) and .amf (with colour).
// Every splat is a soft, semi-transparent blob, so together they say how solid each point in space is. That density is
// sampled on a grid (each splat adds its opacity-weighted Gaussian), the surface is pulled out where the scene turns
// solid (surface nets: one vertex per cell the surface crosses, a quad per crossing grid edge), and only the largest
// connected piece is kept. Faint floaters fall below the threshold and loose debris goes with the small pieces, so a
// mesh is cleaner than the splat it comes from; fuzz (hair) comes out solid and smoother. Each vertex takes the colour
// of the splats around it.
// Works on the files splatify stores: a standard float 3DGS .ply and the compressed .ply (js/ply-compress.js).
import { wellComposed } from './print.js?v=10';
import { takeSeat } from './seat.js?v=7';
import { addSoles, soleShade, onUpper, onFront } from './shoe.js?v=3';
const SH_C0 = 0.28209479177387814;
const sig = v => 1 / (1 + Math.exp(-v));

// ── Reading ──
function header(buf) {
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 16)));
  const end = head.indexOf('end_header\n');
  if (!head.startsWith('ply') || end < 0 || !/binary_little_endian/.test(head)) throw new Error('Not a binary .ply');
  const elements = [];
  for (const l of head.slice(0, end).split('\n')) {
    const w = l.trim().split(/\s+/);
    if (w[0] === 'element') elements.push({ name: w[1], count: +w[2], props: [] });
    else if (w[0] === 'property') elements.at(-1).props.push({ type: w[1], name: w[2] });
  }
  return { elements, start: end + 'end_header\n'.length };
}

// { n, pos (xyz), scale (linear, xyz), rot (w x y z, unit), rgb (0..1), alpha }
import { repackOldRotations } from './ply-rot.js';
export function readSplats(buf) {
  repackOldRotations(new Uint8Array(buf)); // splatify's files before 2026-12-03 packed rotations in the wrong order
  const { elements, start } = header(buf), vert = elements.find(e => e.name === 'vertex');
  if (!vert) throw new Error('.ply has no vertices');
  const n = vert.count, pos = new Float32Array(3 * n), scale = new Float32Array(3 * n), rot = new Float32Array(4 * n), rgb = new Float32Array(3 * n), alpha = new Float32Array(n);
  const chunk = elements.find(e => e.name === 'chunk');
  if (chunk) { // compressed: 18 floats a chunk of 256, then 4 uints a splat (positions and scales within the chunk's bounds)
    const cd = new Float32Array(buf.slice(start, start + chunk.count * 72)), v = new Uint32Array(buf.slice(start + chunk.count * 72, start + chunk.count * 72 + n * 16));
    const un = (x, bits) => x / ((1 << bits) - 1), lerp = (a, b, t) => a + (b - a) * t;
    for (let i = 0; i < n; i++) {
      const c = (i >> 8) * 18, p = v[4 * i], r = v[4 * i + 1], s = v[4 * i + 2], col = v[4 * i + 3];
      pos[3 * i] = lerp(cd[c], cd[c + 3], un(p >>> 21, 11)); pos[3 * i + 1] = lerp(cd[c + 1], cd[c + 4], un((p >>> 11) & 1023, 10)); pos[3 * i + 2] = lerp(cd[c + 2], cd[c + 5], un(p & 2047, 11));
      scale[3 * i] = Math.exp(lerp(cd[c + 6], cd[c + 9], un(s >>> 21, 11))); scale[3 * i + 1] = Math.exp(lerp(cd[c + 7], cd[c + 10], un((s >>> 11) & 1023, 10))); scale[3 * i + 2] = Math.exp(lerp(cd[c + 8], cd[c + 11], un(s & 2047, 11)));
      // smallest three: the largest of (x, y, z, w) dropped; its index in the top two bits
      const big = r >>> 30, q = [0, 0, 0, 0], rest = [(r >>> 20) & 1023, (r >>> 10) & 1023, r & 1023].map(x => (un(x, 10) - 0.5) / Math.SQRT1_2);
      let k = 0, ss = 0; for (let j = 0; j < 4; j++) if (j !== big) { q[j] = rest[k++]; ss += q[j] * q[j]; }
      q[big] = Math.sqrt(Math.max(0, 1 - ss));
      rot[4 * i] = q[0]; rot[4 * i + 1] = q[1]; rot[4 * i + 2] = q[2]; rot[4 * i + 3] = q[3]; // (w, x, y, z), as rot_0..rot_3
      rgb[3 * i] = lerp(cd[c + 12], cd[c + 15], un(col >>> 24, 8)); rgb[3 * i + 1] = lerp(cd[c + 13], cd[c + 16], un((col >>> 16) & 255, 8)); rgb[3 * i + 2] = lerp(cd[c + 14], cd[c + 17], un((col >>> 8) & 255, 8));
      alpha[i] = un(col & 255, 8);
    }
  } else { // float 3DGS .ply, any property order
    if (vert.props.some(p => p.type !== 'float')) throw new Error('Only float .ply properties are supported');
    const P = vert.props.length, at = name => { const i = vert.props.findIndex(p => p.name === name); if (i < 0) throw new Error(`.ply has no ${name}`); return i; };
    const d = new Float32Array(buf.slice(start, start + n * P * 4));
    const X = at('x'), Y = at('y'), Z = at('z'), S = [at('scale_0'), at('scale_1'), at('scale_2')], R = [at('rot_0'), at('rot_1'), at('rot_2'), at('rot_3')], D = [at('f_dc_0'), at('f_dc_1'), at('f_dc_2')], O = at('opacity');
    for (let i = 0; i < n; i++) {
      const b = i * P;
      pos[3 * i] = d[b + X]; pos[3 * i + 1] = d[b + Y]; pos[3 * i + 2] = d[b + Z];
      for (let a = 0; a < 3; a++) { scale[3 * i + a] = Math.exp(d[b + S[a]]); rgb[3 * i + a] = d[b + D[a]] * SH_C0 + 0.5; }
      const q = R.map(j => d[b + j]), l = Math.hypot(...q) || 1;
      for (let a = 0; a < 4; a++) rot[4 * i + a] = q[a] / l;
      alpha[i] = sig(d[b + O]);
    }
  }
  for (let i = 0; i < 3 * n; i++) rgb[i] = Math.max(0, Math.min(1, rgb[i]));
  return { n, pos, scale, rot, rgb, alpha };
}

// ── Surface ──
// Whether a point is in the subject's box: within r of the axis through c along up, between the floor and the top.
export const insideOf = ({ c, up, floor, r, top }) => (x, y, z) => {
  const v = [x - c[0], y - c[1], z - c[2]], h = v[0] * up[0] + v[1] * up[1] + v[2] * up[2];
  return Math.hypot(v[0] - up[0] * h, v[1] - up[1] * h, v[2] - up[2] * h) <= r && h <= top && (floor == null || h >= floor);
};
const pct = (a, q) => { const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };

// { positions, colors (0..1), indices } in the splat's own units. res: grid cells along the longest side. box: limits
// to an isolation box (js/isolate.js insideBox) when given as a function (x, y, z) => bool.
// blur: the density is blurred by this many cells first, so the gaps between thin splats close and the surface reads
// as one solid; smooth: Taubin passes over the mesh afterwards (smooths without shrinking).
// box: the subject's box from the splat's view.json (js/isolate.js isolationBox), to mesh the subject alone.
export function splatMesh(s, { res = 200, iso = 0.3, blur = 1.2, smooth = 8, needle = 4, box = null, inside = box ? insideOf(box) : null, onProgress = () => {} } = {}) {
  const solid = []; for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.1 && (!inside || inside(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]))) solid.push(i);
  if (solid.length < 50) throw new Error('Too few solid splats to make a mesh from');
  // bounds: the middle 98% of the solid splats on each axis, plus a margin (a few far floaters would waste the grid)
  const lo = [0, 1, 2].map(a => pct(solid.map(i => s.pos[3 * i + a]), 0.01)), hi = [0, 1, 2].map(a => pct(solid.map(i => s.pos[3 * i + a]), 0.99));
  // the surface sits outside the outermost splats' centres (each has width): a margin of a tenth of the size, so it never
  // meets the grid's border, where no faces can form
  const ext0 = Math.max(...hi.map((v, a) => v - lo[a])), h = 1.2 * ext0 / res, pad = 0.1 * ext0 + 3 * h;
  for (let a = 0; a < 3; a++) { lo[a] -= pad; hi[a] += pad; }
  const N = [0, 1, 2].map(a => Math.max(2, Math.ceil((hi[a] - lo[a]) / h) + 1)), NX = N[0], NY = N[1], NZ = N[2], NXY = NX * NY;
  const dens = new Float32Array(NX * NY * NZ), col = new Float32Array(3 * NX * NY * NZ), wsum = new Float32Array(NX * NY * NZ);
  const maxR = 6; // a splat reaches at most this many cells: bigger ones are background haze, not surface
  for (let k = 0; k < solid.length; k++) {
    const i = solid[k], a = s.alpha[i];
    let sx = s.scale[3 * i], sy = s.scale[3 * i + 1], sz = s.scale[3 * i + 2];
    // needles (one axis far longer than the other two) are how a splat fakes a view-dependent streak, not a surface: at
    // full length they became spikes, left out they took the head with them. Kept, cut to `needle` times their middle.
    const mid = [sx, sy, sz].sort((a, b) => a - b)[1], cap = needle * mid;
    sx = Math.min(sx, cap); sy = Math.min(sy, cap); sz = Math.min(sz, cap);
    const reach = 3 * Math.max(sx, sy, sz);
    if (reach > maxR * h * 2) continue;
    const [w, x, y, z] = [s.rot[4 * i], s.rot[4 * i + 1], s.rot[4 * i + 2], s.rot[4 * i + 3]];
    const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
    // inverse covariance = R diag(1/s^2) R^T, with each scale kept at least a third of a cell so thin splats still land
    const iv = [sx, sy, sz].map(v => 1 / Math.max(v, h / 3) ** 2), M = new Float64Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[3 * r + c] = R[3 * r] * iv[0] * R[3 * c] + R[3 * r + 1] * iv[1] * R[3 * c + 1] + R[3 * r + 2] * iv[2] * R[3 * c + 2];
    const px = s.pos[3 * i], py = s.pos[3 * i + 1], pz = s.pos[3 * i + 2], cr = Math.min(maxR, Math.ceil(Math.max(reach, h) / h));
    const gx = Math.round((px - lo[0]) / h), gy = Math.round((py - lo[1]) / h), gz = Math.round((pz - lo[2]) / h);
    for (let zz = Math.max(0, gz - cr); zz <= Math.min(NZ - 1, gz + cr); zz++) {
      const dz = lo[2] + zz * h - pz;
      for (let yy = Math.max(0, gy - cr); yy <= Math.min(NY - 1, gy + cr); yy++) {
        const dy = lo[1] + yy * h - py;
        for (let xx = Math.max(0, gx - cr); xx <= Math.min(NX - 1, gx + cr); xx++) {
          const dx = lo[0] + xx * h - px;
          const q = dx * (M[0] * dx + M[1] * dy + M[2] * dz) + dy * (M[3] * dx + M[4] * dy + M[5] * dz) + dz * (M[6] * dx + M[7] * dy + M[8] * dz);
          if (q > 9) continue;
          const g = a * Math.exp(-0.5 * q), v = xx + yy * NX + zz * NXY;
          dens[v] += g; wsum[v] += g; col[3 * v] += g * s.rgb[3 * i]; col[3 * v + 1] += g * s.rgb[3 * i + 1]; col[3 * v + 2] += g * s.rgb[3 * i + 2];
        }
      }
    }
    if ((k & 16383) === 0) onProgress(0.7 * k / solid.length);
  }
  onProgress(0.7);
  if (blur > 0) { blur3(dens, NX, NY, NZ, blur); for (let c = 0; c < 3; c++) { const ch = new Float32Array(NX * NY * NZ); for (let v = 0; v < ch.length; v++) ch[v] = col[3 * v + c]; blur3(ch, NX, NY, NZ, blur); for (let v = 0; v < ch.length; v++) col[3 * v + c] = ch[v]; } blur3(wsum, NX, NY, NZ, blur); }
  // colour: the density-weighted colour of the cell's corners
  const colorOf = base => {
    let r = 0, g = 0, bl = 0, ww = 0;
    for (let c = 0; c < 8; c++) { const v = base + (c & 1) + ((c >> 1) & 1) * NX + ((c >> 2) & 1) * NXY; r += col[3 * v]; g += col[3 * v + 1]; bl += col[3 * v + 2]; ww += wsum[v]; }
    return ww ? [r / ww, g / ww, bl / ww] : [0.5, 0.5, 0.5];
  };
  const { P, C, T } = surfaceNets(dens, NX, NY, NZ, lo, h, iso, colorOf);
  onProgress(0.95);
  const piece = largestPiece({ positions: Float32Array.from(P), colors: Float32Array.from(C), indices: Uint32Array.from(T) });
  if (smooth > 0) taubin(piece, smooth);
  return piece;
}

// A separable Gaussian blur of a grid, in place (sigma in cells).
export function blur3(a, NX, NY, NZ, sigma) {
  const r = Math.ceil(2.5 * sigma), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2)), ks = k.reduce((x, y) => x + y, 0), w = k.map(v => v / ks);
  const tmp = new Float32Array(Math.max(NX, NY, NZ));
  const pass = (len, stride, count, start) => {
    for (let s = 0; s < count; s++) {
      const b = start(s);
      for (let i = 0; i < len; i++) { let acc = 0; for (let j = -r; j <= r; j++) { const ii = Math.min(len - 1, Math.max(0, i + j)); acc += w[j + r] * a[b + ii * stride]; } tmp[i] = acc; }
      for (let i = 0; i < len; i++) a[b + i * stride] = tmp[i];
    }
  };
  pass(NX, 1, NY * NZ, s => s * NX);
  pass(NY, NX, NX * NZ, s => (s % NX) + Math.floor(s / NX) * NX * NY);
  pass(NZ, NX * NY, NX * NY, s => s);
}

// Taubin smoothing (lambda then mu steps over each vertex's neighbours), in place.
export function taubin({ positions: p, indices: t }, iters, lambda = 0.5, mu = -0.53, wgt = null) { // wgt: per vertex, how much it moves (0..1)
  const n = p.length / 3, nb = Array.from({ length: n }, () => new Set());
  for (let k = 0; k < t.length; k += 3) for (let j = 0; j < 3; j++) { const a = t[k + j], b = t[k + (j + 1) % 3]; nb[a].add(b); nb[b].add(a); }
  const adj = nb.map(s => Int32Array.from(s)), d = new Float32Array(p.length);
  for (let it = 0; it < 2 * iters; it++) {
    const f = it % 2 ? mu : lambda;
    for (let i = 0; i < n; i++) {
      const A = adj[i]; if (!A.length) { d[3 * i] = d[3 * i + 1] = d[3 * i + 2] = 0; continue; }
      let x = 0, y = 0, z = 0; for (const j of A) { x += p[3 * j]; y += p[3 * j + 1]; z += p[3 * j + 2]; }
      d[3 * i] = x / A.length - p[3 * i]; d[3 * i + 1] = y / A.length - p[3 * i + 1]; d[3 * i + 2] = z / A.length - p[3 * i + 2];
    }
    if (wgt) for (let i = 0; i < p.length; i++) p[i] += f * d[i] * wgt[(i / 3) | 0];
    else for (let i = 0; i < p.length; i++) p[i] += f * d[i];
  }
}

// Surface nets over a grid `field` (inside where field > iso): a vertex in every cell the surface crosses, at the average
// of its edges' crossings, and a quad for every grid edge it crosses, joining the four cells around it, wound so it faces
// outward. colorOf(cell index) gives each vertex's colour. Returns plain arrays { P, C, T }.
export function surfaceNets(field, NX, NY, NZ, lo, h, iso, colorOf, place = null) { // place: where a cell's vertex goes, when not the middle of its crossings (js/house.js crisp)
  const NXY = NX * NY, vid = new Int32Array(NX * NY * NZ).fill(-1), P = [], C = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const corner = c => [c & 1, (c >> 1) & 1, (c >> 2) & 1];
  for (let z = 0; z < NZ - 1; z++) for (let y = 0; y < NY - 1; y++) for (let x = 0; x < NX - 1; x++) {
    const vals = [], base = x + y * NX + z * NXY; let mask = 0;
    for (let c = 0; c < 8; c++) { const [ox, oy, oz] = corner(c), v = field[base + ox + oy * NX + oz * NXY] - iso; vals.push(v); if (v > 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (const [a, b] of E) {
      if ((vals[a] > 0) === (vals[b] > 0)) continue;
      const t = vals[a] / (vals[a] - vals[b]), A = corner(a), B = corner(b);
      sx += A[0] + t * (B[0] - A[0]); sy += A[1] + t * (B[1] - A[1]); sz += A[2] + t * (B[2] - A[2]); m++;
    }
    vid[base] = P.length / 3; const at = place && place([x, y, z], vals, [sx / m, sy / m, sz / m]) || [sx / m, sy / m, sz / m];
    P.push(lo[0] + (x + at[0]) * h, lo[1] + (y + at[1]) * h, lo[2] + (z + at[2]) * h);
    C.push(...colorOf(base, P.length / 3 - 1));
  }
  const T = [], quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) T.push(a, c, b, a, d, c); else T.push(a, b, c, a, c, d); };
  for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) for (let x = 1; x < NX - 1; x++) {
    const v = x + y * NX + z * NXY, inV = field[v] > iso;
    if (inV !== (field[v + 1] > iso)) quad(vid[v], vid[v - NX], vid[v - NX - NXY], vid[v - NXY], !inV);            // x edge
    if (inV !== (field[v + NX] > iso)) quad(vid[v], vid[v - NXY], vid[v - 1 - NXY], vid[v - 1], !inV);              // y edge
    if (inV !== (field[v + NXY] > iso)) quad(vid[v], vid[v - 1], vid[v - 1 - NX], vid[v - NX], !inV);               // z edge
  }
  return { P, C, T };
}

// ── From the filming cameras: depth fusion ──
// The better way when the cameras are known (view.json `cams`): the splat is drawn from each filming camera as a depth
// map (where the view turns half opaque), and the maps are fused into one signed distance volume (TSDF): every view
// votes for where the surface is, and also for the space in front of it being empty, which carves floaters and haze
// away. The surface is where the fused distance crosses zero; each vertex takes the colour the views drew there.
// cams: [{ R, t, f, fy?, cx, cy, w, h }] (OpenCV world-to-camera, f and cx/cy in pixels of a w x h image).

// Each splat's 3D covariance (6 numbers: xx xy xz yy yz zz), and the splats to draw.
// Only the splats that are drawn, for the helpers (js/hands.js): each gets a copy, and a computer's scan has 900,000, mostly garden
export function onlyThese(s, ids) {
  const o = { n: ids.length };
  for (const [k, v] of Object.entries(s)) if (ArrayBuffer.isView(v)) { const w = v.length / s.n, t = o[k] = new v.constructor(w * ids.length); for (let j = 0; j < ids.length; j++) for (let c = 0; c < w; c++) t[w * j + c] = v[w * ids[j] + c]; }
  return { s: o, ids: Uint32Array.from(ids, (_, j) => j) };
}
export function covariances(s, ids) {
  const cov = new Float32Array(6 * ids.length);
  ids.forEach((i, k) => {
    const [w, x, y, z] = [s.rot[4 * i], s.rot[4 * i + 1], s.rot[4 * i + 2], s.rot[4 * i + 3]];
    const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
    const sc = [s.scale[3 * i] ** 2, s.scale[3 * i + 1] ** 2, s.scale[3 * i + 2] ** 2], at = (r, c) => R[3 * r] * sc[0] * R[3 * c] + R[3 * r + 1] * sc[1] * R[3 * c + 1] + R[3 * r + 2] * sc[2] * R[3 * c + 2];
    cov.set([at(0, 0), at(0, 1), at(0, 2), at(1, 1), at(1, 2), at(2, 2)], 6 * k);
  });
  return cov;
}

// The middle one of a's first n numbers (a is left in another order): a sort of 121 numbers a pixel was most of a phone scan's shape.
export function middle(a, n) {
  const k = n >> 1; let l = 0, r = n - 1;
  while (l < r) { const x = a[(l + r) >> 1]; let i = l, j = r; while (i <= j) { while (a[i] < x) i++; while (a[j] > x) j--; if (i <= j) { const t = a[i]; a[i++] = a[j]; a[j--] = t; } } if (k <= j) r = j; else if (k >= i) l = i; else break; }
  return a[k];
}
// A Gaussian blur of one channel (separable, sigma in px), the edges repeated.
export function blur1(src, w, h, s) {
  const r = Math.ceil(3 * s), k = Float64Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), ks = k.reduce((a, b) => a + b, 0), tmp = new Float32Array(w * h), out = new Float32Array(w * h), row = new Float64Array(w);
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) { let a = 0; if (x >= r && x < w - r) for (let i = 0, q = o + x - r; i <= 2 * r; i++) a += k[i] * src[q + i]; else for (let i = -r; i <= r; i++) a += k[i + r] * src[o + Math.min(w - 1, Math.max(0, x + i))]; tmp[o + x] = a / ks; } }
  for (let y = 0; y < h; y++) { row.fill(0); for (let i = -r; i <= r; i++) { const o = Math.min(h - 1, Math.max(0, y + i)) * w, g = k[i + r]; for (let x = 0; x < w; x++) row[x] += g * tmp[o + x]; } for (let x = 0, o = y * w; x < w; x++) out[o + x] = row[x] / ks; }
  return out;
}

let seen11 = new Float64Array(0);
// One view: { w, h, depth (0 where the view never turns half opaque), rgb } at width W, front-to-back alpha blending.
// opaque: the light left (transmittance) where depth is read; 0.5 is the median depth.
export function renderView(s, ids, cov, cam, W = 256, { opaque = 0.5, maxRad = W >> 1 } = {}) { // maxRad: drawn at most this far out. It was 32 px: a phone's splats are bigger than that (the back of the owner's head was a dozen of them, Splat 28), cut to squares with gaps between, which painted square patches. The shape keeps 32 (tsdfMesh): drawn whole, one stray big splat hid a sleeve from many views and tore it open (the same hoodie filmed again)
  const k = W / cam.w, w = W, h = Math.max(1, Math.round(cam.h * k)), fx = cam.f * k, fy = (cam.fy ?? cam.f) * k, cx = cam.cx * k, cy = cam.cy * k, R = cam.R, t = cam.t;
  // what is in view, 11 numbers each: as objects they took hundreds of MB a picture, in every helper (an iPhone ran out, 2026-12-30)
  if (seen11.length < 11 * ids.length) seen11 = new Float64Array(11 * ids.length); const V = seen11; let nv = 0;
  for (let n = 0; n < ids.length; n++) {
    const i = ids[n], X = s.pos[3 * i], Y = s.pos[3 * i + 1], Z = s.pos[3 * i + 2];
    const x = R[0] * X + R[1] * Y + R[2] * Z + t[0], y = R[3] * X + R[4] * Y + R[5] * Z + t[1], z = R[6] * X + R[7] * Y + R[8] * Z + t[2];
    if (z < 1e-3) continue;
    const u = fx * x / z + cx, v = fy * y / z + cy;
    // the splat's covariance as the camera sees it (W Σ Wᵀ), then on the picture (J ... Jᵀ, J the projection's Jacobian)
    const c0 = cov[6 * n], c1 = cov[6 * n + 1], c2 = cov[6 * n + 2], c3 = cov[6 * n + 3], c4 = cov[6 * n + 4], c5 = cov[6 * n + 5];
    const ax = R[0] * c0 + R[1] * c1 + R[2] * c2, ay = R[0] * c1 + R[1] * c3 + R[2] * c4, az = R[0] * c2 + R[1] * c4 + R[2] * c5, bx = R[3] * c0 + R[4] * c1 + R[5] * c2, by = R[3] * c1 + R[4] * c3 + R[5] * c4, bz = R[3] * c2 + R[4] * c4 + R[5] * c5;
    const sxx = ax * R[0] + ay * R[1] + az * R[2], sxy = ax * R[3] + ay * R[4] + az * R[5], sxz = ax * R[6] + ay * R[7] + az * R[8], syy = bx * R[3] + by * R[4] + bz * R[5], syz = bx * R[6] + by * R[7] + bz * R[8];
    const szz = (R[6] * c0 + R[7] * c1 + R[8] * c2) * R[6] + (R[6] * c1 + R[7] * c3 + R[8] * c4) * R[7] + (R[6] * c2 + R[7] * c4 + R[8] * c5) * R[8], xz = x / z, yz = y / z, gx = fx / z, gy = fy / z;
    const a = gx * gx * (sxx - 2 * xz * sxz + xz * xz * szz) + 0.3, bb = gx * gy * (sxy - yz * sxz - xz * syz + xz * yz * szz), c = gy * gy * (syy - 2 * yz * syz + yz * yz * szz) + 0.3, det = a * c - bb * bb;
    if (!(det > 0)) continue;
    const rad = Math.min(maxRad, Math.ceil(3 * Math.sqrt(Math.max(a, c))));
    if (u + rad < 0 || v + rad < 0 || u - rad >= w || v - rad >= h) continue;
    // how the splat's depth changes across it, per pixel: the camera-space covariance's depth given the sideways offset
    // (E[z | x, y] for a Gaussian). The centre's depth everywhere made a tilted splat a step, and a model's surface came
    // out dented all over (Gabe's jeans, 2026-12-03).
    const dd = sxx * syy - sxy * sxy, kx = dd > 0 ? (sxz * syy - syz * sxy) / dd : 0, ky = dd > 0 ? (syz * sxx - sxz * sxy) / dd : 0;
    const e = 11 * nv++; V[e] = i; V[e + 1] = z; V[e + 2] = u; V[e + 3] = v; V[e + 4] = c / det; V[e + 5] = -bb / det; V[e + 6] = a / det; V[e + 7] = rad; V[e + 8] = kx * z / fx; V[e + 9] = ky * z / fy; V[e + 10] = Math.sqrt(Math.max(0, szz));
  }
  const order = Uint32Array.from({ length: nv }, (_, k) => 11 * k).sort((p, q) => V[p + 1] - V[q + 1] || p - q), g = { i: 0, z: 0, u: 0, v: 0, ia: 0, ib: 0, ic: 0, rad: 0, gx: 0, gy: 0, zr: 0 };
  const T = new Float32Array(w * h).fill(1), depth = new Float32Array(w * h), rgb = new Float32Array(3 * w * h);
  for (const e of order) {
    g.i = V[e]; g.z = V[e + 1]; g.u = V[e + 2]; g.v = V[e + 3]; g.ia = V[e + 4]; g.ib = V[e + 5]; g.ic = V[e + 6]; g.rad = V[e + 7]; g.gx = V[e + 8]; g.gy = V[e + 9]; g.zr = V[e + 10];
    const o = s.alpha[g.i], r = s.rgb[3 * g.i], gg = s.rgb[3 * g.i + 1], bl = s.rgb[3 * g.i + 2], far = 2 * Math.log(255 * o); if (!(far > 0)) continue; // past `far` it is fainter than 1/255
    for (let py = Math.max(0, Math.floor(g.v - g.rad)); py <= Math.min(h - 1, Math.ceil(g.v + g.rad)); py++) {
      const dy = py + 0.5 - g.v;
      const m = -g.ib * dy / g.ia, q = m * m - (g.ic * dy * dy - far) / g.ia; if (q < 0) continue; const reach = Math.sqrt(q); // this row's part of the splat: most of the square round a long thin one is empty
      for (let px = Math.max(0, Math.floor(g.u - g.rad), Math.floor(g.u + m - reach - 0.5)), end = Math.min(w - 1, Math.ceil(g.u + g.rad), Math.ceil(g.u + m + reach)); px <= end; px++) {
        const p = py * w + px; if (T[p] < 0.004) continue;
        const dx = px + 0.5 - g.u, al = Math.min(0.99, o * Math.exp(-0.5 * (g.ia * dx * dx + 2 * g.ib * dx * dy + g.ic * dy * dy)));
        if (al < 1 / 255) continue;
        const wgt = al * T[p];
        rgb[3 * p] += wgt * r; rgb[3 * p + 1] += wgt * gg; rgb[3 * p + 2] += wgt * bl;
        if (T[p] > opaque && T[p] * (1 - al) <= opaque) depth[p] = g.z + Math.max(-3 * g.zr, Math.min(3 * g.zr, g.gx * dx + g.gy * dy)); // the median depth: where the view turns half opaque
        T[p] *= 1 - al;
      }
    }
  }
  for (let p = 0; p < w * h; p++) { const a = 1 - T[p]; if (a > 0.01) { rgb[3 * p] /= a; rgb[3 * p + 1] /= a; rgb[3 * p + 2] /= a; } }
  // haze (a pixel that never gets mostly opaque) has no depth: read at 30% opaque, faint floaters over Gabe's head became
  // a solid fin on his model (2026-12-03)
  if (opaque !== 0.5) for (let p = 0; p < w * h; p++) if (T[p] > 0.2) depth[p] = 0;
  return { w, h, depth, rgb, fx, fy, cx, cy, R, t, T };
}

// A camera narrowed to the window its picture of `pts` (3D points) fills, drawn `size` pixels on the long side there:
// a subject small in the frame still gets every pixel. Null when the points are behind it or off its picture.
export function windowed(cam, pts, size) {
  const { R, t } = cam, fy = cam.fy ?? cam.f; let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity, front = 0;
  for (const [X, Y, Z] of pts) {
    const z = R[6] * X + R[7] * Y + R[8] * Z + t[2]; if (z < 1e-3) continue;
    const u = cam.f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / z + cam.cx, v = fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / z + cam.cy;
    front++; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  if (front < pts.length / 2) return null;
  // Past the photo's own edge too: this is a drawing of the splat. Stopped there, a phone that cut the top of the hair off in most shots
  // left the space over the head in 1 to 4 views of 37, taken for solid because those few couldn't see into it: two wings on a flat
  // head, cut open at the grid's edge (the owner's Splat 28, 2026-12-22). What the photo holds keeps its pixels, up to 1.5x as many in all
  u0 -= 4; v0 -= 4; u1 += 4; v1 += 4;
  const inW = Math.min(cam.w, u1) - Math.max(0, u0), inH = Math.min(cam.h, v1) - Math.max(0, v0);
  if (inW < 16 || inH < 16) return null;
  const k = Math.min(size / Math.max(inW, inH), 1.5 * size / Math.max(u1 - u0, v1 - v0));
  return { R, t, f: cam.f * k, fy: fy * k, cx: (cam.cx - u0) * k, cy: (cam.cy - v0) * k, w: Math.ceil((u1 - u0) * k), h: Math.ceil((v1 - v0) * k), C: [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])) };
}

// The splat with the haze round a person's neck gone: a sparse splat (a phone's) keeps wall-coloured splats in the hollow between
// hair, neck and hood, where no view sees past them, and models came out with a grey lump there, painted on the neck too (the owner's
// Splat 28, 2026-12-22). They are the ones whose colour is what stands behind them in most of the views that see them. Only round the neck
// (0.3 to 2.4 of the head's radii under its middle): skin is close to a beige wall, and on the face it cut a line across an eye.
// head: { c, r } (thumb.js headOf); box: the person's (isolate.js modelBox). Nothing goes when over a third would: clothes in the wall's own colour.
export function clearNeck(s, cams, head, box, { near = 0.25, share = 0.6, from = 0.3 } = {}) {
  const u = norm(box.up), inside = insideOf(box), ids = [], rest = [], neck = [];
  for (let i = 0; i < s.n; i++) { if (s.alpha[i] <= 0.05) continue; const v = [0, 1, 2].map(a => s.pos[3 * i + a] - head.c[a]), h = -(v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / head.r, d = Math.hypot(...v) / head.r; if (!inside(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2])) rest.push(i); else { ids.push(i); if (h > from && h < 2.4 && d < 3) neck.push(i); } }
  if (neck.length < 20) return s;
  const cov = covariances(s, ids), rc = covariances(s, rest), sees = new Uint16Array(s.n), same = new Uint16Array(s.n), N = Math.min(24, cams.length), pts = neck.map(i => [s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]]);
  for (let q = 0; q < N; q++) {
    const c = windowed(cams[Math.round(q * (cams.length - 1) / Math.max(1, N - 1))], pts, 160); if (!c) continue;
    const m = renderView(s, ids, cov, c, c.w), bg = renderView(s, rest, rc, c, c.w), R = c.R;
    for (const i of neck) {
      const X = s.pos[3 * i], Y = s.pos[3 * i + 1], Z = s.pos[3 * i + 2], z = R[6] * X + R[7] * Y + R[8] * Z + c.t[2]; if (z < 1e-3) continue;
      const x = c.f * (R[0] * X + R[1] * Y + R[2] * Z + c.t[0]) / z + c.cx, y = c.fy * (R[3] * X + R[4] * Y + R[5] * Z + c.t[1]) / z + c.cy; if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
      const k = (y | 0) * m.w + (x | 0), d = m.depth[k]; if ((d && z > d + Math.max(s.scale[3 * i], s.scale[3 * i + 1], s.scale[3 * i + 2])) || bg.T[k] > 0.4) continue; // behind something, or nothing drawn behind it
      sees[i]++; if (Math.hypot(...[0, 1, 2].map(a => bg.rgb[3 * k + a] - s.rgb[3 * i + a])) < near) same[i]++;
    }
  }
  const gone = neck.filter(i => sees[i] >= 3 && same[i] >= share * sees[i]);
  if (!gone.length || gone.length > neck.length / 3) return s;
  const alpha = s.alpha.slice(); for (const i of gone) alpha[i] = 0; return { ...s, alpha };
}

// The splats of a person's shoes, for those that stick out past the trouser legs or stand under them: low, joined to the legs' footprint, and in patches of
// another colour than the ground round about has in patches as big. Near the ground only what's straight under the legs used to be kept, so toes went
// with the grass (the owner's white trainers and Gabe's tan ones, 2026-12-26). null when nothing tells them apart. bottom: the sole's height at a place, Infinity
// off the shoes. of: 1 theirs, 2 plainly so. toe: past the legs. like: how unlike the ground a colour is (under 2: it could be ground).
export function shoesOf(s, { c, up: u, r, plane, top }, no = null) {
  const H = top - plane, a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = norm([a[1]*u[2]-a[2]*u[1], a[2]*u[0]-a[0]*u[2], a[0]*u[1]-a[1]*u[0]]), z = [u[1]*x[2]-u[2]*x[1], u[2]*x[0]-u[0]*x[2], u[0]*x[1]-u[1]*x[0]];
  const g = 0.008 * H, M = 2 * Math.ceil(2.3 * r / g) + 5, N = M >> 1, key = (i, j) => (i + N) * M + j + N, around = [0, 1, -1, M, -M, M + 1, M - 1, 1 - M, -1 - M];
  const legs = new Set(), low = [], sum = new Map(), C = [0, 0, 0];
  for (let i = 0; i < s.n; i++) {
    if (s.alpha[i] < 0.3 || no?.[i]) continue; const v = [0, 1, 2].map(k => s.pos[3 * i + k] - c[k]), h = (dot(v, u) - plane) / H; if (h < -0.05 || h > 0.09) continue;
    const X = dot(v, x), Z = dot(v, z), d = Math.hypot(X, Z), k = key(Math.round(X / g), Math.round(Z / g)); if (d > 2.2 * r) continue;
    if (h > 0.05) { if (d < r) legs.add(k); continue; }
    for (let a = 0; a < 3; a++) C[a] = Math.min(1, Math.max(0, s.rgb[3 * i + a])); low.push(i, k);
    const e = sum.get(k); if (e) { e[0]++; for (let a = 0; a < 3; a++) e[a + 1] += C[a]; } else sum.set(k, [1, ...C]);
  }
  if (legs.size < 20) return null;
  // how far each place is from the legs' footprint
  const dist = new Float32Array(M * M).fill(1e3); for (const k of legs) dist[k] = 0;
  for (let p = 0; p < 2; p++) for (let q = 0; q < M * M; q++) { const k = p ? M * M - 1 - q : q, i = Math.floor(k / M), j = k % M, e = p ? 1 : -1; for (const [di, dj, w] of [[e, 0, 1], [0, e, 1], [e, e, 1.414], [e, -e, 1.414]]) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < M && b < M) dist[k] = Math.min(dist[k], dist[a * M + b] + w); } }
  // each place's colour, taken with its neighbours': two ways from grey, whatever the brightness (shade is darker, not another colour)
  const tone = k => { let n = 0, R = 0, G = 0, B = 0; for (const o of around) { const e = sum.get(k + o); if (e) { n += e[0]; R += e[1]; G += e[2]; B += e[3]; } } if (n < 3) return null; const t = (R + G + B) / n + 0.3; return [(R - G) / n / t, (B - (R + G) / 2) / n / t]; };
  const reach = 0.13 * H / g, far = 0.2 * H / g, ground = []; for (const k of sum.keys()) if (dist[k] > far) { const q = tone(k); if (q) ground.push(q); }
  if (ground.length < 1000) return null;
  const mid = a => ground.map(q => q[a]).sort((p, q) => p - q)[ground.length >> 1], m = [0, 1].map(mid), K = [[0, 0], [0, 0]]; let nk = 0;
  for (const q of ground) { if (Math.abs(q[0] - m[0]) + Math.abs(q[1] - m[1]) > 0.15) continue; nk++; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) K[a][b] += (q[a] - m[a]) * (q[b] - m[b]); }
  const p = K[0][0] / nk + 1e-4, q0 = K[0][1] / nk, w = K[1][1] / nk + 1e-4, D = p * w - q0 * q0; if (Math.max(p, w) > 0.02 ** 2) return null; // a floor of several colours (Thomas's boards) can't tell
  const from = t => { if (!t) return 0; const a = t[0] - m[0], b = t[1] - m[1]; return Math.sqrt((w * a * a - 2 * q0 * a * b + p * b * b) / D); }, odd = k => from(tone(k));
  const T = 3, shoe = new Set(); for (const k of sum.keys()) if (dist[k] < reach && odd(k) > T) shoe.add(k);
  const kept = new Set(), stack = [...shoe].filter(k => dist[k] <= 3); for (const k of stack) kept.add(k); while (stack.length) { const k = stack.pop(); for (const o of [...around, 2, -2, 2 * M, -2 * M]) if (shoe.has(k + o) && !kept.has(k + o)) { kept.add(k + o); stack.push(k + o); } }
  // at a shoe's edge the places hold some ground too: its splats go by their own colour there
  const like = (R, G, B) => { const t = R + G + B + 0.3; return from([(R - G) / t, (B - (R + G) / 2) / t]); }, own = i => like(...[0, 1, 2].map(a => Math.min(1, Math.max(0, s.rgb[3 * i + a]))));
  const of = new Uint8Array(s.n), at = []; let count = 0; for (let j = 0; j < low.length; j += 2) { const i = low[j], k = low[j + 1]; if (!kept.has(k) || (around.some(o => !kept.has(k + o)) && own(i) < 2)) continue; of[i] = 1; count++; if (own(i) < 3) continue; of[i] = 2; const v = [0, 1, 2].map(a => s.pos[3 * i + a] - c[a]); at.push([dot(v, x), dot(v, z), dot(v, u)]); }
  if (at.length < 60) return null;
  // the sole: how low the shoe goes within a hand's width of each place, as the grass hides its lower edge here and there
  const sole = new Map(), wide = 0.05 * H, solid = new Set([...kept, ...legs]);
  const bottom = (X, Z) => { const k = key(Math.round(X / g), Math.round(Z / g)); if (dist[k] > 1 && !around.some(o => solid.has(k + o))) return Infinity; let b = sole.get(k); if (b === undefined) { const L = at.filter(q => (q[0] - X) ** 2 + (q[1] - Z) ** 2 < wide * wide).map(q => q[2]); sole.set(k, b = L.length < 8 ? Infinity : pct(L, 0.1)); } return b; };
  return { of, count, floor: pct(at.map(q => q[2]), 0.01), like, toe: (X, Y, Z) => { const v = [X - c[0], Y - c[1], Z - c[2]]; return dist[key(Math.round(dot(v, x) / g), Math.round(dot(v, z) / g))] > 1.5; }, bottom: (X, Y, Z) => { const v = [X - c[0], Y - c[1], Z - c[2]]; return bottom(dot(v, x), dot(v, z)); } };
}

// The main colours of a person's shoes: what's 2 to 6% of their height up, straight under the legs.
export function shoeColours(s, { c, up: u, r, plane, top }, mat = []) { // mat: hues of what they stand on, and -1 for its black creases
  const H = top - plane, g = 0.02 * H, a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = norm([a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]]), z = [u[1] * x[2] - u[2] * x[1], u[2] * x[0] - u[0] * x[2], u[0] * x[1] - u[1] * x[0]];
  const legs = new Set(), low = []; for (let i = 0; i < s.n; i++) {
    if (s.alpha[i] < 0.3) continue; const v = [s.pos[3 * i] - c[0], s.pos[3 * i + 1] - c[1], s.pos[3 * i + 2] - c[2]], h = (dot(v, u) - plane) / H; if (h < 0.02 || h > 0.2) continue;
    const X = dot(v, x), Z = dot(v, z), k = `${Math.round(X / g)},${Math.round(Z / g)}`; if (Math.hypot(X, Z) > r) continue; if (h > 0.1) legs.add(k); else if (h < 0.06 && !mat.includes(hueOf(s.rgb[3 * i], s.rgb[3 * i + 1], s.rgb[3 * i + 2]))) low.push([i, k]);
  }
  const n = new Map(); let all = 0; for (const [i, k] of low) if (legs.has(k)) { const q = [0, 1, 2].map(a => Math.round(20 * s.rgb[3 * i + a])).join(); n.set(q, (n.get(q) || 0) + 1); all++; }
  return all < 30 ? [] : [...n].filter(([, m]) => m > 0.01 * all).map(([q]) => q.split(',').map(v => v / 20));
}

// A colour's hue, in steps of 5% of its brightness; -1 near black, which has none.
export const hueOf = (R, G, B) => { const t = R + G + B; return t < 0.3 ? -1 : Math.round(20 * R / t) * 32 + Math.round(20 * G / t); };
// What a person stands on, if it isn't the ground: a cushion or a mat: { of (1 for each of its splats), hues }, or null. Known by hues common on the ground a
// little way from the legs and rare further out, so grass, floors and shoes never count; hues the legs have don't either. The owner's mother
// stood on a cushion that bent up behind her heel, over the height floors are told from shoes at, and her model had it on (2026-12-24).
export function standsOn(s, { c, up: u, r, plane, top }) {
  if (plane == null || !(top > plane)) return null;
  const H = top - plane, a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = norm([a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]]), z = [u[1] * x[2] - u[2] * x[1], u[2] * x[0] - u[0] * x[2], u[0] * x[1] - u[1] * x[0]];
  const low = [], legs = new Map(), g = 0.02; // the legs' footprint, in cells of 2% of the height
  const hue = i => hueOf(s.rgb[3 * i], s.rgb[3 * i + 1], s.rgb[3 * i + 2]);
  for (let i = 0; i < s.n; i++) {
    if (s.alpha[i] < 0.02) continue;
    const v = [s.pos[3 * i] - c[0], s.pos[3 * i + 1] - c[1], s.pos[3 * i + 2] - c[2]], h = (dot(v, u) - plane) / H, X = dot(v, x) / H, Z = dot(v, z) / H, d = Math.hypot(X, Z);
    if (h < 0.12 && h > -0.05 && d < 0.8) low.push([i, h, X, Z, hue(i), s.alpha[i] > 0.3]);
    if (h > 0.1 && h < 0.2 && d < r / H && s.alpha[i] > 0.3) legs.set(`${Math.round(X / g)},${Math.round(Z / g)}`, [X, Z]);
  }
  const L = [...legs.values()]; if (L.length < 5) return null;
  // by the area each covers, not how many: a computer's scan has thousands of specks of grass for each big splat of a cushion
  const area = i => { const q = [0, 1, 2].map(a => Math.min(0.02 * H, s.scale[3 * i + a])).sort((a, b) => b - a); return q[0] * q[1]; }; let seen = 0, away = 0;
  const near = new Map(), far = new Map(), own = new Map(), add = (m, k, w) => m.set(k, (m.get(k) || 0) + w); let nn = 0, nf = 0, no = 0;
  for (const [i, h, X, Z, k, solid] of low) {
    if (!solid) continue; const w = area(i); let d = 9; for (const [lx, lz] of L) d = Math.min(d, Math.hypot(X - lx, Z - lz));
    if (h > 0.06) { if (d < 0.03) { no += w; add(own, k, w); } } else if (d > 0.1 && d < 0.22) { nn += w; seen++; add(near, k, w); } else if (d > 0.3) { nf += w; away++; add(far, k, w); }
  }
  if (seen < 100 || away < 100) return null;
  const around = (m, k) => { let q = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) q += m.get(k + 32 * a + b) || 0; return q; }; // a hue and those next to it
  const rarer = k => around(near, k) / nn > 10 * around(far, k) / nf, mat = new Set(), worn = new Set(); let share = 0; // worn: hues the trousers have too
  for (const [k, m] of near) if (k >= 0 && m / nn > 0.002 && rarer(k)) { mat.add(k); share += m / nn; }
  if (share < 0.05) return null; // the cushion: 10% or more; grass in a person's shade, a little off the rest: 2% at most (55 other people's scans)
  for (const k of mat) for (const d of [-33, -32, -31, -1, 1, 31, 32, 33]) if (near.has(k + d) && k + d >= 0 && rarer(k + d)) mat.add(k + d); // and its rarer shades
  for (const k of mat) if (around(own, k) >= 0.03 * no) worn.add(k);
  // a hue the trousers have too is only taken clear of them: a trouser leg flares by less than 2% of the height
  const beside = (X, Z) => L.some(([lx, lz]) => Math.hypot(X - lx, Z - lz) < 0.02), out = new Uint8Array(s.n);
  for (const [i, , X, Z, k] of low) if (mat.has(k) && !(worn.has(k) && beside(X, Z))) out[i] = 1;
  // what sits mostly in it goes too: its black creases and shadows left a lump on a heel
  const cells = new Map(), at = (i, d) => [0, 1, 2].map(a => Math.floor(s.pos[3 * i + a] / (0.01 * H)) + d[a]).join(), round = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) round.push([a, b, e]);
  for (const [i, , , , , solid] of low) if (solid) { const k = at(i, [0, 0, 0]), q = cells.get(k) || [0, 0], w = area(i); q[0] += w; if (out[i]) q[1] += w; cells.set(k, q); }
  const more = []; for (const [i, h] of low) { if (out[i] || h < 0) continue; let all = 0, its = 0; for (const d of round) { const q = cells.get(at(i, d)); if (q) { all += q[0]; its += q[1]; } } if (its > 0.5 * all) more.push(i); }
  for (const i of more) out[i] = 1;
  return { of: out, all: [...mat], hues: [...mat].filter(k => !worn.has(k)) };
}

// Builds a rounded, flat-bottomed sole from each person's own visible shoe footprint where grass hid the lower shoe.
// Uses a 2D Chamfer distance transform perpendicular to `up` so the bottom rim curves inward smoothly instead of
// dropping as a vertical brick platform, and joins flush at the visible grass line. Never alters !grass scans.
export function roundGrassSoles({ field, src, NX, NY, NZ, lo, h, tau, u, c, top, bottom, H, round }) {
  const NXY = NX * NY, ref = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const a = norm([ref[1] * u[2] - ref[2] * u[1], ref[2] * u[0] - ref[0] * u[2], ref[0] * u[1] - ref[1] * u[0]]);
  const b = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]];
  const hits = [];
  let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
  for (let zi = 0; zi < NZ; zi++) for (let yi = 0; yi < NY; yi++) for (let xi = 0; xi < NX; xi++) {
    const k = xi + yi * NX + zi * NXY;
    if (!(src[k] > 0)) continue;
    const X = lo[0] + xi * h, Y = lo[1] + yi * h, Z = lo[2] + zi * h;
    const dx = X - c[0], dy = Y - c[1], dz = Z - c[2];
    const hv = dx * u[0] + dy * u[1] + dz * u[2];
    if (hv > top || hv < bottom - tau || !round(X, Y, Z)) continue;
    const pa = dx * a[0] + dy * a[1] + dz * a[2], pb = dx * b[0] + dy * b[1] + dz * b[2];
    if (pa < minA) minA = pa; if (pa > maxA) maxA = pa;
    if (pb < minB) minB = pb; if (pb > maxB) maxB = pb;
    hits.push(pa, pb, hv);
  }
  if (!hits.length) return;
  minA -= 2 * h; minB -= 2 * h;
  const na = Math.ceil((maxA + 2 * h - minA) / h) + 1, nb = Math.ceil((maxB + 2 * h - minB) / h) + 1;
  const topAt = new Float32Array(na * nb).fill(-Infinity);
  for (let i = 0; i < hits.length; i += 3) {
    const ia = Math.round((hits[i] - minA) / h), ib = Math.round((hits[i + 1] - minB) / h);
    if (ia >= 0 && ia < na && ib >= 0 && ib < nb) {
      const idx = ib * na + ia;
      if (hits[i + 2] > topAt[idx]) topAt[idx] = hits[i + 2];
    }
  }
  // 2-pass Chamfer distance from outside the person's own shoe footprint
  const dist = new Float32Array(na * nb), diag = Math.SQRT2 * h;
  for (let i = 0; i < dist.length; i++) dist[i] = topAt[i] > -Infinity ? 1e9 : 0;
  for (let ib = 0; ib < nb; ib++) for (let ia = 0; ia < na; ia++) {
    const idx = ib * na + ia; let d = dist[idx]; if (!d) continue;
    if (ia > 0) d = Math.min(d, dist[idx - 1] + h);
    if (ib > 0) { d = Math.min(d, dist[idx - na] + h); if (ia > 0) d = Math.min(d, dist[idx - na - 1] + diag); if (ia < na - 1) d = Math.min(d, dist[idx - na + 1] + diag); }
    dist[idx] = d;
  }
  for (let ib = nb - 1; ib >= 0; ib--) for (let ia = na - 1; ia >= 0; ia--) {
    const idx = ib * na + ia; let d = dist[idx]; if (!d) continue;
    if (ia < na - 1) d = Math.min(d, dist[idx + 1] + h);
    if (ib < nb - 1) { d = Math.min(d, dist[idx + na] + h); if (ia < na - 1) d = Math.min(d, dist[idx + na + 1] + diag); if (ia > 0) d = Math.min(d, dist[idx + na - 1] + diag); }
    dist[idx] = d;
  }
  const maxBevel = 0.012 * H;
  for (let zi = 0; zi < NZ; zi++) for (let yi = 0; yi < NY; yi++) for (let xi = 0; xi < NX; xi++) {
    const k = xi + yi * NX + zi * NXY, X = lo[0] + xi * h, Y = lo[1] + yi * h, Z = lo[2] + zi * h;
    const dx = X - c[0], dy = Y - c[1], dz = Z - c[2];
    const hv = dx * u[0] + dy * u[1] + dz * u[2];
    if (hv > top || !round(X, Y, Z)) continue;
    const flat = Math.max(-tau, Math.min(tau, hv - bottom));
    const fa = (dx * a[0] + dy * a[1] + dz * a[2] - minA) / h, fb = (dx * b[0] + dy * b[1] + dz * b[2] - minB) / h;
    const ia = Math.round(fa), ib = Math.round(fb);
    if (ia < 0 || ia >= na || ib < 0 || ib >= nb) { if (src[k] > 0 && flat < field[k]) field[k] = flat; continue; }
    const idx = ib * na + ia, tH = topAt[idx];
    if (!(tH > -Infinity)) { if (src[k] > 0 && flat < field[k]) field[k] = flat; continue; }
    if (hv > tH) continue;
    const a0 = Math.max(0, Math.min(na - 2, Math.floor(fa))), b0 = Math.max(0, Math.min(nb - 2, Math.floor(fb)));
    const sa = Math.max(0, Math.min(1, fa - a0)), sb = Math.max(0, Math.min(1, fb - b0));
    const d00 = dist[b0 * na + a0], d10 = dist[b0 * na + a0 + 1], d01 = dist[(b0 + 1) * na + a0], d11 = dist[(b0 + 1) * na + a0 + 1];
    const smoothDist = (d00 * (1 - sa) + d10 * sa) * (1 - sb) + (d01 * (1 - sa) + d11 * sa) * sb;
    const span = Math.max(h * 1.5, tH - bottom), t = Math.max(0, Math.min(1, (hv - bottom) / span));
    const q = t < 0.5 ? (0.5 - t) / 0.5 : 0;
    const bevel = Math.min(maxBevel, 0.35 * span);
    const inset = bevel * (1 - Math.sqrt(Math.max(0, 1 - q * q)));
    const edge = smoothDist - 0.5 * h - inset;
    const soleD = Math.max(-tau, Math.min(tau, Math.min(hv - bottom, edge)));
    if (src[k] > 0) { if (soleD < field[k]) field[k] = soleD; }
    else if (hv >= bottom - tau) field[k] = soleD;
  }
}

// { positions, colors, indices } from the splat and its filming cameras. res: cells along the longest side; views: how
// many cameras (spread through the list) are drawn; box: the subject's box (view.json), to fuse the subject alone.
// Each camera is narrowed to where the subject is in its picture and drawn imgW pixels across there (whole frames at
// 256 px gave a shoe about 90 px of depth: a blob, 2026-12-03).
// Since 2026-12-05 a finer grid (260 cells, was 200) and 12 smoothing passes (was 8): fewer lumps, folds show. Depth read as
// each pixel's opacity-weighted mean was steadier still, but sat behind the surface the face photo is matched to and tore
// the user's face apart; left out.
export function* tsdfSteps(s, cams, { box = null, up = null, floorPlane = null, grass = false, soles = null, /* where a lugged sole is built: js/shoe.js */ seat = false, /* what they sit on taken off: js/seat.js */ res = 260, views = 40, imgW = 512, smooth = 12, fine = null, clean = 2, close = 2, opaque = 0.7, post = null, cachedMaps = null, onMaps = null, onProgress = () => {} } = {}) {
  // Feet: the box's floor sits twice the floor's thickness above it, which cut the shoes off below Gabe's jeans
  // (2026-12-04). With the floor's own height known (box.plane), the cut goes a centimetre above it instead, and near
  // the floor only splats unlike the floor around the person are kept (shoes, socks), not the floor itself.
  let feetBox = box, floorRGB = null, nearFloor = -Infinity, soil = null, grassTop = null; // floorRGB: the floor's main colours; soil: under the grass
  if (box?.plane != null && box.floor != null && box.top > box.plane) {
    const H = box.top - box.plane, u = box.up, c = box.c, rows = [], deep = [];
    feetBox = { ...box, floor: box.plane + 0.006 * H }; nearFloor = box.plane + 0.03 * H;
    for (let i = 0; i < s.n; i++) {
      if (s.alpha[i] < 0.3) continue;
      const v = [s.pos[3 * i] - c[0], s.pos[3 * i + 1] - c[1], s.pos[3 * i + 2] - c[2]], h = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
      const r = Math.hypot(v[0] - u[0] * h, v[1] - u[1] * h, v[2] - u[2] * h), ring = r > box.r && r < 2 * box.r;
      if (ring && Math.abs(h - box.plane) < 0.08 * H) deep.push(h);
      if (Math.abs(h - box.plane) > 0.02 * H) continue;
      if (ring) rows.push(i);
    }
    // the bottom of the ground round the subject: a floor's own height, but grass is a layer (Gabe's: 2.4% of the height under
    // the plane to 3.3% over it), and shoes stand on the soil under it
    if (deep.length >= 50) { soil = Math.min(box.plane, pct(deep, 0.1)); grassTop = Math.max(box.plane, pct(deep, 0.95)); }
    // the floor's main colours (a floor is rarely one colour: wood grain, a rug's pattern): 6 centres, k-means
    if (rows.length >= 50) {
      const pick = rows.filter((_, k) => k % Math.max(1, Math.floor(rows.length / 3000)) === 0);
      floorRGB = Array.from({ length: 6 }, (_, k) => { const i = pick[Math.floor((k + 0.5) * pick.length / 6)]; return [s.rgb[3 * i], s.rgb[3 * i + 1], s.rgb[3 * i + 2]]; });
      for (let it = 0; it < 8; it++) {
        const sum = floorRGB.map(() => [0, 0, 0, 0]);
        for (const i of pick) { let b = 0, bd = Infinity; floorRGB.forEach((c, k) => { const d = (s.rgb[3 * i] - c[0]) ** 2 + (s.rgb[3 * i + 1] - c[1]) ** 2 + (s.rgb[3 * i + 2] - c[2]) ** 2; if (d < bd) { bd = d; b = k; } }); for (let a = 0; a < 3; a++) sum[b][a] += s.rgb[3 * i + a]; sum[b][3]++; }
        floorRGB = floorRGB.map((c, k) => (sum[k][3] ? sum[k].slice(0, 3).map(v => v / sum[k][3]) : c));
      }
    }
  }
  // Arms: the box's footprint comes from the camera solve's points, which hold the body, not hands held out; it cut
  // Gabe's and Nick's forearms off at the elbow (2026-12-05). Wide enough for arms straight out (a T-pose spans the
  // person's height): what else that lets in is carved by the views or dropped as a loose piece.
  // Top: the box's top is the subject's points' 99th percentile (a margin of stray points above it is left out), which
  // leaves the crown of the hair, or a cap, just over it, and it was cut off flat (the user's head and Hank's cap in
  // their 3D models, 2026-12-08). Room above it, 8% of the height; anything loose up there goes with the loose pieces.
  if (feetBox) { const H = feetBox.top - (feetBox.plane ?? feetBox.floor ?? feetBox.top - 2 * feetBox.r); feetBox = { ...feetBox, r: Math.max(feetBox.r, 0.5 * H), top: feetBox.top + 0.08 * H }; }
  let inside = null; const ids = [];
  // and near the floor, only what stands under the subject itself: under something solid a little higher up (the
  // subject's footprint). Floor around a sneaker's sole came out as a ragged ring with the lower cut (2026-12-04).
  let underSubject = null;
  if (box?.plane != null && box.floor != null && box.top > box.plane) {
    const H = box.top - box.plane, u = box.up, c = box.c, a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e1 = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]], l1 = Math.hypot(...e1) || 1; for (let k = 0; k < 3; k++) e1[k] /= l1;
    const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]], cell = 0.012 * H, foot = new Set();
    const at = i => { const v = [s.pos[3 * i] - c[0], s.pos[3 * i + 1] - c[1], s.pos[3 * i + 2] - c[2]]; return [v[0] * u[0] + v[1] * u[1] + v[2] * u[2], v[0] * e1[0] + v[1] * e1[1] + v[2] * e1[2], v[0] * e2[0] + v[1] * e2[1] + v[2] * e2[2]]; };
    for (let i = 0; i < s.n; i++) { if (s.alpha[i] < 0.3) continue; const [h, x, y] = at(i); if (h > box.plane + 0.03 * H && h < box.plane + 0.08 * H) foot.add(`${Math.floor(x / cell)},${Math.floor(y / cell)}`); }
    if (foot.size > 20) underSubject = i => { const [h, x, y] = at(i); if (h >= nearFloor) return true; const gx = Math.floor(x / cell), gy = Math.floor(y / cell); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (foot.has(`${gx + dx},${gy + dy}`)) return true; return false; };
  }
  const mat = fine && box ? standsOn(s, box) : null; // fine: a person
  // a person's shoes can be the floor's colour, and went with it (pale trainers on a pale mat, 2026-12-24): what's nearer the colours right under the legs stays
  const shoes = fine && floorRGB && box ? shoeColours(s, box, mat ? [-1, ...mat.all] : []) : [], off = (i, c) => Math.hypot(s.rgb[3 * i] - c[0], s.rgb[3 * i + 1] - c[1], s.rgb[3 * i + 2] - c[2]);
  let worn = fine && box && !mat && underSubject ? shoesOf(s, box) : null; const floor0 = feetBox?.floor;
  const high = i => (s.pos[3 * i] - box.c[0]) * box.up[0] + (s.pos[3 * i + 1] - box.c[1]) * box.up[1] + (s.pos[3 * i + 2] - box.c[2]) * box.up[2];
  const ground = i => {
    if (underSubject && !underSubject(i)) return true;
    if (!floorRGB || high(i) >= nearFloor) return false; const d = Math.min(...floorRGB.map(c => off(i, c)));
    return d < 0.1 && !shoes.some(c => off(i, c) < d);
  };
  // shoes that are whole without it stay as they are (the owner's trainers on paving lost 4% of their splats, three pairs in grass 37 to 47%)
  const unlike = worn?.like; // how far a colour is from the ground's
  if (worn) { let n = 0, lost = 0; for (let i = 0; i < s.n; i++) if (worn.of[i] === 2) { n++; if (high(i) < floor0 || ground(i)) lost++; } if (lost < 0.25 * n) worn = null; }
  if (worn) feetBox.floor = Math.min(floor0, worn.floor);
  const floorLike = i => (mat?.of[i] ? true : worn?.of[i] ? false : worn && high(i) < floor0 ? true : ground(i));
  inside = feetBox ? insideOf(feetBox) : null;
  for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.02 && (!inside || inside(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2])) && !floorLike(i)) ids.push(i);
  if (ids.length < 50) throw new Error('Too few splats to make a mesh from');
  // the grid: the middle 98% of the solid splats, plus a margin
  // Whole scene (no box): keep splats near the filmed area so distant background/sky splats don't blow up the voxel grid.
  let sceneIds = ids;
  if (!box && cams.length) {
    const Cs = cams.map(c => { const R = c.R, t = c.t; return [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])); });
    const cm = [0, 1, 2].map(a => Cs.reduce((acc, c) => acc + c[a], 0) / Cs.length);
    const cr = Math.max(1e-3, pct(Cs.map(c => Math.hypot(c[0] - cm[0], c[1] - cm[1], c[2] - cm[2])), 0.9));
    const u = up ? norm(up) : null;
    const near = ids.filter(i => {
      const px = s.pos[3 * i], py = s.pos[3 * i + 1], pz = s.pos[3 * i + 2];
      if (Math.hypot(px - cm[0], py - cm[1], pz - cm[2]) > 3.5 * cr) return false;
      if (u && floorPlane != null && px * u[0] + py * u[1] + pz * u[2] < floorPlane - 0.04 * cr) return false;
      return true;
    });
    if (near.length >= 200) sceneIds = near;
  }
  const solid = sceneIds.filter(i => s.alpha[i] > 0.3);
  const qLo = box ? 0.01 : 0.03, qHi = box ? 0.99 : 0.97;
  const lo = [0, 1, 2].map(a => pct(solid.map(i => s.pos[3 * i + a]), qLo)), hi = [0, 1, 2].map(a => pct(solid.map(i => s.pos[3 * i + a]), qHi));
  let maps = cachedMaps;
  if (!maps) {
    const corners = Array.from({ length: 8 }, (_, c) => [0, 1, 2].map(a => ((c >> a) & 1 ? hi[a] + 0.08 * (hi[a] - lo[a]) : lo[a] - 0.08 * (hi[a] - lo[a])))); // 0.08: the room over the box's top (feetBox)
    const cov = covariances(s, sceneIds);
    const fullView = c => { const k = imgW / Math.max(c.w, c.h), R = c.R, t = c.t; return { R, t, f: c.f * k, fy: (c.fy ?? c.f) * k, cx: c.cx * k, cy: c.cy * k, w: Math.ceil(c.w * k), h: Math.ceil(c.h * k), C: [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])) }; };
    const all = box ? cams.map(c => windowed(c, corners, imgW)).filter(Boolean) : cams.map(fullView);
    const pick = all.length <= views ? all : Array.from({ length: views }, (_, k) => all[Math.round(k * (all.length - 1) / (views - 1))]);
    if (pick.length < 4) throw new Error('Too few cameras see the subject to make a mesh');
    maps = yield { fn: 'depthView', shared: { ...onlyThese(s, sceneIds), cov, opaque, clean }, jobs: pick, each: k => onProgress(0.5 * k / pick.length) };
    onMaps?.(maps);
  } else { onProgress(0.5); }
  const ext0 = Math.max(...hi.map((v, a) => v - lo[a])), h = 1.2 * ext0 / res, tau = 3 * h, pad = 0.1 * ext0 + 3 * h;
  for (let a = 0; a < 3; a++) { lo[a] -= pad; hi[a] += pad; }
  const NX = Math.ceil((hi[0] - lo[0]) / h) + 1, NY = Math.ceil((hi[1] - lo[1]) / h) + 1, NZ = Math.ceil((hi[2] - lo[2]) / h) + 1, NXY = NX * NY;
  const field = new Float32Array(NX * NY * NZ), seenThrough = new Uint8Array(NX * NY * NZ), thick = Math.ceil(NZ / 12), slabs = Array.from({ length: Math.ceil(NZ / thick) }, (_, k) => [k * thick, Math.min(NZ, (k + 1) * thick)]);
  const shared = { maps: maps.map(({ R, t, fx, fy, cx, cy, w, h, depth }) => ({ R, t, fx, fy, cx, cy, w, h, depth })), box: feetBox, solid: !!box, NX, NY, NZ, lo, h, tau };
  (yield { fn: 'fuseSlab', last: true, shared, jobs: slabs, each: k => onProgress(0.5 + 0.35 * k / slabs.length) }).forEach((r, k) => { field.set(r.field, slabs[k][0] * NXY); seenThrough.set(r.seen, slabs[k][0] * NXY); });
  const TT = [performance.now()], tk = n => { TT.push(n + ' ' + (performance.now() - TT[0] | 0)); };
  // Closed: the solid grown by `close` cells and shrunk back (a max then a min over a ball), which fills pits narrower
  // than that: a model to print should be solid, and pits from thin spots in the splat covered Gabe's legs and back
  // (2026-12-03). A box left square marks and a blur cost the clothes' folds. Then anything two views saw straight
  // through (outside the subject's outline) is empty again: the closing had bridged the gap between Gabe's legs and the
  // texture painted the wall behind him there.
  if (close > 0) {
    const ball = []; for (let k = -close; k <= close; k++) for (let j = -close; j <= close; j++) for (let i = -close; i <= close; i++) if (i * i + j * j + k * k <= close * close + 0.5) ball.push(i + j * NX + k * NXY);
    for (const op of [Math.max, Math.min]) {
      const src = field.slice();
      for (let zi = close; zi < NZ - close; zi++) for (let yi = close; yi < NY - close; yi++) for (let xi = close; xi < NX - close; xi++) {
        const c = xi + yi * NX + zi * NXY; let v = src[c];
        if (op === Math.max) for (let q = 0; q < ball.length; q++) { const x = src[c + ball[q]]; if (x > v) v = x; } else for (let q = 0; q < ball.length; q++) { const x = src[c + ball[q]]; if (x < v) v = x; }
        field[c] = v;
      }
    }
    for (let c = 0; c < field.length; c++) if (seenThrough[c] >= 2 && field[c] > 0) field[c] = -tau;
  }
  // under the shoes the solid ends at their soles, and at the floor's height anywhere else; what toes cover is solid down to there, as the
  // grass hides their sides (Gabe's were thin flaps); under the legs too it gave trainers with their soles in full view a skirt
  const filled = new Set();
  if (worn && !grass) { const { c, up: u } = box, to = Math.max(floor0, box.plane + 0.05 * (box.top - box.plane)), src = field.slice(), steps = Math.ceil((to - feetBox.floor) / h) + 1;
    const at = (X, Y, Z) => { const xi = Math.round((X - lo[0]) / h), yi = Math.round((Y - lo[1]) / h), zi = Math.round((Z - lo[2]) / h); return xi < 0 || yi < 0 || zi < 0 || xi >= NX || yi >= NY || zi >= NZ ? -tau : src[xi + yi * NX + zi * NXY]; };
    for (let zi = 0; zi < NZ; zi++) for (let yi = 0; yi < NY; yi++) for (let xi = 0; xi < NX; xi++) {
      const k = xi + yi * NX + zi * NXY, X = lo[0] + xi * h, Y = lo[1] + yi * h, Z = lo[2] + zi * h, hv = (X - c[0]) * u[0] + (Y - c[1]) * u[1] + (Z - c[2]) * u[2]; if (hv > to || hv < feetBox.floor - tau) continue;
      const b = worn.bottom(X, Y, Z); let v = src[k]; if (b !== Infinity && worn.toe(X, Y, Z)) for (let j = 1; j <= steps && hv + j * h <= to; j++) v = Math.max(v, at(X + j * h * u[0], Y + j * h * u[1], Z + j * h * u[2]));
      field[k] = Math.max(-tau, Math.min(v, hv - (b === Infinity ? floor0 : b))); if (field[k] > 0 && src[k] <= 0) filled.add(k);
    } }
  // post: changes to the solid before its surface is made (js/print.js: thin parts, hollow, stand), its report kept
  // Standing on grass: the grass hid the sides of Gabe's shoes in every frame, so the splat holds only their tops and toes
  // between the jeans and the grass, and the model had thin flat toes (the owner, 2026-12-22). A shoe is solid to the
  // ground: anything solid in the bottom 5% of the height is filled straight down to the bottom of the grass (`soil`) under it.
  // Only when asked (the model page's "Shoes in grass"): no measure of the splat told Gabe's hidden shoes from feet that
  // came out whole (Thomas indoors, Nick on short grass, the sneaker), and on those it made blocks reaching under the floor.
  let grassLine = null; // where the grass came up to: what's built under it is painted from the shoe above (js/texture.js)
  if (grass && box?.plane != null && box.top > box.plane && up) {
    const H = box.top - box.plane, u = norm(box.up), c = box.c, top = box.plane + 0.05 * H, bottom = Math.min(feetBox.floor, soil ?? Infinity), src = field.slice(), round = insideOf({ ...feetBox, floor: null });
    if (soles) {
      // Hand-placed soles (js/shoe.js) replace the lower shoe right after this, so keep the straight base fill for them.
      const steps = Math.ceil((top - bottom) / h) + 1;
      const at = (X, Y, Z) => { const xi = Math.round((X - lo[0]) / h), yi = Math.round((Y - lo[1]) / h), zi = Math.round((Z - lo[2]) / h); return xi < 0 || yi < 0 || zi < 0 || xi >= NX || yi >= NY || zi >= NZ ? -1 : src[xi + yi * NX + zi * NXY]; };
      for (let zi = 0; zi < NZ; zi++) for (let yi = 0; yi < NY; yi++) for (let xi = 0; xi < NX; xi++) {
        const k = xi + yi * NX + zi * NXY, X = lo[0] + xi * h, Y = lo[1] + yi * h, Z = lo[2] + zi * h, hv = (X - c[0]) * u[0] + (Y - c[1]) * u[1] + (Z - c[2]) * u[2];
        if (hv > top || !round(X, Y, Z)) continue; const flat = Math.max(-tau, Math.min(tau, hv - bottom));
        if (src[k] > 0) { if (flat < field[k]) field[k] = flat; continue; } if (hv < bottom - tau) continue;
        for (let j = 1; j <= steps && hv + j * h <= top; j++) if (at(X + j * h * u[0], Y + j * h * u[1], Z + j * h * u[2]) > 0) { field[k] = flat; break; }
      }
    } else {
      roundGrassSoles({ field, src, NX, NY, NZ, lo, h, tau, u, c, top, bottom, H, round });
    }
    if (grassTop != null) { const at = grassTop + c[0] * u[0] + c[1] * u[1] + c[2] * u[2]; grassLine = { up: u, at, rim: at + 0.03 * H, unlike }; }
  }
  const sat = seat && box?.up ? takeSeat({ field, NX, NY, NZ, lo, h }, box.up, grass) : null;
  tk('close');
  if (soles) addSoles({ field, NX, NY, NZ, lo, h }, soles, norm(box.up), !!post);
  const postReport = post ? post({ field, NX, NY, NZ, lo, h }) : null;
  if (soles && post) {
    addSoles({ field, NX, NY, NZ, lo, h }, soles, norm(box.up), false, true);
    // their lugs met along single edges, which prints refuse: the figurine page wouldn't take the order (2026-12-29)
    const S = new Uint8Array(field.length); for (let i = 0; i < S.length; i++) S[i] = field[i] > 0 ? 1 : 0;
    if (wellComposed(S, NX, NY, NZ)) for (let i = 0; i < S.length; i++) if (S[i] && !(field[i] > 0)) field[i] = 0.2 * h;
  }
  tk('post');
  const { P, T } = surfaceNets(field, NX, NY, NZ, lo, h, 0, () => [0, 0, 0]); tk('nets');
  const piece = largestPiece({ positions: Float32Array.from(P), colors: new Float32Array(P.length), indices: Uint32Array.from(T) });
  // fine: { top, passes }: the top `top` of the subject's height (a person's head and hood) gets only `passes` smoothing passes and
  // the rest all `smooth`, blended over 4% of the height. On the whole body the finer grid made a camo print's colours into bumps
  // (the splat's depth wobbles where a print changes colour), while the head needs it for hair (the user's figurine, 2026-12-19).
  tk('piece');
  if (fine && up && smooth > fine.passes) {
    const on = soles && soleShade(soles, norm(box.up)), P0 = piece.positions, built = on && new Float32Array(P0.length / 3).map((_, i) => (on(P0[3 * i], P0[3 * i + 1], P0[3 * i + 2]) == null ? 1 : 0)); // a built sole's blocks keep their edges
    taubin(piece, fine.passes, 0.5, -0.53, built);
    const P2 = piece.positions, nv = P2.length / 3, H = new Float32Array(nv); for (let i = 0; i < nv; i++) H[i] = P2[3 * i] * up[0] + P2[3 * i + 1] * up[1] + P2[3 * i + 2] * up[2];
    const sorted = Float32Array.from(H).sort(), lo2 = sorted[Math.floor(0.01 * nv)], hi2 = sorted[Math.floor(0.99 * nv)], cut = hi2 - fine.top * (hi2 - lo2), ramp = 0.04 * (hi2 - lo2);
    const w = new Float32Array(nv); for (let i = 0; i < nv; i++) w[i] = Math.min(1, Math.max(0, (cut - H[i]) / ramp + 0.5));
    if (built) for (let i = 0; i < nv; i++) w[i] *= built[i];
    taubin(piece, smooth - fine.passes, 0.5, -0.53, w);
  } else if (smooth > 0) taubin(piece, smooth);
  if (postReport) piece.print = postReport;
  if (soles) { piece.sole = soleShade(soles, norm(box.up)); piece.sole.upper = onUpper(soles, norm(box.up)); piece.sole.front = onFront(soles, norm(box.up)); }
  if (seat) piece.seat = sat || { near: () => false }; // took: how much; none when nothing was found under them
  if (grassLine) piece.grassLine = grassLine;
  if (worn && !grass) { // its rim painted from the shoe above: js/texture.js. hid: whether the grass hid this place (filled in above)
    const { c, up: u } = box, top = box.plane + 0.06 * (box.top - box.plane), cell = (X, Y, Z) => Math.round((X - lo[0]) / h) + Math.round((Y - lo[1]) / h) * NX + Math.round((Z - lo[2]) / h) * NXY;
    piece.worn = { like: worn.like, low: (X, Y, Z) => (X - c[0]) * u[0] + (Y - c[1]) * u[1] + (Z - c[2]) * u[2] < top, rim: (X, Y, Z) => (X - c[0]) * u[0] + (Y - c[1]) * u[1] + (Z - c[2]) * u[2] < Math.min(worn.bottom(X, Y, Z), top) + 0.012 * (box.top - box.plane), hid: (X, Y, Z, n) => [0, 1, 2].some(q => filled.has(cell(X - q * h * n[0], Y - q * h * n[1], Z - q * h * n[2]))) };
  }
  if (mat) { const at = []; for (let i = 0; i < s.n; i++) if (mat.of[i] && s.alpha[i] > 0.3) at.push(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]); piece.stood = { at, hues: mat.hues, reach: 0.025 * (box.top - box.plane), up: norm(box.up), shoe: dot(box.c, norm(box.up)) + box.plane + 0.04 * (box.top - box.plane) }; } // where it touched the shoes, the photos show it: js/texture.js
  tk('taubin');
  piece.cell = h; // the grid's spacing: how far the surface may sit from what a view drew (js/texture.js)
  piece.outward = windsOutward(piece, field, NX, NY, NZ, lo, h); // which way the triangles face, read off the grid itself
  // colour: what the views that see each vertex drew there
  const p = piece.positions, col = piece.colors;
  for (let i = 0; i < p.length / 3; i++) {
    const X = p[3 * i], Y = p[3 * i + 1], Z = p[3 * i + 2]; let r = 0, g = 0, b = 0, n = 0;
    for (const m of maps) {
      const R = m.R, z = R[6] * X + R[7] * Y + R[8] * Z + m.t[2]; if (z < 1e-3) continue;
      const u = m.fx * (R[0] * X + R[1] * Y + R[2] * Z + m.t[0]) / z + m.cx, v = m.fy * (R[3] * X + R[4] * Y + R[5] * Z + m.t[1]) / z + m.cy;
      if (u < 0 || v < 0 || u >= m.w || v >= m.h) continue;
      const q = (v | 0) * m.w + (u | 0), d = m.depth[q];
      if (!d || Math.abs(d - z) > 2 * h) continue; // hidden, or not the surface in this view
      r += m.rgb[3 * q]; g += m.rgb[3 * q + 1]; b += m.rgb[3 * q + 2]; n++;
    }
    col[3 * i] = n ? r / n : 0.5; col[3 * i + 1] = n ? g / n : 0.5; col[3 * i + 2] = n ? b / n : 0.5;
  }
  tk('colour ' + NX + 'x' + NY + 'x' + NZ); if (typeof postMessage === 'function') postMessage({ progress: 0.2, debug: TT });
  onProgress(1);
  return piece;
}

// The parts of tsdfSteps a helper can do (js/hands.js): each needs only what it is given.
export function depthView({ s, ids, cov, opaque, clean }, c) {
  const m = renderView(s, ids, cov, c, c.w, { opaque, maxRad: 32 }); if (!(clean > 0)) return m;
  const { w, h, depth: d } = m, out = new Float32Array(w * h), nb = new Float32Array((2 * clean + 1) ** 2), need = (nb.length >> 1) + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0;
    for (let j = Math.max(0, y - clean); j <= Math.min(h - 1, y + clean); j++) for (let i = Math.max(0, x - clean); i <= Math.min(w - 1, x + clean); i++) { const v = d[j * w + i]; if (v > 0) nb[n++] = v; }
    if (n >= need) out[y * w + x] = middle(nb, n);
  }
  m.depth = out; return m;
}
export function fuseSlab({ maps, box, solid, NX, NY, NZ, lo, h, tau }, [z0, z1]) { // solid: an isolated subject, not a whole scene
  const NXY = NX * NY, field = new Float32Array(NXY * (z1 - z0)), seen = new Uint8Array(field.length), inside = box ? insideOf(box) : null;
  for (let zi = z0; zi < z1; zi++) {
    for (let yi = 0; yi < NY; yi++) for (let xi = 0; xi < NX; xi++) {
      const X = lo[0] + xi * h, Y = lo[1] + yi * h, Z = lo[2] + zi * h;
      let sum = 0, wsum = 0, hidden = 0, clear = 0;
      if (!inside || inside(X, Y, Z)) for (const m of maps) {
        const R = m.R, z = R[6] * X + R[7] * Y + R[8] * Z + m.t[2];
        if (z < 1e-3) continue;
        const u = m.fx * (R[0] * X + R[1] * Y + R[2] * Z + m.t[0]) / z + m.cx, v = m.fy * (R[3] * X + R[4] * Y + R[5] * Z + m.t[1]) / z + m.cy;
        if (u < 0 || v < 0 || u >= m.w || v >= m.h) continue;
        const d = m.depth[(v | 0) * m.w + (u | 0)];
        if (d === 0) { sum += tau; wsum += 1; clear++; continue; } // nothing there in this view: empty space
        const sdf = d - z;
        if (sdf < -tau) { hidden++; continue; } // behind the surface this view sees: it can't tell
        sum += Math.min(sdf, tau); wsum += 1;
      }
      // inside positive. For an isolated subject, hidden behind every view is inside, and behind nearly every view too
      // (one stray view of 37 saying empty cut a gully into the owner's crown, 2026-12-22); for a whole scene, space behind
      // walls/ground is left outside (-tau) so it doesn't fill the outer box with a solid slab. The grid's outermost cells are
      // always empty: a surface that ran into them was left open there.
      const edge = (xi === 0 || yi === 0 || zi === 0 || xi === NX - 1 || yi === NY - 1 || zi === NZ - 1);
      field[xi + yi * NX + (zi - z0) * NXY] = edge ? -tau : wsum && (!solid || hidden < 9 * wsum) ? -sum / wsum : hidden ? tau : -tau;
      seen[xi + yi * NX + (zi - z0) * NXY] = Math.min(255, clear);
    }
  }
  return { field, seen };
}
// Steps taken here and now, one after another (js/hands.js shares them out)
export const inTurn = (steps, fns) => { let r = steps.next(); while (!r.done) { const { fn, shared, jobs, each } = r.value; r = steps.next(jobs.map((j, k) => { const o = fns[fn](shared, j); each?.(k + 1); return o; })); } return r.value; };
export const tsdfMesh = (s, cams, o) => inTurn(tsdfSteps(s, cams, o), { depthView, fuseSlab });

// Whether the triangles' right-hand normals point out of the solid (field > 0 inside): a vote over up to 2,000
// triangles, each comparing the field a cell along its normal with a cell against it.
export function windsOutward({ positions: p, indices: t }, field, NX, NY, NZ, lo, h) {
  const at = (x, y, z) => { const i = Math.round((x - lo[0]) / h), j = Math.round((y - lo[1]) / h), k = Math.round((z - lo[2]) / h); return i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ ? 0 : field[i + j * NX + k * NX * NY]; };
  let vote = 0;
  for (let f = 0; f < t.length / 3; f += Math.max(1, Math.floor(t.length / 3 / 2000))) {
    const [a, b, c] = [t[3 * f], t[3 * f + 1], t[3 * f + 2]], e1 = [0, 1, 2].map(i => p[3 * b + i] - p[3 * a + i]), e2 = [0, 1, 2].map(i => p[3 * c + i] - p[3 * a + i]);
    const n = norm(cross(e1, e2)), g = [0, 1, 2].map(i => (p[3 * a + i] + p[3 * b + i] + p[3 * c + i]) / 3);
    const ahead = at(g[0] + n[0] * h, g[1] + n[1] * h, g[2] + n[2] * h), behind = at(g[0] - n[0] * h, g[1] - n[1] * h, g[2] - n[2] * h);
    vote += ahead < behind ? 1 : ahead > behind ? -1 : 0;
  }
  return vote >= 0;
}

// Every triangle's edges (3f + j: from corner j to the next) in lists by the lower of their two points: start[a] .. start[a + 1] of item.
// A Map of a million edges was most of the memory a fine model took, and phones have little.
export function edgesByPoint(T, nv) {
  const start = new Uint32Array(nv + 1), item = new Uint32Array(T.length), low = e => Math.min(T[e], T[e % 3 === 2 ? e - 2 : e + 1]);
  for (let e = 0; e < T.length; e++) start[low(e) + 1]++;
  for (let v = 0; v < nv; v++) start[v + 1] += start[v];
  const at = start.slice(); for (let e = 0; e < T.length; e++) item[at[low(e)]++] = e;
  return { start, item, high: e => Math.max(T[e], T[e % 3 === 2 ? e - 2 : e + 1]) };
}

// Only the biggest connected piece (by triangle count), re-indexed. Triangles count as joined only across an edge that
// exactly two triangles share: the grid's surface also makes small closed bubbles stuck to the surface along an edge (four
// triangles on it), which a print-prep site counted as 93 loose shells with inside-out normals on Gabe (2026-12-03).
export function largestPiece({ positions, colors, indices }) {
  const nv = positions.length / 3, nt = indices.length / 3, parent = Int32Array.from({ length: nt }, (_, i) => i);
  const find = a => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  const { start, item, high } = edgesByPoint(indices, nv);
  for (let v = 0; v < nv; v++) for (let i = start[v]; i < start[v + 1]; i++) { const b = high(item[i]); let n = 0, g = -1; for (let q = start[v]; q < start[v + 1]; q++) if (high(item[q]) === b) { n++; if (q > i) g = item[q]; } if (n === 2 && g >= 0) parent[find((item[i] / 3) | 0)] = find((g / 3) | 0); }
  const count = new Map(); for (let f = 0; f < nt; f++) { const r = find(f); count.set(r, (count.get(r) || 0) + 1); }
  let best = -1, bc = 0; for (const [r, c] of count) if (c > bc) { bc = c; best = r; }
  const map = new Int32Array(nv).fill(-1), P = [], C = [], T = [];
  for (let f = 0; f < nt; f++) {
    if (find(f) !== best) continue;
    for (let k = 0; k < 3; k++) {
      const v = indices[3 * f + k];
      if (map[v] < 0) { map[v] = P.length / 3; P.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]); C.push(colors[3 * v], colors[3 * v + 1], colors[3 * v + 2]); }
      T.push(map[v]);
    }
  }
  return { positions: Float32Array.from(P), colors: Float32Array.from(C), indices: Uint32Array.from(T) };
}

// ── Orientation and size ──
// The scene's up (view.json, -y is up in COLMAP's world) becomes the format's up (+y for .obj, +z for the printing
// formats), the mesh sits on z = 0 / y = 0, centred, and is scaled so its height is `heightMm` millimetres.
export function placeMesh(mesh, { up = [0, -1, 0], zUp = false, heightMm = 100, along = null, mmPer = null } = {}) { // mmPer: millimetres for one of its units, instead of a height; along: what lies along the x side (a room's wall)
  const u = norm(up), a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = along ? norm(along.map((v, i) => v - dot(along, u) * u[i])) : norm(cross(a, u)), y = cross(u, x); // x, y across, u up
  const p = mesh.positions, n = p.length / 3, out = new Float32Array(p.length);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const v = [p[3 * i], p[3 * i + 1], p[3 * i + 2]], q = [dot(v, x), dot(v, y), dot(v, u)]; // across, across, up
    for (let k = 0; k < 3; k++) { out[3 * i + k] = q[k]; if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; }
  }
  const s = mmPer || heightMm / ((hi[2] - lo[2]) || 1), mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  for (let i = 0; i < n; i++) {
    const a0 = (out[3 * i] - mid[0]) * s, a1 = (out[3 * i + 1] - mid[1]) * s, h = (out[3 * i + 2] - lo[2]) * s;
    if (zUp) { out[3 * i] = a0; out[3 * i + 1] = a1; out[3 * i + 2] = h; } else { out[3 * i] = a0; out[3 * i + 1] = h; out[3 * i + 2] = -a1; }
  }
  return { ...mesh, positions: out, from: { x, y, u, s, mid, lo: lo[2] } }; // from: how it was placed, kept in a GLB (asset.extras) so scripts/dev/likeness.mjs can lay it over the video
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

// ── Files ──
const f6 = v => (Math.round(v * 1e4) / 1e4).toString();

// Wavefront .obj with a colour on each vertex ("v x y z r g b": Blender, MeshLab and most 3D apps read it). Y up.
export function toObj({ positions: p, colors: c, indices: t }, name = 'splatify') {
  const lines = [`# ${name}, made by splatify from a Gaussian splat`, `o ${name.replace(/\s+/g, '_')}`];
  for (let i = 0; i < p.length / 3; i++) lines.push(`v ${f6(p[3 * i])} ${f6(p[3 * i + 1])} ${f6(p[3 * i + 2])} ${f6(c[3 * i])} ${f6(c[3 * i + 1])} ${f6(c[3 * i + 2])}`);
  for (let k = 0; k < t.length; k += 3) lines.push(`f ${t[k] + 1} ${t[k + 1] + 1} ${t[k + 2] + 1}`);
  return new Blob([lines.join('\n') + '\n'], { type: 'text/plain' });
}

// Binary .stl (shape only; printers have no colour in it). Z up, millimetres.
export function toStl({ positions: p, indices: t }, name = 'splatify') {
  const nt = t.length / 3, buf = new ArrayBuffer(84 + nt * 50), dv = new DataView(buf);
  new Uint8Array(buf, 0, 80).set(new TextEncoder().encode(`splatify: ${name}`.slice(0, 79)));
  dv.setUint32(80, nt, true);
  for (let k = 0; k < nt; k++) {
    const o = 84 + k * 50, v = [0, 1, 2].map(j => [p[3 * t[3 * k + j]], p[3 * t[3 * k + j] + 1], p[3 * t[3 * k + j] + 2]]);
    const nrm = norm(cross([v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]], [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]]));
    for (let j = 0; j < 3; j++) dv.setFloat32(o + 4 * j, nrm[j], true);
    for (let a = 0; a < 3; a++) for (let j = 0; j < 3; j++) dv.setFloat32(o + 12 + 12 * a + 4 * j, v[a][j], true);
  }
  return new Blob([buf], { type: 'model/stl' });
}

const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
const esc = s => s.replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]));

// .3mf (the 3D printing consortium's format: a zip of XML), with a colour on each vertex (a colour group, each
// triangle naming its three corners' colours). Z up, millimetres.
export function to3mf({ positions: p, colors: c, indices: t }, name = 'splatify') {
  const nv = p.length / 3, parts = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">\n<metadata name="Title">${esc(name)}</metadata>\n<metadata name="Application">splatify</metadata>\n<resources>\n<m:colorgroup id="1">\n`);
  for (let i = 0; i < nv; i++) parts.push(`<m:color color="${hex(c[3 * i], c[3 * i + 1], c[3 * i + 2])}"/>\n`);
  parts.push('</m:colorgroup>\n<object id="2" type="model" pid="1" pindex="0">\n<mesh>\n<vertices>\n');
  for (let i = 0; i < nv; i++) parts.push(`<vertex x="${f6(p[3 * i])}" y="${f6(p[3 * i + 1])}" z="${f6(p[3 * i + 2])}"/>\n`);
  parts.push('</vertices>\n<triangles>\n');
  for (let k = 0; k < t.length; k += 3) parts.push(`<triangle v1="${t[k]}" v2="${t[k + 1]}" v3="${t[k + 2]}" pid="1" p1="${t[k]}" p2="${t[k + 1]}" p3="${t[k + 2]}"/>\n`);
  parts.push('</triangles>\n</mesh>\n</object>\n</resources>\n<build>\n<item objectid="2"/>\n</build>\n</model>\n');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'],
    ['3D/3dmodel.model', parts.join('')],
  ], 'model/3mf');
}

// .3mf with the model's texture (the 3MF materials extension's texture2d), for full-colour printers: colour on each vertex
// alone keeps about 130,000 colours and blurred what the texture shows (the lettering on the user's track pants). uv: 6
// per triangle (u, v of its corners, glTF's: v down from the top), jpeg: the texture. Z up, millimetres.
export function to3mfTextured({ positions: p, indices: t }, uv, jpeg, name = 'splatify', pack = zip) { // pack: zip, or zipSmall for a big model
  const nv = p.length / 3, nt = t.length / 3, parts = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">\n<metadata name="Title">${esc(name)}</metadata>\n<metadata name="Application">splatify</metadata>\n<resources>\n`);
  parts.push('<m:texture2d id="1" path="/3D/Textures/texture.jpg" contenttype="image/jpeg" tilestyleu="clamp" tilestylev="clamp"/>\n<m:texture2dgroup id="2" texid="1">\n');
  for (let k = 0; k < 3 * nt; k++) parts.push(`<m:tex2coord u="${f6(uv[2 * k])}" v="${f6(1 - uv[2 * k + 1])}"/>\n`); // 3MF's v is up from the bottom
  parts.push('</m:texture2dgroup>\n<object id="3" type="model" pid="2" pindex="0">\n<mesh>\n<vertices>\n');
  for (let i = 0; i < nv; i++) parts.push(`<vertex x="${f6(p[3 * i])}" y="${f6(p[3 * i + 1])}" z="${f6(p[3 * i + 2])}"/>\n`);
  parts.push('</vertices>\n<triangles>\n');
  for (let f = 0; f < nt; f++) parts.push(`<triangle v1="${t[3 * f]}" v2="${t[3 * f + 1]}" v3="${t[3 * f + 2]}" pid="2" p1="${3 * f}" p2="${3 * f + 1}" p3="${3 * f + 2}"/>\n`);
  parts.push('</triangles>\n</mesh>\n</object>\n</resources>\n<build>\n<item objectid="3"/>\n</build>\n</model>\n');
  return pack([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="jpg" ContentType="image/jpeg"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'],
    ['3D/_rels/3dmodel.model.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/Textures/texture.jpg" Id="rel1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dtexture"/></Relationships>'],
    ['3D/3dmodel.model', parts.join('')],
    ['3D/Textures/texture.jpg', jpeg],
  ], 'model/3mf');
}

// .amf (Additive Manufacturing File Format, XML), with a colour on each vertex. Z up, millimetres.
export function toAmf({ positions: p, colors: c, indices: t }, name = 'splatify') {
  const parts = [`<?xml version="1.0" encoding="UTF-8"?>\n<amf unit="millimeter" version="1.1">\n<metadata type="name">${esc(name)}</metadata>\n<object id="0">\n<mesh>\n<vertices>\n`];
  for (let i = 0; i < p.length / 3; i++)
    parts.push(`<vertex><coordinates><x>${f6(p[3 * i])}</x><y>${f6(p[3 * i + 1])}</y><z>${f6(p[3 * i + 2])}</z></coordinates><color><r>${f6(c[3 * i])}</r><g>${f6(c[3 * i + 1])}</g><b>${f6(c[3 * i + 2])}</b></color></vertex>\n`);
  parts.push('</vertices>\n<volume>\n');
  for (let k = 0; k < t.length; k += 3) parts.push(`<triangle><v1>${t[k]}</v1><v2>${t[k + 1]}</v2><v3>${t[k + 2]}</v3></triangle>\n`);
  parts.push('</volume>\n</mesh>\n</object>\n</amf>\n');
  return new Blob(parts, { type: 'application/x-amf' });
}

// A zip of text files, stored without compression (all a .3mf needs).
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
// align: each file's data starts at a multiple of this many bytes (.usdz needs 64), padded with an extra field.
export function zip(files, type = 'application/zip', align = 0) {
  const enc = new TextEncoder(), out = [], dir = []; let off = 0;
  for (const [name, text, from] of files) { // from: { size, crc } of what `text` was before it was deflated (zipSmall)
    const nb = enc.encode(name), data = typeof text === 'string' ? enc.encode(text) : text, crc = from ? from.crc : crc32(data), long = data.size ?? data.length, size = from ? from.size : long, how = from ? 8 : 0;
    let pad = align ? (align - ((off + 30 + nb.length) % align)) % align : 0;
    if (pad && pad < 4) pad += align;
    const h = new DataView(new ArrayBuffer(30 + pad));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, how, true); h.setUint32(14, crc, true); h.setUint32(18, long, true); h.setUint32(22, size, true); h.setUint16(26, nb.length, true); h.setUint16(28, pad, true);
    if (pad) { h.setUint16(30, 0x1986, true); h.setUint16(32, pad - 4, true); }
    const head = new Uint8Array(h.buffer), before = head.subarray(0, 30), extra = head.subarray(30);
    out.push(before, nb, extra, data);
    const d = new DataView(new ArrayBuffer(46));
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(10, how, true); d.setUint32(16, crc, true); d.setUint32(20, long, true); d.setUint32(24, size, true); d.setUint16(28, nb.length, true); d.setUint32(42, off, true);
    dir.push(new Uint8Array(d.buffer), nb);
    off += 30 + nb.length + pad + long;
  }
  const size = dir.reduce((s, b) => s + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...out, ...dir, new Uint8Array(e.buffer)], { type });
}
// The same, its files deflated (a room's 3MF: 260 MB of XML, a sixth of that like this).
export async function squeezed(name, text) {
  if (text.length < 1e5 || /\.(jpg|png|3mf)$/.test(name)) return [name, text]; // small, or squeezed already
  const data = typeof text === 'string' ? new TextEncoder().encode(text) : text; return [name, await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).blob(), { size: data.length, crc: crc32(data) }]; // a blob: the browser can keep it out of the page's memory
}
export async function zipSmall(files, type) {
  const out = []; for (const f of files) out.push(f[2] ? f : await squeezed(f[0], f[1]));
  return zip(out, type);
}
