// Hair with locks in it (2026-12-24). A splat's hair is a soft cloud, so a model's hair came out a smooth helmet ("I have an afro", the owner on
// his figurine). Three steps, all on the model's own surface, so nothing has to be joined and it stays closed:
//   finer: the triangles round the head split down to about 2 mm (the body's are 7)
//   wrap:  the hair's points drawn onto a head built on its own fine grid from the close-ups' cameras
//   locks: the light and dark of the close-ups, evened and smoothed along the way the hair runs, raised and lowered on it
// Skin is left alone: the fitted face (mesh.faceW), and whatever has the cheeks' colour rather than the crown's.
import { tsdfMesh } from './mesh.js?v=25';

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

function normalsOf(P, T) {
  const N = new Float32Array(P.length); let vol = 0;
  for (let f = 0; f < T.length; f += 3) { const a = 3 * T[f], b = 3 * T[f + 1], c = 3 * T[f + 2], px = P[b] - P[a], py = P[b + 1] - P[a + 1], pz = P[b + 2] - P[a + 2], qx = P[c] - P[a], qy = P[c + 1] - P[a + 1], qz = P[c + 2] - P[a + 2], x = py * qz - pz * qy, y = pz * qx - px * qz, z = px * qy - py * qx; vol += x * P[a] + y * P[a + 1] + z * P[a + 2]; for (const v of [a, b, c]) { N[v] += x; N[v + 1] += y; N[v + 2] += z; } }
  const g = Math.sign(vol) || 1; for (let i = 0; i < N.length; i += 3) { const l = g * (Math.hypot(N[i], N[i + 1], N[i + 2]) || 1); N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N;
}
function blur(X, W, H, sg) {
  const r = Math.ceil(3 * sg), K = []; let S = 0; for (let i = -r; i <= r; i++) { K.push(Math.exp(-i * i / 2 / sg / sg)); S += K.at(-1); } const A = new Float32Array(W * H), B = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let q = 0; for (let i = -r; i <= r; i++) q += K[i + r] * X[y * W + clamp(x + i, 0, W - 1)]; A[y * W + x] = q / S; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let q = 0; for (let i = -r; i <= r; i++) q += K[i + r] * A[clamp(y + i, 0, H - 1) * W + x]; B[y * W + x] = q / S; } return B;
}
const at = (S, W, H, x, y) => { x = clamp(x, 0, W - 1.001); y = clamp(y, 0, H - 1.001); const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, a = iy * W + ix; return (S[a] * (1 - fx) + S[a + 1] * fx) * (1 - fy) + (S[a + W] * (1 - fx) + S[a + W + 1] * fx) * fy; };

// The locks in a close-up: lighter than what's round them, evened to one contrast everywhere, then smoothed along the way they run (p: pixels a mm).
export function locks(L, W, H, p, k = 1) {
  const fine = blur(L, W, H, Math.max(0.6, 0.8 * k * p)), wide = blur(L, W, H, 5 * k * p), d = fine.map((v, i) => v - wide[i]), e = blur(d.map(v => v * v), W, H, 9 * k * p), S = d.map((v, i) => v / Math.sqrt(e[i] + 0.0009));
  const xx = new Float32Array(W * H), xy = new Float32Array(W * H), yy = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, gx = S[i + 1] - S[i - 1], gy = S[i + W] - S[i - W]; xx[i] = gx * gx; xy[i] = gx * gy; yy[i] = gy * gy; }
  const sg = Math.max(1, 2.2 * k * p), A = blur(xx, W, H, sg), B = blur(xy, W, H, sg), C = blur(yy, W, H, sg), reach = 7 * k * p, step = Math.max(0.7, reach / 9), out = new Float32Array(W * H);
  const way = (x, y) => { const i = clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1), a = 0.5 * Math.atan2(2 * B[i], A[i] - C[i]) + Math.PI / 2; return [Math.cos(a), Math.sin(a)]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let q = S[y * W + x], w = 1; const d0 = way(x, y);
    for (const g of [1, -1]) { let X = x, Y = y, dx = g * d0[0], dy = g * d0[1]; for (let l = step; l <= reach; l += step) { X += dx * step; Y += dy * step; if (X < 0 || Y < 0 || X > W - 1 || Y > H - 1) break; const u = Math.exp(-((l / reach) ** 2) * 2); q += u * at(S, W, H, X, Y); w += u; const [a, b] = way(X, Y), s = Math.sign(a * dx + b * dy) || 1; dx = s * a; dy = s * b; } }
    out[y * W + x] = q / w;
  }
  return out;
}

