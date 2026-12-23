// Carve detail (a tick on the model page, off): the photos' shading carved into the surface, so folds, seams and hair the scan was too coarse
// to hold cast real shadows and print (the owner's idea, 2026-12-22). Darker than what's round it goes in, lighter comes out: a fold is
// dark because light doesn't reach it. A print is dark for no such reason: where the hue changes too it's left alone, but a grey pattern
// on white can't be told from shadow, and is carved.
// mesh: { positions, indices, faceW? }, tex: { uv (per corner), colors, atlas: { w, h, rgba } } -> both again, triangles cut in four when
// there's room. depth: the most a point moves, a share of the longest side.
export function carve(mesh, tex, { depth = 0.0028, most = 300_000 } = {}) {
  let { positions: P, indices: T, faceW: W } = mesh, { uv, colors: C } = tex;
  if (T.length / 3 < most) { // a point every ~7 mm on a person is too few for a fold
    const mid = new Map(), p = Array.from(P), c = Array.from(C), w = W && Array.from(W), nt = new Uint32Array(4 * T.length), nu = new Float32Array(4 * uv.length); let k = 0;
    const half = (a, b) => { const key = a < b ? a * 67108864 + b : b * 67108864 + a; let m = mid.get(key); if (m == null) { m = p.length / 3; mid.set(key, m); for (let i = 0; i < 3; i++) { p.push((p[3 * a + i] + p[3 * b + i]) / 2); c.push((c[3 * a + i] + c[3 * b + i]) / 2); } w?.push((w[a] + w[b]) / 2); } return m; };
    for (let f = 0; f < T.length; f += 3) {
      const v = [T[f], T[f + 1], T[f + 2]], m = [half(v[0], v[1]), half(v[1], v[2]), half(v[2], v[0])], U = [0, 1, 2].map(j => [uv[2 * (f + j)], uv[2 * (f + j) + 1]]), M = [0, 1, 2].map(j => [0, 1].map(a => (U[j][a] + U[(j + 1) % 3][a]) / 2));
      for (const [i, u] of [[v[0], U[0]], [m[0], M[0]], [m[2], M[2]], [m[0], M[0]], [v[1], U[1]], [m[1], M[1]], [m[2], M[2]], [m[1], M[1]], [v[2], U[2]], [m[0], M[0]], [m[1], M[1]], [m[2], M[2]]]) { nt[k] = i; nu[2 * k] = u[0]; nu[2 * k + 1] = u[1]; k++; }
    }
    P = Float32Array.from(p); T = nt; uv = nu; C = C.constructor.from(c); W = w && Float32Array.from(w);
  } else P = P.slice();
  const n = P.length / 3, { w, h, rgba } = tex.atlas, L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), cnt = new Uint16Array(n);
  for (let i = 0; i < T.length; i++) { const v = T[i], x = Math.min(w - 1, Math.max(0, Math.round(uv[2 * i] * w - 0.5))), y = Math.min(h - 1, Math.max(0, Math.round(uv[2 * i + 1] * h - 0.5))), o = 4 * (y * w + x), r = rgba[o] + 6, g = rgba[o + 1] + 6, b = rgba[o + 2] + 6; L[v] += Math.log(0.3 * r + 0.6 * g + 0.1 * b); A[v] += Math.log(r / g); B[v] += Math.log(b / g); cnt[v]++; }
  for (let v = 0; v < n; v++) { const c = cnt[v] || 1; L[v] /= c; A[v] /= c; B[v] /= c; }
  const even = (X, times) => { let Q = X; for (let t = 0; t < times; t++) { const s = new Float32Array(n), c = new Uint16Array(n); for (let f = 0; f < T.length; f += 3) { const a = T[f], b = T[f + 1], d = T[f + 2]; s[a] += Q[b] + Q[d]; s[b] += Q[a] + Q[d]; s[d] += Q[a] + Q[b]; c[a] += 2; c[b] += 2; c[d] += 2; } for (let v = 0; v < n; v++) s[v] = c[v] ? (Q[v] + s[v] / c[v]) / 2 : Q[v]; Q = s; } return Q; };
  const fineL = even(L, 2), hue = [A, B].map(X => { const a = even(X, 2), b = even(a, 40); return a.map((q, v) => q - b[v]); }), wideL = even(fineL, 40); // 40 rounds: a couple of centimetres on a person
  const N = new Float32Array(3 * n), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; let vol = 0;
  for (let f = 0; f < T.length; f += 3) { const [a, b, c] = [3 * T[f], 3 * T[f + 1], 3 * T[f + 2]], u = [0, 1, 2].map(k => P[b + k] - P[a + k]), v = [0, 1, 2].map(k => P[c + k] - P[a + k]), q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (let k = 0; k < 3; k++) { N[a + k] += q[k]; N[b + k] += q[k]; N[c + k] += q[k]; vol += q[k] * P[a + k]; } }
  for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const reach = depth * Math.max(...hi.map((v, k) => v - lo[k])) * Math.sign(vol || 1); let move = new Float32Array(n);
  // the face keeps its own detail (js/face.js): there dark is an eyebrow, not a hollow
  for (let v = 0; v < n; v++) move[v] = Math.tanh((fineL[v] - wideL[v]) / 0.18) * Math.exp(-((hue[0][v] ** 2 + hue[1][v] ** 2) / 0.05 ** 2)) * (1 - (W ? Math.min(1, W[v]) : 0));
  move = even(move, 1);
  // where the points are packed closer than usual (round the face, js/face.js) the rounds above reach less far and noise came out as
  // speckle in the hair: moved less there, by how much closer
  const gap = new Float32Array(n), ends = new Uint16Array(n); for (let f = 0; f < T.length; f++) { const a = T[f], b = T[f % 3 === 2 ? f - 2 : f + 1], d = Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]); gap[a] += d; gap[b] += d; ends[a]++; ends[b]++; }
  for (let v = 0; v < n; v++) gap[v] /= ends[v] || 1; const usual = Float32Array.from(gap).sort()[Math.floor(0.7 * n)]; for (let v = 0; v < n; v++) move[v] *= Math.min(1, gap[v] / usual) ** 2;
  for (let v = 0; v < n; v++) { const l = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1; for (let k = 0; k < 3; k++) P[3 * v + k] += reach * move[v] * N[3 * v + k] / l; }
  return { mesh: { ...mesh, positions: P, indices: T, ...(W ? { faceW: W } : {}) }, tex: { ...tex, uv, colors: C } };
}
