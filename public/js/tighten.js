// A long walk's cameras, tightened (2026-12-25). The depth solve (js/roomsolve.js) puts every frame about right, but on house 1 the same spot seen on another pass was 63 px off
// (median) and the splat trained every wall several times over. Here the matches are made into points in the room, and all cameras and points are moved together until they agree
// (bundle adjustment), loosely at first and tighter each round, as wrong matches can only be told once the cameras are nearly right. 63 -> 28 px with more places seen twice, -> 2 here.
const HOLD = [0.15, 0.03], STEP = [0.03, 0.01], APART = [1, 4]; // metres, radians; and how many frames on each frame's step is held to
const ROUNDS = [[40, 40], [20, 20], [10, 10], [5, 5], [4, 4]]; // px a point may miss by, to be made and to stay

// In a browser off the page's own thread, as it takes a minute or two.
export function tightened({ log, onProgress, ...d }) {
  if (typeof Worker === 'undefined') return tighten({ log, onProgress, ...d });
  return new Promise((ok, no) => { const w = new Worker(new URL('./tighten-worker.js?v=2', import.meta.url), { type: 'module' }), end = (f, v) => { w.terminate(); f(v); };
    w.onmessage = ({ data }) => { if (data.log) log(data.log); else if (data.p != null) onProgress(data.p); else end(ok, data.out); }; w.onerror = e => end(no, new Error(e.message || 'the worker failed')); w.postMessage(d); });
}

// R: [9 numbers, world to camera], T: [3], kp: [Float32Array, 6 a keypoint, x and y first], matches: [{ a, b, ia, ib }] already checked against the two views' geometry.
export function tighten({ R, T, f, cx, cy, kp, matches, log = () => {}, onProgress = () => {} }) {
  const n = R.length, P = new Float64Array(12 * n); for (let i = 0; i < n; i++) { P.set(R[i], 12 * i); P.set(T[i], 12 * i + 9); }
  const tracks = tracksOf(kp, matches), obsN = tracks.start[tracks.n], start = P.slice(); let last = null;
  // each keypoint as a direction, x and y at depth 1
  const X = new Float64Array(obsN), Y = new Float64Array(obsN); for (let o = 0; o < obsN; o++) { const K = kp[tracks.img[o]], k = 6 * tracks.key[o]; X[o] = (K[k] - cx) / f; Y[o] = (K[k + 1] - cy) / f; }
  for (let r = 0; r < ROUNDS.length; r++) {
    const [make, keep] = ROUNDS[r]; let g = points(P, tracks, X, Y, make / f); const e0 = missed(P, g, f);
    adjust(P, g, n, keep / f / 4, start, r < 2 ? 12 : 20, onProgress && (k => onProgress((r + k) / ROUNDS.length))); g = pruned(P, g, keep / f); adjust(P, g, n, keep / f / 4, start, 8);
    const seen = new Int32Array(n); for (let o = 0; o < g.o; o++) seen[g.cam[o]]++; carry(P, start, seen); last = { g, seen };
    log(`round ${r + 1}: ${g.n} points seen ${(g.o / Math.max(1, g.n)).toFixed(1)} times, off by ${e0.toFixed(1)} -> ${missed(P, g, f).toFixed(2)} px, ${seen.filter(v => v < 12).length} frames held by their neighbours`);
  }
  const { g, seen } = last, pts = []; for (let p = 0; p < g.n; p++) { const track = []; for (let o = g.from[p]; o < g.from[p + 1]; o++) track.push([g.cam[o], g.key[o]]); pts.push({ xyz: [g.xyz[3 * p], g.xyz[3 * p + 1], g.xyz[3 * p + 2]], track }); }
  return { R: Array.from({ length: n }, (_, i) => P.slice(12 * i, 12 * i + 9)), T: Array.from({ length: n }, (_, i) => [...P.slice(12 * i + 9, 12 * i + 12)]), points: pts, seen };
}

