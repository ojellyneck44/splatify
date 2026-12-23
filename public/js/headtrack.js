// Where the head was in each close-up. People move their heads a few degrees while they're filmed, and the cameras are solved from
// the street and the body: the owner's head was 2.5 degrees and 23 px off (median, up to 6 degrees) in 350 px close-ups, so its two
// sides were learnt doubled and streaked (Splat 31, 2026-12-23). Here the head is solved on its own: the same spots of hair and skin
// are followed from close-up to close-up, and each close-up's camera is moved round the head until they agree. No browser needed.
const ap = (R, p) => [R[0] * p[0] + R[1] * p[1] + R[2] * p[2], R[3] * p[0] + R[4] * p[1] + R[5] * p[2], R[6] * p[0] + R[7] * p[1] + R[8] * p[2]];
const mul = (A, B) => Array.from({ length: 9 }, (_, i) => A[3 * (i / 3 | 0)] * B[i % 3] + A[3 * (i / 3 | 0) + 1] * B[3 + i % 3] + A[3 * (i / 3 | 0) + 2] * B[6 + i % 3]);
const turn = w => { const a = Math.hypot(...w); if (a < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1]; const [x, y, z] = w.map(v => v / a), c = Math.cos(a), s = Math.sin(a), v = 1 - c; return [c + x * x * v, x * y * v - z * s, x * z * v + y * s, y * x * v + z * s, c + y * y * v, y * z * v - x * s, z * x * v - y * s, z * y * v + x * s, c + z * z * v]; };
const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN;

// the pairs of close-ups worth matching: seen from within `most` degrees of each other round the head
export function headPairs(cams, C, most = 50) {
  const dir = cams.map(k => { const X = ap(k.R, C).map((v, i) => v + k.t[i]), l = Math.hypot(...X); return [0, 1, 2].map(i => (k.R[i] * X[0] + k.R[3 + i] * X[1] + k.R[6 + i] * X[2]) / l); }), out = [], near = Math.cos(most * Math.PI / 180);
  for (let a = 0; a < cams.length; a++) for (let b = a + 1; b < cams.length; b++) if (dir[a][0] * dir[b][0] + dir[a][1] * dir[b][1] + dir[a][2] * dir[b][2] > near) out.push([a, b]);
  return out;
}

// the symmetric system A x = b, in place (A: n x n row by row); null when it isn't positive definite
function solve(A, b, n) {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j]; for (let k = 0; k < j; k++) d -= A[j * n + k] ** 2;
    if (!(d > 0)) return null; d = Math.sqrt(d); A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) { let s = A[i * n + j]; for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k]; A[i * n + j] = s / d; }
  }
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; }
  return b;
}
const inv3 = m => { const [a, b, c, , e, f, , , i] = m, A = e * i - f * f, B = c * f - b * i, D = b * f - c * e, det = a * A + b * B + c * D; return Math.abs(det) > 1e-30 ? [A / det, B / det, D / det, B / det, (a * i - c * c) / det, (b * c - a * f) / det, D / det, (b * c - a * f) / det, (a * e - b * b) / det] : null; };