// How far each pixel's nearest surface is, from a camera.
function depths(P, T, c, W, H) {
  const n = P.length / 3, U = new Float32Array(n), V = new Float32Array(n), Z = new Float32Array(n), R = c.R, t = c.t, fy = c.fy ?? c.f, zb = new Float32Array(W * H).fill(1e9);
  for (let i = 0; i < n; i++) { const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], q = R[6] * x + R[7] * y + R[8] * z + t[2]; Z[i] = q; U[i] = c.f * (R[0] * x + R[1] * y + R[2] * z + t[0]) / q + c.cx - 0.5; V[i] = fy * (R[3] * x + R[4] * y + R[5] * z + t[1]) / q + c.cy - 0.5; }
  for (let f = 0; f < T.length; f += 3) {
    const a = T[f], b = T[f + 1], d = T[f + 2]; if (Z[a] < 0.01 || Z[b] < 0.01 || Z[d] < 0.01) continue; const ar = (U[b] - U[a]) * (V[d] - V[a]) - (U[d] - U[a]) * (V[b] - V[a]); if (!ar) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(U[a], U[b], U[d]))), x1 = Math.min(W - 1, Math.floor(Math.max(U[a], U[b], U[d]))), y0 = Math.max(0, Math.ceil(Math.min(V[a], V[b], V[d]))), y1 = Math.min(H - 1, Math.floor(Math.max(V[a], V[b], V[d])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const w0 = ((U[b] - x) * (V[d] - y) - (U[d] - x) * (V[b] - y)) / ar, w1 = ((U[d] - x) * (V[a] - y) - (U[a] - x) * (V[d] - y)) / ar, w2 = 1 - w0 - w1; if (w0 < -1e-5 || w1 < -1e-5 || w2 < -1e-5) continue; const z = 1 / (w0 / Z[a] + w1 / Z[b] + w2 / Z[d]), i = y * W + x; if (z < zb[i]) zb[i] = z; }
  }
  return zb;
}

// The point of `ids` nearest to a place that faces much the same way, within `far`.
function nearest(P, N, cell) {
  const M = new Map(), k = (a, b, c) => (a + 512) * 1048576 + (b + 512) * 1024 + c + 512, o = [P[0], P[1], P[2]]; for (let i = 0; i < P.length / 3; i++) { const q = k(...[0, 1, 2].map(a => Math.floor((P[3 * i + a] - o[a]) / cell))); let l = M.get(q); if (!l) M.set(q, l = []); l.push(i); }
  return (x, y, z, nx, ny, nz, far) => {
    let bd = far * far, bi = -1; const gx = Math.floor((x - o[0]) / cell), gy = Math.floor((y - o[1]) / cell), gz = Math.floor((z - o[2]) / cell), R = Math.ceil(far / cell);
    for (let r = 0; r <= R; r++) { if (bi >= 0 && Math.sqrt(bd) <= (r - 1) * cell) break; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) { if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== r) continue; const l = M.get(k(gx + a, gy + b, gz + c)); if (l) for (const i of l) { const d = (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2 + (P[3 * i + 2] - z) ** 2; if (d < bd && N[3 * i] * nx + N[3 * i + 1] * ny + N[3 * i + 2] * nz > 0.3) { bd = d; bi = i; } } } }
    return bi;
  };
}

