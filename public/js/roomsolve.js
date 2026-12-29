// Rooms: every frame placed, by depth. COLMAP's mapper (GLOMAP) needs frames that see the same things from places apart;
// filming a room is mostly standing and turning, and plain walls give it nothing, so room_living.mov came apart into 16-21
// pieces and half its frames were never placed (2026-12-19), whatever was tried after. Here each frame instead gets its
// distances in metres from Depth Anything V2 Metric Indoor Small (js/depth.js), which makes every frame placeable against
// the one before it, even when only turning:
//   1. features matched to the previous 4 frames, checked with an essential matrix;
//   2. their points lifted to 3D with the earlier frame's depth, and the new frame placed by PnP; turning in place with
//      too little to go on is placed by rotation alone (the bearings of its matches), at the last place;
//   3. places seen again later (every 4th frame against every 4th, far apart in time) measured the same way and kept
//      as links; a pose graph over the chain and those links takes out the drift;
//   4. points triangulated along the tracks, for the splat's seeds and js/room.js's walls.
// On that video (Python prototype, scripts/dev/roomsolve-notes.md): 833 of 833 frames placed against 127 of 395, and
// on the 100 frames COLMAP could place, a splat 2.8 dB better on frames it never trained on (28.5 against 25.7).
// Returns COLMAP's shape ({ camera, images, points }) so everything after works as before.
const GEOM = '/vendor/splatjs-a84620c/sfm/geometry.js';

import { tightened } from './tighten.js?v=2';
const BACK = 6, LOOP_EVERY = 2, LOOP_GAP = 60, SEED_EVERY = 4;

