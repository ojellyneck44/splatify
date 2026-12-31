// Hair with locks in it (2026-12-24). A splat's hair is a soft cloud, so a model's hair came out a smooth helmet ("I have an afro", the owner on
// his figurine). Three steps, all on the model's own surface, so nothing has to be joined and it stays closed:
//   finer: the triangles round the head split down to about 2 mm (the body's are 7)
//   wrap:  the hair's points drawn onto a head built on its own fine grid from the close-ups' cameras
//   locks: the light and dark of the close-ups, evened and smoothed along the way the hair runs, raised and lowered on it
// Skin is left alone: the fitted face (mesh.faceW), and whatever has the cheeks' colour rather than the crown's.
import { tsdfSteps, inTurn, depthView, fuseSlab, blur1 as blur } from './mesh.js?v=45';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Triangles whose every point is in `zone` split until no edge in it is longer than `most`. Points shared stay shared, so a closed surface stays
// closed. Every array the mesh keeps for its points is carried along.
export function finer(mesh, zone, most, rounds = 3) {
  const n0 = mesh.positions.length / 3, per = Object.entries(mesh).filter(([k, a]) => k !== 'indices' && ArrayBuffer.isView(a) && a.length % n0 === 0).map(([k, a]) => [k, a.length / n0, Array.from(a), a.constructor]);
  const P = per.find(([k]) => k === 'positions')[2], inside = Array.from({ length: n0 }, (_, i) => zone(P[3 * i], P[3 * i + 1], P[3 * i + 2], i)); let T = Array.from(mesh.indices);
  for (let r = 0; r < rounds; r++) {
    const mid = new Map(), id = (a, b) => (a < b ? a * 67108864 + b : b * 67108864 + a), m2 = most * most; let any = false;
    for (let f = 0; f < T.length; f += 3) { if (!(inside[T[f]] && inside[T[f + 1]] && inside[T[f + 2]])) continue; for (let j = 0; j < 3; j++) { const a = T[f + j], b = T[f + (j + 1) % 3], k = id(a, b); if (mid.has(k) || (P[3 * a] - P[3 * b]) ** 2 + (P[3 * a + 1] - P[3 * b + 1]) ** 2 + (P[3 * a + 2] - P[3 * b + 2]) ** 2 <= m2) continue; mid.set(k, inside.length); inside.push(true); for (const [, w, A] of per) for (let q = 0; q < w; q++) A.push((A[w * a + q] + A[w * b + q]) / 2); any = true; } }
    if (!any) break;
    const U = []; for (let f = 0; f < T.length; f += 3) {
      const v = [T[f], T[f + 1], T[f + 2]], e = v.map((a, j) => mid.get(id(a, v[(j + 1) % 3]))), c = e.filter(x => x != null).length;
      if (!c) U.push(...v); else if (c === 3) U.push(v[0], e[0], e[2], e[0], v[1], e[1], e[2], e[1], v[2], e[0], e[1], e[2]);
      else { const j = c === 1 ? e.findIndex(x => x != null) : (e.findIndex(x => x == null) + 1) % 3, [a, b, d] = [v[j], v[(j + 1) % 3], v[(j + 2) % 3]], x = e[j], y = e[(j + 1) % 3]; if (c === 1) U.push(a, x, d, x, b, d); else U.push(x, b, y, a, x, y, a, y, d); }
    }
    T = U;
  }
  return { ...mesh, ...Object.fromEntries(per.map(([k, , A, C]) => [k, C.from(A)])), indices: Uint32Array.from(T) };
}

export function normalsOf(P, T) {
  const N = new Float32Array(P.length); let vol = 0;
  for (let f = 0; f < T.length; f += 3) { const a = 3 * T[f], b = 3 * T[f + 1], c = 3 * T[f + 2], px = P[b] - P[a], py = P[b + 1] - P[a + 1], pz = P[b + 2] - P[a + 2], qx = P[c] - P[a], qy = P[c + 1] - P[a + 1], qz = P[c + 2] - P[a + 2], x = py * qz - pz * qy, y = pz * qx - px * qz, z = px * qy - py * qx; vol += x * P[a] + y * P[a + 1] + z * P[a + 2]; N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z; }
  const g = Math.sign(vol) || 1; for (let i = 0; i < N.length; i += 3) { const l = g * (Math.hypot(N[i], N[i + 1], N[i + 2]) || 1); N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N;
}
// The fine head without its lumps: few, big splats draw it as pebbles a centimetre or two across, which aren't hair. Evening it draws it in, so it's
// let out again by as much.
function evened({ positions, indices: T }, times) {
  let P = Float32Array.from(positions); const n = P.length / 3, many = new Uint8Array(n); for (const i of T) many[i]++;
  for (let t = 0; t < times; t++) { const a = new Float32Array(3 * n); for (let f = 0; f < T.length; f += 3) { const i = 3 * T[f], j = 3 * T[f + 1], k = 3 * T[f + 2]; for (let q = 0; q < 3; q++) { const x = P[i + q], y = P[j + q], z = P[k + q]; a[i + q] += y + z; a[j + q] += z + x; a[k + q] += x + y; } } for (let i = 0; i < n; i++) if (many[i]) for (let q = 3 * i; q < 3 * i + 3; q++) P[q] = (P[q] + a[q] / (2 * many[i])) / 2; }
  const N = normalsOf(P, T), off = []; for (let i = 0; i < 3 * n; i += 3) off.push((positions[i] - P[i]) * N[i] + (positions[i + 1] - P[i + 1]) * N[i + 1] + (positions[i + 2] - P[i + 2]) * N[i + 2]);
  const by = off.sort((a, b) => a - b)[n >> 1]; for (let i = 0; i < 3 * n; i++) P[i] += by * N[i]; return { positions: P, indices: T };
}
const at = (S, W, H, x, y) => { x = clamp(x, 0, W - 1.001); y = clamp(y, 0, H - 1.001); const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, a = iy * W + ix; return (S[a] * (1 - fx) + S[a + 1] * fx) * (1 - fy) + (S[a + W] * (1 - fx) + S[a + W + 1] * fx) * fy; };

// What a close-up says of the locks: lighter than what's round them, at two sizes, evened to one contrast everywhere (S), and which way they run
// (xx, xy, yy: the slopes' spread; the locks run across the steepest). p: pixels a mm.
export function locks(L, W, H, p, k = 1) {
  const band = (a, b, c) => { const f = blur(L, W, H, Math.max(0.6, a * k * p)), w = blur(L, W, H, b * k * p), d = f.map((v, i) => v - w[i]), e = blur(d.map(v => v * v), W, H, c * k * p); return d.map((v, i) => v / Math.sqrt(e[i] + 0.006)); };
  const fine = band(0.8, 4, 9), big = band(2.2, 10, 18), S = fine.map((v, i) => 0.65 * v + 0.45 * big[i]);
  const xx = new Float32Array(W * H), xy = new Float32Array(W * H), yy = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, gx = fine[i + 1] - fine[i - 1], gy = fine[i + W] - fine[i - W]; xx[i] = gx * gx; xy[i] = gx * gy; yy[i] = gy * gy; }
  const sg = Math.max(1, 3 * k * p); return { S, xx: blur(xx, W, H, sg), xy: blur(xy, W, H, sg), yy: blur(yy, W, H, sg) };
}

