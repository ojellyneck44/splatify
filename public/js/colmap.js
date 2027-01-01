// Cameras for a computer's splat, solved in the browser the way the Mac solves them: COLMAP 4.2.1 (colmap-wasm,
// BSD-3, unofficial WebAssembly build, vendored in /vendor/colmap-wasm-0.1.0-p1: maxImageSize per call): SIFT, matching on the GPU, the global
// mapper. Splat.js's own solve placed 20-40 of the Mac's 57 walk frames of a person (the back missing) where COLMAP
// places them all; colmap-wasm placed 53, within 0.4-0.7 degrees of the Mac's cameras (2026-12-02).
// Two passes, because colmap-wasm only knows a pinhole lens and a phone's lens bends the frame about 2% at the corners:
//   1. solve the frames as filmed, then Splat.js's bundle adjustment over colmap-wasm's tracks measures the lens (one
//      radial term, as COLMAP's SIMPLE_RADIAL: a second term bent the corners wrong when every point sits near the
//      middle of the frame);
//   2. straighten every frame with that lens and solve again.
// Trained on the straightened frames, chisel scored 26.1 dB on held-out frames of a person, as with the Mac's own lens
// (26.0); on the bent frames 25.5, and the adjusted cameras handed straight to the trainer 25.4.
// Poses are OpenCV world-to-camera (x_cam = R·X + t, R row-major), as Splat.js and COLMAP both give them.
const COLMAP = '/vendor/colmap-wasm-0.1.0-p2/dist/index.js';
const WORKERS = 3; // finding features: each holds ~800 MB, so colmap-wasm's own 5 took the page to 4.7 GB. 3: 2.8 GB, the same features, 11-16 s more (2026-12-14)
const SPLATJS = '/vendor/splatjs-a84620c/index.js?v=1';
const BA = '/vendor/splatjs-a84620c/sfm/ba.js';
const GEOM = '/vendor/splatjs-a84620c/sfm/geometry.js';

// A solve can come back in two pieces of wildly different size. The cameras far off are dropped, but the other piece's points stayed
// and what was left kept its own size: 70 cameras 0.006 apart in a scene 4.9 wide, where a whole solve's are about 3.6 (3.4-4.2 on 70 videos).
// The trainer's steps are for that size: every splat went to NaN and an empty scan was saved as finished (the VHS video, 2026-12-11).
// C: the kept cameras' places; points { X, seen: how many of them see it }. { k: size it by this, keep } or null when all is well.
export function oneScale(C, points, dropped) {
  const med = a => [...a].sort((x, y) => x - y)[a.length >> 1]; if (C.length < 8) return null;
  const mid = [0, 1, 2].map(a => med(C.map(c => c[a]))), spread = med(C.map(c => Math.hypot(...c.map((v, a) => v - mid[a])))), k = spread > 0 && (spread < 2.5 || spread > 6) ? 3.6 / spread : 1;
  return !dropped && k === 1 ? null : { k, keep: points.map(p => p.seen >= 2) };
}

// What a video's solves share. Five of them on a short video of a shoe found the same frames' features five times over: 6 of its 15 minutes
// (2026-12-14). Features are by file; a straightened frame takes its film frame's, moved to where the lens would have put them.
const keeper = () => ({ features: new Map(), ids: new Map(), matches: new Map(), n: 0 });
export function straightKeypoints(kp, { width, height }, { f, k1 }) { // x, y, then the feature's shape (a11 a12 a21 a22), turned with the picture there
  const out = new Float32Array(kp.length), cx = width / 2, cy = height / 2;
  const un = (x, y) => { const u = (x - cx) / f, v = (y - cy) / f; let a = u, b = v; for (let i = 0; i < 12; i++) { const k = 1 + k1 * (a * a + b * b); a = u / k; b = v / k; } return [a * f + cx, b * f + cy]; };
  for (let i = 0; i < kp.length; i += 6) { const x = kp[i], y = kp[i + 1], [X, Y] = un(x, y), [x1, y1] = un(x + 1, y), [x2, y2] = un(x, y + 1), a = x1 - X, b = x2 - X, c = y1 - Y, d = y2 - Y; out[i] = X; out[i + 1] = Y; out[i + 2] = a * kp[i + 2] + b * kp[i + 4]; out[i + 3] = a * kp[i + 3] + b * kp[i + 5]; out[i + 4] = c * kp[i + 2] + d * kp[i + 4]; out[i + 5] = c * kp[i + 3] + d * kp[i + 5]; }
  return out;
}

const matcher = async SiftMatcher => {
  const ios = globalThis.localStorage?.getItem('splatlet.asios') === '1' || /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios ? (await import('./cpu-match.js?v=1')).CpuMatcher.create({ workers: 3 }) : SiftMatcher.create();
};

