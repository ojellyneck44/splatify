// COLMAP checks every pair of frames for matches that fit one camera move, on one core: 269 of the 294 s a person's cameras took (2026-12-14).
// Nearly all of that goes on frames that don't show the same thing: some 10,000 guesses each before it gives up. This finds those first, on
// several cores, and leaves them out, with the clearly wrong matches of the rest. It's loose on purpose (`tol` is well over COLMAP's own 4 px,
// and a pair must only beat chance): COLMAP still does the deciding.
// keypoints: 6 floats each, x, y and the feature's shape (a11 a12 a21 a22), which lets three matches stand for nine points (Chum's 3-LAF).
const N = 9;
// the smallest eigenvector of a symmetric 9x9 (upper part in S), by inverse iteration
function nullish(S, out) {
  const L = nullish.L ??= new Float64Array(81), v = nullish.v ??= new Float64Array(9); let tr = 0; for (let i = 0; i < N; i++) tr += S[i * N + i]; const e = 1e-10 * tr + 1e-300;
  for (let i = 0; i < N; i++) for (let j = 0; j <= i; j++) { let s = S[j * N + i] + (i === j ? e : 0); for (let k = 0; k < j; k++) s -= L[i * N + k] * L[j * N + k]; if (i === j) { if (!(s > 0)) s = e; L[i * N + i] = Math.sqrt(s); } else L[i * N + j] = s / L[j * N + j]; }
  v.fill(1);
  for (let it = 0; it < 4; it++) { for (let i = 0; i < N; i++) { let s = v[i]; for (let k = 0; k < i; k++) s -= L[i * N + k] * v[k]; v[i] = s / L[i * N + i]; } for (let i = N - 1; i >= 0; i--) { let s = v[i]; for (let k = i + 1; k < N; k++) s -= L[k * N + i] * v[k]; v[i] = s / L[i * N + i]; } let l = 0; for (let i = 0; i < N; i++) l += v[i] * v[i]; l = Math.sqrt(l); if (!(l > 0) || !Number.isFinite(l)) return false; for (let i = 0; i < N; i++) v[i] /= l; }
  for (let i = 0; i < N; i++) out[i] = v[i]; return true;
}
const add = (S, x, y, u, w) => { const r = add.r ??= new Float64Array(9); r[0] = u * x; r[1] = u * y; r[2] = u; r[3] = w * x; r[4] = w * y; r[5] = w; r[6] = x; r[7] = y; r[8] = 1; for (let i = 0; i < N; i++) for (let j = i; j < N; j++) S[i * N + j] += r[i] * r[j]; };
// squared Sampson distance to F, in the same units as the points
const off = (F, x, y, u, w) => { const a = F[0] * x + F[1] * y + F[2], b = F[3] * x + F[4] * y + F[5], c = F[6] * x + F[7] * y + F[8], d = F[0] * u + F[3] * w + F[6], e = F[1] * u + F[4] * w + F[7], n = u * a + w * b + c; return n * n / (a * a + b * b + d * d + e * e); };