// How far each pixel's nearest surface is, from a camera.
export function depths(P, T, c, W, H) {
  const n = P.length / 3, U = new Float32Array(n), V = new Float32Array(n), Z = new Float32Array(n), R = c.R, t = c.t, fy = c.fy ?? c.f, zb = new Float32Array(W * H).fill(1e9), who = zb.who = new Int32Array(W * H).fill(-1); // who: the point nearest each pixel
  for (let i = 0; i < n; i++) { const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], q = R[6] * x + R[7] * y + R[8] * z + t[2]; Z[i] = q; U[i] = c.f * (R[0] * x + R[1] * y + R[2] * z + t[0]) / q + c.cx - 0.5; V[i] = fy * (R[3] * x + R[4] * y + R[5] * z + t[1]) / q + c.cy - 0.5; }
  for (let f = 0; f < T.length; f += 3) {
    const a = T[f], b = T[f + 1], d = T[f + 2]; if (Z[a] < 0.01 || Z[b] < 0.01 || Z[d] < 0.01) continue; const ar = (U[b] - U[a]) * (V[d] - V[a]) - (U[d] - U[a]) * (V[b] - V[a]); if (!ar) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(U[a], U[b], U[d]))), x1 = Math.min(W - 1, Math.floor(Math.max(U[a], U[b], U[d]))), y0 = Math.max(0, Math.ceil(Math.min(V[a], V[b], V[d]))), y1 = Math.min(H - 1, Math.floor(Math.max(V[a], V[b], V[d])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const w0 = ((U[b] - x) * (V[d] - y) - (U[d] - x) * (V[b] - y)) / ar, w1 = ((U[d] - x) * (V[a] - y) - (U[a] - x) * (V[d] - y)) / ar, w2 = 1 - w0 - w1; if (w0 < -1e-5 || w1 < -1e-5 || w2 < -1e-5) continue; const z = 1 / (w0 / Z[a] + w1 / Z[b] + w2 / Z[d]), i = y * W + x; if (z < zb[i]) { zb[i] = z; who[i] = w0 > w1 ? (w0 > w2 ? a : d) : w1 > w2 ? b : d; } }
  }
  return zb;
}

// The point nearest to a place (of those `ok`) that faces much the same way, within `far`.
function nearest(P, N, cell, ok) {
  const M = new Map(), k = (a, b, c) => (a + 512) * 1048576 + (b + 512) * 1024 + c + 512, o = [P[0], P[1], P[2]]; for (let i = 0; i < P.length / 3; i++) { if (ok && !ok[i]) continue; const q = k(...[0, 1, 2].map(a => Math.floor((P[3 * i + a] - o[a]) / cell))); let l = M.get(q); if (!l) M.set(q, l = []); l.push(i); }
  return (x, y, z, nx, ny, nz, far) => {
    let bd = far * far, bi = -1; const gx = Math.floor((x - o[0]) / cell), gy = Math.floor((y - o[1]) / cell), gz = Math.floor((z - o[2]) / cell), R = Math.ceil(far / cell);
    for (let r = 0; r <= R; r++) { if (bi >= 0 && Math.sqrt(bd) <= (r - 1) * cell) break; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r, step = r && Math.max(Math.abs(a), Math.abs(b)) < r ? 2 * r : 1; c <= r; c += step) { /* the shell only */ const l = M.get(k(gx + a, gy + b, gz + c)); if (l) for (const i of l) { const d = (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2 + (P[3 * i + 2] - z) ** 2; if (d < bd && N[3 * i] * nx + N[3 * i + 1] * ny + N[3 * i + 2] * nz > 0.3) { bd = d; bi = i; } } } }
    return bi;
  };
}