// The head close-ups' cameras, moved to where the head itself was in each (js/headtrack.js); null when it couldn't be followed.
async function followHead(files, cams, head, log) {
  const t0 = performance.now(), { extractFeatures, SiftMatcher } = await import(COLMAP), { trackHead, headPairs } = await import('./headtrack.js?v=1'), { pruneMatches } = await import('./prune.js?v=2');
  const lit = []; for (const f of files) lit.push(await boostForSift(f)); // dark hair has few spots to follow without it
  const found = (await extractFeatures(lit, { workers: 2 })).map((x, i) => { // the largest 800 on the head: not the street beside it, nor the shoulders
    const k = cams[i], K6 = x.keypoints, z = a => k.R[a] * head.C[0] + k.R[a + 1] * head.C[1] + k.R[a + 2] * head.C[2] + k.t[a / 3], d = z(6), u = k.fx * z(0) / d + k.cx, v = k.fy * z(3) / d + k.cy, r2 = (k.fx * head.r / d) ** 2, size = j => Math.abs(K6[6 * j + 2] * K6[6 * j + 5] - K6[6 * j + 3] * K6[6 * j + 4]);
    const on = [...Array(K6.length / 6).keys()].filter(j => (K6[6 * j] - u) ** 2 + (K6[6 * j + 1] - v) ** 2 < r2).sort((a, b) => size(b) - size(a)).slice(0, 800), keypoints = new Float32Array(6 * on.length), descriptors = new Uint8Array(128 * on.length);
    on.forEach((j, n) => { keypoints.set(K6.subarray(6 * j, 6 * j + 6), 6 * n); descriptors.set(x.descriptors.subarray(128 * j, 128 * j + 128), 128 * n); }); return { keypoints, descriptors };
  });
  const pairs = headPairs(cams, head.C), m = await matcher(SiftMatcher); let alike; try { alike = await m.match(found.map(f => f.descriptors), pairs); } finally { m.destroy(); }
  const matches = [], breathe = () => new Promise(r => setTimeout(r)); let n = 0;
  for (const { a, b, ia, ib } of alike) { if (n++ % 20 === 0) await breathe(); const on = pruneMatches(found[a].keypoints, found[b].keypoints, ia, ib, { width: cams[a].w, height: cams[a].h, tol: 0.012, minKeep: 8 }); if (on.length) matches.push({ a, b, ia: on.map(i => ia[i]), ib: on.map(i => ib[i]) }); }
  const r = trackHead({ cams, spots: found.map(f => { const s = new Float32Array(f.keypoints.length / 3); for (let i = 0; i < s.length / 2; i++) { s[2 * i] = f.keypoints[6 * i]; s[2 * i + 1] = f.keypoints[6 * i + 1]; } return s; }), matches, head });
  const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1], ok = r && r.used >= 0.8 * cams.length && r.error < 2;
  log(`head: ${ok ? 'followed' : 'not followed'} (${mid(found.map(f => f.descriptors.length / 128))} spots a close-up, ${matches.length} of ${pairs.length} pairs${r ? `, ${r.points} points, ${r.used} of ${cams.length} close-ups, ${r.error.toFixed(2)} px off, turned a median ${mid(r.turned).toFixed(1)}°, up to ${Math.max(...r.turned).toFixed(1)}°` : ''}, ${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  return ok ? cams.map((k, i) => (r.poses[i] ? { ...k, ...r.poses[i] } : k)) : null;
}

// One solve: { cams (the form Session.useKnownCameras takes), points ({ X, rgb }), placed, features, rc }.
// kind 'video': each frame is matched with its next 15 and with frames 16, 32, 64 and 128 on (the Mac's sequential
// matcher, overlap 15); 'photos': every pair. A camera the mapper threw far off (40x the others' distance once) is
// dropped: it would pull the viewer's orbit point across the room and train a wrong view.
// keep: a keeper() shared by a video's solves, so each frame's features are found once and each pair matched once.
// Room-only contrast + unsharp pre-pass for SIFT feature extraction so bare painted walls, baseboards, vents and door trims
// yield ~2x more keypoints (room_living.mov A/B: dining 822->1530 medKp, entrance 228->609 medKp, low-match pairs -43%).
// Keypoint coordinates are unchanged; training frames remain untouched natural colour.
async function boostForSift(file) {
  // Local contrast (each pixel against its own neighbourhood, ~1/12 of the frame): plain walls in soft light gave SIFT a
  // median 186 features a frame at COLMAP's threshold; the old global boost (contrast 1.42 and an unsharp mask) 662, this
  // 1484, and neighbouring frames 120 checked matches instead of 76 (room_living.mov at 5 fps, OpenCV, 2026-12-19).
  const bmp = await createImageBitmap(file), w = bmp.width, h = bmp.height;
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0); bmp.close();
  const img = g.getImageData(0, 0, w, h), d = img.data, W = w + 1, S1 = new Float64Array(W * (h + 1)), S2 = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) { let a = 0, b = 0; for (let x = 0; x < w; x++) { const o = 4 * (y * w + x), Y = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]; a += Y; b += Y * Y; S1[(y + 1) * W + x + 1] = S1[y * W + x + 1] + a; S2[(y + 1) * W + x + 1] = S2[y * W + x + 1] + b; } }
  const r = Math.max(7, Math.floor(w / 24));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1), n = (x1 - x0) * (y1 - y0);
    const m = (S1[y1 * W + x1] - S1[y0 * W + x1] - S1[y1 * W + x0] + S1[y0 * W + x0]) / n, v = (S2[y1 * W + x1] - S2[y0 * W + x1] - S2[y1 * W + x0] + S2[y0 * W + x0]) / n - m * m;
    const o = 4 * (y * w + x), Y = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2], q = Math.max(0, Math.min(255, 128 + 48 * (Y - m) / (Math.sqrt(Math.max(0, v)) + 3)));
    d[o] = d[o + 1] = d[o + 2] = q;
  }
  g.putImageData(img, 0, 0);
  return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], file.name, { type: 'image/jpeg' });
}

// a frame with only its `cap` largest keypoints, in their order
function largest(x, cap) { const K6 = x.keypoints, n = K6.length / 6; if (!cap || n <= cap) return x; const sc = k => Math.abs(K6[6 * k + 2] * K6[6 * k + 5] - K6[6 * k + 3] * K6[6 * k + 4]); const keep = [...Array(n).keys()].sort((a, b) => sc(b) - sc(a)).slice(0, cap).sort((a, b) => a - b); const kp = new Float32Array(6 * cap), de = new Uint8Array(128 * cap), co = new Uint8Array(3 * cap); keep.forEach((k, j) => { kp.set(K6.subarray(6 * k, 6 * k + 6), 6 * j); de.set(x.descriptors.subarray(128 * k, 128 * k + 128), 128 * j); co.set(x.colors.subarray(3 * k, 3 * k + 3), 3 * j); }); return { ...x, keypoints: kp, descriptors: de, colors: co, count: cap }; }
// Of the pairs, each frame's `k` with the most in common (a pair stays if either of its frames wants it)
export function farBest(pairs, k) { const had = new Map(), out = new Set(); for (const x of [...pairs].sort((p, q) => q.ia.length - p.ia.length)) { const a = had.get(x.a) || 0, b = had.get(x.b) || 0; if (a < k || b < k) { out.add(x); had.set(x.a, a + 1); had.set(x.b, b + 1); } } return out; }
export function againPairs(n, known, every = 3, gap = 12) { // every n-th frame with every other at least `gap` later, but for the pairs already matched
  const had = new Set(known.map(x => x.a * n + x.b)), out = []; for (let a = 0; a < n; a += every) for (let b = a + every * Math.ceil(gap / every); b < n; b += every) if (!had.has(a * n + b)) out.push([a, b]); return out;
}
// Places a room walk comes back to: matching goes by filming order (the frames just before and after, and a few fixed steps back), so a
// second pass was tied to the first almost nowhere. The first floor (IMG_1649) had neighbouring frames right to 0.8 px, but the same spots
// on another pass 44 px off, the living room 80, and trained as copies of itself a little apart (2026-12-24). Every third frame against
// every other by their 800 largest keypoints, then whoever shares one camera move (js/prune.js) in full. Returns the new pairs.
async function seenAgain(features, known, m, { every = 3, gap = 12, small = 800, most = 1500, log = () => {}, onProgress = () => {} } = {}) {
  try {
    const { pruneAll } = await import('./prune.js?v=2'), n = features.length, ask = againPairs(n, known, every, gap), t0 = performance.now();
    const few = features.map(f => largest(f, small)), first = await pruneAll(few, await m.match(few.map(f => f.descriptors), ask, { onProgress: (done, total) => onProgress({ stage: 'matching', done, total, words: 'Looking for places seen twice' }) }));
    const like = first.sort((x, y) => y.ia.length - x.ia.length).slice(0, most), full = like.length ? await pruneAll(features, await m.match(features.map(f => f.descriptors), like.map(x => [x.a, x.b]))) : [];
    log(`colmap: ${ask.length} pairs of frames looked through for places seen twice, ${like.length} alike, ${full.length} tied (${((performance.now() - t0) / 1000).toFixed(0)} s)`); return full;
  } catch (e) { log(`colmap: places seen twice not looked for (${e.message})`); return []; } finally { m.destroy(); }
}
async function solveOnce(files, { kind = 'video', room = false, lens = null, bend = false, depth = true, sift = {}, keep = null, log = () => {}, onProgress = () => {} } = {}) {
  const { defaultWorkers, extractFeatures, reconstruct, SiftMatcher, sequentialPairs, exhaustivePairs } = await import(COLMAP), { parseCameras } = await import(SPLATJS);
  // rooms placed by depth (js/roomsolve.js) use the 4 frames before each and their own search for places seen twice: a window of 6 is
  // plenty, and matching 522 frames at 20 took 11 minutes
  // sift.window (iPhones, 8): fewer neighbours to match, so fewer pairs for the mapper: on the owner's iPhone 60 frames (960 pairs) mapped
  // three times out of three and 70 frames (1190) lost the tab every time (2026-12-21); 70 at 8 is 700
  let byDepth = room && lens && depth && localStorage.getItem('splatlet.roomsolve') !== '0'; // depth: false on phones (js/phone.js)
  const n = files.length, pairs = byDepth ? sequentialPairs(n, { window: 6, jumps: [16, 32, 64, 128], loop: true }) : kind === 'video' && !(room && n <= 260) ? sequentialPairs(n, { window: room ? 20 : (sift.window || 15), jumps: [16, 32, 64, 128], loop: true }) : exhaustivePairs(n), near = sift.across && sift.scout ? new Set(pairs.map(p => p.join())) : null;
  // sift.across (iPhones): the laps of a walk were tied together at a few fixed steps only, and a sitting person's 70 frames fell into pieces: 57
  // placed, the back of them missing. So every pair gets the rough look, and each frame's `across` most alike ones from further off are matched in full
  // as well: 70 placed (2026-12-30).
  if (near && kind === 'video') pairs.push(...exhaustivePairs(n).filter(([a, b]) => !near.has(`${a},${b}`)));
  const at = [performance.now()], K = keep || keeper(), fresh = files.filter(f => !K.features.has(f));
  // sift.maxKeypoints (phones, 2026-12-21): a frame keeps only its largest keypoints (they survive a change of view best). Matching
  // compares every keypoint with every other and COLMAP's memory grows with them all: on the owner's iPhone (Safari 27.2) matching
  // dropped the GPU and the mapper on 70 frames lost the tab. Their order is kept.
  const trim = (x, cap = sift.maxKeypoints) => largest(x, cap);
  if (fresh.length) {
    let siftIn = fresh;
    if (room || sift.even) {
      siftIn = [];
      for (let i = 0; i < fresh.length; i++) siftIn.push(await boostForSift(fresh[i]));
    }
    (await extractFeatures(siftIn, { workers: Math.min(WORKERS, defaultWorkers()), ...sift, onProgress: (done, total) => onProgress({ stage: 'features', done, total }) })).forEach((x, i) => { K.features.set(fresh[i], trim(x)); K.ids.set(fresh[i], K.n++); });
  }
  const features = files.map(f => K.features.get(f)); at.push(performance.now());
  const key = ([a, b]) => `${K.ids.get(files[a])}-${K.ids.get(files[b])}`; let unmatched = pairs.filter(p => !K.matches.has(key(p)));
  if (unmatched.length) {
    // iPhones and iPads match on the CPU (js/cpu-match.js, the same matches): on the owner's iPhone (Safari 27.2, 2026-12-21)
    // iOS dropped the GPU device on matching commands of 8, 2 and even 1 pair, and each loss ended in a crashed tab.
    const m = await matcher(SiftMatcher);
    try {
      // sift.scout (iPhones, 2026-12-23): most of the pairs show nothing in common, so they're found with each frame's `scout` largest
      // keypoints first and only the rest, and near neighbours, are matched in full. That pays for the points weakly tied frames need:
      // with 1500 a frame, a few of 70 shared under 100 with the others and came out up to 7 degrees off (a hoodie's back smeared, Splat 30).
      if (sift.scout) {
        const { pruneAll } = await import('./prune.js?v=2'), small = features.map(f => trim(f, sift.scout)), first = await m.match(small.map(f => f.descriptors), unmatched, { onProgress: (done, total) => onProgress({ stage: 'matching', done: 0.2 * done, total }) });
        const found = await pruneAll(small, first), far = near && farBest(found.filter(x => !near.has(`${x.a},${x.b}`)), sift.across), alike = new Set(found.filter(x => !far || near.has(`${x.a},${x.b}`) || far.has(x)).map(x => `${x.a}-${x.b}`)), all = unmatched.length;
        unmatched = unmatched.filter(([a, b]) => Math.abs(a - b) <= 3 || alike.has(`${a}-${b}`)); log(`colmap: ${unmatched.length} of ${all} pairs matched in full`);
      }
      (await m.match(features.map(f => f.descriptors), unmatched, { onProgress: (done, total) => onProgress({ stage: 'matching', done: sift.scout ? total * 0.2 + 0.8 * done : done, total }) })).forEach(x => K.matches.set(key([x.a, x.b]), { ia: x.ia, ib: x.ib })); } finally { m.destroy(); }
  }
  for (const p of pairs) if (!K.matches.has(key(p))) K.matches.set(key(p), null); // too little alike: not tried again
  const matches = pairs.filter(p => K.matches.get(key(p))).map(p => ({ a: p[0], b: p[1], ...K.matches.get(key(p)) })); at.push(performance.now());
  onProgress({ stage: 'mapping', done: 0, total: 1 });
  // The pairs with nothing in common are left out first (js/prune.js), and a layout that explains too few of its matches is solved again from
  // another start: on a video with a weak link between its laps, 1 in 38 came out with the laps 19 degrees off each other (person.mov, 2026-12-14).
  const solve = (given, seed) => reconstruct(files.map(f => f.name), features, given, { seed, focal: lens?.f || 0 /* the lens measured first: Thomas 101 -> 109 of 123 placed, held out +0.1 to +0.7 dB on four clips (2026-12-26) */, onLog: m => log(`colmap: ${m}`) }); let rc = null;
  if (keep && !byDepth) try {
    const { pruneAll, explained } = await import('./prune.js?v=2'), score = (r, g) => ({ share: explained(r, features, g), n: r.images.filter(i => i.registered).length });
    const g = await pruneAll(features, matches, { loose: room }); rc = await solve(g, 0); const one = score(rc, g); log(`colmap: ${g.length} of ${matches.length} pairs have something in common; the layout explains ${(100 * one.share).toFixed(1)}% of their matches`);
    if (one.share < 0.94 && !sift.scout) { const h = await pruneAll(features, matches, { salt: 1, loose: room }), r2 = await solve(h, 1), two = score(r2, h), better = two.share * two.n > one.share * one.n; if (better) rc = r2; log(`colmap: solved again: ${two.n} placed, ${(100 * two.share).toFixed(1)}%; kept the ${better ? 'second' : 'first'}`); }
    if (!sift.scout && rc.images.filter(i => i.registered).length < 0.45 * n) { const rRaw = await solve(matches, 0), rN = rRaw.images.filter(i => i.registered).length, cN = rc.images.filter(i => i.registered).length; if (rN > cN) { rc = rRaw; log(`colmap: unpruned pairs placed ${rN} of ${n} (kept over ${cN})`); } }
  } catch (e) { log(`colmap: pairs not thinned out (${e.message})`); rc = null; }
  // A room COLMAP can place whole (a short loop round the middle, facing across it) keeps COLMAP's cameras: refined together, they
  // hold a room together seen from anywhere, where the depth solve's chain did not (the same one-minute living-room loop: walkable
  // as a person or object scan, broken into fragments by the depth solve, 2026-12-19). A long walk COLMAP breaks into pieces (house 2:
  // 25 of them) is placed by depth instead.
  // At most 600 frames, evenly spread: COLMAP's mapper on all 1,082 frames of a 4-minute first-floor walk ran 15+ minutes and the
  // tab went down (2026-12-20); training uses about 330 anyway. Neighbours within the match window stay matched.
  let layout = null, loma = null; if (byDepth && localStorage.getItem('splatlet.loma') === '1') try { // js/loma.js: places seen twice that SIFT can't match. Off until its weights' licence is settled (docs/HANDOFF.md)
    const L = await import('./loma.js?v=1'), { pruneAll } = await import('./prune.js?v=2'), { width, height } = features[0], found = await L.seenByLoma(files, width, height, { log: m => log(`colmap: ${m}`), onProgress: p => onProgress({ stage: 'matching', done: p, total: 1, words: 'Looking for places seen twice' }) });
    const M = []; for (const p of found.pairs) M.push(p); const only = features.map((x, i) => { const p = found.points.get(i), K = new Float32Array(p ? 3 * p.length : 0); if (p) for (let k = 0; k < p.length / 2; k++) { K[6 * k] = p[2 * k]; K[6 * k + 1] = p[2 * k + 1]; } return { keypoints: K, width, height }; });
    found.pairs = await pruneAll(only, M, { loose: true }); log(`colmap: ${found.pairs.length} of ${M.length} of them agree on one move`); loma = { ...L, found };
  } catch (e) { log(`colmap: LoMa not used (${e.message})`); }
  if (byDepth) {
    const step = Math.ceil(n / (+localStorage.getItem('splatlet.roomcap') || 600)), sel = [...Array(n).keys()].filter(i => i % step === 0), pos = new Map(sel.map((i, k) => [i, k]));
    const sub = step === 1 ? matches.slice() : matches.filter(m => pos.has(m.a) && pos.has(m.b)).map(m => ({ ...m, a: pos.get(m.a), b: pos.get(m.b) }));
    const again = await seenAgain(sel.map(i => features[i]), sub, await matcher(SiftMatcher), { log, onProgress }); sub.push(...again); const F = sel.map(i => features[i]); if (loma) loma.join(F, sub, loma.thinned(loma.found, step)); onProgress({ stage: 'mapping', done: 0, total: 1 });
    const first = await reconstruct(sel.map(i => files[i].name), F, sub, { seed: 0, focal: lens.f /* measured over 60 frames: house 1 386 -> 473 of 566 placed, house 2 410 -> 499 of 587 (2026-12-26) */, onLog: m => log(`colmap: ${m}`) }), placed = first.images.filter(i => i.registered).length, whole = holdsTogether(first.images, sel.length);
    const { explained } = await import('./prune.js?v=2'), fit = m => (m.length ? `${(100 * explained(first, F, m)).toFixed(0)}%` : 'none'); log(`colmap: the layout explains ${fit(sub.slice(0, sub.length - again.length))} of the matches in filming order, ${fit(again)} of the places seen twice`);
    log(`colmap: the mapper placed ${placed} of ${sel.length}${step > 1 ? ` (every ${step}${step === 2 ? 'nd' : step === 3 ? 'rd' : 'th'} of ${n} frames)` : ''}${whole ? ': its cameras kept' : placed >= 0.9 * sel.length ? ', but in short pieces: placing by depth instead' : ': placing by depth instead'}`);
    if (whole) { rc = first; rc.subset = step > 1; byDepth = false; F.forEach((x, k) => { features[sel[k]] = x; }); const k = dropStrayPieces(rc.images); if (k) log(`colmap: ${k} frames dropped: placed in short pieces the walk jumps into and out of`); if (localStorage.getItem('splatlet.roomdump') === '1') dumpBench(rc, sel.map(i => files[i])); }
    // under that its cameras are still the best there are where it has them: the depth solve holds them and fills in the rest (splatlet.layout = 0: without, for tests)
    else if (localStorage.getItem('splatlet.layout') !== '0') try { layout = await layoutOf(first, sel, F, lens.f, log); } catch (e) { log(`colmap: its layout not kept (${e.message})`); }
  }
  if (byDepth) { // every frame placed by depth (js/roomsolve.js); 0: COLMAP's mapper, for tests
    const { roomSolve } = await import('./roomsolve.js?v=29'), b = await createImageBitmap(files[0]), m = await SiftMatcher.create();
    try { rc = await roomSolve(files, features, matches, { layout, more: loma && ((f, m) => loma.join(f, m, loma.found)), f: lens.f, width: b.width, height: b.height, matcher: m, dump: localStorage.getItem('splatlet.roomdump') === '1' ? d => dumpRoom(d, files) : null, log, onProgress: (p, w) => onProgress({ stage: 'mapping', done: p, total: 1, words: w }) }); }
    catch (e) { log(`room solve failed (${e.message}); COLMAP's mapper instead`); rc = null; } finally { b.close(); m.destroy(); }
  }
  rc ??= await solve(matches, 0);
  if (room && !rc.weak && !rc.subset && rc.images.filter(i => i.registered).length >= 8 && rc.images.filter(i => i.registered).length < 0.85 * n) {
    rc = await expandRoom(rc, features, matches, log, !lens, reconstruct);
  }
  onProgress({ stage: 'mapping', done: 1, total: 1 }); at.push(performance.now());
  const timings = { features: at[1] - at[0], matching: at[2] - at[1], mapping: at[3] - at[2] };
  const { cx, cy, width, height } = rc.camera; let { focal } = rc.camera;
  const centre = im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2]));
  const reg = rc.images.filter(im => im.registered), C = reg.map(centre);
  const med = a => [...a].sort((x, y) => x - y)[a.length >> 1], mid = [0, 1, 2].map(k => med(C.map(c => c[k])));
  const dist = C.map(c => Math.hypot(c[0] - mid[0], c[1] - mid[1], c[2] - mid[2])), cut = (room ? 4.5 : 3) * med(dist);
  let placed = reg.filter((_, i) => dist[i] <= cut);
  // sift.scout: iPhones solve once (a second solve lost the tab), so frames that hang on by a thread are left out instead
  if (sift.scout) { const far = looselyTied(rc.images, rc.points), tied = placed.filter(im => !far.has(rc.images.indexOf(im))); if (tied.length < placed.length) log(`colmap: ${placed.length - tied.length} frames left out: too little in common with the rest to place them`); placed = tied; }
  log(`colmap: placed ${placed.length} of ${n}${placed.length < reg.length ? ` (dropped ${reg.length - placed.length} far off or loose)` : ''}, ${rc.points.length} points, ` +
    `${Object.entries(timings).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)} s`).join(', ')}`);
  // bend: the lens is measured over this one solve, and its cameras and points are moved to where they belong once the frames are straightened
  let bent = null; if (bend && placed.length >= 8) { const m = await measureLens({ rc, features, placed }, true); log(`lens: focal ${(m.f / Math.max(width, height)).toFixed(3)} of the frame, k1 ${m.k1.toFixed(4)} (rms ${m.rms.toFixed(2)} px)`);
    if (lensFits(m) && Math.abs(m.k1) >= 0.005) { bent = m; focal = m.f; placed.forEach((im, i) => { im.R = Float64Array.from(m.cams[i].R); im.t = [...m.cams[i].t]; }); m.at.forEach((pi, i) => { rc.points[pi].xyz = [...m.points[i]]; }); rc.camera.focal = m.f; if (m.lost.length) { const l = new Set(m.lost); rc.points = rc.points.filter((_, i) => !l.has(i)); } features.forEach((x, i) => { features[i] = { ...x, keypoints: straightKeypoints(x.keypoints, x, m) }; }); } }
  const names = new Set(placed.map(im => im.name)), one = oneScale(placed.map(centre), rc.points.map(p => ({ X: p.xyz, seen: new Set(p.track.map(([i]) => i).filter(i => names.has(rc.images[i]?.name))).size })), placed.length < reg.length), k = one?.k ?? 1;
  if (one) log(`colmap: one piece kept: ${one.keep.filter(Boolean).length} of ${rc.points.length} points${k === 1 ? '' : `, sized by ${k.toPrecision(3)}`}`);
  const cams = parseCameras({ cameras: placed.map(im => ({ image: im.name, R_w2c_rowmajor: Array.from(im.R), t_w2c: [...im.t].map(v => v * k), fx: focal, fy: focal, cx, cy, width, height })) });
  // s: how far out a point may be, in the solve's units: a pixel's error over the widest angle it was seen from (js/room.js)
  const spread = p => { const v = p.track.map(([i]) => rc.images[i]).filter(im => im?.registered).map(im => { const C = centre(im), d = p.xyz.map((x, a) => x - C[a]), l = Math.hypot(...d); return { l, d: d.map(x => x / l) }; }); let c = 1, l = 0; for (let i = 0; i < v.length; i++) { l += v[i].l / v.length; for (let j = 0; j < i; j++) c = Math.min(c, v[i].d[0] * v[j].d[0] + v[i].d[1] * v[j].d[1] + v[i].d[2] * v[j].d[2]); } return l / focal / Math.max(1e-4, Math.sqrt(1 - Math.max(0, c) ** 2)) / Math.sqrt(Math.max(1, v.length / 2)); };
  return { cams, points: rc.points.filter((_, i) => !one || one.keep[i]).map(p => ({ X: k === 1 ? p.xyz : [...p.xyz].map(v => v * k), rgb: p.color.map(c => c / 255), s: spread(p) * k, ...(room ? { v: p.track.map(([i]) => rc.images[i]).filter(im => im?.registered).map(im => im.name) } : {}) /* v: the frames it was matched in, rooms only (room.js roomFreeAir); a phone's person scan needn't hold it */ })), seeds: rc.seeds?.map(p => ({ X: k === 1 ? p.X : p.X.map(v => v * k), rgb: p.rgb, of: p.of })), depths: new Map(placed.filter(im => im.depth).map(im => [im.name, { ...im.depth, k: im.depth.k * k }])), plan: rc.plan && { ...rc.plan, cell: rc.plan.cell * k, x0: rc.plan.x0 * k, z0: rc.plan.z0 * k, floor: rc.plan.floor * k, ceil: rc.plan.ceil * k }, placed, lens: bent && { f: bent.f, k1: bent.k1, rms: bent.rms }, dropped: reg.length - placed.length, features, matches, rc };
}

// Frames in groups that share under `least` points with the largest one (indices into images). Such a group fits itself, so nothing else
// shows it's wrong, but it can turn on so few points: on the sneaker's phone solves they came out 26-49 degrees off (2026-12-23).
// None when the largest group isn't most of them: then there's no telling which is right.
export function looselyTied(images, points, least = 10) {
  const n = images.length, shared = new Int32Array(n * n), group = new Int32Array(n).fill(-1), groups = [];
  for (const p of points) { const seen = [...new Set(p.track.map(([i]) => i))].filter(i => images[i]?.registered); for (const a of seen) for (const b of seen) shared[a * n + b]++; }
  for (let i = 0; i < n; i++) if (images[i].registered && group[i] < 0) {
    const g = [i]; group[i] = groups.length;
    for (let k = 0; k < g.length; k++) for (let j = 0; j < n; j++) if (images[j].registered && group[j] < 0 && shared[g[k] * n + j] >= least) { group[j] = groups.length; g.push(j); }
    groups.push(g);
  }
  groups.sort((a, b) => b.length - a.length);
  return new Set(groups.length > 1 && groups[0].length >= 0.6 * groups.flat().length ? groups.slice(1).flat() : []);
}

// Grow a fragmented GLOMAP room solve into the rest of the room using COLMAP's SIFT tracks + GPU matches via incremental
// PnP + triangulation + bundle adjustment (handles pure-rotation corner turns where GLOMAP's global graph splits).
async function expandRoom(rc, features, matches, log, distorted = true, reconstruct = null) {
  const { p3pBearings, refinePose, ransacE, decomposeE, selectPose, triangulateN, parallaxAngle, reprojError, makeRng, m3mul, m3mulv } = await import(GEOM);
  const { bundleAdjust } = await import(BA);
  const { focal, cx, cy } = rc.camera, n = rc.images.length, rng = makeRng(42);
  const images = rc.images.map(im => ({ ...im, R: im.R ? Float64Array.from(im.R) : null, t: im.t ? [...im.t] : null }));
  const points = rc.points.map(p => ({ xyz: [...p.xyz], color: [...p.color], track: p.track.map(t => [...t]) }));
  const ptOfKey = Array.from({ length: n }, () => new Map());
  points.forEach((p, pi) => { for (const [img, kp] of p.track) if (img >= 0 && img < n) ptOfKey[img].set(kp, pi); });
  const adj = Array.from({ length: n }, () => []);
  for (const m of matches) { adj[m.a].push({ other: m.b, ia: m.ia, ib: m.ib }); adj[m.b].push({ other: m.a, ia: m.ib, ib: m.ia }); }
  const norm = (img, kp) => { const k = features[img].keypoints; return [(k[6 * kp] - cx) / focal, (k[6 * kp + 1] - cy) / focal]; };
  const depth = (cam, X) => cam.R[6] * X[0] + cam.R[7] * X[1] + cam.R[8] * X[2] + cam.t[2];
  const minInl = 10;
  const thresh = (distorted ? 7 : 6) / focal, triThresh = (distorted ? 5 : 4) / focal, startReg = images.filter(i => i.registered).length;
  let maxSeen = 0, edgeToUnreg = 0, sinceBA = 0;

  const camCenter = im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2]));
  const wasReg = images.map(i => !!i.registered);
  const initRegs = images.filter(i => i.registered);
  const initC = initRegs.map(camCenter);
  const medOf = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const initMid = [0, 1, 2].map(k => medOf(initC.map(c => c[k])));
  const initSpread = Math.max(0.5, medOf(initC.map(c => Math.hypot(c[0] - initMid[0], c[1] - initMid[1], c[2] - initMid[2]))));
  const upSum = [0, 1, 2].map(k => initRegs.reduce((s, im) => s - im.R[3 + k], 0));
  const upLen = Math.hypot(...upSum) || 1, initUp = upSum.map(v => v / upLen);
  const maxCamDist = 12 * initSpread, maxVertDist = 2.5 * initSpread;
  const upOk = R => -(R[3] * initUp[0] + R[4] * initUp[1] + R[5] * initUp[2]) >= 0.72;
  const inBounds = cu => {
    const dv = [cu[0] - initMid[0], cu[1] - initMid[1], cu[2] - initMid[2]];
    const vert = Math.abs(dv[0] * initUp[0] + dv[1] * initUp[1] + dv[2] * initUp[2]);
    return vert <= maxVertDist && Math.hypot(...dv) <= maxCamDist;
  };

  const triangulatePair = (u, o, edge) => {
    const camU = images[u], camO = images[o];
    for (let k = 0; k < edge.ia.length; k++) {
      const ku = edge.ia[k], ko = edge.ib[k];
      if (ptOfKey[u].has(ku) || ptOfKey[o].has(ko)) continue;
      const xu = norm(u, ku), xo = norm(o, ko);
      const X = triangulateN([camU, camO], [xu, xo]);
      if (!X || depth(camU, X) <= 0.05 || depth(camO, X) <= 0.05) continue;
      if (reprojError(camU.R, camU.t, X, xu) > triThresh || reprojError(camO.R, camO.t, X, xo) > triThresh) continue;
      if (parallaxAngle(camU, camO, X) < 0.004) continue;
      const c = features[u].colors.subarray(3 * ku, 3 * ku + 3);
      const pi = points.length;
      points.push({ xyz: X, color: [c[0], c[1], c[2]], track: [[u, ku], [o, ko]] });
      ptOfKey[u].set(ku, pi); ptOfKey[o].set(ko, pi);
    }
  };
  // Seed missing 2-view tracks among already-registered cameras before growing
  for (let u = 0; u < n; u++) if (images[u].registered) for (const edge of adj[u]) if (edge.other > u && images[edge.other].registered) triangulatePair(u, edge.other, edge);

  const runBA = async maxIters => {
    const regIdx = [], ciOf = new Map();
    images.forEach((im, i) => { if (im.registered) { ciOf.set(i, regIdx.length); regIdx.push(i); } });
    const baCams = regIdx.map(i => ({ R: Array.from(images[i].R), t: [...images[i].t] }));
    const baPts = [], obs = [], keptIdx = [];
    for (let pi = 0; pi < points.length; pi++) {
      const tr = points[pi].track.filter(([img]) => ciOf.has(img));
      if (tr.length < 2) continue;
      const bp = baPts.length; baPts.push([...points[pi].xyz]); keptIdx.push(pi);
      for (const [img, kp] of tr) { const k = features[img].keypoints; obs.push({ ci: ciOf.get(img), pi: bp, u: k[6 * kp], v: k[6 * kp + 1] }); }
    }
    if (baPts.length < 20) return null;
    const ba = await bundleAdjust({ cams: baCams, points: baPts, obs, f: focal, cx, cy }, { refineDistortion: false, refineK2: false, refineF: false, maxIters });
    regIdx.forEach((i, ci) => { images[i].R = Float64Array.from(baCams[ci].R); images[i].t = [...baCams[ci].t]; });
    keptIdx.forEach((pi, bp) => { points[pi].xyz = [...baPts[bp]]; });
    return ba;
  };

  const p3p = (objPts, imgPts, need = minInl, maxMed = 2.5 / focal) => {
    const m = objPts.length;
    if (m < need) return null;
    const brg = imgPts.map(([u, v]) => { const l = Math.hypot(u, v, 1); return [u / l, v / l, 1 / l]; });
    let bestPose = null, bestIn = 0, iters = 350;
    for (let it = 0; it < iters; it++) {
      const s0 = (rng() * m) | 0;
      let s1 = (rng() * m) | 0, s2 = (rng() * m) | 0;
      while (s1 === s0) s1 = (rng() * m) | 0;
      while (s2 === s0 || s2 === s1) s2 = (rng() * m) | 0;
      for (const c of p3pBearings([objPts[s0], objPts[s1], objPts[s2]], [brg[s0], brg[s1], brg[s2]])) {
        const rc0 = m3mulv(c.R, c.C), t = [-rc0[0], -rc0[1], -rc0[2]];
        let inl = 0;
        for (let i = 0; i < m; i++) if (reprojError(c.R, t, objPts[i], imgPts[i]) < thresh) inl++;
        if (inl > bestIn) {
          bestIn = inl; bestPose = { R: c.R, t };
          const w = inl / m, p = Math.max(1e-9, 1 - w * w * w);
          iters = Math.min(350, Math.max(it + 1, Math.ceil(Math.log(1e-3) / Math.log(p))));
        }
      }
    }
    if (!bestPose || bestIn < minInl) return null;
    const inObj = [], inImg = [];
    for (let i = 0; i < m; i++) if (reprojError(bestPose.R, bestPose.t, objPts[i], imgPts[i]) < thresh) { inObj.push(objPts[i]); inImg.push(imgPts[i]); }
    const ref = refinePose(bestPose.R, bestPose.t, inObj, inImg, 12);
    const inliers = [];
    const errs = [];
    for (let i = 0; i < m; i++) { const e = reprojError(ref.R, ref.t, objPts[i], imgPts[i]); if (e < thresh) { inliers.push(i); errs.push(e); } }
    if (inliers.length < need) return null;
    errs.sort((a, b) => a - b);
    return errs[errs.length >> 1] <= maxMed ? { R: ref.R, t: ref.t, inliers } : null;
  };

  const growPnP = async (need = minInl, maxMed = 2.5 / focal) => { for (let round = 0; round < 80; round++) {
    let added = 0;
    const cands = [];
    for (let u = 0; u < n; u++) {
      if (images[u].registered) continue;
      const seen = new Map();
      for (const edge of adj[u]) {
        if (!images[edge.other].registered) continue;
        if (round === 0 && edge.ia.length >= 12) edgeToUnreg++;
        const map = ptOfKey[edge.other];
        for (let k = 0; k < edge.ia.length; k++) {
          const pi = map.get(edge.ib[k]);
          if (pi != null && points[pi].track.length >= 2 && !seen.has(edge.ia[k])) seen.set(edge.ia[k], pi);
        }
      }
      if (seen.size > maxSeen) maxSeen = seen.size;
      if (seen.size >= need) cands.push({ u, seen });
    }
    if (!cands.length) break;
    cands.sort((a, b) => b.seen.size - a.seen.size);
    for (const { u, seen } of cands) {
      const kps = [], objPts = [], imgPts = [], pIdxs = [];
      for (const [kp, pi] of seen) { kps.push(kp); pIdxs.push(pi); objPts.push(points[pi].xyz); imgPts.push(norm(u, kp)); }
      const pose = p3p(objPts, imgPts, need, maxMed);
      const cu = pose && camCenter(pose);
      if (!pose || !inBounds(cu) || !upOk(pose.R)) continue;
      images[u] = { name: images[u].name, registered: true, R: Float64Array.from(pose.R), t: [...pose.t] };
      added++; sinceBA++;
      for (const ii of pose.inliers) { points[pIdxs[ii]].track.push([u, kps[ii]]); ptOfKey[u].set(kps[ii], pIdxs[ii]); }
      for (const edge of adj[u]) if (images[edge.other].registered) triangulatePair(u, edge.other, edge);
      if (sinceBA >= 25) {
        await runBA(10);
        const px5 = 5 / focal;
        for (const p of points) p.track = p.track.filter(([img, kp]) => images[img]?.registered && reprojError(images[img].R, images[img].t, p.xyz, norm(img, kp)) <= px5);
        sinceBA = 0;
      }
    }
      if (added) continue;
      // Bridge across doorways/turns with upright + multi-point scale consistency checks (no sideways flips or teleports)
      let bridged = 0;
      for (let u = 0; u < n; u++) {
        if (images[u].registered) continue;
        let bestEdge = null;
        const seenMap = new Map();
        for (const edge of adj[u]) {
          if (!images[edge.other].registered) continue;
          if (edge.ia.length >= 10 && (!bestEdge || edge.ia.length > bestEdge.ia.length)) bestEdge = edge;
          const map = ptOfKey[edge.other];
          for (let k = 0; k < edge.ia.length; k++) { const pi = map.get(edge.ib[k]); if (pi != null && !seenMap.has(edge.ia[k])) seenMap.set(edge.ia[k], pi); }
        }
        const bestSeen = Array.from(seenMap);
        if (!bestEdge || bestSeen.length < 2) continue;
        const camO = images[bestEdge.other];
        const x1 = Array.from(bestEdge.ib, kp => norm(bestEdge.other, kp)), x2 = Array.from(bestEdge.ia, kp => norm(u, kp));
        const er = ransacE(x1, x2, 3.5 / focal, rng, 600);
        if (!er || er.inliers.length < 10) continue;
        const rel = selectPose(decomposeE(er.U, er.V), x1, x2, er.inliers);
        if (!rel || rel.count < 8) continue;
        const Ru = m3mul(rel.R, camO.R);
        if (!upOk(Ru)) continue;
        const Rto = m3mulv(rel.R, camO.t), td = rel.t, scales = [];
        for (const [ku, pi] of bestSeen) {
          const P = m3mulv(Ru, points[pi].xyz).map((v, k) => v + Rto[k]), [ux, uy] = norm(u, ku);
          const ax = ux * td[2] - td[0], bx = P[0] - ux * P[2]; if (Math.abs(ax) > 1e-4 && bx / ax > 0) scales.push(bx / ax);
          const ay = uy * td[2] - td[1], by = P[1] - uy * P[2]; if (Math.abs(ay) > 1e-4 && by / ay > 0) scales.push(by / ay);
        }
        if (scales.length < 2) continue;
        scales.sort((a, b) => a - b);
        const sc = scales[scales.length >> 1];
        if (scales.filter(s => Math.abs(s - sc) <= 0.35 * sc).length < 2) continue;
        const tu = Rto.map((v, k) => v + sc * td[k]), pose = { R: Ru, t: tu };
        if (!inBounds(camCenter(pose))) continue;
        const inObj = bestSeen.map(([, pi]) => points[pi].xyz), inImg = bestSeen.map(([ku]) => norm(u, ku));
        const ref = refinePose(pose.R, pose.t, inObj, inImg, 10);
        if (!inBounds(camCenter(ref)) || !upOk(ref.R)) continue;
        images[u] = { name: images[u].name, registered: true, R: Float64Array.from(ref.R), t: [...ref.t] };
        for (const edge of adj[u]) if (images[edge.other].registered) triangulatePair(u, edge.other, edge);
        bridged++; sinceBA++;
        if (bridged >= 6) break;
      }
      if (!bridged) break;
      await runBA(12);
      const px4b = 4 / focal;
      for (const p of points) p.track = p.track.filter(([img, kp]) => images[img]?.registered && reprojError(images[img].R, images[img].t, p.xyz, norm(img, kp)) <= px4b);
      sinceBA = 0;
  } };
  await growPnP();

  const endReg = images.filter(i => i.registered).length;
  log(`colmap: room PnP ${startReg} -> ${endReg} of ${n} (maxSeen ${maxSeen}, edges->unreg ${edgeToUnreg})`);
  let ba = await runBA(35);
  // Drop outlier tracks (> 4 px), cameras outside 4.5x init R90 or with < 8 tracks, and re-run BA cleanly
  const r0s = initC.map(c => Math.hypot(c[0] - initMid[0], c[1] - initMid[1], c[2] - initMid[2])).sort((a, b) => a - b);
  const r90 = Math.max(0.5, r0s[Math.min(r0s.length - 1, Math.floor(0.9 * r0s.length))]);
  const px4 = 4 / focal, camTracks = new Int32Array(n);
  for (const p of points) {
    p.track = p.track.filter(([img, kp]) => images[img]?.registered && reprojError(images[img].R, images[img].t, p.xyz, norm(img, kp)) <= px4);
    if (p.track.length >= 2) for (const [img] of p.track) camTracks[img]++;
  }
  for (let i = 0; i < n; i++) {
    if (wasReg[i] || !images[i].registered) continue;
    const cu = camCenter(images[i]), d0 = Math.hypot(cu[0] - initMid[0], cu[1] - initMid[1], cu[2] - initMid[2]);
    if (camTracks[i] < 8 || d0 > 12 * r90) { images[i].registered = false; images[i].R = null; images[i].t = null; }
  }
  ba = await runBA(35);
  const triedSub = new Set();
  for (let pass = 0; pass < 8; pass++) {
    if (!reconstruct || images.filter(i => i.registered).length >= 0.85 * n) break;
    let didMerge = 0;
    let subRegIndices = [];
    try {
    const subIdx = [];
    for (let u = 0; u < n; u++) if (!images[u].registered && !triedSub.has(u)) subIdx.push(u);
    if (subIdx.length >= 6) {
      const ofIdx = new Map(subIdx.map((orig, si) => [orig, si]));
      const subMatches = matches.filter(m => ofIdx.has(m.a) && ofIdx.has(m.b)).map(m => ({ ...m, a: ofIdx.get(m.a), b: ofIdx.get(m.b) }));
      const sub = await reconstruct(subIdx.map(i => images[i].name), subIdx.map(i => features[i]), subMatches, { seed: 0, onLog: () => {} });
      subRegIndices = subIdx.filter((_, si) => sub.images[si]?.registered);
      const subPtOf = Array.from({ length: subIdx.length }, () => new Map());
      sub.points.forEach((p, pi) => { for (const [si, kp] of p.track) if (si >= 0 && si < subIdx.length) subPtOf[si].set(kp, pi); });
      const corr = [];
      for (let si = 0; si < subIdx.length; si++) {
        if (!sub.images[si]?.registered) continue;
        const oi = subIdx[si];
        for (const e of adj[oi]) {
          if (!images[e.other].registered) continue;
          for (let k = 0; k < e.ia.length; k++) {
            const pSub = subPtOf[si].get(e.ia[k]), pRc = ptOfKey[e.other].get(e.ib[k]);
            if (pSub != null && pRc != null) corr.push([sub.points[pSub].xyz, points[pRc].xyz]);
          }
        }
      }
      log(`colmap: unreg sub-recon ${sub.images.filter(i => i.registered).length}/${subIdx.length} reg, ${corr.length} 3D-3D matches`);
      if (corr.length >= 8) {
        // Estimate Sim3 from 3-point triplets via RANSAC (scale + R + t)
        const basis = (a, b, c) => {
          const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], lu = Math.hypot(...u); if (lu < 1e-6) return null;
          const ex = u.map(v => v / lu), w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const d = ex[0] * w[0] + ex[1] * w[1] + ex[2] * w[2];
          const v = [w[0] - d * ex[0], w[1] - d * ex[1], w[2] - d * ex[2]], lv = Math.hypot(...v); if (lv < 1e-6) return null;
          const ey = v.map(x => x / lv), ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
          return [ex[0], ey[0], ez[0], ex[1], ey[1], ez[1], ex[2], ey[2], ez[2]];
        };
        const tr3 = R => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
        let bestInl = 0, rawBest = 0, rawInfo = '', bestT = null;
        const tol = 0.2 * initSpread;
        const cSub = im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2]));
        for (let it = 0; it < 2500; it++) {
          const i0 = (rng() * corr.length) | 0, i1 = (rng() * corr.length) | 0, i2 = (rng() * corr.length) | 0;
          if (i0 === i1 || i1 === i2 || i0 === i2) continue;
          const [s0, d0] = corr[i0], [s1, d1] = corr[i1], [s2, d2] = corr[i2];
          const ls = Math.hypot(s1[0] - s0[0], s1[1] - s0[1], s1[2] - s0[2]), ld = Math.hypot(d1[0] - d0[0], d1[1] - d0[1], d1[2] - d0[2]);
          if (ls < 1e-5 || ld < 1e-5) continue;
          const sc = ld / ls, Bs = basis(s0, s1, s2), Bd = basis(d0, d1, d2);
          if (!Bs || !Bd) continue;
          const A = m3mul(Bd, tr3(Bs));
          const as0 = m3mulv(A, s0), tA = [d0[0] - sc * as0[0], d0[1] - sc * as0[1], d0[2] - sc * as0[2]];
          let inl = 0;
          for (const [sp, dp] of corr) {
            const p = m3mulv(A, sp);
            if (Math.hypot(tA[0] + sc * p[0] - dp[0], tA[1] + sc * p[1] - dp[1], tA[2] + sc * p[2] - dp[2]) < tol) inl++;
          }
          if (inl > rawBest) { rawBest = inl; }
          if (inl > bestInl && sc > 1e-4 && sc < 1e4) {
            let ok = 0, okU = 0, okB = 0, tot = 0;
            for (let si = 0; si < subIdx.length; si++) if (sub.images[si]?.registered) {
              tot++;
              const C = cSub(sub.images[si]), p = m3mulv(A, C), Co = [tA[0] + sc * p[0], tA[1] + sc * p[1], tA[2] + sc * p[2]];
              const u = upOk(m3mul(sub.images[si].R, tr3(A))), b = inBounds(Co);
              if (u) okU++; if (b) okB++; if (u && b) ok++;
            }
            if (tot && ok >= 0.6 * tot) { bestInl = inl; bestT = { sc, A, tA }; }
            else if (inl >= rawBest) rawInfo = `sc=${sc.toFixed(3)} up=${okU}/${tot} bnd=${okB}/${tot}`;
          }
        }
        log(`colmap: sub-recon bestInl ${bestInl}/${corr.length}${!bestT && rawBest ? ` (raw ${rawBest} ${rawInfo})` : ''}`);
        if (bestT && (bestInl >= 55 || bestInl >= Math.max(15, Math.floor(0.14 * corr.length)))) {
          const { sc, A, tA } = bestT;
          const cSub = im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2]));
          let merged = 0;
          for (let si = 0; si < subIdx.length; si++) {
            const oi = subIdx[si];
            if (!sub.images[si]?.registered) continue;
            const C = cSub(sub.images[si]), p = m3mulv(A, C);
            const Co = [tA[0] + sc * p[0], tA[1] + sc * p[1], tA[2] + sc * p[2]];
            if (!inBounds(Co)) continue;
            const Ro = m3mul(sub.images[si].R, tr3(A)), to = m3mulv(Ro, Co).map(v => -v);
            if (!upOk(Ro)) continue;
            images[oi] = { name: images[oi].name, registered: true, R: Float64Array.from(Ro), t: to };
            for (const e of adj[oi]) if (images[e.other].registered) triangulatePair(oi, e.other, e);
            merged++;
          }
          if (merged) {
            ba = await runBA(25);
            log(`colmap: merged unreg sub-recon (+${merged} cameras via ${bestInl}/${corr.length} 3D-3D inliers)`);
            didMerge = merged;
          }
        }
      }
    }
  } catch (e) { log(`colmap: sub-merge skipped (${e.message})`); }
  if (!didMerge) {
    if (!subRegIndices.length) break;
    for (const oi of subRegIndices) triedSub.add(oi);
    continue;
  }
  await growPnP();
  ba = await runBA(25);
  }
  await growPnP(7, 2.0 / focal);
  // Anchor-guided gap filling: solve each contiguous unregistered gap together with its neighboring placed anchor cameras
  // (fast ~2s local COLMAP solve), then align directly via exact anchor camera poses (rotations + center ratios) instead of noisy 3D-3D triplets.
  if (reconstruct) {
    const gaps = [];
    for (let i = 0; i < n; ) {
      if (images[i].registered) { i++; continue; }
      const s = i; while (i < n && !images[i].registered) i++;
      if (i - s >= 3) gaps.push([s, i - 1]);
    }
    const tr3 = R => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
    const cOf = im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2]));
    const medOf2 = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
    for (const [gs, ge] of gaps) {
      const gapSet = new Set(); for (let u = gs; u <= ge; u++) gapSet.add(u);
      const ancScores = new Map();
      for (let u = Math.max(0, gs - 10); u < gs; u++) if (images[u].registered) ancScores.set(u, (ancScores.get(u) || 0) + 1000);
      for (let u = ge + 1; u <= Math.min(n - 1, ge + 10); u++) if (images[u].registered) ancScores.set(u, (ancScores.get(u) || 0) + 1000);
      for (let u = gs; u <= ge; u++) for (const e of adj[u]) if (images[e.other].registered) ancScores.set(e.other, (ancScores.get(e.other) || 0) + e.ia.length);
      const anchors = [...ancScores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([u]) => u);
      if (anchors.length < 2) continue;
      const locIdx = [...gapSet, ...anchors].sort((a, b) => a - b);
      const ofLoc = new Map(locIdx.map((orig, li) => [orig, li]));
      const locMatches = matches.filter(m => ofLoc.has(m.a) && ofLoc.has(m.b)).map(m => ({ ...m, a: ofLoc.get(m.a), b: ofLoc.get(m.b) }));
      if (locMatches.length < 10) continue;
      try {
        const sub = await reconstruct(locIdx.map(i => images[i].name), locIdx.map(i => features[i]), locMatches, { seed: 0, onLog: () => {} });
        const shared = [];
        for (let li = 0; li < locIdx.length; li++) {
          const oi = locIdx[li];
          if (!gapSet.has(oi) && sub.images[li]?.registered && images[oi].registered) {
            shared.push({ oi, Cl: cOf(sub.images[li]), Cw: cOf(images[oi]), Rl: sub.images[li].R, Rw: images[oi].R });
          }
        }
        if (shared.length < 2) continue;
        // Multi-anchor RANSAC: try each anchor rotation A = Rw^T * Rl and each anchor-pair scale so outlier anchors don't poison the fit
        const rotAgree = (R1, R2) => R1[0]*R2[0]+R1[1]*R2[1]+R1[2]*R2[2]+R1[3]*R2[3]+R1[4]*R2[4]+R1[5]*R2[5]+R1[6]*R2[6]+R1[7]*R2[7]+R1[8]*R2[8];
        const posTol = 0.16 * initSpread;
        let best = null;
        for (const a0 of shared) {
          const A = m3mul(tr3(a0.Rw), a0.Rl), At = tr3(A);
          for (let i = 0; i < shared.length; i++) for (let j = i + 1; j < shared.length; j++) {
            const dl = Math.hypot(shared[j].Cl[0] - shared[i].Cl[0], shared[j].Cl[1] - shared[i].Cl[1], shared[j].Cl[2] - shared[i].Cl[2]);
            const dw = Math.hypot(shared[j].Cw[0] - shared[i].Cw[0], shared[j].Cw[1] - shared[i].Cw[1], shared[j].Cw[2] - shared[i].Cw[2]);
            if (dl < 1e-4 || dw < 1e-4) continue;
            const sc = dw / dl; if (!(sc > 1e-4 && sc < 1e4)) continue;
            const p0 = m3mulv(A, shared[i].Cl), tA = [shared[i].Cw[0] - sc * p0[0], shared[i].Cw[1] - sc * p0[1], shared[i].Cw[2] - sc * p0[2]];
            let inl = 0, errSum = 0;
            for (const s of shared) {
              const p = m3mulv(A, s.Cl), e = Math.hypot(tA[0] + sc * p[0] - s.Cw[0], tA[1] + sc * p[1] - s.Cw[1], tA[2] + sc * p[2] - s.Cw[2]);
              if (e <= posTol && rotAgree(m3mul(s.Rl, At), s.Rw) >= 2.2) { inl++; errSum += e; }
            }
            if (!best || inl > best.inl || (inl === best.inl && errSum / Math.max(1, inl) < best.meanE)) {
              best = { sc, A, tA, inl, meanE: errSum / Math.max(1, inl) };
            }
          }
        }
        const needInl = shared.length >= 3 ? 3 : 2;
        const tightPair = best && best.inl === 2 && best.meanE <= 0.03 * initSpread;
        if (!best || (!tightPair && best.inl < needInl) || (needInl === 2 && best.meanE > 0.12 * initSpread)) {
          log(`colmap: gap ${gs}-${ge} skipped (${shared.length} anchors, inl ${best?.inl ?? 0}, err ${best ? (best.meanE / initSpread).toFixed(2) : 'na'})`);
          continue;
        }
        const { sc, A, tA } = best;
        const addedIdx = [];
        for (let li = 0; li < locIdx.length; li++) {
          const oi = locIdx[li];
          if (!gapSet.has(oi) || !sub.images[li]?.registered || images[oi].registered) continue;
          const Cl = cOf(sub.images[li]), p = m3mulv(A, Cl);
          const Co = [tA[0] + sc * p[0], tA[1] + sc * p[1], tA[2] + sc * p[2]];
          const Ro = m3mul(sub.images[li].R, tr3(A)), to = m3mulv(Ro, Co).map(v => -v);
          if (!inBounds(Co) || !upOk(Ro)) continue;
          images[oi] = { name: images[oi].name, registered: true, R: Float64Array.from(Ro), t: to };
          for (const e of adj[oi]) if (images[e.other].registered) triangulatePair(oi, e.other, e);
          addedIdx.push(oi);
        }
        if (addedIdx.length) {
          await runBA(20);
          const px4g = 4 / focal, cnt = new Int32Array(n);
          for (const p of points) {
            p.track = p.track.filter(([img, kp]) => images[img]?.registered && reprojError(images[img].R, images[img].t, p.xyz, norm(img, kp)) <= px4g);
            if (p.track.length >= 2) for (const [img] of p.track) cnt[img]++;
          }
          let kept = 0;
          for (const oi of addedIdx) {
            if (cnt[oi] < 6) { images[oi].registered = false; images[oi].R = null; images[oi].t = null; }
            else kept++;
          }
          if (kept) log(`colmap: gap ${gs}-${ge} filled +${kept}/${ge - gs + 1} (${best.inl}/${shared.length} anchors, err ${(best.meanE / initSpread).toFixed(2)})`);
        }
      } catch (e) { log(`colmap: gap ${gs}-${ge} error (${e.message})`); }
    }
    await growPnP(7, 2.0 / focal);
  }
  ba = await runBA(25);
  const ranges = [];
  for (let i = 0; i < n; ) {
    if (!images[i].registered) { i++; continue; }
    const s = i; while (i < n && images[i].registered) i++;
    ranges.push(s === i - 1 ? `${s}` : `${s}-${i - 1}`);
  }
  const finalReg = images.filter(i => i.registered).length;
  if (ba) log(`colmap: room PnP grew ${startReg} -> ${finalReg} of ${n} cameras, ${points.length} pts (BA rms ${ba.rmsAfter.toFixed(2)} px) [${ranges.join(', ')}]`);
  else log(`colmap: room PnP grew ${startReg} -> ${finalReg} of ${n} cameras [${ranges.join(', ')}]`);
  return { ...rc, images, points };
}

// The lens, measured by Splat.js's bundle adjustment over a solve's tracks: { f (pixels), k1 }, and the cameras and points as they stand with it (at: which of the solve's points).
const lensFits = m => m.rms < 1.5 && m.k1 > -0.35 && m.k1 < 0.10;
async function measureLens(s, again = false) {
  const lost = [];
  const { bundleAdjust } = await import(BA), { rc, features, placed } = s;
  const { focal, cx, cy } = rc.camera, ciOf = new Map(placed.map((im, i) => [rc.images.indexOf(im), i])), pts = [], obs = [], at = [];
  for (const [i, p] of rc.points.entries()) {
    const seen = p.track.filter(([img]) => ciOf.has(img)); if (seen.length < 2) continue;
    const pi = pts.length; pts.push([...p.xyz]); at.push(i);
    for (const [img, kp] of seen) { const k = features[img].keypoints; obs.push({ ci: ciOf.get(img), pi, u: k[6 * kp], v: k[6 * kp + 1] }); }
  }
  const cams = placed.map(im => ({ R: Array.from(im.R), t: [...im.t] }));
  const opts = { refineDistortion: true, refineK2: false, refineF: true, maxIters: 40 }; let ba = await bundleAdjust({ cams, points: pts, obs, f: focal, cx, cy }, opts);
  if (again) { // wrong matches pulled on the cameras: without the spots over 3 px off, once more (a second COLMAP solve drops them itself)
    const off = o => { const { R, t } = cams[o.ci], X = pts[o.pi], q = [0, 3, 6].map((r, i) => R[r] * X[0] + R[r + 1] * X[1] + R[r + 2] * X[2] + t[i]), x = q[0] / q[2], y = q[1] / q[2], k = ba.f * (1 + ba.k1 * (x * x + y * y)); return q[2] > 0 ? Math.hypot(k * x + cx - o.u, k * y + cy - o.v) : Infinity; };
    const good = obs.filter(o => off(o) < 3), n = new Int32Array(pts.length); for (const o of good) n[o.pi]++; const kept = good.filter(o => n[o.pi] >= 2), views = new Int32Array(cams.length); for (const o of kept) views[o.ci]++;
    if (views.every(v => v >= 20)) { ba = await bundleAdjust({ cams, points: pts, obs: kept, f: ba.f, cx, cy, k1: ba.k1 }, opts); for (let i = pts.length - 1; i >= 0; i--) if (n[i] < 2) { pts.splice(i, 1); lost.push(at.splice(i, 1)[0]); } }
  }
  return { f: ba.f, k1: ba.k1, rms: ba.rmsAfter, cams, points: pts, at, lost };
}

// A frame with radial distortion (x_d = x_u (1 + k1 r^2), r normalised by f, as COLMAP's SIMPLE_RADIAL and Splat.js's
// bundle adjustment model it) redrawn as a pinhole frame of the same size and focal: each output pixel samples the
// source where the lens put it (bilinear). Corners whose source falls outside the frame repeat its edge.
// Uses WebGL2 when available (hardware bilinear, < 1 ms/frame) and falls back to CPU.
let glState = null;
function straightenGL(bmp, f, k1) {
  const W = bmp.width, H = bmp.height;
  if (!glState) {
    const c = new OffscreenCanvas(W, H), gl = c.getContext('webgl2', { preserveDrawingBuffer: true });
    if (!gl) return null;
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, `#version 300 es
      out vec2 v_uv;
      void main() { v_uv = vec2((gl_VertexID & 1) * 2, (gl_VertexID >> 1) * 2); gl_Position = vec4(v_uv * 2.0 - 1.0, 0, 1); }`));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      in vec2 v_uv; out vec4 outColor;
      uniform sampler2D u_tex; uniform vec2 u_size; uniform float u_f, u_k1;
      void main() {
        vec2 px = vec2(v_uv.x, 1.0 - v_uv.y) * u_size;
        vec2 uv = (px - 0.5 * u_size) / u_f;
        float k = 1.0 + u_k1 * dot(uv, uv);
        vec2 s = uv * k * u_f + 0.5 * u_size;
        outColor = texture(u_tex, s / u_size);
      }`));
    gl.linkProgram(p);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    glState = { c, gl, p, tex, uSize: gl.getUniformLocation(p, 'u_size'), uF: gl.getUniformLocation(p, 'u_f'), uK1: gl.getUniformLocation(p, 'u_k1') };
  }
  const { c, gl, p, tex, uSize, uF, uK1 } = glState;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  gl.viewport(0, 0, W, H); gl.useProgram(p);
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.uniform2f(uSize, W, H); gl.uniform1f(uF, f); gl.uniform1f(uK1, k1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return c;
}