// depthOf(i): { d (metres, w x h), w, h, rgb (RGBA at w x h) } for frame i; by default the metric model on files[i] (tests give their own).
// geom: Splat.js's geometry module (tests import it from disk). Bundle adjustment on keyframes was tried and made no difference
// on room_living.mov (23.06 -> 22.94 dB), so there's none.
export async function roomSolve(files, features, matches, { f, width, height, matcher = null, depthOf = null, geom = null, dump = null, layout = null, more = null, log = () => {}, onProgress = () => {} }) {
  geom ??= await import(GEOM); const G = geom;
  const { ransacE, refinePose, triangulateN, so3Log, rodrigues, m3mul, m3t, m3mulv, jacobiEigen, makeRng, p3pBearings, reprojError } = G;
  // PnP by P3P (three points a hypothesis): Splat.js's pnpRansac builds each from six by DLT, which depth's noise defeats (on the same
  // data, 90 frames with no pose at all and 89 with too few inliers against the prototype's EPnP)
  const pnpRansac = (obj, img, th, rng, iters) => {
    const m = obj.length; if (m < 6) return null;
    const brg = img.map(([u, v]) => { const l = Math.hypot(u, v, 1); return [u / l, v / l, 1 / l]; });
    let best = null, bestIn = 0, need = iters;
    for (let it = 0; it < need; it++) {
      const a = (rng() * m) | 0, b = (rng() * m) | 0, c = (rng() * m) | 0; if (a === b || b === c || a === c) continue;
      for (const q of p3pBearings([obj[a], obj[b], obj[c]], [brg[a], brg[b], brg[c]])) {
        const r = m3mulv(q.R, q.C), t = [-r[0], -r[1], -r[2]]; let k = 0;
        for (let i = 0; i < m; i++) if (reprojError(q.R, t, obj[i], img[i]) < th) k++;
        if (k > bestIn) { bestIn = k; best = { R: q.R, t }; const w = k / m; need = Math.min(iters, Math.ceil(Math.log(0.001) / Math.log(Math.max(1e-9, 1 - w * w * w)))); }
      }
    }
    if (!best || bestIn < 6) return null;
    const inl0 = []; for (let i = 0; i < m; i++) if (reprojError(best.R, best.t, obj[i], img[i]) < th) inl0.push(i);
    const r = refinePose(best.R, best.t, inl0.map(i => obj[i]), inl0.map(i => img[i]), 10), inliers = [];
    for (let i = 0; i < m; i++) if (reprojError(r.R, r.t, obj[i], img[i]) < th) inliers.push(i);
    return { R: r.R, t: r.t, inliers };
  };
  const n = files.length, cx = width / 2, cy = height / 2, rng = makeRng(7), t0 = performance.now();
  const kp = i => features[i].keypoints, xn = (i, k) => [(kp(i)[6 * k] - cx) / f, (kp(i)[6 * k + 1] - cy) / f];

  // 1. depth (metres) for every frame, kept at half the model's size, and the true colour under every keypoint
  if (!depthOf) { const { loadDepth, estimateMetric } = await import('./depth.js?v=3'), model = await loadDepth('metric'); depthOf = async i => { const bmp = await createImageBitmap(files[i]), r = await estimateMetric(model, bmp); bmp.close(); return r; }; }
  const D = new Array(n), colors = new Array(n), seedMaps = new Map();
  for (let i = 0; i < n; i++) {
    const r = await depthOf(i);
    const w = r.w >> 1, h = r.h >> 1, d = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = r.d[2 * y * r.w + 2 * x];
    D[i] = { d, w, h };
    const K = kp(i), m = K.length / 6, c = new Uint8Array(3 * m), sx = r.w / width, sy = r.h / height;
    for (let k = 0; k < m; k++) { const x = Math.min(r.w - 1, Math.max(0, Math.round(K[6 * k] * sx))), y = Math.min(r.h - 1, Math.max(0, Math.round(K[6 * k + 1] * sy))), o = 4 * (y * r.w + x); c[3 * k] = r.rgb[o]; c[3 * k + 1] = r.rgb[o + 1]; c[3 * k + 2] = r.rgb[o + 2]; }
    colors[i] = c;
    if (i % SEED_EVERY === 0) { const q = 4, sw = Math.floor(r.w / q), sh = Math.floor(r.h / q), sd = new Float32Array(sw * sh), sc = new Uint8Array(3 * sw * sh); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const o = q * y * r.w + q * x; sd[y * sw + x] = r.d[o]; sc.set([r.rgb[4 * o], r.rgb[4 * o + 1], r.rgb[4 * o + 2]], 3 * (y * sw + x)); } seedMaps.set(i, { d: sd, c: sc, w: sw, h: sh }); }
    if (i % 10 === 0) onProgress(0.4 * i / n, `Measuring depth ${i} of ${n}`);
  }
  const depthAt = (i, k) => { const { d, w, h } = D[i], x = Math.min(w - 1, Math.max(0, Math.round(kp(i)[6 * k] * w / width))), y = Math.min(h - 1, Math.max(0, Math.round(kp(i)[6 * k + 1] * h / height))); return d[y * w + x]; };
  log(`room solve: depth for ${n} frames in ${((performance.now() - t0) / 1000).toFixed(0)} s`);

  // matches by pair, checked with an essential matrix (inlier index pairs kept for the tracks)
  const raw = new Map(); for (const m of matches) raw.set(m.a * n + m.b, m);
  const checked = new Map(), TH = 1.5 / f;
  const verify = (a, b, m = raw.get(Math.min(a, b) * n + Math.max(a, b))) => {
    const key = Math.min(a, b) * n + Math.max(a, b); if (checked.has(key)) return checked.get(key);
    let out = null;
    if (m && m.ia.length >= 12) {
      const A = [], B = []; for (let k = 0; k < m.ia.length; k++) { A.push(xn(m.a, m.ia[k])); B.push(xn(m.b, m.ib[k])); }
      const e = ransacE(A, B, TH, rng, m.b - m.a >= LOOP_GAP && m.ia.length >= 60 ? 6000 : 600); // another pass's matches are mostly wrong ones: 600 tries missed a kitchen seen twice (2026-12-26)
      if (e && e.inliers.length >= 12) out = { a: m.a, b: m.b, ia: e.inliers.map(k => m.ia[k]), ib: e.inliers.map(k => m.ib[k]) };
    }
    checked.set(key, out); return out;
  };
  // the pair's matches as seen from `from` (its keypoints) to `to`
  const sides = (p, from) => (p.a === from ? [p.ia, p.ib] : [p.ib, p.ia]);
  const lift = (i, k, R, t) => { const z = depthAt(i, k), [u, v] = xn(i, k), Xc = [u * z, v * z, z]; return m3mulv(m3t(R), [Xc[0] - t[0], Xc[1] - t[1], Xc[2] - t[2]]); };
  const centre = (R, t) => { const c = m3mulv(m3t(R), t); return [-c[0], -c[1], -c[2]]; };

  // a rotation alone from bearings (b2 = R b1), least squares by the polar part of their correlation
  const rotationFit = (B1, B2) => {
    const M = new Float64Array(9); for (let k = 0; k < B1.length; k++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[3 * r + c] += B2[k][r] * B1[k][c];
    const MtM = m3mul(m3t(M), M), { vals, vecs } = jacobiEigen(Array.from(MtM), 3), V = vecs, S = vals.map(v => Math.sqrt(Math.max(v, 1e-18)));
    const Sinv = new Float64Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { let s = 0; for (let k = 0; k < 3; k++) s += V[3 * r + k] * V[3 * c + k] / S[k]; Sinv[3 * r + c] = s; }
    const R = m3mul(M, Sinv); return G.m3det(R) < 0 ? null : R;
  };
  const bearing = ([u, v]) => { const l = Math.hypot(u, v, 1); return [u / l, v / l, 1 / l]; };
  const rotationOnly = (a, b) => {
    const p = verify(a, b) || raw.get(Math.min(a, b) * n + Math.max(a, b)); if (!p || p.ia.length < 10) return null;
    const [ka, kb] = sides(p, a), B1 = Array.from(ka, k => bearing(xn(a, k))), B2 = Array.from(kb, k => bearing(xn(b, k)));
    let best = null, bestIn = [];
    for (let it = 0; it < 200; it++) {
      const s = [0, 1, 2].map(() => (rng() * B1.length) | 0), R = rotationFit(s.map(k => B1[k]), s.map(k => B2[k])); if (!R) continue;
      const inl = []; for (let k = 0; k < B1.length; k++) { const q = m3mulv(R, B1[k]); if (Math.acos(Math.min(1, q[0] * B2[k][0] + q[1] * B2[k][1] + q[2] * B2[k][2])) < 3 / f) inl.push(k); }
      if (inl.length > bestIn.length) { bestIn = inl; best = R; }
    }
    if (bestIn.length < 8) return null;
    return rotationFit(bestIn.map(k => B1[k]), bestIn.map(k => B2[k])) || best;
  };

  // Frame b's pose relative to a (X_b = R X_a + t) by lining up their depth maps: a's points carried into b, each pulled onto the plane
  // of b's depth where it lands (point-to-plane, projective association, Huber), from R0, t0. Directions the depth can't tell (along one
  // flat wall) are held near the start by damping. null when under half the points land on b's surface within 3% of their depth.
  const icp = (a, b, R0, t0) => {
    const A = D[a], B = D[b], w = A.w, h = A.h, fd = f * w / width, cxd = w / 2, cyd = h / 2, pts = [];
    for (let y = 3; y < h; y += 6) for (let x = 3; x < w; x += 6) { const z = A.d[y * w + x]; if (z > 0.2 && z < 6) pts.push([(x + 0.5 - cxd) / fd * z, (y + 0.5 - cyd) / fd * z, z]); }
    if (pts.length < 80) return null;
    const bp = (x, y) => { const z = B.d[y * w + x]; return z > 0.2 ? [(x + 0.5 - cxd) / fd * z, (y + 0.5 - cyd) / fd * z, z] : null; };
    let Rc = Float64Array.from(R0), tc = [...t0], good = 0, spread = 1;
    for (let it = 0; it < 15; it++) {
      const H = new Float64Array(36), g = new Float64Array(6), rel = []; let nIn = 0;
      for (const p of pts) {
        const q = m3mulv(Rc, p); q[0] += tc[0]; q[1] += tc[1]; q[2] += tc[2]; if (q[2] < 0.15) continue;
        const u = Math.floor(fd * q[0] / q[2] + cxd), v = Math.floor(fd * q[1] / q[2] + cyd); if (u < 1 || v < 1 || u >= w - 1 || v >= h - 1) continue;
        const c0 = bp(u, v), cx1 = bp(u + 1, v), cy1 = bp(u, v + 1); if (!c0 || !cx1 || !cy1) continue;
        let nn = cross(sub(cx1, c0), sub(cy1, c0)); const ln = Math.hypot(...nn); if (ln < 1e-9) continue; nn = nn.map(x => x / ln);
        const r = dot(nn, sub(q, c0)), lim = 0.03 * c0[2]; rel.push(Math.abs(r) / c0[2]); if (Math.abs(r) > 5 * lim) continue; nIn++;
        const wgt = Math.abs(r) < lim ? 1 : lim / Math.abs(r), J = [...cross(q, nn), ...nn];
        for (let i = 0; i < 6; i++) { g[i] += wgt * J[i] * r; for (let k = 0; k < 6; k++) H[6 * i + k] += wgt * J[i] * J[k]; }
      }
      if (nIn < 60) return null;
      let tr = 0; for (let i = 0; i < 6; i++) tr += H[7 * i]; for (let i = 0; i < 6; i++) H[7 * i] += 1e-3 * tr / 6 + 1e-6;
      const Hi = inv6(H); if (!Hi) return null;
      const d = [0, 1, 2, 3, 4, 5].map(i => { let s2 = 0; for (let k = 0; k < 6; k++) s2 -= Hi[6 * i + k] * g[k]; return s2; });
      const dR = rodrigues([d[0], d[1], d[2]]); Rc = m3mul(dR, Rc); const tt = m3mulv(dR, tc); tc = [tt[0] + d[3], tt[1] + d[4], tt[2] + d[5]];
      rel.sort((x, y) => x - y); good = rel.filter(x => x < 0.03).length / pts.length; spread = rel[rel.length >> 1];
      if (Math.hypot(...d) < 1e-5) break;
    }
    return good >= 0.5 && Math.hypot(...tc) < 0.6 ? { R: Rc, t: tc, good, spread } : null;
  };

  // 2. the chain
  const R = new Array(n), T = new Array(n), weak = new Uint8Array(n); R[0] = G.I3(); T[0] = [0, 0, 0];
  let fallbacks = 0, byDepth = 0; const why = { few: 0, pnp: 0, inliers: 0, step: 0 };
  for (let i = 1; i < n; i++) {
    const obj = [], img = [];
    for (let j = Math.max(0, i - BACK); j < i; j++) { const p = verify(j, i); if (!p) continue; const [kj, ki] = sides(p, j); for (let k = 0; k < kj.length; k++) { obj.push(lift(j, kj[k], R[j], T[j])); img.push(xn(i, ki[k])); } }
    let ok = false;
    if (obj.length < 12) why.few++;
    else {
      const s = pnpRansac(obj, img, 3 / f, rng, 400);
      if (!s) why.pnp++;
      else if (s.inliers.length < 20 || s.inliers.length < 0.2 * obj.length) why.inliers++;
      else {
        const { R: Ri, t: ti } = refinePose(s.R, s.t, s.inliers.map(k => obj[k]), s.inliers.map(k => img[k]), 10);
        const c = centre(Ri, ti), c0 = centre(R[i - 1], T[i - 1]), step = Math.hypot(c[0] - c0[0], c[1] - c0[1], c[2] - c0[2]);
        if (step < 0.6) { R[i] = Ri; T[i] = ti; ok = true; } else why.step++;
      }
    }
    if (!ok) { // too few features (a blank wall, a blur): the depth maps lined up (ICP), from the rotation the bearings give; else that rotation in place
      const Rr = rotationOnly(i - 1, i), g = icp(i - 1, i, Rr || G.I3(), [0, 0, 0]); fallbacks++;
      if (g) { R[i] = m3mul(g.R, R[i - 1]); T[i] = sub(m3mulv(g.R, T[i - 1]), [-g.t[0], -g.t[1], -g.t[2]]); weak[i] = 2; byDepth++; }
      else { weak[i] = 1; R[i] = Rr ? m3mul(Rr, R[i - 1]) : Float64Array.from(R[i - 1]); T[i] = Rr ? m3mulv(Rr, T[i - 1]) : [...T[i - 1]]; }
    }
    if (i % 20 === 0) onProgress(0.4 + 0.25 * i / n, `Placing camera ${i} of ${n}`);
  }
  log(`room solve: chain placed ${n} of ${n}, ${fallbacks - byDepth} by turning alone and ${byDepth} by lining up their depth (too few matches ${why.few}, no PnP ${why.pnp}, too few inliers ${why.inliers}, too far a step ${why.step})`);

  // 3. places seen again: every LOOP_EVERY-th frame against every other, LOOP_GAP or more apart, on the GPU matcher
  const loops = [], cand = [];
  for (let a = 0; a < n; a += LOOP_EVERY) for (let b = a + LOOP_GAP; b < n; b += LOOP_EVERY) if (!raw.has(a * n + b)) cand.push([a, b]);
  if (matcher && cand.length) {
    onProgress(0.66, `Looking for places seen twice (${cand.length} pairs)`);
    // at most 1500 keypoints a frame (matching costs the square of how many): the largest, which both frames of a pair keep
    // alike and which survive a change of viewpoint best. Every n-th kept a match only if both ends were picked, 1 in 10.
    const pick = features.map(x => { const K = x.keypoints, m = K.length / 6, sc = k => Math.abs(K[6 * k + 2] * K[6 * k + 5] - K[6 * k + 3] * K[6 * k + 4]); return m <= 1500 ? [...Array(m).keys()] : [...Array(m).keys()].sort((a, b) => sc(b) - sc(a)).slice(0, 1500); });
    const sub = features.map((x, i) => { const d = new Uint8Array(128 * pick[i].length); pick[i].forEach((k, j) => d.set(x.descriptors.subarray(128 * k, 128 * k + 128), 128 * j)); return d; });
    // a screen at that size keeps about a tenth of a pair's matches, so the bar is low; what passes is matched again in full
    const pass = (await matcher.match(sub, cand)).filter(m => m.ia.length >= 8).sort((x, y) => y.ia.length - x.ia.length).slice(0, 1500).map(m => [m.a, m.b]);
    if (pass.length) { onProgress(0.68, `Checking ${pass.length} places seen twice`); for (const m of await matcher.match(features.map(x => x.descriptors), pass)) if (m.ia.length >= 40) raw.set(m.a * n + m.b, m); }
    log(`room solve: ${cand.length} pairs screened for places seen twice, ${pass.length} matched in full`);
  }
  if (more) { const M = [...raw.values()]; more(features, M); raw.clear(); for (const m of M) raw.set(m.a * n + m.b, m); for (let i = 0; i < n; i++) if (features[i].colors && features[i].keypoints.length / 2 > colors[i].length) { const c = Uint8Array.from(features[i].colors); c.set(colors[i]); colors[i] = c; } } // js/loma.js: more points and places seen twice, after the chain, which has no use for them
  // dump: the solve's inputs as they stand here (keypoints, every pair's matches with the places seen twice, half-size depth), for
  // replaying it in Node in a minute (scripts/dev/roomreplay.mjs) instead of an hour's app run
  if (dump) await dump({ f, width, height, keypoints: features.map(x => x.keypoints), matches: [...raw.values()].map(m => ({ a: m.a, b: m.b, ia: m.ia, ib: m.ib })), depth: D, layout });
  // The depth is too rough to land within 3 px: on house 2 that threw out two in three good pairs, nearly all of them where the walk needed them most. Taken more loosely, but worked out
  // twice, on one frame's depth and on the other's, and only if the two answers are the same (8 degrees, half a metre): look-alikes give two different ones (2026-12-26)
  let both = 0; const bothWays = m => {
    if (m.ia.length < 30) return; const A = [], B = []; for (let k = 0; k < m.ia.length; k++) { A.push(xn(m.a, m.ia[k])); B.push(xn(m.b, m.ib[k])); }
    const e = ransacE(A, B, 2 * TH, rng, 1200); if (!e || e.inliers.length < 30) return; const I = e.inliers, up = (i, ks, x) => I.map(j => { const z = depthAt(i, ks[j]), [u, v] = x[j]; return [u * z, v * z, z]; });
    const way = (o, x) => { const q = I.map(j => x[j]), s = pnpRansac(o, q, 10 / f, rng, 600); return s && s.inliers.length >= 20 ? refinePose(s.R, s.t, s.inliers.map(k => o[k]), s.inliers.map(k => q[k]), 10) : null; };
    const there = way(up(m.a, m.ia, A), B), back = there && way(up(m.b, m.ib, B), A); if (!back || Math.hypot(...there.t) > 5) return;
    const t2 = m3mulv(m3t(back.R), back.t).map(v => -v); if (Math.hypot(...so3Log(m3mul(back.R, there.R))) > 0.14 || Math.hypot(...sub(there.t, t2)) > 0.5) return;
    checked.set(m.a * n + m.b, { a: m.a, b: m.b, ia: I.map(k => m.ia[k]), ib: I.map(k => m.ib[k]) }); loops.push({ a: m.a, b: m.b, R: there.R, t: there.t.map((v, k) => (v + t2[k]) / 2) }); both++;
  };
  for (const [key, m] of raw) {
    if (m.b - m.a < LOOP_GAP) continue;
    const p = verify(m.a, m.b); if (!p || p.ia.length < 30) { bothWays(m); continue; }
    const obj = [], img = []; for (let k = 0; k < p.ia.length; k++) { const z = depthAt(p.a, p.ia[k]), [u, v] = xn(p.a, p.ia[k]); obj.push([u * z, v * z, z]); img.push(xn(p.b, p.ib[k])); }
    const s = pnpRansac(obj, img, 3 / f, rng, 600); if (!s || s.inliers.length < 25) { bothWays(m); continue; }
    const r = refinePose(s.R, s.t, s.inliers.map(k => obj[k]), s.inliers.map(k => img[k]), 10); if (Math.hypot(...r.t) > 5) continue;
    loops.push({ a: p.a, b: p.b, R: r.R, t: r.t });
  }
  log(`room solve: ${loops.length} places seen twice (${both} by both frames' depth)`);

  // 3b. COLMAP's layout, where it placed most of the walk in one go (js/colmap.js: every 2nd or 3rd frame, refined all together): its cameras are held and the others hang between them.
  // On house 2, 416 of 587 frames: the passes agreed in 34% of depths where the chain and the graph had 26% on the same frames.
  const hangs = [], anchor = new Map();
  if (layout?.frames.length >= 60) {
    const p = layout, C = p.R.map((Rk, k) => centre(Rk, p.t[k])), scale = ks => { const has = new Set(ks.map(k => p.frames[k])), q = p.depths.filter(d => has.has(d[0])).map(([fr, k, z]) => depthAt(fr, k) / z).filter(x => x > 0 && isFinite(x)).sort((x, y) => x - y); return q.length >= 30 ? q[q.length >> 1] : null; };
    // stretches without a jump; first without the odd frame thrown far off, which would cut the walk either side of it
    const step = (a, b) => Math.hypot(...sub(C[a], C[b])) / (p.frames[b] - p.frames[a]), all = C.map((_, k) => k), med = all.slice(1).map(k => step(k - 1, k)).sort((x, y) => x - y)[C.length >> 1], runs = ks => { const o = [[ks[0]]]; for (let k = 1; k < ks.length; k++) step(ks[k - 1], ks[k]) > 8 * med || leap(ks[k - 1], ks[k]) ? o.push([ks[k]]) : o.at(-1).push(ks[k]); return o; };
    // nor one where it moves unlike the walk's own steps, by more than anyone walks: rooms that look alike laid on each other. House 1's jumped 5 to 7 m and back a dozen times
    // in frames 386-638, each jump spread over 8 to 12 frames and so under the limit above (2026-12-26). Under 2 m between neighbours isn't one: the solve closes that itself, and cut there house 2 lost a good stretch (misplaced frames 71 instead of 49)
    const s0 = scale(all) ?? 0, leap = (a, b) => { const i = p.frames[a], j = p.frames[b], Rl = m3mul(p.R[b], m3t(p.R[a])), l = sub(p.t[b], m3mulv(Rl, p.t[a])), Rc = m3mul(R[j], m3t(R[i])), c = sub(T[j], m3mulv(Rc, T[i])); return Math.hypot(...l.map((v, k) => v * s0 - c[k])) > 1.5 + 0.35 * (j - i); };
    const parts = runs(runs(all).filter(r => r.length >= 4).flat()).filter(r => r.length >= 10).sort((a, b) => b.length - a.length), s = parts.length ? scale(parts[0]) : null, take = ks => { for (const k of ks) anchor.set(p.frames[k], { R: Float64Array.from(p.R[k]), t: p.t[k].map(v => v * s) }); };
    const fits = ({ a, b, R: Rl, t: tl }, A, B) => { const Rab = m3mul(B.R, m3t(A.R)), d = sub(B.t, m3mulv(Rab, A.t)); return Math.hypot(...so3Log(m3mul(m3t(Rl), Rab))) < 0.2 && Math.hypot(d[0] - tl[0], d[1] - tl[1], d[2] - tl[2]) < 0.6; };
    if (s) { take(parts[0]); for (const r of parts.slice(1)) { // another stretch only at the same size, and where the places seen twice say so too
      const z = scale(r), at = new Map(r.map(k => [p.frames[k], { R: Float64Array.from(p.R[k]), t: p.t[k].map(v => v * s) }])), L = loops.filter(l => at.has(l.a) !== at.has(l.b) && (at.has(l.a) || anchor.has(l.a)) && (at.has(l.b) || anchor.has(l.b))), ok = L.filter(l => fits(l, at.get(l.a) ?? anchor.get(l.a), at.get(l.b) ?? anchor.get(l.b))).length;
      // Laid in the wrong place but whole in itself: moved as one piece to where most of its links put it, if they are many and clearly agree (house 2's frames 478-676: 89 of 183 where it was, 2026-12-26)
      const sized = z && Math.abs(Math.log(z / s)) < Math.log(1.35); let good = sized && L.length >= 3 && ok >= 0.5 * L.length;
      if (sized && L.length >= 20 && ok < 0.7 * L.length) { const m = moveStretch(at, anchor, L, fits, geom); good ||= ok >= 30 && ok >= 0.35 * L.length && m?.ok <= 1.2 * ok; /* so many on one spot is no chance, and nowhere else fits better */ if (m && m.ok >= 0.5 * L.length && m.ok > 1.2 * ok) { log(`room solve: layout frames ${p.frames[r[0]]}-${p.frames[r.at(-1)]} moved ${m.far.toFixed(2)} m as one: ${m.ok} of ${L.length} places seen twice agree, ${ok} before`); for (const [i, P] of m.at) anchor.set(i, P); continue; } }
      log(`room solve: layout frames ${p.frames[r[0]]}-${p.frames[r.at(-1)]}: ${z?.toFixed(2)} m a unit against ${s.toFixed(2)}, ${ok} of ${L.length} places seen twice agree${good ? '' : ': left out'}`); if (good) take(r); } }
    { const gone = letGo(anchor, loops, fits); if (gone.length) log(`room solve: let go where most places seen twice speak against it: frames ${gone.join(', ')}`); }
    if (anchor.size < 0.15 * n) { log(`room solve: COLMAP's layout not used (${anchor.size} of ${n} frames)`); anchor.clear(); }
    else {
      const Rc = R.map(x => Float64Array.from(x)), Tc = T.map(x => [...x]), A = [...anchor.keys()].sort((a, b) => a - b), by = (a, i) => { const Rab = m3mul(Rc[i], m3t(Rc[a])), tab = sub(Tc[i], m3mulv(Rab, Tc[a])), P = anchor.get(a), w = m3mulv(Rab, P.t); return [m3mul(Rab, P.R), [0, 1, 2].map(k => w[k] + tab[k])]; };
      for (let i = 0, k = 0; i < n; i++) { while (k + 1 < A.length && A[k + 1] <= i) k++; const a = A[k], b = A[k + 1]; if (anchor.has(i)) { const P = anchor.get(i); R[i] = P.R; T[i] = [...P.t]; } else [R[i], T[i]] = by(b != null && i > a && b - i < i - a ? b : a, i); }
      for (let i = 1; i < n; i++) if (!anchor.has(i) || !anchor.has(i - 1)) { const Rab = m3mul(Rc[i], m3t(Rc[i - 1])); hangs.push({ a: i - 1, b: i, Rab, tab: sub(Tc[i], m3mulv(Rab, Tc[i - 1])), wr: weak[i] === 1 ? 2 : weak[i] === 2 ? 25 : 50, wt: weak[i] === 1 ? 2 : weak[i] === 2 ? 12 : 33 }); }
      for (const i of anchor.keys()) weak[i] = 0;
      log(`room solve: ${anchor.size} of ${n} frames held where COLMAP placed them (${p.frames.length - anchor.size} of its own left out, ${s.toFixed(2)} m a unit)`);
    }
  }
  const agreed = loops.filter(l => { const a = anchor.get(l.a), b = anchor.get(l.b); if (!a || !b) return false; const Rab = m3mul(b.R, m3t(a.R)), d = sub(b.t, m3mulv(Rab, a.t)); return Math.hypot(...so3Log(m3mul(m3t(l.R), Rab))) < 0.2 && Math.hypot(d[0] - l.t[0], d[1] - l.t[1], d[2] - l.t[2]) < 0.6; }); // between two held frames: for the tightening

  // 4. pose graph: the chain's steps (loose where it turned alone) and the loops; Levenberg-Marquardt, sparse 6x6 blocks,
  // solved by conjugate gradients
  const E = [];
  for (let i = 1; i < n; i++) { const Rab = m3mul(R[i], m3t(R[i - 1])), tab = sub(T[i], m3mulv(Rab, T[i - 1])); E.push({ a: i - 1, b: i, Rab, tab, wr: weak[i] === 1 ? 2 : weak[i] === 2 ? 25 : 50, wt: weak[i] === 1 ? 2 : weak[i] === 2 ? 12 : 33 }); }
  const LW = globalThis.process?.env?.LOOPW != null ? +globalThis.process.env.LOOPW : 1; /* test knob: LOOPW=0.2 weakens the loops in replays */ for (const l of loops) if (LW > 0) E.push({ a: l.a, b: l.b, Rab: l.R, tab: l.t, wr: 33 * LW, wt: 12 * LW });
  const P = { R: R.map(x => Float64Array.from(x)), T: T.map(x => [...x]) };
  const edgeRes = (e, Ra, ta, Rb, tb) => { const Rp = m3mul(Rb, m3t(Ra)), tp = sub(tb, m3mulv(Rp, ta)), w = so3Log(m3mul(m3t(e.Rab), Rp)); return [w[0] * e.wr, w[1] * e.wr, w[2] * e.wr, (tp[0] - e.tab[0]) * e.wt, (tp[1] - e.tab[1]) * e.wt, (tp[2] - e.tab[2]) * e.wt]; };
  // Loops that the rest won't agree with are dropped and the graph solved again from the chain: a house has many doors and walls
  // alike, and one wrong "seen twice" bends the whole path (house 2: 228 loops, cost left at 266,000; 2026-12-19). A loop is wrong
  // when, solved with the others, it is still off by over 3x the loops' median and over 5° or 30 cm.
  if (anchor.size) E.splice(0, n - 1, ...hangs); const nChain0 = hangs.length;
  const HOLD = +(globalThis.process?.env?.HOLD ?? 1); if (HOLD < 1 && anchor.size) { const A = [...anchor.keys()].sort((a, b) => a - b); for (let k = 1; k < A.length; k++) { const a = A[k - 1], b = A[k], g = b - a; if (g > 12) continue; const Pa = anchor.get(a), Pb = anchor.get(b), Rab = m3mul(Pb.R, m3t(Pa.R)); hangs.push({ a, b, Rab, tab: sub(Pb.t, m3mulv(Rab, Pa.t)), wr: 100, wt: 50 }); } E.splice(0, nChain0, ...hangs); }
  const nChain = anchor.size ? hangs.length : n - 1;
  const holds = [...anchor].map(([i, A]) => ({ nodes: [i], f: (Ri, ti) => { const w = so3Log(m3mul(m3t(A.R), Ri)), c = m3mulv(m3t(Ri), ti), d = m3mulv(m3t(A.R), A.t); return [60 * HOLD * w[0], 60 * HOLD * w[1], 60 * HOLD * w[2], 30 * HOLD * (c[0] - d[0]), 30 * HOLD * (c[1] - d[1]), 30 * HOLD * (c[2] - d[2])]; } }));
  const chainE = E.slice(0, nChain), R0 = P.R.map(x => Float64Array.from(x)), T0 = P.T.map(x => [...x]);
  const loopOff = e => { const Rp = m3mul(P.R[e.b], m3t(P.R[e.a])), tp = sub(P.T[e.b], m3mulv(Rp, P.T[e.a])), w = so3Log(m3mul(m3t(e.Rab), Rp)); return [Math.hypot(...w) * 180 / Math.PI, Math.hypot(tp[0] - e.tab[0], tp[1] - e.tab[1], tp[2] - e.tab[2])]; };
  let keptLoops = E.slice(nChain).filter(e => HOLD < 1 || !anchor.has(e.a) || !anchor.has(e.b)), g1, dropped = 0;
  let terms, floors = []; const untangle = (chain, said) => { for (let round = 0; round < 5; round++) {
    P.R = R0.map(x => Float64Array.from(x)); P.T = T0.map(x => [...x]);
    const terms = chain.concat(keptLoops).map(e => ({ nodes: [e.a, e.b], f: (Ra, ta, Rb, tb) => edgeRes(e, Ra, ta, Rb, tb) })).concat(holds, floors);
    g1 = solveGraph(P, terms, n, { so3Log, rodrigues, m3mul, m3t, m3mulv }, (it, k) => onProgress(0.7 + 0.1 * it / k, said));
    if (keptLoops.length < 3) break;
    const off = keptLoops.map(loopOff), med = k => off.map(o => o[k]).sort((x, y) => x - y)[off.length >> 1], mr = med(0), mt = med(1);
    const keep = keptLoops.filter((_, j) => !(off[j][0] > Math.max(5, 3 * mr) || off[j][1] > Math.max(0.3, 3 * mt)));
    if (keep.length === keptLoops.length) break;
    dropped += keptLoops.length - keep.length; keptLoops = keep;
  } terms = chain.concat(keptLoops).map(e => ({ nodes: [e.a, e.b], f: (Ra, ta, Rb, tb) => edgeRes(e, Ra, ta, Rb, tb) })).concat(holds); }; untangle(chainE, 'Taking out the drift');
  log(`room solve: pose graph ${g1.start.toFixed(0)} -> ${g1.end.toFixed(1)} (${keptLoops.length} loops${dropped ? `, ${dropped} dropped that the rest disagreed with` : ''})`);

  let ways = null, held = [];
  // 4a0. and before that each frame stands upright: a wall, a door or a floor in its own depth says which way is up. House 1's frames round the front door were 22 to 25 degrees over, 80 of
  // the 327 it was trained on, too far for the floor below to be known as one: they hung from a held stretch by a hallway walked close to its walls (2026-12-27)
  try {
    const up = gravity(seedMaps, P, { f, width, height, m3t, m3mulv }); if (up) {
      const M = []; for (let i = 0; i < n; i++) { const v = uprightIn(D[i], m3mulv(P.R[i], up), { f, width, height }); if (v) M.push({ i, v }); }
      const lean = (m, V = up) => Math.acos(Math.min(1, dot3(m3mulv(m3t(P.R[m.i]), m.v), V))) * 180 / Math.PI, w0 = M.map(m => m3mulv(m3t(P.R[m.i]), m.v));
      // one frame may take a slope for a wall: it counts where most of its neighbours lean the same way
      const good = M.filter((m, k) => { let a = 0, b = 0; for (let j = k - 1; j >= 0 && m.i - M[j].i <= 12; j--) { a++; if (dot3(w0[j], w0[k]) > 0.985) b++; } for (let j = k + 1; j < M.length && M[j].i - m.i <= 12; j++) { a++; if (dot3(w0[j], w0[k]) > 0.985) b++; } return a >= 3 && b >= 0.5 * a; });
      const before = good.filter(m => lean(m) > 8).length, a0 = perp(up), b0 = cross(up, a0);
      if (good.length >= 30 && before >= 5) { const old = { R: P.R, T: P.T, R0: [...R0], T0: [...T0], anchor: [...anchor], holds: [...holds], chain: chainE.length, keptLoops, terms, g1, dropped }, apart = depthApart(D, P, { f, width, height });
        floors = good.map(m => ({ nodes: [m.i], f: Ri => { const w = m3mulv(m3t(Ri), m.v); return [20 * dot3(w, a0), 20 * dot3(w, b0)]; } })); 
        // turned by its own lean each frame stands; between two that say so the turn goes over from one to the other. Only the steps where the lean changes are altered, so a stretch that hangs over as a whole is stood up as a whole
        const turn = m => { const w = m3mulv(m3t(P.R[m.i]), m.v), x = cross(w, up), L = Math.hypot(...x), t = Math.atan2(L, dot3(w, up)); return x.map(v => (L > 1e-9 ? v / L * t : 0)); }, S = good.map(m => ({ i: m.i, c: turn(m) })), at = i => { let k = S.findIndex(q => q.i >= i); if (k < 0) return S.at(-1).c; if (!k || S[k].i === i) return S[k].c; const f = (i - S[k - 1].i) / (S[k].i - S[k - 1].i); return S[k].c.map((v, j) => f * v + (1 - f) * S[k - 1].c[j]); };
        // COLMAP's own stretch can be bent too, along blank walls: not held where the frames themselves say so (house 1's frames 343-532, by 20 to 25 degrees)
        const freed = [...anchor.keys()].filter(i => Math.hypot(...at(i)) > 0.14); for (const i of freed) anchor.delete(i); holds.splice(0, holds.length, ...holds.filter(h => anchor.has(h.nodes[0]))); for (const i of freed) for (const b of [i, i + 1]) if (b < n && b > 0 && !chainE.some(e => e.a === b - 1 && e.b === b)) { const Rab = m3mul(P.R[b], m3t(P.R[b - 1])); chainE.push({ a: b - 1, b, Rab, tab: sub(P.T[b], m3mulv(Rab, P.T[b - 1])), wr: 50, wt: 33 }); }
        const stood = P.R.map((x, i) => (anchor.has(i) ? x : m3mul(x, m3t(rodrigues(at(i)))))), V = new Map(good.map(m => [m.i, m.v])), was = P.R.map(x => Float64Array.from(x)); let bad = 0;
        const chain = chainE.map(e => { const A = m3mul(was[e.b], m3t(was[e.a])), B = m3mul(stood[e.b], m3t(stood[e.a])); return { ...e, Rab: m3mul(m3mul(B, m3t(A)), e.Rab) }; });
        // and two frames that both know which way is up can't be tied so that the two differ
        keptLoops = E.slice(nChain).filter(e => HOLD < 1 || !anchor.has(e.a) || !anchor.has(e.b)).filter(e => { const p = V.get(e.a), q = V.get(e.b); if (p && q && dot3(m3mulv(e.Rab, p), q) < 0.985) { bad++; return false; } return true; });
        for (let i = 0; i < n; i++) if (!anchor.has(i)) { const c = m3mulv(m3t(P.R[i]), P.T[i]); R0[i] = stood[i]; T0[i] = m3mulv(stood[i], c); }
        dropped = 0; untangle(chain, 'Standing the frames upright'); log(`room solve: stood up: ${freed.length} frames no longer held, ${keptLoops.length} loops, ${bad} against which way is up, ${dropped} dropped, cost ${g1.end.toFixed(0)}`);
        // kept only where the frames' depth then agrees clearly better ten frames on (house 1: 27.6 -> 24.0%, house 2: 19.9 -> 20.4%): house 2 leans in few places, and standing those up bent a stretch that was right (2026-12-27)
        const now = depthApart(D, P, { f, width, height }), better = now < 0.95 * apart; log(`room solve: ten frames on, depth is off by ${(100 * apart).toFixed(1)}% as it was, ${(100 * now).toFixed(1)}% stood up: ${better ? 'kept' : 'left as it was'}`);
        if (!better) { P.R = old.R; P.T = old.T; R0.splice(0, n, ...old.R0); T0.splice(0, n, ...old.T0); anchor.clear(); for (const [k, v] of old.anchor) anchor.set(k, v); holds.splice(0, holds.length, ...old.holds); chainE.length = old.chain; ({ keptLoops, terms, g1, dropped } = old); floors = []; } }
      log(`room solve: upright by ${good.length} of ${n} frames' own walls and floor: ${before} leaned over 8 degrees -> ${good.filter(m => lean(m) > 8).length}`); terms.push(...floors); floors = []; // held so in all that follows
    }
  } catch (e) { log(`room solve: frames not stood upright (${e.message})`); }
  // Once as it is, and once with the frames that see their floor too low pulled up four times as hard: nothing level lies under a floor. House 1's front entrance and dining corner stood 20 to 40 cm
  // low and its table came out short and round; house 2, where such frames are mostly ones whose depth runs long, got worse by it. So each frame's depth, scaled by its own points, says which stays (2026-12-28).
  let tight = null; const settle = async pull => {
  // 4a. a floor is level and one height all through: every frame that sees some says how high it is over it and which way is up. Tied by its neighbours and a few loops alone, house 2's walk
  // sank and rose 80 cm and its rooms stood at different heights (2026-12-25). shortcut: a sunken room is taken up to the rest; a floor over 1.2 m off (upstairs) is left alone.
  try {
    let up = gravity(seedMaps, P, { f, width, height, m3t, m3mulv }), spread = null;
    if (up) for (let round = 0; round < 3; round++) {
      const all = []; for (let i = 0; i < n; i++) { const m = floorUnder(D[i], m3mulv(P.R[i], up), { f, width, height }); if (m) { const c = m3mulv(m3t(P.R[i]), P.T[i]); all.push({ i, ...m, h: -(c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) - m.d }); } }
      const med = a => a.sort((x, y) => x - y)[a.length >> 1], near = seesFloor(all); if (near.length < 20) { log(`room solve: floor not used (${near.length} frames see it)`); break; }
      // measured from where the walk starts, as the first camera is the one that stays
      const first = near.slice(0, 30), U = [0, 1, 2].map(k => med(first.map(m => m3mulv(m3t(P.R[m.i]), m.n)[k]))), l = Math.hypot(...U); up = U.map(x => x / l); const at = m => { const c = m3mulv(m3t(P.R[m.i]), P.T[m.i]); return -(c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) - m.d; }, F = med(first.map(at)), a0 = perp(up), b0 = cross(up, a0), kept = near.filter(m => Math.abs(at(m) - F) < 1.2), wide = () => { const v = kept.map(at).sort((x, y) => x - y); return v[Math.floor(0.95 * v.length)] - v[Math.floor(0.05 * v.length)]; }; spread ??= wide();
      const high = r => (r > 0 ? r / Math.sqrt(1 + (r / 0.2) ** 2) : pull * r); // what is taken for a floor and isn't is always over it
      floors = kept.map(m => ({ nodes: [m.i], f: (Ri, ti) => { const Rt = m3t(Ri), w = m3mulv(Rt, m.n), c = m3mulv(Rt, ti); return [10 * (w[0] * a0[0] + w[1] * a0[1] + w[2] * a0[2]), 10 * (w[0] * b0[0] + w[1] * b0[1] + w[2] * b0[2]), 6 * high(-(c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) - m.d - F)]; } }));
      solveGraph(P, terms.concat(floors), n, { so3Log, rodrigues, m3mul, m3t, m3mulv }, (it, k) => onProgress(0.78 + 0.02 * it / k, 'Levelling the floor')); if (round === 2) log(`room solve: one level floor, seen by ${kept.length} of ${n} frames: ${spread.toFixed(2)} m of ups and downs -> ${wide().toFixed(2)}`);
    }
  } catch (e) { floors = []; log(`room solve: floor not used (${e.message})`); }
  terms.push(...floors);

  // 4b. walls run two ways (a "Manhattan" house): each frame's own walls, measured from its depth, give its heading; a frame the chain
  // turned wrong (a hallway walked once, never seen again to close a loop) is turned back to them. Frames more than 15° off either way
  // (furniture, stairs) are left out.
  try {
    const up = gravity(seedMaps, P, { f, width, height, m3t, m3mulv });
    if (!up) log('room solve: walls not used (no floor seen to tell up)');
    if (up) {
      const a0 = perp(up), b0 = cross(up, a0), meas = [], all = new Float64Array(90);
      for (const [i, s] of seedMaps) {
        const segs = wallAngles(s, i, P, { f, width, height, m3t, m3mulv, up, a0, b0 }), hist = new Float64Array(90); let best = 0, th = 0, tot = 0;
        for (const [ang, l] of segs) hist[Math.floor(ang)] += l;
        for (let d = 0; d < 90; d++) { tot += hist[d]; all[d] += hist[d]; let w = 0; for (let e = -2; e <= 2; e++) w += hist[(d + e + 90) % 90]; if (w > best) { best = w; th = d; } }
        if (tot > 0 && best > 0.25 * tot) { // the exact direction: the mean of those near the peak, as 4x their angle (directions repeat every 90°)
          let C = 0, S = 0; for (const [ang, l] of segs) { const d = ((ang - th + 45) % 90 + 90) % 90 - 45; if (Math.abs(d) <= 3) { C += l * Math.cos(4 * ang * Math.PI / 180); S += l * Math.sin(4 * ang * Math.PI / 180); } }
          const t = Math.atan2(S, C) / 4, c = Math.cos(t), sn = Math.sin(t), dw = a0.map((x, k) => c * x + sn * b0[k]); meas.push({ i, dc: m3mulv(P.R[i], dw) });
        }
      }
      // the house's two ways: the mean of the frames' own (4x their angle again)
      let C4 = 0, S4 = 0; for (const m of meas) { const w = m3mulv(m3t(P.R[m.i]), m.dc), t = Math.atan2(w[0] * b0[0] + w[1] * b0[1] + w[2] * b0[2], w[0] * a0[0] + w[1] * a0[1] + w[2] * a0[2]); C4 += Math.cos(4 * t); S4 += Math.sin(4 * t); }
      const T4 = Math.atan2(S4, C4) / 4, c = Math.cos(T4), sn = Math.sin(T4), A = a0.map((x, k) => c * x + sn * b0[k]), B = cross(up, A);
      const off = (Ri, dc) => { const w = m3mulv(m3t(Ri), dc), u = w[0] * up[0] + w[1] * up[1] + w[2] * up[2], h = w.map((x, k) => x - u * up[k]), l = Math.hypot(...h) || 1; return 2 * ((h[0] * A[0] + h[1] * A[1] + h[2] * A[2]) * (h[0] * B[0] + h[1] * B[1] + h[2] * B[2])) / (l * l); }; // sin of twice the angle off
      const kept = meas.filter(m => Math.abs(off(P.R[m.i], m.dc)) < Math.sin(80 * Math.PI / 180));
      if (kept.length < 10) log(`room solve: walls not used (${kept.length} of ${meas.length} frames near the two ways)`);
      if (kept.length >= 10) {
        held = kept.map(m => ({ nodes: [m.i], f: Ri => [off(Ri, m.dc) * 15] })); ways = { up, A, B }; const g2 = solveGraph(P, terms.concat(held), n, { so3Log, rodrigues, m3mul, m3t, m3mulv }, (it, k) => onProgress(0.8 + 0.05 * it / k, 'Straightening the walls'));
        log(`room solve: walls two ways, ${kept.length} of ${meas.length} frames held to them (${g2.start.toFixed(0)} -> ${g2.end.toFixed(1)})`);
      }
    }
  } catch (e) { log(`room solve: walls not used (${e.message})`); }

  // 4c. a wall is one flat plane for every frame that sees it: frames of a plain wall share no features with the other passes, so the walk came round 30-50 cm off and the wall stood twice.
  // Each frame's walls are moved onto the same wall as the other passes saw it (never as its own neighbours in time did, or it would only agree with itself).
  if (ways) try {
    const F = []; for (let i = 0; i < n; i++) F.push(...wallsIn(D[i], i, P, ways, { f, width, height, m3t, m3mulv })); let first = null, last = null, used = 0;
    for (const gate of [0.5, 0.4, 0.3, 0.2, 0.2]) { const T = sameWalls(F, P, ways, { m3t, m3mulv }, gate); const on = T.filter(t => t.to != null); if (on.length < 30) { log(`room solve: walls not joined (${on.length} seen by another pass)`); break; } const e = on.map(t => Math.abs(t.to - t.at)).sort((a, b) => a - b); first ??= e[Math.floor(0.8 * e.length)]; last = e[Math.floor(0.8 * e.length)]; used = new Set(on.map(t => t.o.i)).size;
      solveGraph(P, terms.concat(held, on.map(({ o, to }) => { const w = 5 / (1 + 0.5 * o.far), ax = ways[o.k]; return { nodes: [o.i], f: (Ri, ti) => { const X = m3mulv(m3t(Ri), [o.p[0] - ti[0], o.p[1] - ti[1], o.p[2] - ti[2]]), r = X[0] * ax[0] + X[1] * ax[1] + X[2] * ax[2] - to; return [w * r / Math.sqrt(1 + (r / 0.3) ** 2)]; } }; })), n, { so3Log, rodrigues, m3mul, m3t, m3mulv }, (it, k) => onProgress(0.85 + 0.03 * it / k, 'Joining the walls')); }
    if (last != null) log(`room solve: walls joined over ${used} of ${n} frames, 4 in 5 within ${(100 * first).toFixed(0)} -> ${(100 * last).toFixed(0)} cm of the same wall from another pass`);
  } catch (e) { log(`room solve: walls not joined (${e.message})`); }

  // 4d. every place two frames both saw, held to the pixel (js/tighten.js): the graph above knows only each pair's best guess, and left passes centimetres to decimetres apart.
  tight = null; if (globalThis.localStorage?.getItem('splatlet.tighten') !== '0') try {
    onProgress(0.88, 'Fine-tuning the cameras');
    const good = new Set(keptLoops.concat(HOLD < 1 ? [] : agreed).map(e => e.a * n + e.b)), ms = [...checked.values()].filter(p => p && (Math.abs(p.b - p.a) < LOOP_GAP || good.has(Math.min(p.a, p.b) * n + Math.max(p.a, p.b)))) /* not the look-alikes the graph threw out */, r = await tightened({ R: P.R, T: P.T, f, cx, cy, kp: features.map(x => x.keypoints), matches: ms, log: s => log(`room solve: tighten ${s}`), onProgress: k => onProgress(0.88 + 0.02 * k, 'Fine-tuning the cameras') }), held = r.seen.filter(v => v >= 12).length;
    if (held > n / 2) { tight = r; P.R = r.R; P.T = r.T; r.seen.forEach((v, i) => { if (v >= 12) weak[i] = 0; }); } else log(`room solve: cameras left as they were (points hold only ${held} of ${n})`);
  } catch (e) { log(`room solve: cameras not tightened (${e.message})`); }
  };
  // each frame's depth against the points placed in it: the model's metres drift from frame to frame
  const scales = points => { const ratios = Array.from({ length: n }, () => []); for (const p of points) for (const [i, k] of p.track) { const z = P.R[i][6] * p.xyz[0] + P.R[i][7] * p.xyz[1] + P.R[i][8] * p.xyz[2] + P.T[i][2], d = depthAt(i, k); if (d > 0 && z > 0) ratios[i].push(z / d); }
    const own = ratios.map(r => (r.length >= 20 ? r.sort((a, b) => a - b)[r.length >> 1] : null)); return own.map((_, i) => { let d = 0; while (d < n && own[i - d] == null && own[i + d] == null) d++; return own[i - d] ?? own[i + d] ?? 1; }); };
  { const now = () => ({ R: P.R.map(r => r.slice()), T: P.T.map(t => [...t]), terms: [...terms], floors, held, ways, weak: weak.slice(), tight }), back = s => { P.R = s.R.map(r => r.slice()); P.T = s.T.map(t => [...t]); terms.splice(0, terms.length, ...s.terms); floors = s.floors; held = s.held; ways = s.ways; weak.set(s.weak); tight = s.tight; }, apart = () => depthApart(D, P, { f, width, height, scale: scales(tight.points) });
    const start = now(); await settle(1);
    if (tight && floors.length) { const one = now(), a = apart(); back(start); log('room solve: once more, frames too low pulled up harder'); await settle(4); const b = tight ? apart() : Infinity, better = b < 0.97 * a; log(`room solve: ten frames on, scaled depth is off by ${(100 * a).toFixed(1)}%, ${(100 * b).toFixed(1)}% pulled up harder: ${better ? 'kept' : 'left as it was'}`); if (!better) back(one); } }

  // 5. tracks over the checked matches (frames near each other, and the loops), triangulated
  const parent = new Map(), find = x => { while (parent.has(x) && parent.get(x) !== x) { const p = parent.get(x); parent.set(x, parent.get(p) ?? p); x = p; } return x; };
  const id = (i, k) => i * 1e6 + k, join = (x, y) => { const a = find(x), b = find(y); if (a !== b) parent.set(a, b); };
  for (const p of checked.values()) if (p) for (let k = 0; k < p.ia.length; k++) { const x = id(p.a, p.ia[k]), y = id(p.b, p.ib[k]); if (!parent.has(x)) parent.set(x, x); if (!parent.has(y)) parent.set(y, y); join(x, y); }
  const groups = new Map(); for (const x of parent.keys()) { const r = find(x); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(x); }
  const points = tight ? tight.points.map(p => { const [i, k] = p.track[0], c = colors[i]; return { ...p, color: [c[3 * k], c[3 * k + 1], c[3 * k + 2]] }; }) : [];
  if (!tight) for (const g of groups.values()) {
    if (g.length < 2) continue;
    const seen = new Map(); for (const x of g) { const i = Math.floor(x / 1e6); if (!seen.has(i)) seen.set(i, x - i * 1e6); } // one keypoint per frame
    if (seen.size < 2) continue;
    const tr = [...seen].map(([i, k]) => [i, k]), X = triangulateN(tr.map(([i]) => ({ R: P.R[i], t: P.T[i] })), tr.map(([i, k]) => xn(i, k))); if (!X) continue;
    let ok = true; for (const [i, k] of tr) { const q = m3mulv(P.R[i], X), z = q[2] + P.T[i][2]; if (z <= 0.05) { ok = false; break; } const [u, v] = xn(i, k); if (Math.hypot((q[0] + P.T[i][0]) / z - u, (q[1] + P.T[i][1]) / z - v) * f > 4) { ok = false; break; } }
    if (!ok) continue;
    const [i0, k0] = tr[0], c = colors[i0]; points.push({ xyz: X, color: [c[3 * k0], c[3 * k0 + 1], c[3 * k0 + 2]], track: tr });
  }
  // only with the cameras tightened: before that, scales from the (mostly two-frame) tracks made depth agree worse across frames (9.4% -> 14.3%, house 2 replay, 2026-12-19)
  let depthK = new Array(n).fill(1); if (tight) { depthK = scales(points); const v = [...depthK].sort((a, b) => a - b); log(`room solve: depth scaled frame by frame, ${v[Math.floor(0.1 * n)].toFixed(2)} to ${v[Math.floor(0.9 * n)].toFixed(2)} (middle ${v[n >> 1].toFixed(2)})`); }
  // 6. seeds for training on every surface a camera saw, from depth: plain walls, the ceiling and the floor have no features, so no
  // triangulated points, and training started them from nothing (see-through walls, no ceiling). One per 8 cm cube; not on depth edges.
  const seeds = [], taken = new Set(), cube = 0.08;
  for (const [i, s] of seedMaps) {
    const Rt = m3t(P.R[i]);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const z = s.d[y * s.w + x] * depthK[i]; if (!(z > 0.2 && z < 8) || x === 0 || y === 0 || x === s.w - 1 || y === s.h - 1) continue;
      // not on a depth edge: there the model blends near and far, and the point floats in the air between them (speckle)
      const o = y * s.w + x; if (Math.max(Math.abs(s.d[o - 1] - s.d[o]), Math.abs(s.d[o + 1] - s.d[o]), Math.abs(s.d[o - s.w] - s.d[o]), Math.abs(s.d[o + s.w] - s.d[o])) > 0.05 * s.d[o]) continue;
      const u = ((x + 0.5) * width / s.w - cx) / f, v = ((y + 0.5) * height / s.h - cy) / f, X = m3mulv(Rt, [u * z - P.T[i][0], v * z - P.T[i][1], z - P.T[i][2]]);
      const key = `${Math.round(X[0] / cube)},${Math.round(X[1] / cube)},${Math.round(X[2] / cube)}`; if (taken.has(key)) continue; taken.add(key);
      seeds.push({ X, of: files[i].name, rgb: [s.c[3 * (y * s.w + x)] / 255, s.c[3 * (y * s.w + x) + 1] / 255, s.c[3 * (y * s.w + x) + 2] / 255] });
    }
  }
  let plan = null; try { plan = floorPlan(seedMaps, P, { f, width, height, m3t, m3mulv }); if (plan) log(`room solve: floor plan ${plan.nx} x ${plan.nz} cells of ${plan.cell * 100} cm, room ${(plan.ceil - plan.floor).toFixed(2)} m high`); } catch (e) { log(`room solve: no floor plan (${e.message})`); }
  log(`room solve: ${points.length} points, ${seeds.length} seeds from depth, ${((performance.now() - t0) / 1000).toFixed(0)} s in all`);
  onProgress(0.9, 'Cameras placed');
  return { camera: { focal: f, cx, cy, width, height }, images: files.map((file, i) => ({ name: file.name, R: P.R[i], t: P.T[i], registered: true, depth: { ...D[i], k: depthK[i] } })), points, seeds, plan, weak: [...weak] };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// preconditioned conjugate gradients on a symmetric positive (semi)definite system