// Matches joined into tracks: every keypoint that is the same spot, the pairs with most in common first. Two tracks with a keypoint each in the same frame are two spots, and
// aren't joined: a wrong match here and there would otherwise run hundreds of spots together.
function tracksOf(kp, matches) {
  const off = new Int32Array(kp.length + 1); kp.forEach((k, i) => (off[i + 1] = off[i] + k.length / 6)); const N = off[kp.length], up = new Int32Array(N).map((_, i) => i), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, on = new Uint8Array(N), of = new Map(), mark = new Int32Array(kp.length); let stamp = 0;
  for (const m of [...matches].sort((x, y) => y.ia.length - x.ia.length)) for (let k = 0; k < m.ia.length; k++) {
    const a = off[m.a] + m.ia[k], b = off[m.b] + m.ib[k]; let x = find(a), y = find(b); on[a] = on[b] = 1; if (x === y) continue;
    let A = of.get(x) ?? [m.a], B = of.get(y) ?? [m.b]; stamp++; for (const c of A) mark[c] = stamp; if (B.some(c => mark[c] === stamp)) continue;
    if (A.length < B.length) { [x, y] = [y, x]; [A, B] = [B, A]; } up[y] = x; for (const c of B) A.push(c); of.set(x, A); of.delete(y);
  }
  const size = new Int32Array(N); let total = 0; for (let i = 0; i < N; i++) if (on[i]) { size[find(i)]++; total++; }
  const at = new Int32Array(N).fill(-1), start = [0]; let t = 0, s = 0; for (let i = 0; i < N; i++) if (size[i] > 1) { at[i] = s; s += size[i]; start.push(s); t++; }
  const img = new Int32Array(s), key = new Int32Array(s); for (let c = 0; c < kp.length; c++) for (let i = off[c]; i < off[c + 1]; i++) if (on[i]) { const r = find(i); if (at[r] >= 0) { img[at[r]] = c; key[at[r]++] = i - off[c]; } }
  return { n: t, start: Int32Array.from(start), img, key };
}

// Each track's place in the room: from pairs of its views, the place most of them agree on within tol; what's left over may be another.
function points(P, tr, X, Y, tol) {
  const xyz = [], from = [0], cam = [], key = [], ox = [], oy = [], q = [0, 0, 0], d = new Float64Array(3 * 256), c = new Float64Array(3 * 256);
  const miss = (o, V) => { const i = 12 * tr.img[o], z = P[i + 6] * V[0] + P[i + 7] * V[1] + P[i + 8] * V[2] + P[i + 11]; if (!(z > 0.05)) return 1e9; return Math.hypot((P[i] * V[0] + P[i + 1] * V[1] + P[i + 2] * V[2] + P[i + 9]) / z - X[o], (P[i + 3] * V[0] + P[i + 4] * V[1] + P[i + 5] * V[2] + P[i + 10]) / z - Y[o]); };
  for (let t = 0; t < tr.n; t++) {
    let L = []; for (let o = tr.start[t]; o < tr.start[t + 1]; o++) L.push(o); if (L.length > 250) L = L.filter((_, i) => i % Math.ceil(L.length / 250) === 0);
    for (let again = 0; again < 3 && L.length > 1; again++) {
      const m = L.length; for (let j = 0; j < m; j++) { const o = L[j], i = 12 * tr.img[o], a = X[o], b = Y[o]; for (let k = 0; k < 3; k++) { d[3 * j + k] = P[i + k] * a + P[i + 3 + k] * b + P[i + 6 + k]; c[3 * j + k] = -(P[i + k] * P[i + 9] + P[i + 3 + k] * P[i + 10] + P[i + 6 + k] * P[i + 11]); } const l = Math.hypot(d[3 * j], d[3 * j + 1], d[3 * j + 2]); for (let k = 0; k < 3; k++) d[3 * j + k] /= l; }
      let best = null, hit = 1, tries = 0; const pairs = (m * (m - 1)) / 2, every = Math.max(1, Math.floor(pairs / 24)); let np = 0;
      for (let gap = m - 1; gap > 0; gap--) for (let j = 0; j + gap < m; j++) { if (np++ % every) continue; const k = j + gap, e = d[3 * j] * d[3 * k] + d[3 * j + 1] * d[3 * k + 1] + d[3 * j + 2] * d[3 * k + 2]; if (e > 0.99966 || tr.img[L[j]] === tr.img[L[k]]) continue; /* under 1.5 degrees apart: how far off can't be told */ tries++;
        const wx = c[3 * j] - c[3 * k], wy = c[3 * j + 1] - c[3 * k + 1], wz = c[3 * j + 2] - c[3 * k + 2], p = wx * d[3 * j] + wy * d[3 * j + 1] + wz * d[3 * j + 2], r = wx * d[3 * k] + wy * d[3 * k + 1] + wz * d[3 * k + 2], den = 1 - e * e, s = (e * r - p) / den, u = (r - e * p) / den; if (s <= 0 || u <= 0) continue;
        for (let h = 0; h < 3; h++) q[h] = (c[3 * j + h] + s * d[3 * j + h] + c[3 * k + h] + u * d[3 * k + h]) / 2; let v = 0; for (const o of L) if (miss(o, q) < tol) v++; if (v > hit) { hit = v; best = [...q]; if (v === m) { gap = 0; break; } } }
      if (!best) break; const used = new Set(), mine = [], rest = []; for (const o of L.map(o => [miss(o, best), o]).sort((a, b) => a[0] - b[0])) { if (o[0] < tol && !used.has(tr.img[o[1]])) { used.add(tr.img[o[1]]); mine.push(o[1]); } else rest.push(o[1]); }
      if (mine.length < 2) break; xyz.push(...best); for (const o of mine) { cam.push(tr.img[o]); key.push(tr.key[o]); ox.push(X[o]); oy.push(Y[o]); } from.push(cam.length); L = rest.sort((a, b) => a - b);
    }
  }
  return { n: from.length - 1, o: cam.length, xyz: Float64Array.from(xyz), from: Int32Array.from(from), cam: Int32Array.from(cam), key: Int32Array.from(key), x: Float64Array.from(ox), y: Float64Array.from(oy) };
}