// Frames of a walk placed in a short piece the path jumps into and out of: a camera path in filming order moves in small steps, and
// where COLMAP tied a stretch of look-alike frames to the wrong place the path jumps there and back. The owner's first floor had the
// Christmas-tree room twice, the copy smaller and tilted in the kitchen (2026-12-20). Splits the registered images (in filming order)
// where a step is over 5x the median, and unregisters short pieces (below). In place; returns how many were dropped.
// COLMAP's cameras for the depth solve to hold (js/roomsolve.js): { frames, R, t, depths } (features: those of the frames in sel), frames as indices into the whole walk, in COLMAP's own scale. r: its solve of the frames in sel.
// f: the lens (focal, pixels) measured for the whole video; COLMAP estimates its own, so everything is refitted with f held. depths: how far its points stand in front of the cameras
// that saw them [frame, keypoint, z], at most 4000, for its size in metres against the depth maps. (Chunks of 240 frames each solved alone were tried on 2026-12-21 and trained worse.)
async function layoutOf(r, sel, features, f, log) {
  const { bundleAdjust } = await import(BA), reg = r.images.map((im, i) => [im, i]).filter(([im]) => im.registered); if (reg.length < 60) return null;
  const ci = new Map(reg.map(([, i], k) => [i, k])), cams = reg.map(([im]) => ({ R: Array.from(im.R), t: [...im.t] })), pts = [], obs = [], tracks = [];
  for (const p of r.points) { const tr = p.track.filter(([i]) => ci.has(i)); if (tr.length < 2) continue; for (const [i, k] of tr) { const K = features[i].keypoints; obs.push({ ci: ci.get(i), pi: pts.length, u: K[6 * k], v: K[6 * k + 1] }); } pts.push([...p.xyz]); tracks.push(tr); }
  if (pts.length < 50) return null;
  await bundleAdjust({ cams, points: pts, obs, f, cx: features[0].width / 2, cy: features[0].height / 2 }, { refineDistortion: false, refineK2: false, refineF: false, maxIters: 40 });
  const depths = []; tracks.forEach((tr, j) => { for (const [i, k] of tr) { const { R, t } = cams[ci.get(i)], X = pts[j], z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2]; if (z > 0) depths.push([sel[i], k, z]); } });
  const every = Math.max(1, Math.ceil(depths.length / 4000)); log(`colmap: its ${reg.length} cameras refitted to the lens (its own ${(r.camera.focal / f).toFixed(2)}x) and held`);
  return { frames: reg.map(([, i]) => sel[i]), R: cams.map(c => Array.from(c.R)), t: cams.map(c => [...c.t]), depths: depths.filter((_, j) => j % every === 0) };
}