function pcg(mul, pre, b, iters) {
  const x = new Float64Array(b.length); let r = Float64Array.from(b), z = pre(r), p = Float64Array.from(z), rz = dot(r, z); const b2 = dot(b, b);
  for (let k = 0; k < iters && rz > 1e-24 * b2; k++) {
    const q = mul(p), a = rz / dot(p, q); if (!isFinite(a)) break;
    for (let i = 0; i < x.length; i++) { x[i] += a * p[i]; r[i] -= a * q[i]; }
    z = pre(r); const rz2 = dot(r, z); for (let i = 0; i < p.length; i++) p[i] = z[i] + (rz2 / rz) * p[i]; rz = rz2;
  }
  return x;
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// a 6x6 inverse by Gauss-Jordan (null when singular)
function inv6(M) {
  const A = Array.from({ length: 6 }, (_, r) => [...M.slice(6 * r, 6 * r + 6), ...Array.from({ length: 6 }, (_, c) => (c === r ? 1 : 0))]);
  for (let c = 0; c < 6; c++) {
    let p = c; for (let r = c + 1; r < 6; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-14) return null; [A[c], A[p]] = [A[p], A[c]];
    const v = A[c][c]; for (let k = 0; k < 12; k++) A[c][k] /= v;
    for (let r = 0; r < 6; r++) if (r !== c) { const m = A[r][c]; if (m) for (let k = 0; k < 12; k++) A[r][k] -= m * A[c][k]; }
  }
  const out = new Float64Array(36); for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) out[6 * r + c] = A[r][6 + c]; return out;
}