const headFrame = (F, up) => { const u = unit(up), size = F.size, fw = unit(F.forward.map((v, k) => v - dot(F.forward, u) * u[k])); return { u, size, fw, c0: F.centre.map((v, a) => v - fw[a] * 0.35 * size) }; };
// The head alone, smooth and whole: what the hair is laid on (hairOnto's keep.base). As steps: helpers can make it first (js/hands.js)
export const hairBase = (s, cams, faces, up, F, onProgress = () => {}) => { const { u, size, c0 } = headFrame(F, up); return tsdfSteps(s, [...faces, ...cams], { box: { c: c0, up: u, r: size, floor: -0.62 * size, top: 0.95 * size, plane: null }, up: u, res: 170, views: 36, imgW: 512, clean: 3, close: 3, opaque: 0.7, smooth: 25, onProgress }); };

// Hair that goes on below the shoulders: 0 to 1 for each of the mesh's own points, or null when there's none. By its colour in the body photos (the
// close-ups end at the chest), and joined to the crown by hair all the way: a shirt as dark as the hair has a neck in between.
export function longHair(mesh, bodies, high, isHair, mm) {
  const { positions: P, indices: T } = mesh, n = P.length / 3, N = normalsOf(P, T), col = new Float32Array(3 * n), lit = new Float32Array(n);
  for (const V of bodies) { const { R, t } = V, z = depths(P, T, V, V.w, V.h), eye = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2]));
    for (let i = 0; i < n; i++) { const X = P[3 * i], Y = P[3 * i + 1], Z = P[3 * i + 2], q = R[6] * X + R[7] * Y + R[8] * Z + t[2], x = Math.round(V.f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / q + V.cx - 0.5), y = Math.round((V.fy ?? V.f) * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / q + V.cy - 0.5); if (!(x > 0 && y > 0 && x < V.w - 1 && y < V.h - 1) || q > z[y * V.w + x] + 8 * mm) continue;
      const v = unit([eye[0] - X, eye[1] - Y, eye[2] - Z]), cs = v[0] * N[3 * i] + v[1] * N[3 * i + 1] + v[2] * N[3 * i + 2]; if (cs < 0.2) continue; const w = cs ** 4, o = 4 * (y * V.w + x); lit[i] += w; for (let a = 0; a < 3; a++) col[3 * i + a] += w * V.rgba[o + a]; } }
  const near = (X, times) => { for (let r = 0; r < times; r++) { const a = Float32Array.from(X), c = new Float32Array(n).fill(1); for (let f = 0; f < T.length; f += 3) for (let j = 0; j < 3; j++) { const p = T[f + j], q = T[f + (j + 1) % 3]; a[p] += X[q]; c[p]++; a[q] += X[p]; c[q]++; } for (let i = 0; i < n; i++) X[i] = a[i] / c[i]; } return X; };
  const is = new Float32Array(n), any = Float32Array.from(lit, v => (v ? 1 : 0)); for (let i = 0; i < n; i++) if (lit[i]) is[i] = isHair([0, 1, 2].map(a => col[3 * i + a] / lit[i])); near(is, 3); near(any, 3);
  const up = Int32Array.from({ length: n }, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, ok = i => any[i] > 0.05 && is[i] / any[i] > 0.5;
  for (let f = 0; f < T.length; f += 3) for (let j = 0; j < 3; j++) { const a = T[f + j], b = T[f + (j + 1) % 3]; if (ok(a) && ok(b)) up[root(a)] = root(b); }
  const count = new Map(); for (let i = 0; i < n; i++) if (high(i) > 0.4 && ok(i)) { const k = root(i); count.set(k, (count.get(k) || 0) + 1); } const crown = [...count].sort((a, b) => b[1] - a[1])[0]?.[0]; if (crown == null) return null;
  const L = Float32Array.from({ length: n }, (_, i) => (ok(i) && root(i) === crown ? 1 : 0)); let area = 0, body = 0;
  for (let f = 0; f < T.length; f += 3) { const [a, b, c] = [T[f], T[f + 1], T[f + 2]]; if (high(a) > -0.6) continue; const e = [0, 1, 2].map(k => P[3 * b + k] - P[3 * a + k]), g = [0, 1, 2].map(k => P[3 * c + k] - P[3 * a + k]); const cm2 = Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]) / 2 / (100 * mm * mm); if (any[a] > 0.05) body += cm2; if (L[a] && L[b] && L[c]) area += cm2; }
  // no hair covers a quarter of what's seen of a body: black clothes joined to black hair by a hood (the owner's, 2026-12-29: locks raised down to the shoes)
  return { area, share: area / (body || 1), hair: area > 60 && area < 0.25 * body ? near(L, 3) : null }; // cm2 of it below the chin
}
// a photo's part with these points in it, and a few round them
function partOf(V, P, list) {
  let x0 = V.w, y0 = V.h, x1 = 0, y1 = 0; const { R, t } = V; for (const i of list) { const X = P[3 * i], Y = P[3 * i + 1], Z = P[3 * i + 2], q = R[6] * X + R[7] * Y + R[8] * Z + t[2], x = V.f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / q + V.cx, y = (V.fy ?? V.f) * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / q + V.cy; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 = clamp(Math.floor(x0 - 12), 0, V.w); y0 = clamp(Math.floor(y0 - 12), 0, V.h); x1 = clamp(Math.ceil(x1 + 12), 0, V.w); y1 = clamp(Math.ceil(y1 + 12), 0, V.h); const w = x1 - x0, h = y1 - y0; if (w < 40 || h < 40) return null;
  const rgba = new Uint8ClampedArray(4 * w * h); for (let y = 0; y < h; y++) rgba.set(V.rgba.subarray(4 * ((y + y0) * V.w + x0), 4 * ((y + y0) * V.w + x0 + w)), 4 * y * w);
  return { ...V, w, h, cx: V.cx - x0, cy: V.cy - y0, rgba, low: true };
}

// mesh: with its face found (mesh.face, from face.js). faces: the close-ups' cameras, each with rgba, its picture at the camera's own w x h.
// keep: where the fine head is kept for the next model of the same splat.
// tall: the person's height on the print in mm, when it's for one: the locks are made big enough to print.
// The locks don't need the finished shape, so they can be found meanwhile (js/hands.js): each close-up's job, and doing one
const wide = tall => (tall ? clamp(0.9 * 1750 / tall / 9, 1, 1.2) : 1); // locks a printer can hold
export const lockJobs = (faces, F, tall = 0) => faces.map(({ R, t, f, w, h, rgba }) => ({ w, h, rgba, k: wide(tall), p: f / Math.hypot(...[0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2]) - F.centre[a])) * F.size / 200 }));
export function locksIn(_, { w, h, rgba, p, k }) { const L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = Math.log(8 + 0.3 * rgba[4 * i] + 0.6 * rgba[4 * i + 1] + 0.1 * rgba[4 * i + 2]); return locks(L, w, h, p, k); }
export async function hairOnto(mesh, s, cams, faces, up, { tall = 0, deep = 0, keep = {}, healed = () => false, /* touched up there: the photos' outline is the old one */ bodies = null, /* the body photos, as faces: for hair past the shoulders */ locked = null, /* locksIn of every lockJobs, on its way */ log = () => {}, onProgress = () => {} } = {}) {
  const F = mesh.face; if (!F || faces.length < 6) return mesh;
  const { u, size, fw, c0 } = headFrame(F, up), mm = size / 200, k = wide(tall); if (!deep) deep = 1.5 * k;
  const rel = (P, i) => { const v = [P[3 * i] - c0[0], P[3 * i + 1] - c0[1], P[3 * i + 2] - c0[2]]; return [dot(v, u) / size, Math.hypot(...v) / size, (dot(v, fw) / size) - 0.35]; };
  const zone = (P, i, slack = 0) => { const [h, r] = rel(P, i); return h > -0.5 - slack && r < 0.95 + slack; };
  let views = faces, H; const past = (V, i) => (V.low ? H[i] > -0.4 : views !== faces && H[i] < -0.7); // a close-up's camera follows the head, a body photo's the body
  let m, P, T, n, on, pairs, many; // pairs: neighbours; many: how many each point has
  const take = x => { m = x; P = Float32Array.from(m.positions); T = m.indices; n = P.length / 3; on = Uint8Array.from({ length: n }, (_, i) => (zone(P, i) || m.long?.[i] > 0.02 ? 1 : 0)); H = Float32Array.from({ length: n }, (_, i) => rel(P, i)[0]); pairs = []; for (let f = 0; f < T.length; f += 3) for (let j = 0; j < 3; j++) { const a = T[f + j], b = T[f + (j + 1) % 3]; if (on[a] && on[b] && a < b) pairs.push(a, b); } pairs = Int32Array.from(pairs); many = new Uint8Array(n); for (const i of pairs) many[i]++; };
  let FINE = 2; take(finer(mesh, (x, y, z, i) => zone(mesh.positions, i), FINE * mm)); let fit = m.faceW || new Float32Array(n);
  // each point halfway to its neighbours' mean, `times` over (written out for places: it runs hundreds of times over half a million pairs)
  const even = (X, w, times) => { const a = new Float32Array(X.length), m = pairs.length; for (let t = 0; t < times; t++) {
    if (t) a.fill(0);
    if (w === 3) for (let e = 0; e < m; e += 2) { const i = 3 * pairs[e], j = 3 * pairs[e + 1]; a[i] += X[j]; a[j] += X[i]; a[i + 1] += X[j + 1]; a[j + 1] += X[i + 1]; a[i + 2] += X[j + 2]; a[j + 2] += X[i + 2]; } else for (let e = 0; e < m; e += 2) { const i = pairs[e], j = pairs[e + 1]; a[i] += X[j]; a[j] += X[i]; }
    for (let i = 0; i < n; i++) if (many[i]) for (let c = 0; c < w; c++) X[w * i + c] = (X[w * i + c] + a[w * i + c] / many[i]) / 2; } return X; };
  // places evened by a weight a point, only where there is any
  const ease = (by, times) => { const near = [], where = [], a = new Float32Array(3 * n), f = Math.fround; for (let e = 0; e < pairs.length; e += 2) if (by[pairs[e]] || by[pairs[e + 1]]) near.push(pairs[e], pairs[e + 1]); for (let i = 0; i < n; i++) if (by[i] && many[i]) where.push(i);
    for (let t = 0; t < times; t++) { a.fill(0); for (let e = 0; e < near.length; e += 2) { const i = 3 * near[e], j = 3 * near[e + 1]; a[i] += P[j]; a[j] += P[i]; a[i + 1] += P[j + 1]; a[j + 1] += P[i + 1]; a[i + 2] += P[j + 2]; a[j + 2] += P[i + 2]; }
      for (const i of where) for (let q = 3 * i; q < 3 * i + 3; q++) P[q] += by[i] * (f((P[q] + a[q] / many[i]) / 2) - P[q]); } };
  // what each point looks like in the close-ups, and which of them see it squarely
  const look = (fields, N) => {
    const out = new Float32Array(4 * n), lit = new Float32Array(n);
    for (const [V, z, S] of fields) { const { R, t, f } = V, W = V.w, tallV = V.h, fy = V.fy ?? f, eye = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2]));
      for (let i = 0; i < n; i++) { if (!on[i] || past(V, i)) continue; const X = P[3 * i], Y = P[3 * i + 1], Z = P[3 * i + 2], q = R[6] * X + R[7] * Y + R[8] * Z + t[2], x = f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / q + V.cx - 0.5, y = fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / q + V.cy - 0.5; if (!(x > 1 && y > 1 && x < W - 2 && y < tallV - 2)) continue;
        const o = Math.round(y) * W + Math.round(x); if (q > z[o] + 5 * mm) continue; const v = unit([eye[0] - X, eye[1] - Y, eye[2] - Z]), cs = v[0] * N[3 * i] + v[1] * N[3 * i + 1] + v[2] * N[3 * i + 2]; if (cs < 0.2) continue;
        const w = cs ** 14; lit[i] += w; for (let a = 0; a < 3; a++) out[4 * i + a] += w * V.rgba[4 * o + a]; if (S) out[4 * i + 3] += w * at(S, W, tallV, x, y); } }
    for (let i = 0; i < n; i++) if (lit[i]) for (let a = 0; a < 4; a++) out[4 * i + a] /= lit[i]; return { out, lit };
  };
  let N = normalsOf(P, T), seen = look(faces.map(V => [V, depths(P, T, V, V.w, V.h)]), N);
  // hair: nearer the crown's colour than the cheeks', above the neck, and not the fitted face
  const crown = [], skin = []; for (let i = 0; i < n; i += 3) { if (!seen.lit[i]) continue; const [h, , f] = rel(P, i), q = [0, 1, 2].map(a => seen.out[4 * i + a]); if (h > 0.45) crown.push(q); if (Math.abs(h) < 0.12) skin.push([f, q]); }
  if (crown.length < 50 || skin.length < 50) return mesh; skin.sort((a, b) => b[0] - a[0]);
  const mid = A => [0, 1, 2].map(a => A.map(q => q[a]).sort((x, y) => x - y)[A.length >> 1]), hc = mid(crown), sc = mid(skin.slice(0, Math.ceil(skin.length / 4)).map(x => x[1])), ax = sc.map((v, a) => v - hc[a]), al = dot(ax, ax);
  const tone = q => { const [r, g, b] = q.map(v => v + 10); return [0.35 * Math.log(0.3 * r + 0.6 * g + 0.1 * b), Math.log(r / g), Math.log(b / g)]; }, ht = tone(hc), tx = tone(sc).map((v, a) => v - ht[a]), tl = dot(tx, tx); // a neck in shade is as dark as hair, but not its hue
  log(`hair ${hc.map(Math.round)} skin ${sc.map(Math.round)}`); if (al < 30 ** 2) return mesh; // bald, or a hood up: nothing to tell them apart by
  const isHair = c => { const d = c.map((v, a) => v - hc[a]), q = Math.max(dot(d, ax) / al, dot(tone(c).map((v, a) => v - ht[a]), tx) / tl), tint = (d[2] - d[0]) / 40; /* bluer than the hair: a hood, not a highlight */ return clamp((0.6 - q) / 0.25, 0, 1) * clamp(1.6 - tint, 0, 1); };
  if (bodies?.length >= 6) { const l = longHair(mesh, bodies, i => rel(mesh.positions, i)[0], isHair, mm); log(`long hair: ${l ? l.area.toFixed(0) : 0} cm2 past the chin, ${l ? Math.round(100 * l.share) : 0}% of the body`);
    if (l?.hair) { const src = { ...mesh, long: l.hair }, P0 = mesh.positions, list = []; for (let i = 0; i < l.hair.length; i++) if (l.hair[i] > 0.3 && rel(P0, i)[0] < -0.3) list.push(i);
      FINE = 2.7; /* half the triangles of 2: there are ten heads' worth of it */ views = [...faces, ...bodies.map(V => partOf(V, P0, list)).filter(Boolean)]; take(finer(src, (x, y, z, i) => zone(P0, i) || l.hair[i] > 0.02, FINE * mm)); fit = m.faceW || new Float32Array(n); N = normalsOf(P, T); seen = look(views.map(V => [V, depths(P, T, V, V.w, V.h)]), N); } }
  let hair = new Float32Array(n); const edge = i => Math.max(m.long?.[i] || 0, clamp((rel(P, i)[0] + 0.5) / 0.12, 0, 1) * clamp((0.95 - rel(P, i)[1]) / 0.1, 0, 1)) * (1 - clamp(1.6 * fit[i], 0, 1) * (1 - clamp((rel(P, i)[0] - 0.3) / 0.08, 0, 1))); // the fitted face is left alone but for its forehead, which a fringe can cover
  let known = new Float32Array(n); for (let i = 0; i < n; i++) if (seen.lit[i]) { known[i] = 1; hair[i] = isHair([0, 1, 2].map(a => seen.out[4 * i + a])); }
  even(hair, 1, 30); even(known, 1, 30); // what no close-up sees squarely goes by what's round it; a print's inside walls touch nothing seen, and stay as they are
  for (let i = 0; i < n; i++) hair[i] = known[i] > 0.02 ? hair[i] / known[i] * edge(i) : 0;
  onProgress(0.1);
  // hair lies flat where it begins and stands off further in: raised to its full height at once, it made a ledge down the temple ("weird ghost
  // sideburn", the owner, 2026-12-26). 0 at the hairline to 1 about 2 cm in
  const rise = () => { const E = Float32Array.from(hair, v => (v > 0.5 ? 1 : 0)); even(E, 1, 200); const o = E.map(v => { const t = clamp((v - 0.5) / 0.45, 0, 1); return t * t * (3 - 2 * t); }); return even(o, 1, 10); };
  // wrap
  const base = keep.base ??= inTurn(hairBase(s, cams, faces, up, F, p => onProgress(0.1 + 0.3 * p)), { depthView, fuseSlab }), B = evened(base, 200), BN = normalsOf(B.positions, B.indices), shown = new Uint8Array(B.positions.length / 3); // the outside only: a soft cloud has sheets inside it too
  for (const V of faces) { const z = depths(B.positions, B.indices, V, V.w, V.h), { R, t } = V, Q = B.positions; for (let i = 0; i < shown.length; i++) { if (shown[i]) continue; const X = Q[3 * i], Y = Q[3 * i + 1], W = Q[3 * i + 2], q = R[6] * X + R[7] * Y + R[8] * W + t[2], x = Math.round(V.f * (R[0] * X + R[1] * Y + R[2] * W + t[0]) / q + V.cx - 0.5), y = Math.round((V.fy ?? V.f) * (R[3] * X + R[4] * Y + R[5] * W + t[1]) / q + V.cy - 0.5); if (x >= 0 && y >= 0 && x < V.w && y < V.h && q < z[y * V.w + x] + 2 * mm) shown[i] = 1; } }
  let low = 9; { for (let i = 0; i < shown.length; i++) if (shown[i]) low = Math.min(low, rel(B.positions, i)[0]); for (let i = 0; i < shown.length; i++) if (rel(B.positions, i)[0] < low + 0.1) shown[i] = 0; } // its cut edge curls in: hair that goes on down the back isn't drawn onto that
  const find = nearest(B.positions, BN, 3 * mm, shown);
  // ironed first, then moved in and out along its own evened normals until it lies on the head: points drawn straight to their nearest place crossed
  // over each other in every dent, and the fine head of a sparse splat is all dents
  ease(hair, 300); N = normalsOf(P, T);
  let gone = new Float32Array(n); // how far each has moved in all: held to 6 mm, or what's between long hair and a shoulder, near nothing of the fine head, swells into a knot
  const lay = 8; for (let r = 0; r < lay; r++) {
    onProgress(0.4 + 0.45 * r / lay);
    const D = new Float32Array(n), sure = new Float32Array(n), R = rise(); for (let i = 0; i < n; i++) { if (hair[i] < 0.01 || H[i] < low - 0.1) continue; const j = find(P[3 * i], P[3 * i + 1], P[3 * i + 2], N[3 * i], N[3 * i + 1], N[3 * i + 2], (r < 2 ? 25 : 14) * mm); if (j >= 0) { sure[i] = 1; for (let a = 0; a < 3; a++) D[i] += (B.positions[3 * j + a] - P[3 * i + a]) * N[3 * i + a]; } }
    const rounds = 30; even(D, 1, rounds); even(sure, 1, rounds); const Q = Float32Array.from(N); even(Q, 3, 6);
    for (let i = 0; i < n; i++) if (hair[i] >= 0.01 && sure[i] > 0.02) { const far = 6 * mm, h = clamp(gone[i] + hair[i] * R[i] * D[i] / sure[i] * clamp(sure[i] / 0.3, 0, 1) * (views === faces ? 1 : clamp((H[i] - low - 0.1) / 0.3, 0, 1)) /* long hair: let go of bit by bit, not at a ledge */, -far, far) - gone[i], l = Math.hypot(Q[3 * i], Q[3 * i + 1], Q[3 * i + 2]) || 1; gone[i] += h; for (let a = 0; a < 3; a++) P[3 * i + a] += h * Q[3 * i + a] / l; }
    N = normalsOf(P, T);
    for (let k = 0; k < 6; k++) { const A = P.slice(); even(A, 3, 1); for (let i = 0; i < n; i++) if (hair[i] > 0.01) { const x = 3 * i, d = [A[x] - P[x], A[x + 1] - P[x + 1], A[x + 2] - P[x + 2]], h = d[0] * N[x] + d[1] * N[x + 1] + d[2] * N[x + 2]; for (let a = 0; a < 3; a++) P[x + a] += hair[i] * (d[a] - 0.9 * h * N[x + a]); } N = normalsOf(P, T); }
    if (r === 2 || r === lay - 2) { take(finer({ ...m, positions: P, hair, gone }, (x, y, z, i) => hair[i] > 0.02, FINE * mm)); ({ hair, gone } = m); N = normalsOf(P, T); }
  }
  // out to where the hair ends in the photos: a soft cloud's edge is lost when it's made solid, so it was some millimetres small all round. At the
  // model's outline in each close-up, how much further the hair's own colour goes; not counted where it never ends (a dark street behind)
  { const most = 16, sum = new Float32Array(n), cnt = new Float32Array(n), all = [];
    for (const V of faces) { const z = depths(P, T, V, V.w, V.h), { R, t, f, w: W, h: H, rgba } = V, eye = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])), lum = (x, y) => { let q = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const o = 4 * ((y + b) * W + x + a); q += 0.3 * rgba[o] + 0.6 * rgba[o + 1] + 0.1 * rgba[o + 2]; } return q / 9; };
      for (let i = 0; i < n; i++) { if (hair[i] < 0.6) continue; const X = P[3 * i], Y = P[3 * i + 1], Z = P[3 * i + 2]; if (healed(X, Y, Z)) continue; const v = unit([eye[0] - X, eye[1] - Y, eye[2] - Z]); if (Math.abs(v[0] * N[3 * i] + v[1] * N[3 * i + 1] + v[2] * N[3 * i + 2]) > 0.15) continue;
        const q = R[6] * X + R[7] * Y + R[8] * Z + t[2], x = f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / q + V.cx - 0.5, y = (V.fy ?? f) * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / q + V.cy - 0.5, pm = f / q * mm, gx = R[0] * N[3 * i] + R[1] * N[3 * i + 1] + R[2] * N[3 * i + 2], gy = R[3] * N[3 * i] + R[4] * N[3 * i + 1] + R[5] * N[3 * i + 2], g = Math.hypot(gx, gy);
        const go = d => [Math.round(x + gx / g * d * pm), Math.round(y + gy / g * d * pm)], in_ = ([a, b]) => a > 1 && b > 1 && a < W - 2 && b < H - 2; if (!in_(go(-6)) || !in_(go(most + 6))) continue; const [ox, oy] = go(3); if (z[oy * W + ox] < q + 60 * mm) continue; // more of the person behind it: not the outline
        const inside = Math.log(10 + (lum(...go(-6)) + lum(...go(-3))) / 2), beyond = Math.log(10 + (lum(...go(most + 3)) + lum(...go(most + 6))) / 2); if (beyond - inside < 0.5) continue; // nothing lighter behind to see it against
        let d = -3; while (d < most && Math.log(10 + lum(...go(d))) < (inside + beyond) / 2) d++; sum[i] += d; cnt[i]++; } }
    for (let i = 0; i < n; i++) if (cnt[i]) all.push(sum[i] / cnt[i]); all.sort((a, b) => a - b); const mid = all[all.length >> 1] ?? 0; log(`hair reaches ${mid.toFixed(1)} mm (${all[all.length >> 2]?.toFixed(1)} to ${all[(3 * all.length) >> 2]?.toFixed(1)}) past the model, from ${all.length} points`);
    if (all.length > 200) { for (let i = 0; i < n; i++) if (hair[i] > 0.02) { sum[i] += 0.02 * mid; cnt[i] += 0.02; } even(sum, 1, 60); even(cnt, 1, 60); const Q = Float32Array.from(N); even(Q, 3, 10); const R = rise(); for (let i = 0; i < n; i++) if (hair[i] > 0.02 && cnt[i]) { const d = hair[i] * R[i] * clamp(sum[i] / cnt[i], 0, 12) * mm, l = Math.hypot(Q[3 * i], Q[3 * i + 1], Q[3 * i + 2]) || 1; for (let a = 0; a < 3; a++) P[3 * i + a] += d * Q[3 * i + a] / l; } take(finer({ ...m, positions: P, hair }, (x, y, z, i) => hair[i] > 0.02, FINE * mm)); hair = m.hair; N = normalsOf(P, T); } }
  // locks: which way they run, agreed between the close-ups and evened over the surface; then each point's light and dark, gathered along that way in the
  // photos that see it best. A photo on its own has stray ways, and photos a little apart blurred each other's locks
  const found = (await locked) || lockJobs(faces, F, tall).map(q => locksIn(null, q)), Z = views.map(V => depths(P, T, V, V.w, V.h)), G = new Float32Array(6 * n), best = new Int32Array(3 * n).fill(-1), bw = new Float32Array(3 * n), square = new Float32Array(n), eyes = views.map(({ R, t }) => [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])));
  const put = (V, X, Y, W) => { const { R, t, f } = V, q = R[6] * X + R[7] * Y + R[8] * W + t[2]; return [f * (R[0] * X + R[1] * Y + R[2] * W + t[0]) / q + V.cx - 0.5, (V.fy ?? f) * (R[3] * X + R[4] * Y + R[5] * W + t[1]) / q + V.cy - 0.5, q]; };
  if (views !== faces) found.push(...lockJobs(views.slice(faces.length), F, tall).map(q => locksIn(null, q)));
  views.forEach((V, j) => { const { R } = V, l = found[j]; for (let i = 0; i < n; i++) { if (hair[i] < 0.02 || past(V, i)) continue; const X = P[3 * i], Y = P[3 * i + 1], W = P[3 * i + 2], [x, y, q] = put(V, X, Y, W); if (!(x > 1 && y > 1 && x < V.w - 2 && y < V.h - 2)) continue; const o = Math.round(y) * V.w + Math.round(x); if (q > Z[j][o] + 5 * mm) continue;
    const e = eyes[j], v = [e[0] - X, e[1] - Y, e[2] - W], d = Math.hypot(...v), cs = (v[0] * N[3 * i] + v[1] * N[3 * i + 1] + v[2] * N[3 * i + 2]) / d; if (cs < 0.25) continue; if (cs > square[i]) square[i] = cs;
    const a = 0.5 * Math.atan2(2 * l.xy[o], l.xx[o] - l.yy[o]) + Math.PI / 2, co = Math.hypot(l.xx[o] - l.yy[o], 2 * l.xy[o]) / (l.xx[o] + l.yy[o] + 1e-3), c = Math.cos(a), s = Math.sin(a); let g = [c * R[0] + s * R[3], c * R[1] + s * R[4], c * R[2] + s * R[5]]; const h = g[0] * N[3 * i] + g[1] * N[3 * i + 1] + g[2] * N[3 * i + 2]; g = g.map((x, a) => x - h * N[3 * i + a]); const w = cs ** 3 * co ** 2 / (dot(g, g) || 1) * (l.xx[o] + l.yy[o]); G[6 * i] += w * g[0] * g[0]; G[6 * i + 1] += w * g[0] * g[1]; G[6 * i + 2] += w * g[0] * g[2]; G[6 * i + 3] += w * g[1] * g[1]; G[6 * i + 4] += w * g[1] * g[2]; G[6 * i + 5] += w * g[2] * g[2];
    const sharp = cs ** 6 * V.f / d; for (let r = 0; r < 3; r++) if (sharp > bw[3 * i + r]) { for (let z = 2; z > r; z--) { bw[3 * i + z] = bw[3 * i + z - 1]; best[3 * i + z] = best[3 * i + z - 1]; } bw[3 * i + r] = sharp; best[3 * i + r] = j; break; } } });
  even(G, 6, 120); const way = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { if (hair[i] < 0.02) continue; const nn = [N[3 * i], N[3 * i + 1], N[3 * i + 2]], t1 = unit(Math.abs(nn[0]) < 0.8 ? [0, nn[2], -nn[1]] : [-nn[2], 0, nn[0]]), t2 = [nn[1] * t1[2] - nn[2] * t1[1], nn[2] * t1[0] - nn[0] * t1[2], nn[0] * t1[1] - nn[1] * t1[0]], g = G.subarray(6 * i, 6 * i + 6), mul = v => [g[0] * v[0] + g[1] * v[1] + g[2] * v[2], g[1] * v[0] + g[3] * v[1] + g[4] * v[2], g[2] * v[0] + g[4] * v[1] + g[5] * v[2]], A = mul(t1), a = 0.5 * Math.atan2(2 * dot(A, t2), dot(A, t1) - dot(mul(t2), t2)); for (let q = 0; q < 3; q++) way[3 * i + q] = Math.cos(a) * t1[q] + Math.sin(a) * t2[q]; }
  const up1 = new Float32Array(n), reach = 12 * k, step = 1.3 * k;
  for (let i = 0; i < n; i++) { if (hair[i] < 0.02) continue; let sum = 0, ws = 0;
    for (let r = 0; r < 3; r++) { const j = best[3 * i + r]; if (j < 0) continue; const V = views[j], S = found[j].S, z = Z[j], [x0, y0, q0] = put(V, P[3 * i], P[3 * i + 1], P[3 * i + 2]), pm = V.f / q0 * mm; let q = at(S, V.w, V.h, x0, y0), w = 1;
      for (const g of [1, -1]) { let x = x0, y = y0, o = i, px = 0, py = 0; for (let l = step; l <= reach; l += step) { const d = 3 * o; let dx = V.R[0] * way[d] + V.R[1] * way[d + 1] + V.R[2] * way[d + 2], dy = V.R[3] * way[d] + V.R[4] * way[d + 1] + V.R[5] * way[d + 2]; const s = l === step ? g : Math.sign(dx * px + dy * py) || 1; px = s * dx; py = s * dy; x += px * step * pm; y += py * step * pm; if (!(x > 1 && y > 1 && x < V.w - 2 && y < V.h - 2)) break; const O = Math.round(y) * V.w + Math.round(x); if (z.who[O] < 0 || !on[z.who[O]] || hair[z.who[O]] < 0.05) break; o = z.who[O]; const u = Math.exp(-2 * (l / reach) ** 2); q += u * at(S, V.w, V.h, x, y); w += u; } }
      const b = (bw[3 * i + r] / bw[3 * i]) ** 4; sum += b * q / w; ws += b; }
    if (ws) up1[i] = sum / ws; }
  { const e = up1.map(v => v * v), c = Float32Array.from(hair, v => (v > 0.02 ? 1 : 0)); even(e, 1, 40); even(c, 1, 40); for (let i = 0; i < n; i++) if (hair[i] > 0.02) up1[i] = hair[i] * Math.tanh(0.9 * up1[i] / Math.sqrt(e[i] / (c[i] || 1) + 0.05)); } // one height all over: gathering along a lock had flattened them unevenly
  // no locks where every photo looks along the surface (the crown, filmed from no higher than the eyes): what they show there is smeared, and came out as cracked plates
  even(square, 1, 20); for (let i = 0; i < n; i++) up1[i] *= clamp((square[i] - 0.4) / 0.3, 0, 1); even(up1, 1, 2);
  { const R = rise(); for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) P[3 * i + a] += deep * mm * R[i] * up1[i] * N[3 * i + a]; }
  log(`hair: ${(T.length - mesh.indices.length) / 3} triangles added, ${hair.reduce((q, v) => q + (v > 0.5), 0)} points of hair`);
  const { hair: _, gone: __, long: ___, ...rest } = m; return { ...rest, positions: P, locks: hair };
}