// Placed in number and in one piece: house 2 with LoMa had 541 of 587 placed, but all in short pieces, and all 541 were dropped (2026-12-26). House 3 keeps 81%.
export const holdsTogether = (images, n) => { const reg = images.filter(im => im.registered).length; return reg >= 0.9 * n && dropStrayPieces(images.map(im => ({ ...im }))) <= reg / 3; };
export function dropStrayPieces(images) {
  const reg = images.filter(im => im.registered); if (reg.length < 30) return 0;
  const C = reg.map(im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2])));
  const st = C.slice(1).map((c, i) => Math.hypot(c[0] - C[i][0], c[1] - C[i][1], c[2] - C[i][2])), med = [...st].sort((a, b) => a - b)[st.length >> 1];
  const cuts = [0]; st.forEach((d, i) => { if (d > 5 * med) cuts.push(i + 1); }); cuts.push(reg.length);
  let k = 0; // a piece with a jump at both ends: under 15%; at the start or the end of the walk: under 6% (and under 8 frames always)
  for (let j = 0; j + 1 < cuts.length; j++) { const inner = j > 0 && j + 2 < cuts.length, small = Math.max(8, (inner ? 0.15 : 0.06) * reg.length); if (cuts[j + 1] - cuts[j] < small) for (let i = cuts[j]; i < cuts[j + 1]; i++) { reg[i].registered = false; k++; } }
  return k;
}