// The floor plan, from the frames' own depth (js/room-mesh.js prints it): a splat's depth sees through its plain walls, and a plan carved from
// it leaked out to the edge of its box. Up comes from the floor in each depth map (the phone is held tilted, so its picture's up is not);
// the walls' own direction from the depth points, so they lie along the grid and print straight. Then the space looked through at waist to
// head height is free, where those looks end is wall, and the plan is the free space reachable from where the filming walked.
// Returns { up, a, b (unit vectors), cell, x0, z0 (the grid's corner along a, b), nx, nz, open (run lengths, starting with closed), floor,
// ceil (heights along up) } in the solve's units (metres here), or null.
export function floorPlan(maps, P, { f, width, height, m3t, m3mulv }) {
  const frames = [...maps.keys()];
  const lift = (i, s, x, y, z) => { const u = ((x + 0.5) * width / s.w - width / 2) / f, v = ((y + 0.5) * height / s.h - height / 2) / f; return m3mulv(m3t(P.R[i]), [u * z - P.T[i][0], v * z - P.T[i][1], z - P.T[i][2]]); };
  // 1. up (gravity: the floor in each depth map)
  const up = gravity(maps, P, { f, width, height, m3t, m3mulv }); if (!up) return null;
  const a0 = perp(up);
  const b0 = cross(up, a0), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  // 2. heights: the floor low in what was seen, the ceiling high; and the walls' direction, from short runs along each row of depth (within
  // 5 m: further is through a doorway or a window)
  const H = [], seg = new Float64Array(90), pts = [];
  for (const i of frames) { const s = maps.get(i); for (let y = 0; y < s.h; y += 2) { let prev = null; for (let x = 0; x < s.w; x++) { const z = s.d[y * s.w + x]; if (!(z > 0.2 && z < 5)) { prev = null; continue; } const X = lift(i, s, x, y, z), h = dot(X, up); if (x % 3 === 0) H.push(h); pts.push([i, X, h]); if (prev) { const du = dot(X, a0) - dot(prev, a0), dv = dot(X, b0) - dot(prev, b0), l = Math.hypot(du, dv); if (l > 0.005 && l < 0.15) seg[Math.floor(((Math.atan2(dv, du) * 180 / Math.PI) % 90 + 90) % 90)] += l; } prev = X; } } }
  H.sort((p, q) => p - q); const floorH = H[Math.floor(0.03 * H.length)], ceilH = H[Math.floor(0.97 * H.length)], lo = floorH + 0.3 * (ceilH - floorH), hi = floorH + 0.85 * (ceilH - floorH);
  let th = 0, bw = -1; for (let d = 0; d < 90; d++) { let w = 0; for (let e = -3; e <= 3; e++) w += seg[(d + e + 90) % 90]; if (w > bw) { bw = w; th = d; } }
  const c = Math.cos(th * Math.PI / 180), sn = Math.sin(th * Math.PI / 180), a = a0.map((x, k) => c * x + sn * b0[k]), b = b0.map((x, k) => -sn * x + c * b0[k]);
  // 3. free space and walls on a 5 cm grid round the cameras
  const cell = 0.05, C = frames.map(i => { const r = m3mulv(m3t(P.R[i]), P.T[i]); return [-r[0], -r[1], -r[2]]; }), cu = C.map(p => dot(p, a)), cv = C.map(p => dot(p, b));
  const x0 = Math.min(...cu) - 4, z0 = Math.min(...cv) - 4, nx = Math.ceil((Math.max(...cu) + 4 - x0) / cell), nz = Math.ceil((Math.max(...cv) + 4 - z0) / cell);
  if (nx * nz > 4e6) return null;
  const free = new Float32Array(nx * nz), hit = new Float32Array(nx * nz), at = (u, v) => { const x = Math.floor((u - x0) / cell), z = Math.floor((v - z0) / cell); return x < 0 || z < 0 || x >= nx || z >= nz ? -1 : x + z * nx; };
  const ci = new Map(frames.map((i, k) => [i, k]));
  for (let p = 0; p < pts.length; p += 2) {
    const [i, X, h] = pts[p]; if (h < lo || h > hi) continue;
    const k = ci.get(i), u1 = dot(X, a), v1 = dot(X, b), o = at(u1, v1); if (o < 0) continue; hit[o]++;
    const m = Math.ceil(Math.hypot(u1 - cu[k], v1 - cv[k]) / cell); for (let s = 0; s < m - 1; s++) { const q = at(cu[k] + (u1 - cu[k]) * s / m, cv[k] + (v1 - cv[k]) * s / m); if (q >= 0) free[q]++; }
  }
  const wall = o => hit[o] >= 3 && hit[o] > 0.6 * free[o], open = new Uint8Array(nx * nz), q = [];
  for (let k = 0; k < C.length; k++) { const o = at(cu[k], cv[k]); if (o >= 0 && !open[o]) { open[o] = 1; q.push(o); } }
  for (let j = 0; j < q.length; j++) { const o = q[j], x = o % nx, z = (o - x) / nx; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue; const r = X + Z * nx; if (!open[r] && free[r] >= 2 && !wall(r)) { open[r] = 1; q.push(r); } } }
  // narrow tongues (looks through a doorway) off: what a 30 cm square can't fit in is cut, then joined to what's left of the free space
  const grow = (m, r) => { let A = m; for (let k = 0; k < r; k++) { const B = A.slice(); for (let o = 0; o < A.length; o++) { if (A[o]) continue; const x = o % nx; if ((x && A[o - 1]) || (x < nx - 1 && A[o + 1]) || A[o - nx] || A[o + nx]) B[o] = 1; } A = B; } return A; };
  const shrink = (m, r) => grow(m.map(x => 1 - x), r).map(x => 1 - x), kept = grow(shrink(open, 3), 3);
  for (let o = 0; o < open.length; o++) open[o] &= kept[o];
  const straight = straighten(open, nx, nz, 0.12 / cell); if (straight) open.set(straight);
  const runs = []; let cur = 0, len = 0; for (let o = 0; o < open.length; o++) { if (open[o] === cur) len++; else { runs.push(len); cur = open[o]; len = 1; } } runs.push(len);
  return { up, a, b, cell, x0, z0, nx, nz, open: runs, floor: floorH, ceil: ceilH };
}