const offs = (P, g) => { const e = new Float64Array(g.o); for (let p = 0; p < g.n; p++) { const a = g.xyz[3 * p], b = g.xyz[3 * p + 1], c = g.xyz[3 * p + 2]; for (let o = g.from[p]; o < g.from[p + 1]; o++) { const i = 12 * g.cam[o], z = P[i + 6] * a + P[i + 7] * b + P[i + 8] * c + P[i + 11]; e[o] = z > 0.05 ? Math.hypot((P[i] * a + P[i + 1] * b + P[i + 2] * c + P[i + 9]) / z - g.x[o], (P[i + 3] * a + P[i + 4] * b + P[i + 5] * c + P[i + 10]) / z - g.y[o]) : 1e9; } } return e; };
const missed = (P, g, f) => { const e = offs(P, g).sort(); return f * (e[e.length >> 1] || 0); };
function pruned(P, g, tol) { // without the views that miss, and the points left with one, or seen from one side only
  const e = offs(P, g), xyz = [], from = [0], cam = [], key = [], x = [], y = [];
  for (let p = 0; p < g.n; p++) { const L = []; for (let o = g.from[p]; o < g.from[p + 1]; o++) if (e[o] < tol) L.push(o); if (L.length < 2) continue; const V = g.xyz.subarray(3 * p, 3 * p + 3), D = L.map(o => { const i = 12 * g.cam[o], v = [0, 1, 2].map(k => V[k] + P[i + k] * P[i + 9] + P[i + 3 + k] * P[i + 10] + P[i + 6 + k] * P[i + 11]), l = Math.hypot(...v); return v.map(a => a / l); }); let wide = false; for (let a = 0; a < D.length && !wide; a++) for (let b = a + 1; b < D.length; b++) if (D[a][0] * D[b][0] + D[a][1] * D[b][1] + D[a][2] * D[b][2] < 0.99966) { wide = true; break; } if (!wide) continue; xyz.push(...V); for (const o of L) { cam.push(g.cam[o]); key.push(g.key[o]); x.push(g.x[o]); y.push(g.y[o]); } from.push(cam.length); }
  return { n: from.length - 1, o: cam.length, xyz: Float64Array.from(xyz), from: Int32Array.from(from), cam: Int32Array.from(cam), key: Int32Array.from(key), x: Float64Array.from(x), y: Float64Array.from(y) };
}