// A room COLMAP placed, as a lab bench set (splatlet.roomdump = 1, apptest.mjs DUMP=dir): cameras.json (cameras and points, as
// lab/bench.html known=1 reads them), list.txt and frames.bin (unpacked by scripts/dev/roomreplay.mjs or unpackframes below), so
// its training can be tried other ways in minutes instead of an hour's app run.
function dumpBench(rc, files) {
  const save = (name, parts) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts)); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const { focal, cx, cy, width, height } = rc.camera, reg = rc.images.filter(im => im.registered), names = new Set(reg.map(im => im.name));
  save('cameras.json', [JSON.stringify({ cameras: reg.map(im => ({ image: im.name, R_w2c_rowmajor: Array.from(im.R), t_w2c: Array.from(im.t), fx: focal, fy: focal, cx, cy, width, height })), points: rc.points.map(p => ({ X: Array.from(p.xyz), rgb: Array.from(p.color, c => c / 255), v: p.track.map(([i]) => rc.images[i]?.registered ? rc.images[i].name : null).filter(Boolean) })) })]);
  save('list.txt', [reg.map(im => im.name).join('\n') + '\n']);
  save('frames.bin', files.filter(x => names.has(x.name)).flatMap(x => [new Int32Array([x.name.length]), new TextEncoder().encode(x.name), new Int32Array([x.size]), x]));
}