// Walls drawn straight: the open space's outline traced, simplified to a polygon (Douglas-Peucker, eps cells), and every edge within 20° of
// the grid (which lies along the walls) put exactly on it, edges meeting at corners; then filled again. null when there's no outline.
export function straighten(open, nx, nz, eps, snapDeg = 20) { // snapDeg 45: every edge along x or z (a square-cornered house)
  // the largest open piece and its outline, traced round its edge (Moore neighbours), as cell corners
  const seen = new Uint8Array(open.length); let best = null;
  for (let o = 0; o < open.length; o++) { if (!open[o] || seen[o]) continue; const q = [o]; seen[o] = 1; for (let i = 0; i < q.length; i++) { const c = q[i], x = c % nx; for (const d of [-1, 1, -nx, nx]) { const r = c + d; if (r < 0 || r >= open.length || (d === -1 && x === 0) || (d === 1 && x === nx - 1)) continue; if (open[r] && !seen[r]) { seen[r] = 1; q.push(r); } } } if (!best || q.length > best.length) best = q; }
  if (!best || best.length < 50) return null;
  const inS = new Uint8Array(open.length); for (const c of best) inS[c] = 1; const isIn = (x, z) => x >= 0 && z >= 0 && x < nx && z < nz && inS[x + z * nx] === 1;
  let sx = 0, sz = 0; for (let o = 0; o < inS.length; o++) if (inS[o]) { sx = o % nx; sz = (o - sx) / nx; break; } // top-left cell: its top edge is outline
  const pts = [], dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]]; let x = sx, z = sz, d = 0; // walk the boundary edges with the inside on the right
  for (let guard = 0; guard < 4 * open.length; guard++) {
    pts.push([x, z]);
    const [dx, dz] = dirs[d], r = (d + 1) % 4, l = (d + 3) % 4;
    // cell ahead-right is inside and ahead-left outside: go straight; turn right or left otherwise (corner-following on the cell grid)
    const cellAt = (cx, cz) => isIn(cx, cz), aheadR = cellAt(x + (dx === 1 ? 0 : dx === -1 ? -1 : dz === 1 ? -1 : 0), z + (dz === 1 ? 0 : dz === -1 ? -1 : dx === 1 ? 0 : -1)), aheadL = cellAt(x + (dx === 1 ? 0 : dx === -1 ? -1 : dz === 1 ? 0 : -1), z + (dz === 1 ? 0 : dz === -1 ? -1 : dx === 1 ? -1 : 0));
    if (aheadL) d = l; else if (!aheadR) d = r;
    x += dirs[d][0]; z += dirs[d][1];
    if (x === sx && z === sz) break;
  }
  if (pts.length < 8) return null;
  // Douglas-Peucker on the closed outline
  const dp = (a, b, out) => { let m = -1, k = -1; const [ax, az] = pts[a], [bx, bz] = pts[b], L = Math.hypot(bx - ax, bz - az) || 1; for (let i = a + 1; i < b; i++) { const e = Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / L; if (e > m) { m = e; k = i; } } if (m > eps) { dp(a, k, out); dp(k, b, out); } else out.push(b); };
  const half = pts.length >> 1, poly = [0]; dp(0, half, poly); dp(half, pts.length - 1, poly); const P = [...new Set(poly)].map(i => pts[i]);
  // snap: each edge along x or z when within 20°, as a line; corners where consecutive lines cross
  const E = P.map((p, i) => { const q = P[(i + 1) % P.length], dx = q[0] - p[0], dz = q[1] - p[1], ang = Math.abs(Math.atan2(dz, dx)) % Math.PI, t = Math.tan(Math.min(45, snapDeg) * Math.PI / 180) + (snapDeg >= 45 ? 1e-9 : 0); return Math.abs(dz) <= t * Math.abs(dx) ? { k: 'h', v: (p[1] + q[1]) / 2, p, q } : Math.abs(dx) <= t * Math.abs(dz) ? { k: 'v', v: (p[0] + q[0]) / 2, p, q } : { k: 'o', p, q, ang }; });
  const V = [];
  for (let i = 0; i < E.length; i++) {
    const e = E[i], f = E[(i + 1) % E.length];
    if (e.k === 'h' && f.k === 'v') V.push([f.v, e.v]); else if (e.k === 'v' && f.k === 'h') V.push([e.v, f.v]);
    else if (e.k === f.k && e.k !== 'o') { const m = e.k === 'h' ? [e.q[0], e.v] : [e.v, e.q[1]], n = e.k === 'h' ? [e.q[0], f.v] : [f.v, e.q[1]]; V.push(m, n); } // two along the same way: a step between them
    else if (e.k === 'h') V.push([e.q[0], e.v]); else if (e.k === 'v') V.push([e.v, e.q[1]]); else V.push(f.k === 'h' ? [e.q[0], f.v] : f.k === 'v' ? [f.v, e.q[1]] : e.q);
  }
  // fill the polygon (even-odd, cell centres)
  const out = new Uint8Array(open.length);
  for (let zz = 0; zz < nz; zz++) { const y = zz + 0.5, xs = []; for (let i = 0; i < V.length; i++) { const [ax, az] = V[i], [bx, bz] = V[(i + 1) % V.length]; if ((az <= y) !== (bz <= y)) xs.push(ax + (y - az) / (bz - az) * (bx - ax)); } xs.sort((p, q) => p - q); for (let k = 0; k + 1 < xs.length; k += 2) for (let xx = Math.max(0, Math.ceil(xs[k] - 0.5)); xx <= Math.min(nx - 1, Math.floor(xs[k + 1] - 0.5)); xx++) out[xx + zz * nx] = 1; }
  let n = 0, m = 0; for (let o = 0; o < out.length; o++) { n += out[o]; m += inS[o]; }
  return n > 0.7 * m && n < 1.4 * m ? out : null; // a fill far from the traced area means the outline went wrong: keep the plan as it was
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const perp = up => { const t = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], d = t[0] * up[0] + t[1] * up[1] + t[2] * up[2], v = t.map((x, k) => x - d * up[k]), l = Math.hypot(...v); return v.map(x => x / l); };