// Frames few points hold go where the nearest well-held frame went: the step between them stays what the depth solve made it.
function carry(P, start, seen) {
  const n = seen.length, ok = i => seen[i] >= 12, near = i => { for (let d = 1; d < n; d++) { if (i - d >= 0 && ok(i - d)) return i - d; if (i + d < n && ok(i + d)) return i + d; } return -1; };
  for (let i = 0; i < n; i++) { if (ok(i)) continue; const j = near(i); if (j < 0) return; const a = 12 * i, b = 12 * j, S = start, R = new Float64Array(9), t = [0, 0, 0]; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) R[3 * r + c] = S[a + 3 * r] * S[b + 3 * c] + S[a + 3 * r + 1] * S[b + 3 * c + 1] + S[a + 3 * r + 2] * S[b + 3 * c + 2]; t[r] = S[a + 9 + r] - R[3 * r] * S[b + 9] - R[3 * r + 1] * S[b + 10] - R[3 * r + 2] * S[b + 11]; }
    for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) P[a + 3 * r + c] = R[3 * r] * P[b + c] + R[3 * r + 1] * P[b + 3 + c] + R[3 * r + 2] * P[b + 6 + c]; P[a + 9 + r] = R[3 * r] * P[b + 9] + R[3 * r + 1] * P[b + 10] + R[3 * r + 2] * P[b + 11] + t[r]; } }
}