// The room solve's inputs as downloads (splatlet.roomdump = 1, for scripts/dev/apptest.mjs DUMP=dir): kp.bin, m.bin, d.bin and
// meta.json in scripts/dev/roomreplay.mjs's format, and the frames, so the solve can be replayed and trained in minutes.
async function dumpRoom({ f, width, height, keypoints, matches, depth, layout }, files) {
  const save = (name, parts) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts)); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  save('kp.bin', keypoints.flatMap(k => [new Int32Array([k.length / 6]), k]));
  save('m.bin', matches.flatMap(m => [new Int32Array([m.a, m.b, m.ia.length]), Uint32Array.from(m.ia), Uint32Array.from(m.ib)]));
  const { w, h } = depth[0], up = depth.map(({ d }) => { const o = new Float32Array(4 * w * h); for (let y = 0; y < 2 * h; y++) for (let x = 0; x < 2 * w; x++) o[y * 2 * w + x] = d[(y >> 1) * w + (x >> 1)]; return o; }); // twice the size: the solve halves it
  save('d.bin', up);
  if (layout) save('layout.json', [JSON.stringify(layout)]);
  save('meta.json', [JSON.stringify({ n: keypoints.length, w: width, h: height, f, dw: 2 * w, dh: 2 * h, names: files.map(x => x.name) })]);
  save('frames.bin', files.flatMap(x => [new Int32Array([x.size]), x])); // one file: Chrome stops taking downloads after about 200
}