// Levenberg-Marquardt over the frames' poses (node 0 held), on terms of one or two frames ({ nodes, f(R, t, ...) -> residuals }), sparse 6x6
// blocks solved by conjugate gradients. Changes P in place; { start, end } costs.
function solveGraph(P, terms, n, { so3Log, rodrigues, m3mul, m3t, m3mulv }, onIt = () => {}) {
  const moved = (Rx, tx, d, o) => [m3mul(rodrigues([d[o], d[o + 1], d[o + 2]]), Rx), [tx[0] + d[o + 3], tx[1] + d[o + 4], tx[2] + d[o + 5]]];
  const args = (S, t) => t.nodes.flatMap(i => [S.R[i], S.T[i]]), cost = S => { let c = 0; for (const t of terms) for (const r of t.f(...args(S, t))) c += r * r; return c; };
  let lambda = 1e-3, c0 = cost(P); const start = c0, K = 40;
  for (let it = 0; it < K; it++) {
    const Hd = new Map(), g = new Float64Array(6 * n), blk = (a, b) => { const k = a * n + b; let m = Hd.get(k); if (!m) Hd.set(k, (m = new Float64Array(36))); return m; };
    for (const t of terms) {
      const r0 = t.f(...args(P, t)), m = r0.length, N = t.nodes.length, J = [], h = 1e-6;
      for (let q = 0; q < 6 * N; q++) { const d = new Float64Array(6 * N); d[q] = h; const a = []; t.nodes.forEach((i, j) => a.push(...moved(P.R[i], P.T[i], d, 6 * j))); const r = t.f(...a); J.push(r.map((v, k) => (v - r0[k]) / h)); }
      for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) { const M = blk(t.nodes[x], t.nodes[y]); for (let p = 0; p < 6; p++) for (let q = 0; q < 6; q++) { let s = 0; for (let k = 0; k < m; k++) s += J[6 * x + p][k] * J[6 * y + q][k]; M[6 * p + q] += s; } }
      for (let x = 0; x < N; x++) for (let p = 0; p < 6; p++) { let s = 0; for (let k = 0; k < m; k++) s += J[6 * x + p][k] * r0[k]; g[6 * t.nodes[x] + p] += s; }
    }
    const rows = Array.from({ length: n }, () => []); for (const [k, M] of Hd) { const a = Math.floor(k / n), b = k % n; if (a && b) rows[a].push([b, M]); }
    const diagInv = new Array(n);
    for (let a = 1; a < n; a++) { const D = Hd.get(a * n + a); if (!D) continue; const M = Float64Array.from(D); for (let p = 0; p < 6; p++) M[7 * p] *= 1 + lambda; diagInv[a] = inv6(M); }
    const mul = x => { const y = new Float64Array(6 * n); for (let a = 1; a < n; a++) for (const [b, M] of rows[a]) for (let p = 0; p < 6; p++) { let s = 0; for (let q = 0; q < 6; q++) s += M[6 * p + q] * x[6 * b + q]; y[6 * a + p] += s + (a === b ? lambda * M[7 * p] * x[6 * a + p] : 0); } return y; };
    const pre = x => { const y = new Float64Array(6 * n); for (let a = 1; a < n; a++) if (diagInv[a]) for (let p = 0; p < 6; p++) { let s = 0; for (let q = 0; q < 6; q++) s += diagInv[a][6 * p + q] * x[6 * a + q]; y[6 * a + p] = s; } return y; };
    const b = g.map(v => -v); for (let p = 0; p < 6; p++) b[p] = 0;
    const d = pcg(mul, pre, b, 300);
    const C = { R: P.R.map((x, a) => moved(x, P.T[a], d, 6 * a)[0]), T: P.T.map((x, a) => moved(P.R[a], x, d, 6 * a)[1]) }, c1 = cost(C);
    if (c1 < c0) { P.R = C.R; P.T = C.T; lambda = Math.max(1e-7, lambda / 4); const done = c0 - c1 < 1e-6 * c0; c0 = c1; if (done) break; } else lambda *= 8;
    onIt(it, K);
  }
  return { start, end: c0 };
}