// mesh: with its face found (mesh.face, from face.js). faces: the close-ups' cameras, each with rgba, its picture at the camera's own w x h.
// keep: where the fine head is kept for the next model of the same splat.
// tall: the person's height on the print in mm, when it's for one: the locks are made big enough to print.
export function hairOnto(mesh, s, cams, faces, up, { tall = 0, deep = 0, keep = {}, log = () => {} } = {}) {
  const F = mesh.face; if (!F || faces.length < 6) return mesh;
  const u = unit(up), size = F.size, mm = size / 200, fw = unit(F.forward.map((v, k) => v - dot(F.forward, u) * u[k])), k = tall ? clamp(0.9 * 1750 / tall / 9, 1, 2.2) : 1; if (!deep) deep = 2.4 * k;
  const c0 = F.centre.map((v, a) => v - fw[a] * 0.35 * size), rel = (P, i) => { const v = [P[3 * i] - c0[0], P[3 * i + 1] - c0[1], P[3 * i + 2] - c0[2]]; return [dot(v, u) / size, Math.hypot(...v) / size, (dot(v, fw) / size) - 0.35]; };
  const zone = (P, i, slack = 0) => { const [h, r] = rel(P, i); return h > -0.5 - slack && r < 0.95 + slack; };
  let m, P, T, n, on, pairs;
  const take = x => { m = x; P = Float32Array.from(m.positions); T = m.indices; n = P.length / 3; on = Uint8Array.from({ length: n }, (_, i) => (zone(P, i) ? 1 : 0)); pairs = []; for (let f = 0; f < T.length; f += 3) for (let j = 0; j < 3; j++) { const a = T[f + j], b = T[f + (j + 1) % 3]; if (on[a] && on[b] && a < b) pairs.push(a, b); } };
  take(finer(mesh, (x, y, z, i) => zone(mesh.positions, i), 2.4 * mm)); const fit = m.faceW || new Float32Array(n);
  const even = (X, w, times) => { for (let t = 0; t < times; t++) { const a = new Float32Array(X.length), q = new Uint8Array(n); for (let e = 0; e < pairs.length; e += 2) { const i = pairs[e], j = pairs[e + 1]; q[i]++; q[j]++; for (let c = 0; c < w; c++) { a[w * i + c] += X[w * j + c]; a[w * j + c] += X[w * i + c]; } } for (let i = 0; i < n; i++) if (q[i]) for (let c = 0; c < w; c++) X[w * i + c] = (X[w * i + c] + a[w * i + c] / q[i]) / 2; } return X; };
  // what each point looks like in the close-ups, and which of them see it squarely
  const look = (fields, N) => {
    const out = new Float32Array(4 * n), lit = new Float32Array(n);
    for (const [V, z, S] of fields) { const { R, t, f } = V, W = V.w, H = V.h, fy = V.fy ?? f, eye = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2]));
      for (let i = 0; i < n; i++) { if (!on[i]) continue; const X = P[3 * i], Y = P[3 * i + 1], Z = P[3 * i + 2], q = R[6] * X + R[7] * Y + R[8] * Z + t[2], x = f * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / q + V.cx - 0.5, y = fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / q + V.cy - 0.5; if (!(x > 1 && y > 1 && x < W - 2 && y < H - 2)) continue;
        const o = Math.round(y) * W + Math.round(x); if (q > z[o] + 5 * mm) continue; const v = unit([eye[0] - X, eye[1] - Y, eye[2] - Z]), cs = v[0] * N[3 * i] + v[1] * N[3 * i + 1] + v[2] * N[3 * i + 2]; if (cs < 0.2) continue;
        const w = cs ** 14; lit[i] += w; for (let a = 0; a < 3; a++) out[4 * i + a] += w * V.rgba[4 * o + a]; if (S) out[4 * i + 3] += w * at(S, W, H, x, y); } }
    for (let i = 0; i < n; i++) if (lit[i]) for (let a = 0; a < 4; a++) out[4 * i + a] /= lit[i]; return { out, lit };
  };
  let N = normalsOf(P, T), seen = look(faces.map(V => [V, depths(P, T, V, V.w, V.h)]), N);
  // hair: nearer the crown's colour than the cheeks', above the neck, and not the fitted face
  const crown = [], skin = []; for (let i = 0; i < n; i += 3) { if (!seen.lit[i]) continue; const [h, , f] = rel(P, i), q = [0, 1, 2].map(a => seen.out[4 * i + a]); if (h > 0.45) crown.push(q); if (Math.abs(h) < 0.12) skin.push([f, q]); }
  if (crown.length < 50 || skin.length < 50) return mesh; skin.sort((a, b) => b[0] - a[0]);
  const mid = A => [0, 1, 2].map(a => A.map(q => q[a]).sort((x, y) => x - y)[A.length >> 1]), hc = mid(crown), sc = mid(skin.slice(0, Math.ceil(skin.length / 4)).map(x => x[1])), ax = sc.map((v, a) => v - hc[a]), al = dot(ax, ax);
  log(`hair ${hc.map(Math.round)} skin ${sc.map(Math.round)}`); if (al < 30 ** 2) return mesh; // bald, or a hood up: nothing to tell them apart by
  let hair = new Float32Array(n); const edge = i => clamp((rel(P, i)[0] + 0.5) / 0.12, 0, 1) * clamp((0.95 - rel(P, i)[1]) / 0.1, 0, 1) * (1 - clamp(1.6 * fit[i], 0, 1) * (1 - clamp((rel(P, i)[0] - 0.3) / 0.08, 0, 1))); // the fitted face is left alone but for its forehead, which a fringe can cover
  let known = new Float32Array(n); for (let i = 0; i < n; i++) if (seen.lit[i]) { known[i] = 1; const d = [0, 1, 2].map(a => seen.out[4 * i + a] - hc[a]), q = dot(d, ax) / al, tint = (d[2] - d[0]) / 40; /* bluer than the hair: a hood, not a highlight */ hair[i] = clamp((0.6 - q) / 0.25, 0, 1) * clamp(1.6 - tint, 0, 1); }
  even(hair, 1, 30); even(known, 1, 30); // what no close-up sees squarely goes by what's round it; a print's inside walls touch nothing seen, and stay as they are
  for (let i = 0; i < n; i++) hair[i] = known[i] > 0.02 ? hair[i] / known[i] * edge(i) : 0;
  // wrap
  const B = keep.base ??= tsdfMesh(s, [...faces, ...cams], { box: { c: c0, up: u, r: size, floor: -0.62 * size, top: 0.95 * size, plane: null }, up: u, res: 170, views: 36, imgW: 512, clean: 3, close: 3, opaque: 0.7, smooth: 25 }), BN = normalsOf(B.positions, B.indices), find = nearest(B.positions, BN, 3 * mm);
  // ironed first: the model's own hair has dents a centimetre deep, and points drawn out of one fold over each other
  for (let k = 0; k < 90; k++) { const A = P.slice(); even(A, 3, 1); for (let i = 0; i < 3 * n; i++) P[i] += hair[(i / 3) | 0] * (A[i] - P[i]); } N = normalsOf(P, T);
  for (let r = 0; r < 6; r++) {
    if (r === 2 || r === 4) { // where a dent was drawn out its triangles are long: points slid along the surface to even them, and split again
      for (let k = 0; k < 10; k++) { const A = P.slice(); even(A, 3, 1); for (let i = 0; i < n; i++) { const d = [0, 1, 2].map(a => A[3 * i + a] - P[3 * i + a]), h = dot(d, [N[3 * i], N[3 * i + 1], N[3 * i + 2]]); for (let a = 0; a < 3; a++) P[3 * i + a] += hair[i] * (d[a] - 0.8 * h * N[3 * i + a]); } N = normalsOf(P, T); }
      take(finer({ ...m, positions: P, hair }, (x, y, z, i) => hair[i] > 0.02, 2.4 * mm)); hair = m.hair; N = normalsOf(P, T);
    }
    const D = new Float32Array(3 * n); for (let i = 0; i < n; i++) { if (hair[i] < 0.01) continue; const j = find(P[3 * i], P[3 * i + 1], P[3 * i + 2], N[3 * i], N[3 * i + 1], N[3 * i + 2], (r < 2 ? 25 : 14) * mm); if (j >= 0) for (let a = 0; a < 3; a++) D[3 * i + a] = B.positions[3 * j + a] - P[3 * i + a]; } even(D, 3, r < 4 ? 6 : 2); for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) P[3 * i + a] += hair[i] * D[3 * i + a]; N = normalsOf(P, T); }
  // mended: where a fold still collapsed (long edges, or neighbours facing apart) the surface is stretched smooth over it, split, and laid down again
  for (let r = 0; r < 4; r++) {
    let bad = new Float32Array(n); for (let e = 0; e < pairs.length; e += 2) { const i = pairs[e], j = pairs[e + 1], a = 3 * i, b = 3 * j; if ((P[a] - P[b]) ** 2 + (P[a + 1] - P[b + 1]) ** 2 + (P[a + 2] - P[b + 2]) ** 2 > (4 * mm) ** 2 || N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2] < -0.2) bad[i] = bad[j] = 1; }
    even(bad, 1, 4); for (let i = 0; i < n; i++) bad[i] = Math.min(1, 6 * bad[i]) * Math.min(1, 2 * hair[i]);
    for (let k = 0; k < 40; k++) { const A = P.slice(); even(A, 3, 1); for (let i = 0; i < 3 * n; i++) P[i] += bad[(i / 3) | 0] * (A[i] - P[i]); }
    take(finer({ ...m, positions: P, hair, bad }, (x, y, z, i) => bad[i] > 0.1, 2.4 * mm)); ({ hair, bad } = m); N = normalsOf(P, T);
    const D = new Float32Array(3 * n); for (let i = 0; i < n; i++) if (bad[i] > 0.05) { const j = find(P[3 * i], P[3 * i + 1], P[3 * i + 2], N[3 * i], N[3 * i + 1], N[3 * i + 2], 14 * mm); if (j >= 0) for (let a = 0; a < 3; a++) D[3 * i + a] = B.positions[3 * j + a] - P[3 * i + a]; }
    even(D, 3, 5); for (let i = 0; i < 3 * n; i++) P[i] += bad[(i / 3) | 0] * D[i]; N = normalsOf(P, T);
  }
  // locks
  const S = faces.map(V => { const L = new Float32Array(V.w * V.h); for (let i = 0; i < L.length; i++) L[i] = Math.log(8 + 0.3 * V.rgba[4 * i] + 0.6 * V.rgba[4 * i + 1] + 0.1 * V.rgba[4 * i + 2]); const eye = [0, 1, 2].map(a => -(V.R[a] * V.t[0] + V.R[3 + a] * V.t[1] + V.R[6 + a] * V.t[2])), p = V.f / Math.hypot(...eye.map((v, a) => v - F.centre[a])) * mm; return [V, depths(P, T, V, V.w, V.h), locks(L, V.w, V.h, p, k)]; });
  seen = look(S, N); const up1 = new Float32Array(n); for (let i = 0; i < n; i++) if (seen.lit[i]) up1[i] = hair[i] * Math.tanh(seen.out[4 * i + 3] * 1.1); even(up1, 1, 1);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) P[3 * i + a] += deep * mm * up1[i] * N[3 * i + a];
  log(`hair: ${(T.length - mesh.indices.length) / 3} triangles added, ${hair.reduce((q, v) => q + (v > 0.5), 0)} points of hair`);
  const { hair: _, bad: __, ...rest } = m; return { ...rest, positions: P };
}