// cams: [{ R, t, fx, fy, cx, cy }], one a close-up. spots: [Float32Array x, y, x, y ...], its features' places in px. matches:
// [{ a, b, ia, ib }]. head: { C, r }. Returns { poses: [{ R, t } or null where too little was seen], error (px), used, turned (degrees, of those used) } or null.
export function trackHead({ cams, spots, matches, head, reach = 0.95, least = 12 }) {
  const N = cams.length, f = median(cams.map(k => k.fx)), q = cams.map(k => ap(k.R, head.C).map((v, i) => v + k.t[i]));
  // spots on the head only: its disc in the close-up, not the street beside it or the shoulders
  const on = cams.map((k, i) => { const u = k.fx * q[i][0] / q[i][2] + k.cx, v = k.fy * q[i][1] / q[i][2] + k.cy, r2 = (reach * k.fx * head.r / q[i][2]) ** 2; return j => (spots[i][2 * j] - u) ** 2 + (spots[i][2 * j + 1] - v) ** 2 < r2; });
  const base = [0]; for (const s of spots) base.push(base.at(-1) + s.length / 2);
  const up = new Int32Array(base[N]).map((_, i) => i), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (const { a, b, ia, ib } of matches) for (let k = 0; k < ia.length; k++) if (on[a](ia[k]) && on[b](ib[k])) up[find(base[a] + ia[k])] = find(base[b] + ib[k]);
  const sets = new Map(); for (let c = 0; c < N; c++) for (let j = 0; j < spots[c].length / 2; j++) { const r = find(base[c] + j); if (r !== base[c] + j || up[r] !== r || sets.has(r)) (sets.get(r) || sets.set(r, []).get(r)).push({ c, x: spots[c][2 * j], y: spots[c][2 * j + 1] }); else sets.set(r, [{ c, x: spots[c][2 * j], y: spots[c][2 * j + 1] }]); }
  // one spot can't be in a close-up twice: a set that says so has joined two spots
  const tracks = [...sets.values()].filter(s => s.length >= 2 && new Set(s.map(o => o.c)).size === s.length).map(obs => ({ obs, X: null }));
  if (tracks.length < 50) return null;
  const pose = cams.map(k => ({ R: k.R.slice(), d: [0, 0, 0] })), from = cams.map(k => k.R); // a point X (from the head's middle) is at pose.R X + q + d
  const see = (c, X) => { const p = ap(pose[c].R, X), k = cams[c]; p[0] += q[c][0] + pose[c].d[0]; p[1] += q[c][1] + pose[c].d[1]; p[2] += q[c][2] + pose[c].d[2]; return { p, x: k.fx * p[0] / p[2] + k.cx, y: k.fy * p[1] / p[2] + k.cy }; };
  const place = t => { // the point nearest the rays through its spots
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0];
    for (const o of t.obs) { const k = cams[o.c], R = pose[o.c].R, l0 = [(o.x - k.cx) / k.fx, (o.y - k.cy) / k.fy, 1], l = Math.hypot(...l0), w = [0, 1, 2].map(i => q[o.c][i] + pose[o.c].d[i]), D = [0, 1, 2].map(i => (R[i] * l0[0] + R[3 + i] * l0[1] + R[6 + i] * l0[2]) / l), E = [0, 1, 2].map(i => -(R[i] * w[0] + R[3 + i] * w[1] + R[6 + i] * w[2])); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const m = (r === c ? 1 : 0) - D[r] * D[c]; A[3 * r + c] += m; b[r] += m * E[c]; } }
    const I = inv3(A); if (!I) return null; const X = ap(I, b); return Math.hypot(...X) < 1.6 * head.r ? X : null;
  };
  // rounds of placing the spots and moving close-ups and spots together (Levenberg-Marquardt on robust errors), trusting ever smaller misses.
  // A light pull to the frames' cameras (3 degrees, 25 px) keeps the head as a whole where the body's cameras have it
  const wr = 1 / (3 * Math.PI / 180) ** 2, wd = q.map(p => (f / (25 * p[2])) ** 2); let live = [], error = 0;
  for (const [tol, rounds] of [[30, 6], [15, 6], [8, 6], [4, 8], [2.5, 8]]) {
    live = [];
    for (const t of tracks) { t.X = place(t); if (!t.X) continue; const good = t.obs.filter(o => { const s = see(o.c, t.X); return s.p[2] > 0 && Math.hypot(s.x - o.x, s.y - o.y) < 3 * tol; }); if (good.length >= 2) live.push({ X: t.X, obs: good }); }
    if (live.length < 50) return null;
    const cost = () => { let e = 0; for (const t of live) for (const o of t.obs) { const s = see(o.c, t.X), r2 = (s.x - o.x) ** 2 + (s.y - o.y) ** 2; e += tol * tol * Math.log(1 + r2 / (tol * tol)); } for (let c = 0; c < N; c++) { const w = off(pose[c].R, from[c]); e += wr * (w[0] ** 2 + w[1] ** 2 + w[2] ** 2) + wd[c] * (pose[c].d[0] ** 2 + pose[c].d[1] ** 2 + pose[c].d[2] ** 2); } return e; };
    let lam = 1e-3, now = cost();
    for (let it = 0; it < rounds; it++) {
      const n = 6 * N, S = new Float64Array(n * n), g = new Float64Array(n), pts = [];
      for (let c = 0; c < N; c++) { const w = off(pose[c].R, from[c]); for (let i = 0; i < 3; i++) { S[(6 * c + i) * (n + 1)] += wr * (1 + lam); g[6 * c + i] -= wr * w[i]; S[(6 * c + 3 + i) * (n + 1)] += wd[c] * (1 + lam); g[6 * c + 3 + i] -= wd[c] * pose[c].d[i]; } }
      for (const t of live) {
        const V = [0, 0, 0, 0, 0, 0, 0, 0, 0], h = [0, 0, 0], W = [];
        for (const o of t.obs) {
          const { p, x, y } = see(o.c, t.X), k = cams[o.c], R = pose[o.c].R, a = ap(R, t.X), ex = o.x - x, ey = o.y - y, w = 1 / (1 + (ex * ex + ey * ey) / (tol * tol));
          const jx = [k.fx / p[2], 0, -k.fx * p[0] / p[2] ** 2], jy = [0, k.fy / p[2], -k.fy * p[1] / p[2] ** 2];
          const J = [jx, jy].map(j => [a[1] * j[2] - a[2] * j[1], a[2] * j[0] - a[0] * j[2], a[0] * j[1] - a[1] * j[0], ...j]), P = [jx, jy].map(j => [0, 1, 2].map(i => j[0] * R[i] + j[1] * R[3 + i] + j[2] * R[6 + i])), m = new Float64Array(18), b = 6 * o.c;
          for (let i = 0; i < 6; i++) { g[b + i] += w * (J[0][i] * ex + J[1][i] * ey); for (let j = 0; j < 6; j++) S[(b + i) * n + b + j] += w * (J[0][i] * J[0][j] + J[1][i] * J[1][j]) * (i === j ? 1 + lam : 1); for (let j = 0; j < 3; j++) m[3 * i + j] = w * (J[0][i] * P[0][j] + J[1][i] * P[1][j]); }
          for (let i = 0; i < 3; i++) { h[i] += w * (P[0][i] * ex + P[1][i] * ey); for (let j = 0; j < 3; j++) V[3 * i + j] += w * (P[0][i] * P[0][j] + P[1][i] * P[1][j]) * (i === j ? 1 + lam : 1); }
          W.push({ b, m });
        }
        const I = inv3(V); if (!I) { pts.push(null); continue; }
        for (const A of W) { const Y = new Float64Array(18); for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) Y[3 * i + j] = A.m[3 * i] * I[j] + A.m[3 * i + 1] * I[3 + j] + A.m[3 * i + 2] * I[6 + j]; for (let i = 0; i < 6; i++) g[A.b + i] -= Y[3 * i] * h[0] + Y[3 * i + 1] * h[1] + Y[3 * i + 2] * h[2]; for (const B of W) for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) S[(A.b + i) * n + B.b + j] -= Y[3 * i] * B.m[3 * j] + Y[3 * i + 1] * B.m[3 * j + 1] + Y[3 * i + 2] * B.m[3 * j + 2]; }
        pts.push({ I, h, W });
      }
      const x = solve(S, g, n); if (!x) { lam *= 10; continue; }
      const old = pose.map(p => ({ R: p.R, d: p.d })), oldX = live.map(t => t.X);
      for (let c = 0; c < N; c++) pose[c] = { R: mul(turn([x[6 * c], x[6 * c + 1], x[6 * c + 2]]), pose[c].R), d: pose[c].d.map((v, i) => v + x[6 * c + 3 + i]) };
      live.forEach((t, i) => { const s = pts[i]; if (!s) return; const r = s.h.slice(); for (const { b, m } of s.W) for (let j = 0; j < 3; j++) for (let k = 0; k < 6; k++) r[j] -= m[3 * k + j] * x[b + k]; const dX = ap(s.I, r); t.X = t.X.map((v, j) => v + dX[j]); });
      const next = cost(); if (next < now) { const small = now - next < 1e-4 * now; now = next; lam = Math.max(1e-7, lam / 5); if (small) break; } else { old.forEach((p, c) => { pose[c] = p; }); live.forEach((t, i) => { t.X = oldX[i]; }); lam *= 10; }
    }
  }
  const seen = new Array(N).fill(0), miss = [];
  for (const t of live) for (const o of t.obs) { const s = see(o.c, t.X), e = Math.hypot(s.x - o.x, s.y - o.y); miss.push(e); if (e < 5) seen[o.c]++; }
  // a head doesn't jump 8 degrees and back between the close-ups filmed before and after (the owner's: one 20.6 degrees off, where the rest were under 6)
  const deg = v => Math.hypot(...v) * 180 / Math.PI, by = pose.map((p, c) => off(p.R, from[c])), sure = [...by.keys()].filter(c => seen[c] >= least), apart = (a, b) => deg(by[a].map((v, i) => v - by[b][i]));
  const jumps = sure.filter((c, i) => sure.length > 2 && [sure[i - 1] ?? sure[i + 2], sure[i + 1] ?? sure[i - 2]].every(n => apart(c, n) > 8)); for (const c of jumps) seen[c] = 0;
  // t back from the head's middle to the scene's origin
  const poses = pose.map((p, c) => { if (seen[c] < least) return null; const m = ap(p.R, head.C); return { R: p.R, t: [0, 1, 2].map(i => q[c][i] + p.d[i] - m[i]) }; });
  return { poses, seen, points: live.length, error: median(miss), used: poses.filter(Boolean).length, turned: by.filter((_, c) => poses[c]).map(deg) };
}
// the turn (radians, as a vector) from B to A
function off(A, B) { const R = mul(A, [B[0], B[3], B[6], B[1], B[4], B[7], B[2], B[5], B[8]]), w = [R[7] - R[5], R[2] - R[6], R[3] - R[1]], s = Math.hypot(...w), a = Math.atan2(s, R[0] + R[4] + R[8] - 1); return s > 1e-12 ? w.map(v => v / s * a) : [0, 0, 0]; }