// The walls and level surfaces (floor, ceiling, table tops) in one frame's depth, square to the house: [{ i, k: 'A', 'B' or 'up' (which way it faces), s: from which side, p: its middle (the camera's directions), far, a, b: how far it runs, n }].
function wallsIn(s, i, P, ways, { f, width, height, m3t, m3mulv }) {
  if (!s) return []; const kx = width / s.w / f, ky = height / s.h / f, r = 3, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], at = (x, y) => { const z = s.d[y * s.w + x]; return z > 0.2 && z < 5 ? [((x + 0.5) - s.w / 2) * kx * z, ((y + 0.5) - s.h / 2) * ky * z, z] : null; }, W = { A: m3mulv(P.R[i], ways.A), B: m3mulv(P.R[i], ways.B), up: m3mulv(P.R[i], ways.up) }, H = new Map(); let total = 0;
  for (let y = r; y < s.h - r; y += 3) for (let x = r; x < s.w - r; x += 3) { total++; const l = at(x - r, y), q = at(x + r, y), t = at(x, y - r), b = at(x, y + r), p = at(x, y); if (!l || !q || !t || !b || !p) continue; const n = cross(q.map((v, k) => v - l[k]), b.map((v, k) => v - t[k])), L = Math.hypot(...n) || 1; for (const k of ['A', 'B', 'up']) { const c = dot(n, W[k]) / L; if (Math.abs(c) < 0.95) continue; const d = dot(p, W[k]), key = k + Math.sign(d); (H.get(key) || H.set(key, []).get(key)).push([d, p]); } }
  const out = []; for (const [key, L] of H) { let rest = L; for (let g = 0; g < 2; g++) { if (rest.length < 0.04 * total) break; const V = rest.map(v => v[0]).sort((a, b) => a - b); let best = 0, m = 0; for (let a = 0, b = 0; a < V.length; a++) { while (b < V.length && V[b] - V[a] < 0.12) b++; if (b - a > best) { best = b - a; m = V[(a + b) >> 1]; } } const on = rest.filter(v => Math.abs(v[0] - m) < 0.08); rest = rest.filter(v => Math.abs(v[0] - m) > 0.2); if (on.length < 0.04 * total) break;
    const p = [0, 1, 2].map(k => on.reduce((s, v) => s + v[1][k], 0) / on.length), k = key.replace(/-?1$/, ''), run = q => { const o = on.map(v => dot(v[1], W[q])).sort((a, b) => a - b), mid = dot(p, W[q]); return [o[Math.floor(0.05 * o.length)] - mid, o[Math.floor(0.95 * o.length)] - mid]; }; out.push({ i, k, s: key.slice(k.length), p, far: Math.abs(m), a: run(OVER[k][0]), b: run(OVER[k][1]), n: on.length / total }); } }
  return out;
}
const OVER = { A: ['B', 'up'], B: ['A', 'up'], up: ['A', 'B'] }; // the two ways a surface runs
// Where each of those walls stands by the other passes: { o, at, to } (to: null when no other pass saw one within `gate` metres).
function sameWalls(F, P, ways, { m3t, m3mulv }, gate) {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], L = F.map(o => { const X = m3mulv(m3t(P.R[o.i]), o.p.map((v, k) => v - P.T[o.i][k])), at = dot(X, ways[o.k]), [m, v] = OVER[o.k].map(q => dot(X, ways[q])); return { o, at, a: m + o.a[0], b: m + o.a[1], c: v + o.b[0], d: v + o.b[1], w: Math.sqrt(o.n) / (1 + o.far) }; });
  return L.map(t => { const N = L.filter(q => q.o.k === t.o.k && q.o.s === t.o.s && Math.abs(q.o.i - t.o.i) > 40 && Math.abs(q.at - t.at) < gate + 0.2 && Math.min(q.b, t.b) - Math.max(q.a, t.a) > 0.3 * Math.min(q.b - q.a, t.b - t.a) && (t.o.k !== 'up' || Math.min(q.d, t.d) - Math.max(q.c, t.c) > 0.3 * Math.min(q.d - q.c, t.d - t.c))); if (N.length < 4) return { ...t, to: null };
    let best = 0, to = null; for (let v = t.at - gate; v <= t.at + gate; v += 0.03) { let s = 0; for (const q of N) s += q.w * Math.exp(-(((q.at - v) / 0.1) ** 2) / 2); s *= 1 - 0.4 * Math.abs(v - t.at) / gate; if (s > best) { best = s; to = v; } } return { ...t, to: best > 0.4 ? to : null }; });
}

// A stretch of COLMAP's cameras (at: frame -> pose) moved as one piece to where most of the links L between it and the held cameras (anchor) put it. Returns { at, ok: links that agree, far: metres moved }
export function moveStretch(at, anchor, L, fits, { m3mul, m3t, m3mulv, so3Log, rodrigues }) {
  const centre = (R, t) => m3mulv(m3t(R), t).map(v => -v);
  const other = l => { if (at.has(l.b)) return { k: l.b, A: anchor.get(l.a), R: l.R, t: l.t }; const Ri = m3t(l.R), t = m3mulv(Ri, l.t); return { k: l.a, A: anchor.get(l.b), R: Ri, t: t.map(v => -v) }; };
  const G = L.map(l => { const { k, A, R: Rl, t: tl } = other(l), B = at.get(k), w = m3mulv(Rl, A.t), Bt = m3t(B.R); return { R: m3mul(Bt, m3mul(Rl, A.R)), t: m3mulv(Bt, [0, 1, 2].map(j => w[j] + tl[j] - B.t[j])) }; });
  const put = g => new Map([...at].map(([i, P]) => { const w = m3mulv(P.R, g.t); return [i, { R: Float64Array.from(m3mul(P.R, g.R)), t: [0, 1, 2].map(j => w[j] + P.t[j]) }]; })), agree = m => L.filter(l => fits(l, m.get(l.a) ?? anchor.get(l.a), m.get(l.b) ?? anchor.get(l.b)));
  let best = null; for (const g of G) { const m = put(g), n = agree(m).length; if (!best || n > best.ok) best = { g, at: m, ok: n }; } if (!best) return null;
  // the middle of what those that agree say, twice: one link alone is 10 to 20 cm off
  const X = [0, 1, 2].map(j => [...best.at.values()].reduce((q, P) => q + centre(P.R, P.t)[j], 0) / best.at.size), mid = a => a.sort((x, y) => x - y)[a.length >> 1];
  for (let it = 0; it < 2; it++) { const on = new Set(agree(best.at)), H = G.filter((_, j) => on.has(L[j])), g0 = best.g, w = [0, 1, 2].map(j => mid(H.map(h => so3Log(m3mul(h.R, m3t(g0.R)))[j]))), Rg = m3mul(rodrigues(w), g0.R), y = [0, 1, 2].map(j => mid(H.map(h => m3mulv(h.R, X)[j] + h.t[j]))), q = m3mulv(Rg, X), g = { R: Rg, t: y.map((v, j) => v - q[j]) }, m = put(g), n = agree(m).length; if (n < best.ok) break; best = { g, at: m, ok: n }; }
  const c = [...at].map(([i, P]) => { const a = centre(P.R, P.t), b = centre(best.at.get(i).R, best.at.get(i).t); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }).sort((a, b) => a - b); return { ...best, far: c[c.length >> 1] };
}