export async function straighten(file, { f, k1 }) {
  const bmp = await createImageBitmap(file), W = bmp.width, H = bmp.height, cx = W / 2, cy = H / 2;
  const glCanvas = straightenGL(bmp, f, k1);
  if (glCanvas) {
    bmp.close();
    return new File([await glCanvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], file.name, { type: 'image/jpeg' });
  }
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close();
  const src = g.getImageData(0, 0, W, H).data, out = new ImageData(W, H), o = out.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5 - cx) / f, v = (y + 0.5 - cy) / f, k = 1 + k1 * (u * u + v * v);
    const sx = Math.min(W - 1.001, Math.max(0, u * k * f + cx - 0.5)), sy = Math.min(H - 1.001, Math.max(0, v * k * f + cy - 0.5));
    const x0 = sx | 0, y0 = sy | 0, ax = sx - x0, ay = sy - y0, i = (y * W + x) * 4, j = (y0 * W + x0) * 4, jd = j + W * 4;
    for (let ch = 0; ch < 3; ch++)
      o[i + ch] = (src[j + ch] * (1 - ax) + src[j + 4 + ch] * ax) * (1 - ay) + (src[jd + ch] * (1 - ax) + src[jd + 4 + ch] * ax) * ay;
    o[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], file.name, { type: 'image/jpeg' });
}

async function straightenAll(files, lens, keep = null) {
  const out = new Array(files.length);
  for (let i = 0; i < files.length; i++) {
    out[i] = await straighten(files[i], lens);
    const f = keep?.features.get(files[i]); if (f) { keep.features.set(out[i], { ...f, keypoints: straightKeypoints(f.keypoints, f, lens) }); keep.ids.set(out[i], keep.ids.get(files[i])); } // the same id: what matched still does
  }
  return out;
}

// The first pass alone: the frames as filmed, solved, and the lens measured over that solve. { lens, cams, points,
// placed }. Its cameras also show where the walk around is (js/walk.js walkSpan); 60 frames spread over the video do
// for both (COLMAP's mapping in the browser grows fast: 57 frames 85 s, 120 frames 284 s on an M5).
export async function lensPass(files, { kind = 'video', room = false, sift, keep, log = () => {}, onProgress = () => {} } = {}) {
  const s = await solveOnce(files, { kind, room, sift, keep, log, onProgress: stageProgress(0, 1, 'Measuring the lens', onProgress) });
  if (s.placed.length < 8) return { lens: null, cams: s.cams, points: s.points, placed: s.placed.length };
  const { f, k1, rms } = await measureLens(s), lens = { f, k1, rms };
  log(`lens: focal ${(lens.f / Math.max(s.rc.camera.width, s.rc.camera.height)).toFixed(3)} of the frame, k1 ${lens.k1.toFixed(4)} (rms ${lens.rms.toFixed(2)} px)`);
  return { lens, cams: s.cams, points: s.points, placed: s.placed.length };
}

// colmap-wasm's progress ({ stage: features | matching | mapping, done, total }) as a fraction of [from, to] and words.
// Mapping says nothing until it's done (minutes on a long video), so its words go out as it starts.
const stageProgress = (from, to, what, onProgress) => e => {
  const at = { features: [0, 0.45], matching: [0.45, 0.6], mapping: [0.6, 1] }[e.stage] || [0, 1];
  onProgress(from + (to - from) * (at[0] + (at[1] - at[0]) * (e.total ? e.done / e.total : 0)),
    e.words || `${what}: ${e.stage === 'features' ? 'finding features' : e.stage === 'matching' ? 'matching frames' : 'placing cameras (a few minutes)'}${e.stage !== 'mapping' && e.total > 1 ? ` ${Math.round(e.done)} of ${e.total}` : ''}`, e.stage);
};

// Both passes. lens: one measured before (lensPass, or a run carried on), to skip the first. Returns { files (straightened when the
// lens bends enough to matter), cams, points, lens, placed }. onProgress(fraction 0..1, words).
export async function colmapCameras(files, { kind = 'video', room = false, lens = null, depth = true, sift, keep, onePass = false, log = () => {}, onProgress = () => {} } = {}) {
  // onePass (iPhones): one solve of the frames as filmed; the lens is measured over it and its cameras adjusted, not solved again; see appCameras
  if (onePass && !lens) {
    const s = await solveOnce(files, { kind, room, bend: globalThis.localStorage?.getItem('splatlet.bend') !== '0', depth, sift, keep, log, onProgress: stageProgress(0, 1, 'Placing cameras', onProgress) }), straight = s.lens ? await straightenAll(files, s.lens) : files;
    return { files: straight, cams: s.cams, points: s.points, seeds: s.seeds, depths: s.depths, plan: s.plan, lens: s.lens, placed: s.placed.length, dropped: s.dropped, solve: s };
  }
  if (!lens) {
    const first = await lensPass(files, { kind, room, sift, keep, log, onProgress: (p, w, st) => onProgress(0.45 * p, w, st) });
    const m = first.lens, ok = m && first.placed >= (room ? 0.35 : 0.5) * files.length && m.rms < (room ? 2.5 : 1.5) && m.k1 > -0.35 && m.k1 < 0.10;
    if (!ok) return { files, cams: first.cams, points: first.points, lens: null, placed: first.placed, dropped: first.dropped };
    lens = m;
  }
  const bends = Math.abs(lens.k1) >= 0.005; // below this the corners move under a pixel: resampling would only soften
  const straight = bends ? await straightenAll(files, lens, keep) : files;
  onProgress(0.5, bends ? 'Straightened the frames' : 'Lens is straight enough');
  const second = await solveOnce(straight, { kind, room, lens, depth, sift, keep, log, onProgress: stageProgress(0.5, 1, 'Placing cameras', onProgress) });
  return { files: straight, cams: second.cams, points: second.points, seeds: second.seeds, depths: second.depths, plan: second.plan, lens, placed: second.placed.length, dropped: second.dropped, solve: second };
}

// The whole camera route a computer runs for a video (js/phone.js), shared with the lab bench so the bench measures
// exactly what users get:
//   1. the lens, and where the walk around is, from `probe` frames spread over the whole video (lensPass);
//   2. up to `max` frames of the walk, straightened for the lens, solved again (colmapCameras);
//   3. the first pass can't place most close-ups, so it can't tell them from the walk and they stay (js/walk.js keeps
//      frames it knows nothing about); this pass places them, so if it finds the walk now, the walk alone is solved
//      again with up to `max` frames from just that stretch (a person's 59 s video: a 22 s walk, then close-ups that
//      the app trained on, smearing the splat, 2026-12-02);
//   4. full-resolution head crops (js/head.js).
// files: the frames in filming order. keep: names of frames that must stay in (the bench's scored frames). Returns
// { sel (indices into files, the frames used), files (straightened, then the head crops), cams, points, lens, windows,
// placed } or { placed, of } when too few were placed to use.
async function longSide(file) { const b = await createImageBitmap(file); const l = Math.max(b.width, b.height); b.close(); return l; }

// Where to start `max` frames in a row so they take in the most of the frames that were placed.
export const heldFrom = (placed, n, max) => { let best = 0, top = -1; for (let a = 0; a <= Math.max(0, n - max); a++) { const c = placed.filter(i => i >= a && i < a + max).length; if (c > top) { top = c; best = a; } } return best; };