// All cameras and points moved together so the points land on their keypoints: Levenberg-Marquardt, the points folded away (Schur), the cameras by conjugate gradients.
// soft: how far a point may miss before it counts for less (Cauchy), as wrong matches are still among them.
// start: where each camera is drawn back to, gently (HOLD): matches alone let stretches few of them tie to the rest lean off the level floor and square walls they started from.
function adjust(P, g, n, soft, start, iters, onProgress = () => {}) {
  const { o: O, n: N, from, cam, x, y, xyz } = g; if (!N) return; const Jc = new Float64Array(12 * O), Jp = new Float64Array(6 * O), r = new Float64Array(2 * O), B = new Float64Array(36 * n), gc = new Float64Array(6 * n), C = new Float64Array(6 * N), gp = new Float64Array(3 * N), Ci = new Float64Array(6 * N), M = new Float64Array(36 * n), s2 = soft * soft;
  const cost = (P, V) => { let s = 0; for (let p = 0; p < N; p++) { const a = V[3 * p], b = V[3 * p + 1], c = V[3 * p + 2]; for (let o = from[p]; o < from[p + 1]; o++) { const i = 12 * cam[o], z = P[i + 6] * a + P[i + 7] * b + P[i + 8] * c + P[i + 11]; if (!(z > 0.05)) { s += 20; continue; } const u = (P[i] * a + P[i + 1] * b + P[i + 2] * c + P[i + 9]) / z - x[o], v = (P[i + 3] * a + P[i + 4] * b + P[i + 5] * c + P[i + 10]) / z - y[o]; s += Math.log1p((u * u + v * v) / s2); } } return s; };
  // how far camera c is from its start: moved (in its own axes) and turned, each over HOLD
  const pull = (P, c) => { const i = 12 * c, d = [0, 0, 0], w = [0, 0, 0], S = start; for (let k = 0; k < 3; k++) { const a = -(P[i + k] * P[i + 9] + P[i + 3 + k] * P[i + 10] + P[i + 6 + k] * P[i + 11]) + S[i + k] * S[i + 9] + S[i + 3 + k] * S[i + 10] + S[i + 6 + k] * S[i + 11]; for (let h = 0; h < 3; h++) d[h] += P[i + 3 * h + k] * a; } const at = (r, q) => P[i + 3 * r] * S[i + 3 * q] + P[i + 3 * r + 1] * S[i + 3 * q + 1] + P[i + 3 * r + 2] * S[i + 3 * q + 2]; w[0] = (at(2, 1) - at(1, 2)) / 2; w[1] = (at(0, 2) - at(2, 0)) / 2; w[2] = (at(1, 0) - at(0, 1)) / 2; return { d, w, e: (d[0] ** 2 + d[1] ** 2 + d[2] ** 2) / HOLD[0] ** 2 + (w[0] ** 2 + w[1] ** 2 + w[2] ** 2) / HOLD[1] ** 2 }; };
  // and each frame's step to the ones after it, as the depth solve measured it: on a plain wall few points hold a frame, and each would wander off alone
  const E = []; for (const k of APART) for (let c = 0; c + k < n; c++) E.push([c, c + k]);
  const rel = (P, c, q) => { const a = 12 * c, b = 12 * q, R = new Float64Array(12); for (let r = 0; r < 3; r++) { for (let k = 0; k < 3; k++) R[3 * r + k] = P[b + 3 * r] * P[a + 3 * k] + P[b + 3 * r + 1] * P[a + 3 * k + 1] + P[b + 3 * r + 2] * P[a + 3 * k + 2]; R[9 + r] = P[b + 9 + r] - R[3 * r] * P[a + 9] - R[3 * r + 1] * P[a + 10] - R[3 * r + 2] * P[a + 11]; } return R; }, was = E.map(([c, q]) => rel(start, c, q));
  const step = (P, e) => { const [c, q] = E[e], A = rel(P, c, q), B = was[e], at = (r, k) => A[3 * r] * B[3 * k] + A[3 * r + 1] * B[3 * k + 1] + A[3 * r + 2] * B[3 * k + 2], g = Math.sqrt(q - c); return [(at(2, 1) - at(1, 2)) / 2 / STEP[1] / g, (at(0, 2) - at(2, 0)) / 2 / STEP[1] / g, (at(1, 0) - at(0, 1)) / 2 / STEP[1] / g, (A[9] - B[9]) / STEP[0] / g, (A[10] - B[10]) / STEP[0] / g, (A[11] - B[11]) / STEP[0] / g]; }, sq = v => v.reduce((s, x) => s + x * x, 0), Je = new Float64Array(72 * E.length);
  const cost2 = (P, V) => { let s = cost(P, V); for (let e = 0; e < E.length; e++) s += Math.log1p(sq(step(P, e))); for (let c = 0; c < n; c++) s += Math.log1p(pull(P, c).e); return s; };
  let lam = 1e-4, now = cost2(P, xyz);
  for (let it = 0; it < iters; it++) {
    B.fill(0); gc.fill(0); C.fill(0); gp.fill(0);
    for (let p = 0; p < N; p++) { const a = xyz[3 * p], b = xyz[3 * p + 1], c = xyz[3 * p + 2]; for (let o = from[p]; o < from[p + 1]; o++) {
      const i = 12 * cam[o], qx = P[i] * a + P[i + 1] * b + P[i + 2] * c, qy = P[i + 3] * a + P[i + 4] * b + P[i + 5] * c, qz = P[i + 6] * a + P[i + 7] * b + P[i + 8] * c, X = qx + P[i + 9], Y = qy + P[i + 10], Z = qz + P[i + 11], jc = 12 * o, jp = 6 * o; if (!(Z > 0.05)) { Jc.fill(0, jc, jc + 12); Jp.fill(0, jp, jp + 6); r[2 * o] = r[2 * o + 1] = 0; continue; }
      const z = 1 / Z, u = X * z, v = Y * z, eu = u - x[o], ev = v - y[o], w = Math.sqrt(1 / (s2 + eu * eu + ev * ev)), k = w * z; r[2 * o] = w * eu; r[2 * o + 1] = w * ev; // weights already squared-rooted
      // a small turn on the left: d(q) = w x q
      Jc[jc] = k * (-u * qy); Jc[jc + 1] = k * (qz + u * qx); Jc[jc + 2] = k * -qy; Jc[jc + 3] = k; Jc[jc + 4] = 0; Jc[jc + 5] = -k * u; Jc[jc + 6] = k * (-qz - v * qy); Jc[jc + 7] = k * (v * qx); Jc[jc + 8] = k * qx; Jc[jc + 9] = 0; Jc[jc + 10] = k; Jc[jc + 11] = -k * v;
      for (let h = 0; h < 3; h++) { Jp[jp + h] = k * (P[i + h] - u * P[i + 6 + h]); Jp[jp + 3 + h] = k * (P[i + 3 + h] - v * P[i + 6 + h]); }
      const e = 36 * cam[o], q = 6 * cam[o]; for (let h = 0; h < 6; h++) { gc[q + h] -= Jc[jc + h] * r[2 * o] + Jc[jc + 6 + h] * r[2 * o + 1]; for (let l = h; l < 6; l++) B[e + 6 * h + l] += Jc[jc + h] * Jc[jc + l] + Jc[jc + 6 + h] * Jc[jc + 6 + l]; }
      const A0 = Jp[jp], A1 = Jp[jp + 1], A2 = Jp[jp + 2], B0 = Jp[jp + 3], B1 = Jp[jp + 4], B2 = Jp[jp + 5], cp = 6 * p; C[cp] += A0 * A0 + B0 * B0; C[cp + 1] += A0 * A1 + B0 * B1; C[cp + 2] += A0 * A2 + B0 * B2; C[cp + 3] += A1 * A1 + B1 * B1; C[cp + 4] += A1 * A2 + B1 * B2; C[cp + 5] += A2 * A2 + B2 * B2; gp[3 * p] -= A0 * r[2 * o] + B0 * r[2 * o + 1]; gp[3 * p + 1] -= A1 * r[2 * o] + B1 * r[2 * o + 1]; gp[3 * p + 2] -= A2 * r[2 * o] + B2 * r[2 * o + 1];
    } }
    for (let c = 0; c < n; c++) { const { d, w, e } = pull(P, c), i = 12 * c, k = 1 / (1 + e), a = k / HOLD[0] ** 2, b = k / HOLD[1] ** 2, x = P[i + 9], y = P[i + 10], z = P[i + 11], J = [[0, z, -y, -1, 0, 0], [-z, 0, x, 0, -1, 0], [y, -x, 0, 0, 0, -1]]; // the camera's place under a small turn and move
      for (let r = 0; r < 3; r++) { gc[6 * c + r] -= b * w[r]; B[36 * c + 7 * r] += b; for (let h = 0; h < 6; h++) { gc[6 * c + h] -= a * J[r][h] * d[r]; for (let l = h; l < 6; l++) B[36 * c + 6 * h + l] += a * J[r][h] * J[r][l]; } } }
    for (let e = 0; e < E.length; e++) { const r0 = step(P, e), k = Math.sqrt(1 / (1 + sq(r0))), at = 72 * e; for (let s = 0; s < 2; s++) { const c = E[e][s], i = 12 * c, keep = P.slice(i, i + 12); for (let h = 0; h < 6; h++) { const d = new Float64Array(6); d[h] = 1e-6; turn(P, i, d, 0); const r1 = step(P, e); P.set(keep, i); for (let r = 0; r < 6; r++) Je[at + 36 * s + 6 * r + h] = k * (r1[r] - r0[r]) / 1e-6; }
      for (let h = 0; h < 6; h++) { for (let r = 0; r < 6; r++) gc[6 * c + h] -= k * r0[r] * Je[at + 36 * s + 6 * r + h]; for (let l = h; l < 6; l++) for (let r = 0; r < 6; r++) B[36 * c + 6 * h + l] += Je[at + 36 * s + 6 * r + h] * Je[at + 36 * s + 6 * r + l]; } } }
    for (let c = 0; c < n; c++) for (let h = 0; h < 6; h++) for (let l = 0; l < h; l++) B[36 * c + 6 * h + l] = B[36 * c + 6 * l + h];
    let done = false;
    for (let tries = 0; tries < 6; tries++) {
      for (let p = 0; p < N; p++) { const i = 6 * p, m = 1 + lam, a = C[i] * m + 1e-9, b = C[i + 1], c = C[i + 2], d = C[i + 3] * m + 1e-9, e = C[i + 4], q = C[i + 5] * m + 1e-9, A = d * q - e * e, D = c * e - b * q, E = b * e - c * d, k = 1 / (a * A + b * D + c * E); Ci[i] = A * k; Ci[i + 1] = D * k; Ci[i + 2] = E * k; Ci[i + 3] = (a * q - c * c) * k; Ci[i + 4] = (b * c - a * e) * k; Ci[i + 5] = (a * d - b * b) * k; }
      const damp = new Float64Array(6 * n); for (let c = 0; c < 6 * n; c++) damp[c] = lam * B[36 * ((c / 6) | 0) + 7 * (c % 6)] + 1e-3; // the last holds what nothing sees
      const Hp = new Float64Array(3), Sx = (v, out) => { out.fill(0); for (let c = 0; c < n; c++) for (let h = 0; h < 6; h++) { let s = damp[6 * c + h] * v[6 * c + h]; for (let l = 0; l < 6; l++) s += B[36 * c + 6 * h + l] * v[6 * c + l]; out[6 * c + h] = s; } for (let e = 0; e < E.length; e++) for (let s = 0; s < 2; s++) { const a = 72 * e + 36 * s, b = 72 * e + 36 * (1 - s), c = 6 * E[e][s], q = 6 * E[e][1 - s]; for (let r = 0; r < 6; r++) { let t = 0; for (let h = 0; h < 6; h++) t += Je[b + 6 * r + h] * v[q + h]; for (let h = 0; h < 6; h++) out[c + h] += Je[a + 6 * r + h] * t; } } for (let p = 0; p < N; p++) through(p, v, out, -1); };
      const through = (p, v, out, sg) => { Hp[0] = Hp[1] = Hp[2] = 0; for (let o = from[p]; o < from[p + 1]; o++) { const q = 6 * cam[o], jc = 12 * o, jp = 6 * o; let a = 0, b = 0; for (let h = 0; h < 6; h++) { a += Jc[jc + h] * v[q + h]; b += Jc[jc + 6 + h] * v[q + h]; } Hp[0] += Jp[jp] * a + Jp[jp + 3] * b; Hp[1] += Jp[jp + 1] * a + Jp[jp + 4] * b; Hp[2] += Jp[jp + 2] * a + Jp[jp + 5] * b; } back(p, Hp[0], Hp[1], Hp[2], out, sg); };
      const back = (p, a, b, c, out, sg) => { const i = 6 * p, u = Ci[i] * a + Ci[i + 1] * b + Ci[i + 2] * c, v = Ci[i + 1] * a + Ci[i + 3] * b + Ci[i + 4] * c, w = Ci[i + 2] * a + Ci[i + 4] * b + Ci[i + 5] * c; for (let o = from[p]; o < from[p + 1]; o++) { const q = 6 * cam[o], jc = 12 * o, jp = 6 * o, e = sg * (Jp[jp] * u + Jp[jp + 1] * v + Jp[jp + 2] * w), f = sg * (Jp[jp + 3] * u + Jp[jp + 4] * v + Jp[jp + 5] * w); for (let h = 0; h < 6; h++) out[q + h] += Jc[jc + h] * e + Jc[jc + 6 + h] * f; } };
      // each camera's own block, the points folded away, to steer the gradients
      M.set(B); for (let c = 0; c < 6 * n; c++) M[36 * ((c / 6) | 0) + 7 * (c % 6)] += damp[c]; const E = new Float64Array(18), EC = new Float64Array(18); for (let p = 0; p < N; p++) { const i = 6 * p; for (let o = from[p]; o < from[p + 1]; o++) { const jc = 12 * o, jp = 6 * o, m = 36 * cam[o]; for (let h = 0; h < 6; h++) for (let l = 0; l < 3; l++) E[3 * h + l] = Jc[jc + h] * Jp[jp + l] + Jc[jc + 6 + h] * Jp[jp + 3 + l]; for (let h = 0; h < 6; h++) { const a = E[3 * h], b = E[3 * h + 1], c = E[3 * h + 2]; EC[3 * h] = a * Ci[i] + b * Ci[i + 1] + c * Ci[i + 2]; EC[3 * h + 1] = a * Ci[i + 1] + b * Ci[i + 3] + c * Ci[i + 4]; EC[3 * h + 2] = a * Ci[i + 2] + b * Ci[i + 4] + c * Ci[i + 5]; } for (let h = 0; h < 6; h++) for (let l = 0; l < 6; l++) M[m + 6 * h + l] -= EC[3 * h] * E[3 * l] + EC[3 * h + 1] * E[3 * l + 1] + EC[3 * h + 2] * E[3 * l + 2]; } }
      for (let c = 0; c < n; c++) invert6(M, 36 * c);
      const rhs = Float64Array.from(gc); for (let p = 0; p < N; p++) back(p, gp[3 * p], gp[3 * p + 1], gp[3 * p + 2], rhs, -1);
      const dx = new Float64Array(6 * n), res = Float64Array.from(rhs), z = new Float64Array(6 * n), A = new Float64Array(6 * n), pre = () => { for (let c = 0; c < n; c++) for (let h = 0; h < 6; h++) { let s = 0; for (let l = 0; l < 6; l++) s += M[36 * c + 6 * h + l] * res[6 * c + l]; z[6 * c + h] = s; } }, dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
      pre(); const d = Float64Array.from(z); let rz = dot(res, z); const rz0 = rz; for (let k = 0; k < 80 && rz > 1e-4 * rz0; k++) { Sx(d, A); const al = rz / dot(d, A); if (!(al > 0)) break; for (let i = 0; i < dx.length; i++) { dx[i] += al * d[i]; res[i] -= al * A[i]; } pre(); const nz = dot(res, z), be = nz / rz; rz = nz; for (let i = 0; i < d.length; i++) d[i] = z[i] + be * d[i]; }
      const P2 = P.slice(), V2 = xyz.slice(); for (let c = 0; c < n; c++) turn(P2, 12 * c, dx, 6 * c);
      for (let p = 0; p < N; p++) { let a = gp[3 * p], b = gp[3 * p + 1], c = gp[3 * p + 2]; for (let o = from[p]; o < from[p + 1]; o++) { const q = 6 * cam[o], jc = 12 * o, jp = 6 * o; let s = 0, t = 0; for (let h = 0; h < 6; h++) { s += Jc[jc + h] * dx[q + h]; t += Jc[jc + 6 + h] * dx[q + h]; } a -= Jp[jp] * s + Jp[jp + 3] * t; b -= Jp[jp + 1] * s + Jp[jp + 4] * t; c -= Jp[jp + 2] * s + Jp[jp + 5] * t; } const i = 6 * p; V2[3 * p] += Ci[i] * a + Ci[i + 1] * b + Ci[i + 2] * c; V2[3 * p + 1] += Ci[i + 1] * a + Ci[i + 3] * b + Ci[i + 4] * c; V2[3 * p + 2] += Ci[i + 2] * a + Ci[i + 4] * b + Ci[i + 5] * c; }
      const next = cost2(P2, V2); if (next < now) { done = now - next < 2e-4 * now; P.set(P2); xyz.set(V2); now = next; lam = Math.max(1e-8, lam / 5); break; } lam = Math.max(1e-6, lam * 8); if (tries === 5) done = true;
    }
    onProgress((it + 1) / iters); if (done) break;
  }
}
function turn(P, i, d, q) { // the camera turned by a small rotation on the left, and moved
  const x = d[q], y = d[q + 1], z = d[q + 2], a = Math.hypot(x, y, z), s = a > 1e-9 ? Math.sin(a) / a : 1, c = a > 1e-9 ? (1 - Math.cos(a)) / (a * a) : 0.5, E = [1 - c * (y * y + z * z), c * x * y - s * z, c * x * z + s * y, c * x * y + s * z, 1 - c * (x * x + z * z), c * y * z - s * x, c * x * z - s * y, c * y * z + s * x, 1 - c * (x * x + y * y)], R = P.slice(i, i + 9);
  for (let r = 0; r < 3; r++) { for (let k = 0; k < 3; k++) P[i + 3 * r + k] = E[3 * r] * R[k] + E[3 * r + 1] * R[3 + k] + E[3 * r + 2] * R[6 + k]; P[i + 9 + r] += d[q + 3 + r]; }
}
function invert6(M, at) { // in place, symmetric and positive
  const L = new Float64Array(36), I = new Float64Array(36); for (let i = 0; i < 6; i++) for (let j = 0; j <= i; j++) { let s = M[at + 6 * i + j]; for (let k = 0; k < j; k++) s -= L[6 * i + k] * L[6 * j + k]; L[6 * i + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[7 * j]; }
  for (let c = 0; c < 6; c++) for (let i = c; i < 6; i++) { let s = i === c ? 1 : 0; for (let k = c; k < i; k++) s -= L[6 * i + k] * I[6 * k + c]; I[6 * i + c] = s / L[7 * i]; }
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { let s = 0; for (let k = Math.max(i, j); k < 6; k++) s += I[6 * k + i] * I[6 * k + j]; M[at + 6 * i + j] = s; }
}