// Which of a pair's matches to keep (indices into ia/ib): none when no one camera move explains enough of them.
export function pruneMatches(ka, kb, ia, ib, { width, height, tol = 0.006, minKeep = 0, tries = 700, rand = Math.random } = {}) {
  const n = ia.length; if (n < (minKeep || 15)) return []; // COLMAP's own least
  const s = 2 / Math.max(width, height), cx = width / 2, cy = height / 2, P = new Float64Array(n * 4), t2 = (tol * 2) ** 2; // points from -1 to 1, tol of the long side
  for (let i = 0; i < n; i++) { const a = 6 * ia[i], b = 6 * ib[i]; P[4 * i] = (ka[a] - cx) * s; P[4 * i + 1] = (ka[a + 1] - cy) * s; P[4 * i + 2] = (kb[b] - cx) * s; P[4 * i + 3] = (kb[b + 1] - cy) * s; }
  const m = Math.min(n, 250), some = new Int32Array(m); for (let i = 0; i < m; i++) some[i] = m === n ? i : Math.floor((i + rand()) * n / m);
  const S = new Float64Array(81), F = new Float64Array(9), best = new Float64Array(9); let top = 0, need = tries; best.fill(NaN);
  const count = F => { let c = 0; for (let i = 0; i < m; i++) { const k = 4 * some[i]; if (off(F, P[k], P[k + 1], P[k + 2], P[k + 3]) < t2) c++; } return c; };
  for (let t = 0; t < need; t++) {
    S.fill(0); const i0 = Math.floor(rand() * n), i1 = Math.floor(rand() * n), i2 = Math.floor(rand() * n); if (i0 === i1 || i1 === i2 || i0 === i2) continue;
    for (const i of [i0, i1, i2]) { const a = 6 * ia[i], b = 6 * ib[i], k = 4 * i, g = 3 * s; add(S, P[k], P[k + 1], P[k + 2], P[k + 3]); for (let c = 0; c < 2; c++) add(S, P[k] + g * ka[a + 2 + c], P[k + 1] + g * ka[a + 4 + c], P[k + 2] + g * kb[b + 2 + c], P[k + 3] + g * kb[b + 4 + c]); }
    if (!nullish(S, F)) continue; let c = count(F);
    if (c < 5 || c < 0.7 * top) continue;
    for (let it = 0; it < 4; it++) { S.fill(0); for (let i = 0; i < m; i++) { const k = 4 * some[i]; if (off(F, P[k], P[k + 1], P[k + 2], P[k + 3]) < t2) add(S, P[k], P[k + 1], P[k + 2], P[k + 3]); } const G = new Float64Array(9); if (!nullish(S, G)) break; const d = count(G); if (d <= c && it) break; if (d >= c) { c = d; F.set(G); } else break; } // a guess that's nearly right, fitted to all it explains
    if (c > top) { top = c; best.set(F); need = Math.min(tries, Math.max(40, Math.ceil(Math.log(0.001) / Math.log(1 - Math.min(0.999, (c / m) ** 3))))); }
  }
  const keep = []; for (let i = 0; i < n; i++) { const k = 4 * i; if (off(best, P[k], P[k + 1], P[k + 2], P[k + 3]) < t2) keep.push(i); }
  return keep.length < (minKeep || Math.max(10, 4 + 1.5 * Math.sqrt(n))) ? [] : keep; // matches at random agree this well one time in 20: 8 of 16, 12 of 40, 20 of 150, 29 of 300
}

// Every pair, on up to 6 workers (js/prune-worker.js). matches: [{ a, b, ia, ib }] as SiftMatcher gives them.
export async function pruneAll(features, matches, { salt = 0, loose = false, workers = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1)) } = {}) {
  const { width, height } = features[0], out = matches.slice(); let next = 0;
  const ws = Array.from({ length: workers }, () => new Worker(new URL('./prune-worker.js?v=2', import.meta.url), { type: 'module' }));
  try {
    await Promise.all(ws.map(async w => {
      const ask = msg => new Promise((res, rej) => { w.onmessage = e => res(e.data); w.onerror = e => rej(new Error(e.message || 'prune worker')); w.postMessage(msg); });
      await ask({ keypoints: features.map(f => f.keypoints), width, height, salt, tol: loose ? 0.008 : 0.006, minKeep: loose ? 8 : 0 });
      while (next < matches.length) { const from = next; next += 16; const part = matches.slice(from, from + 16), got = await ask({ pairs: part.map(p => ({ a: p.a, b: p.b, ia: p.ia, ib: p.ib })) }); got.forEach((g, i) => { out[from + i] = { ...part[i], ia: g.ia, ib: g.ib }; }); }
    }));
  } finally { ws.forEach(w => w.terminate()); }
  return out.filter(p => p.ia.length);
}

// How much of what it was given a solve explains: the share of the matches within 4 px of where its cameras put them. Cameras in two parts that
// hang together wrongly leave the matches between the parts out.
export function explained({ images, camera: { focal: f, cx, cy } }, features, matches) {
  let given = 0, fit = 0; const E = new Float64Array(9), R = new Float64Array(9), t2 = (4 / f) ** 2;
  for (const p of matches) {
    const I = images[p.a], J = images[p.b]; if (!I.registered || !J.registered) continue;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) R[3 * a + b] = J.R[3 * a] * I.R[3 * b] + J.R[3 * a + 1] * I.R[3 * b + 1] + J.R[3 * a + 2] * I.R[3 * b + 2];
    const t = [0, 1, 2].map(a => J.t[a] - (R[3 * a] * I.t[0] + R[3 * a + 1] * I.t[1] + R[3 * a + 2] * I.t[2]));
    for (let b = 0; b < 3; b++) { E[b] = t[1] * R[6 + b] - t[2] * R[3 + b]; E[3 + b] = t[2] * R[b] - t[0] * R[6 + b]; E[6 + b] = t[0] * R[3 + b] - t[1] * R[b]; }
    const ka = features[p.a].keypoints, kb = features[p.b].keypoints; given += p.ia.length;
    for (let i = 0; i < p.ia.length; i++) { const a = 6 * p.ia[i], b = 6 * p.ib[i]; if (off(E, (ka[a] - cx) / f, (ka[a + 1] - cy) / f, (kb[b] - cx) / f, (kb[b + 1] - cy) / f) < t2) fit++; }
  }
  return given ? fit / given : 0;
}