export async function appCameras(files, { kind = 'video', room = false, probe = 60, max = 80, eyeFirst = false, onePass = false, keep = [], crops = true, follow = 0, depth = true, sift, share = true, lens: lensGiven = null, log = () => {}, onProgress = () => {} } = {}) {
  const { walkSpan, walkAround } = await import('./walk.js?v=6'), { headCrops } = await import('./head.js?v=27');
  const evenly = (n, k) => (n <= k ? [...Array(n).keys()] : Array.from({ length: k }, (_, i) => Math.round(i * (n - 1) / (k - 1))));
  const must = new Set(files.map((f, i) => (keep.includes(f.name) ? i : -1)).filter(i => i >= 0));
  // eyeFirst (a phone, 2026-12-21): half the frames from the walk's first third, the eye-level lap the guide asks for first (the face), a
  // quarter from each of the others. A phone trains on ~70 frames (iOS closes the tab above ~80); spread evenly over three laps, each
  // side of a person got a third of the views it had with one lap, and phone-made faces came out as mush (Gabe, 2026-12-21).
  const spread = (from, to) => { const n = to - from + 1; if (!eyeFirst || n <= max || n < 30) return evenly(n, max).map(i => from + i); const a = Math.floor(n / 3), k1 = Math.round(max / 2), k2 = Math.round((max - k1) / 2); return [...evenly(a, k1).map(i => from + i), ...evenly(a, k2).map(i => from + a + i), ...evenly(n - 2 * a, max - k1 - k2).map(i => from + 2 * a + i)]; };
  const choose = (from, to) => [...new Set([...spread(from, to), ...[...must].filter(i => i >= from && i <= to)])].sort((a, b) => a - b);
  const walkOf = (c, sel) => { // [from, to] in `files`, or null
    if (kind !== 'video' || c.cams.length < 12) return null;
    const idx = new Map(sel.map(i => [files[i].name, i]));
    const cams = c.cams.map(k => ({ ...k, imgIdx: idx.get(k.name) })).filter(k => k.imgIdx != null).sort((a, b) => a.imgIdx - b.imgIdx);
    // walkSpan counts in positions of the frames it was given: solve positions, mapped back to `files`
    const pos = new Map(sel.map((i, p) => [i, p])), placed = cams.map(k => ({ ...k, imgIdx: pos.get(k.imgIdx) })), pts = c.points.map(p => p.X), span = walkSpan(placed, { points: pts, frames: sel.length });
    if (span) { // why the walk was cut, for the log: the distance band (each placed camera's distance over the median) or one circle closed
      const w = walkAround(placed, { points: pts }), r = w.dist.map(d => d / w.median);
      log(`walk detail: run ${w.run[0]}-${w.run[1]} of ${placed.length} placed, ${w.looped ? 'closed a circle' : 'no full circle'}; outside 0.6-1.6 of the median distance: ${r.map((v, i) => (v < 0.6 || v > 1.6 ? `${i}:${v.toFixed(2)}` : '')).filter(Boolean).join(' ') || 'none'}`);
    }
    return span && [sel[span[0]], sel[span[1]]];
  };
  // 1
  // onePass (iPhones, 2026-12-21): no first look and no second solve. The owner's iPhone placed 60 of 60 in the first look, then lost the
  // tab in the second solve's mapping, four runs running. The second solve only straightens the lens (k1 about 0.04 on an iPhone's main
  // camera: under a pixel at the middle, ~10 px in the corners at 960 px), so iPhones solve the training frames once, as filmed; the
  // walk is judged from that solve (the last look, 4).
  if (onePass && !room && kind === 'video') { let sel1 = choose(0, files.length - 1), c1 = await colmapCameras(sel1.map(i => files[i]), { kind, onePass: true, sift, keep: sift?.scout ? keeper() : undefined, log, onProgress });
    // Under half placed (Matthew's dark camcorder clip, 33 of 70: the later laps are taken too thinly to hold on): once more on frames close
    // together round the stretch that did hold, contrast evened. A wreck otherwise: the fallback solver placed 19 (2026-12-24).
    if (c1.placed < 0.5 * sel1.length && files.length > sel1.length) {
      const at = heldFrom((c1.cams || []).map(k => sel1[k.imgIdx]), files.length, max), sel2 = evenly(Math.min(max, files.length), max).map(i => at + i); log(`colmap: placed ${c1.placed} of ${sel1.length}: again on frames ${at}-${at + sel2.length - 1}, close together`);
      const c2 = await colmapCameras(sel2.map(i => files[i]), { kind, onePass: true, sift: { ...sift, even: true }, keep: sift?.scout ? keeper() : undefined, log, onProgress }); if (c2.placed > c1.placed) { sel1 = sel2; c1 = c2; }
    }
    return finish(sel1, c1); }
  const probeSel = evenly(files.length, probe), keep1 = share ? keeper() : undefined;
  const first = await lensPass(probeSel.map(i => files[i]), { kind, room, sift, keep: keep1, log, onProgress: (p, w, st) => onProgress(0.45 * p, w, st) });
  let from = 0, to = files.length - 1;
  // A walk read from a weak first pass is a guess; rooms keep all laps and corners instead of trimming to a circle.
  const w1 = !room && first.placed >= 0.5 * probeSel.length ? walkOf(first, probeSel) : null;
  if (w1) { [from, to] = w1; log(`walk around: frames ${from}-${to} of ${files.length}`); }
  else if (!room && first.placed < 0.5 * probeSel.length) log(`walk around: not judged from ${first.placed} of ${probeSel.length} placed; the whole video`);
  // 2
  // Trust the probe's lens directly only when the probe was strong (>=75% placed, >=2500 points, tight RMS).
  // When the probe is sparse (e.g. 39/60, 882 points on soft VHS), let colmapCameras measure the lens from the full
  // 150-frame solve (~20k points) instead of overfitting k1 on 882 points or forcing phone k1 +0.03.
  const measured = first.lens;
  const strongProbe = measured && first.placed >= 0.75 * probeSel.length && first.points.length >= 2500 && measured.rms < 1.5 && measured.k1 > -0.35 && measured.k1 < 0.10;
  // rooms: the probe's lens if it's at all usable, else a phone's main camera (26 mm equivalent: about 0.85 of the long side), so the
  // room solver (js/roomsolve.js) runs at once instead of COLMAP's mapper on every frame first
  const roomLens = room && depth && !strongProbe ? (measured && measured.rms < 3 && measured.k1 > -0.35 && measured.k1 < 0.10 ? measured : { f: 0.85 * await longSide(files[0]), k1: 0, rms: null }) : null;
  const lens = lensGiven || (strongProbe ? measured : roomLens);
  if (!lensGiven && !strongProbe) log(`lens: probe ${measured ? `(${first.placed}/${probeSel.length} placed, ${first.points.length} pts, k1 ${measured.k1.toFixed(3)})` : '(none)'} is sparse; measuring on the full solve`);
  let sel = choose(from, to), c = await colmapCameras(sel.map(i => files[i]), { kind, room, lens, depth, sift, keep: keep1, log, onProgress: (p, w, st) => onProgress(0.45 + 0.55 * p, w, st) });
  // 3: only re-solve when the walk trims more than 10% of the frames and the solve wasn't fragmented (skipped for rooms)
  const w2 = !room && (!c.dropped || c.dropped < 0.1 * c.placed) ? walkOf(c, sel) : null;
  if (w2 && (w2[1] - w2[0] + 1) < 0.9 * (to - from + 1)) {
    [from, to] = w2; log(`walk around (second look): frames ${from}-${to} of ${files.length}; placing the cameras again on those alone`);
    /* the lens just measured on all of them, not again on fewer */ sel = choose(from, to); c = await colmapCameras(sel.map(i => files[i]), { kind, lens: lens || c.lens, sift, keep: keep1, log, onProgress: (p, w, st) => onProgress(0.45 + 0.55 * p, w, st) });
  }
  return finish(sel, c);
  // the rest, once the cameras are final (hoisted: the one-pass route above uses it too)
  async function finish(sel, c) {
    if (c.placed < Math.max(12, sel.length * (room ? 0.25 : 0.50))) return { placed: c.placed, of: sel.length };
    // 4. A last look at the walk on the final cameras, the first with enough placed to tell it apart, and nothing solved
    // again: training keeps the walk's stretch and, inside it, only cameras at walking distance. On a person's video the
    // pass before placed 35 of 83 and kept 37 s; on the final 70 cameras the walk ended at 22 s (where the Mac's does),
    // with two cameras placed at nearly twice the walk's distance in it (2026-12-02).
    if (!room && kind === 'video' && c.cams.length >= 12) {
      const { walkAround } = await import('./walk.js?v=6');
      const pos = new Map(sel.map((i, p) => [files[i].name, p]));
      const ord = c.cams.map(k => ({ ...k, imgIdx: pos.get(k.name) })).filter(k => k.imgIdx != null).sort((a, b) => a.imgIdx - b.imgIdx);
      const w = walkAround(ord, { points: c.points.map(p => p.X) }), span = walkSpan(ord, { points: c.points.map(p => p.X), frames: sel.length });
      const [a, b] = span || [0, sel.length - 1];
      const keepNames = new Set(ord.filter((k, i) => (k.imgIdx >= a && k.imgIdx <= b && w.dist[i] >= 0.6 * w.median && w.dist[i] <= 1.6 * w.median) || must.has(sel[k.imgIdx])).map(k => k.name));
      if (keepNames.size >= 12 && keepNames.size < c.cams.length) {
        log(`walk around (last look): training on ${keepNames.size} of ${c.cams.length} placed frames${span ? `, frames ${sel[a]}-${sel[b]}` : ''}`);
        c = { ...c, cams: c.cams.filter(k => keepNames.has(k.name)), files: c.files.filter(f => keepNames.has(f.name)) };
        sel = sel.filter(i => keepNames.has(files[i].name));
      }
    }
    // 5. Did the subject move between laps? (js/moved.js)
    let moved = null;
    if (!room && kind === 'video') try {
      const { movement } = await import('./moved.js?v=1'), { isolationBox } = await import('./isolate.js?v=13'), { rc, features, matches, cams: all, placed } = c.solve, box = isolationBox(all, c.points.map(p => p.X));
      if (box) {
        const at = new Map(placed.map((im, i) => [rc.images.indexOf(im), all[i]]));
        moved = movement({ matches, features, cams: rc.images.map((_, i) => at.get(i) || null), K: { f: rc.camera.focal, cx: rc.camera.cx, cy: rc.camera.cy }, box });
        const p = v => (v == null ? '-' : `${Math.round(100 * v)}%`); log(`moved: between laps ${p(moved.subject)} of matches on the subject fit the cameras (${moved.n}), ${p(moved.around)} round it; within a lap ${p(moved.subjectNear)} and ${p(moved.aroundNear)}`);
      }
    } catch (e) { log(`moved: not judged (${e.message})`); }
    c.solve = null; // its features are hundreds of MB
    let train = c.files, cams = c.cams, windows = [], head = null;
    const maxCrops = typeof crops === 'number' ? crops : 0;
    const hc = !room && crops ? await headCrops(c.files, c.cams, c.points.map(p => p.X), { maxCrops }).catch(e => { log(`head crops failed: ${e.message}`); return null; }) : null;
    if (hc?.files.length) {
    const own = follow && hc.files.length >= follow ? await followHead(hc.files, hc.cams, hc.head, log).catch(e => { log(`head: not followed (${e.message})`); return null; }) : null;
    train = train.concat(hc.files); cams = cams.concat(own || hc.cams); windows = hc.windows; head = { ...hc.head, tracked: !!own };
    // the first crop as decoded against the window it should be (iPhone Safari's crops came out wrong, 2026-12-22): size and brightness
    let check = ''; try { const b = await createImageBitmap(hc.files[0]), c = new OffscreenCanvas(32, 32), g = c.getContext('2d'); g.drawImage(b, 0, 0, 32, 32); const d = g.getImageData(0, 0, 32, 32).data; let L = 0; for (let i = 0; i < d.length; i += 4) L += d[i] + d[i + 1] + d[i + 2]; check = `, first ${b.width}x${b.height} (window ${hc.windows[0].w}x${hc.windows[0].h}), mean ${(L / 3072).toFixed(0)}`; b.close(); } catch (e) { check = `, first unreadable (${e.message})`; }
    log(`head: ${hc.files.length} full-resolution head crops${hc.head.sat ? ' (someone sitting: no taller than wide, but with a face)' : ''}${check}`);
  }
    return { sel, files: train, cams, points: c.points, seeds: c.seeds, depths: c.depths, plan: c.plan, lens: c.lens, windows, head, placed: c.placed, moved };
  }
}