// Of the level surfaces taken for the floor ([{ i (its frame), h (its height) }]), those that are: at the height its neighbours found, and not well over the lowest found within 60 frames.
// Filmed close over a worktop, that is the lowest level thing in the picture: taken for the floor, it pushed house 1's kitchen frames 80 cm down (2026-12-25).
export function seesFloor(all) {
  const at = (q, share) => q.map(m => m.h).sort((x, y) => x - y)[Math.floor(q.length * share)];
  return all.filter((m, k) => Math.abs(m.h - at(all.slice(Math.max(0, k - 10), k + 11), 0.5)) < 0.25 && m.h < at(all.filter(q => Math.abs(q.i - m.i) <= 60), 0.25) + 0.35);
}

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Which way is up in a frame (the camera's directions), by its own depth: where most surfaces are either level or upright, searched for up to 35 degrees round `up`. null where it can't
// be told, as before one plain wall, which leaves every lean along it open.
export function uprightIn(s, up, { f, width, height }) {
  if (!s) return null; const kx = width / s.w / f, ky = height / s.h / f, r = 3, at = (x, y) => { const z = s.d[y * s.w + x]; return [(x + 0.5 - s.w / 2) * kx * z, (y + 0.5 - s.h / 2) * ky * z, z]; }, N = [];
  for (let y = r; y < s.h - r; y += 7) for (let x = r; x < s.w - r; x += 7) { const l = at(x - r, y), q = at(x + r, y), t = at(x, y - r), b = at(x, y + r), z = s.d[y * s.w + x]; if (!(z > 0.2) || Math.abs(l[2] + q[2] - 2 * z) > 0.02 * z || Math.abs(t[2] + b[2] - 2 * z) > 0.02 * z) continue; const c = cross(q.map((v, k) => v - l[k]), b.map((v, k) => v - t[k])), L = Math.hypot(...c); if (L) N.push(c.map(v => v / L)); }
  if (N.length < 60) return null; const a = perp(up), b = cross(up, a), turn = (p, q) => { const v = up.map((x, k) => x + p * a[k] + q * b[k]), L = Math.hypot(...v); return v.map(x => x / L); }, score = v => { let t = 0; for (const c of N) { const e = Math.abs(dot3(c, v)); if (e < 0.3) t += Math.exp(-((e / 0.1) ** 2)); else if (e > 0.96) t += Math.exp(-(((1 - e) / 0.012) ** 2)); } return t / N.length; };
  let best = [-1, 0, 0]; const seek = (p0, q0, R, d) => { for (let p = p0 - R; p <= p0 + R + 1e-9; p += d) for (let q = q0 - R; q <= q0 + R + 1e-9; q += d) { const v = score(turn(p, q)); if (v > best[0]) best = [v, p, q]; } }; seek(0, 0, 0.7, 0.07); seek(best[1], best[2], 0.06, 0.02);
  if (best[0] < 0.3) return null; for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4; if (score(turn(best[1] + 0.2 * Math.cos(t), best[2] + 0.2 * Math.sin(t))) > 0.8 * best[0]) return null; } return turn(best[1], best[2]);
}

// Held stretches that their places seen twice speak against, two to one or more, are let go, the worst first (on half of them house 2 lost good ones, 90 of 172). Links between two held frames
// move nothing, so house 1's frames 434-448 stood 3.5 m down the hallway from others that see the same front door in 100 to 350 matches, and the door came out twice (2026-12-28).
export function letGo(anchor, loops, fits) {
  for (const gone = []; ;) {
    const A = [...anchor.keys()].sort((x, y) => x - y), run = new Map(); let r = -1; A.forEach((i, k) => { if (!k || i - A[k - 1] > 6) r++; run.set(i, r); }); const V = Array.from({ length: r + 1 }, () => [0, 0]);
    for (const l of loops) { const p = run.get(l.a), q = run.get(l.b); if (p == null || q == null || p === q) continue; const k = fits(l, anchor.get(l.a), anchor.get(l.b)) ? 0 : 1; V[p][k]++; V[q][k]++; }
    let w = -1; V.forEach(([ok, no], k) => { if (no >= 3 && no >= 2 * ok && (w < 0 || no - ok > V[w][1] - V[w][0])) w = k; }); if (w < 0) return gone;
    const F = A.filter(i => run.get(i) === w); gone.push(`${F[0]}-${F.at(-1)} (${V[w][1]} of ${V[w][0] + V[w][1]})`); for (const i of F) anchor.delete(i);
  }
}

// How far each frame's depth is off the depth of the frame ten later, carried there by the cameras: the middle one, as a share of the distance.
export function depthApart(D, P, { f, width, height, scale = null }, gap = 10) { // scale: what each frame's depth is multiplied by
  const e = []; for (let i = 0; i + gap < P.R.length; i += 2) {
    const s = D[i], q = D[i + gap], R = P.R[i], t = P.T[i], S = P.R[i + gap], u = P.T[i + gap]; if (!s || !q) continue; const fx = f * s.w / width, fy = f * s.h / height;
    for (let y = 2; y < s.h; y += 5) for (let x = 2; x < s.w; x += 5) { const z = s.d[y * s.w + x] * (scale?.[i] ?? 1); if (!(z > 0.2 && z < 8)) continue; const c = [(x + 0.5 - s.w / 2) / fx * z - t[0], (y + 0.5 - s.h / 2) / fy * z - t[1], z - t[2]], X = [0, 1, 2].map(k => R[k] * c[0] + R[3 + k] * c[1] + R[6 + k] * c[2]), Q = [0, 1, 2].map(k => S[3 * k] * X[0] + S[3 * k + 1] * X[1] + S[3 * k + 2] * X[2] + u[k]); if (Q[2] < 0.2) continue;
      const a = fx * Q[0] / Q[2] + q.w / 2, b = fy * Q[1] / Q[2] + q.h / 2; if (a < 0 || b < 0 || a >= q.w || b >= q.h) continue; const w = q.d[(b | 0) * q.w + (a | 0)] * (scale?.[i + gap] ?? 1); if (w > 0) e.push(Math.abs(Q[2] - w) / w); } }
  return e.length ? e.sort((a, b) => a - b)[e.length >> 1] : Infinity;
}

// The floor in one frame's depth, given about which way is up in it: { n (up, in the camera's directions), d (how high the camera is over it) }, or null. The lowest level surface there is
// enough of, as a table or a couch is level too.
export function floorUnder(s, up, { f, width, height }) {
  if (!s) return null; const kx = width / s.w / f, ky = height / s.h / f, at = (x, y) => { const z = s.d[y * s.w + x]; return z > 0.2 && z < 5 ? [((x + 0.5) - s.w / 2) * kx * z, ((y + 0.5) - s.h / 2) * ky * z, z] : null; }, Q = [], r = 3, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let y = r; y < s.h - r; y += 3) for (let x = r; x < s.w - r; x += 3) { const l = at(x - r, y), q = at(x + r, y), t = at(x, y - r), b = at(x, y + r), p = at(x, y); if (!l || !q || !t || !b || !p) continue; const n = cross(q.map((v, k) => v - l[k]), b.map((v, k) => v - t[k])), L = Math.hypot(...n), c = -dot(n, up) / L; if (Math.abs(c) < 0.9) continue; const h = -dot(p, up); if (h > 0.25 && h < 2.4) Q.push([p, h]); }
  const total = (s.w - 2 * r) * (s.h - 2 * r) / 9; if (Q.length < 0.05 * total) return null; const H = new Float64Array(50); for (const [, h] of Q) H[Math.floor(h / 0.05)]++; const S = H.map((v, k) => v + (H[k - 1] || 0) + (H[k + 1] || 0)); let k = 49; while (k > 0 && S[k] < Math.max(0.04 * total, 0.25 * Q.length)) k--; if (k <= 0) return null; while (k > 1 && S[k - 1] > S[k]) k--;
  // the plane through it: d = -n.p, straightened twice
  let n = up.slice(), d = (k + 0.5) * 0.05; for (let it = 0; it < 4; it++) { const I = Q.filter(([p]) => Math.abs(-dot(p, n) - d) < (it < 2 ? 0.12 : 0.07)); if (I.length < 0.03 * total) return null; const M = [0, 1, 2].map(a => I.reduce((s, [p]) => s + p[a], 0) / I.length), a = perp(n), b = cross(n, a); let aa = 1e-3, bb = 1e-3, ab = 0, ah = 0, bh = 0; for (const [p] of I) { const q = p.map((v, k) => v - M[k]), x = dot(q, a), z = dot(q, b), y = dot(q, n); aa += x * x; bb += z * z; ab += x * z; ah += x * y; bh += z * y; } const D = aa * bb - ab * ab, g = (ah * bb - bh * ab) / D, e = (bh * aa - ah * ab) / D, v = n.map((c, k) => c - g * a[k] - e * b[k]), L = Math.hypot(...v); n = v.map(c => c / L); d = -dot(M, n); }
  return dot(n, up) > 0.85 ? { n, d } : null;
}

// Up, from the floor in the lower half of each depth map: a plane facing up in the picture (the phone is held tilted, so its picture's own
// up is not). The median of those normals in the world, or null with fewer than 5.
function gravity(maps, P, { f, width, height, m3t, m3mulv }) {
  let a = 9; const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647), ups = [];
  for (const [i, s] of maps) {
    const Q = []; for (let y = s.h >> 1; y < s.h; y += 2) for (let x = 0; x < s.w; x += 2) { const z = s.d[y * s.w + x]; if (z > 0.2 && z < 6) Q.push([((x + 0.5) * width / s.w - width / 2) / f * z, ((y + 0.5) * height / s.h - height / 2) / f * z, z]); }
    if (Q.length < 50) continue;
    let best = 0, bn = null; const tol = 0.03 * Q[Q.length >> 1][2];
    for (let it = 0; it < 80; it++) {
      const [A, B, C] = [0, 1, 2].map(() => Q[(rnd() * Q.length) | 0]), u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      let nn = cross(u, v); const l = Math.hypot(...nn); if (l < 1e-9) continue; nn = nn.map(x => x / l); if (nn[1] > 0) nn = nn.map(x => -x); if (nn[1] > -0.5) continue;
      let k = 0; for (const q of Q) if (Math.abs((q[0] - A[0]) * nn[0] + (q[1] - A[1]) * nn[1] + (q[2] - A[2]) * nn[2]) < tol) k++;
      if (k > best) { best = k; bn = nn; }
    }
    if (bn && best > 0.25 * Q.length) ups.push(m3mulv(m3t(P.R[i]), bn));
  }
  if (ups.length < 5) return null;
  const med = k => ups.map(u => u[k]).sort((p, q) => p - q)[ups.length >> 1], U = [med(0), med(1), med(2)], l = Math.hypot(...U);
  return U.map(x => x / l);
}

// A depth map's surfaces seen edge-on along its rows: [direction across the floor (degrees, 0-90 from a0 towards b0), length] each.
function wallAngles(s, i, P, { f, width, height, m3t, m3mulv, up, a0, b0 }) {
  const h = [], Rt = m3t(P.R[i]), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const at = (x, y) => { const z = s.d[y * s.w + x]; if (!(z > 0.2 && z < 5)) return null; const u = ((x + 0.5) * width / s.w - width / 2) / f, v = ((y + 0.5) * height / s.h - height / 2) / f; return m3mulv(Rt, [u * z - P.T[i][0], v * z - P.T[i][1], z - P.T[i][2]]); };
  for (let y = 0; y < s.h - 1; y += 2) for (let x = 0; x < s.w - 1; x++) {
    const X = at(x, y), R = at(x + 1, y), D = at(x, y + 1); if (!X || !R || !D) continue;
    const d = R.map((c, k) => c - X[k]), e = D.map((c, k) => c - X[k]), du = dot(d, a0), dv = dot(d, b0), l = Math.hypot(du, dv), le = Math.hypot(...e);
    // a wall: across it runs level, down it runs along up (floors and tabletops run level both ways)
    if (l > 0.005 && l < 0.15 && Math.abs(dot(d, up)) < 0.5 * l && le > 1e-4 && Math.abs(dot(e, up)) > 0.8 * le) h.push([((Math.atan2(dv, du) * 180 / Math.PI) % 90 + 90) % 90, l]);
  }
  return h;
}
