// Benchmark for phone-side scanning. Runs one test video through frame picking, camera solving and training with the
// lab's phone settings, and reports how many frames were placed and how good the splat is on frames it never trained on.
//   ?set=normal|motion|dark   one of the reference videos in _bench/ (git-ignored, never deployed)
//   ?pick=ours                today's picker: frames.js, evenly spaced seeks, 2.5 a second
//   ?pick=uniform             Splat.js decoder, evenly spaced (a control for the next one)
//   ?pick=sharp               Splat.js decoder, sharpest frame in each window of camera motion, blur dips dropped
//   ?iters=3000               training steps (comparisons use 3000 to keep runs short; the app uses 7000)
//   ?frames=80                frame cap (the phone limit)
import { createSession, solveTierOpts, extractSharpFrames, parseCameras } from '/vendor/splatjs-a84620c/index.js';
import { deblurPicks } from '/js/deblur.js';
import { walkAround, walkSpan } from '/js/walk.js';
import { openVideo, videoFrames, LIMITS } from '/js/frames.js';
import { tonemapsHlg, isHlg, undoChromeHlg } from '/js/hdr.js?v=3';
import { mountOrbit } from './orbit.js';

const q = new URLSearchParams(location.search);
const SET = q.get('set') || 'normal', PICK = q.get('pick') || 'ours';
// engine=phone|computer with version=stamp|chisel|forge: the app's own settings for that device (js/phone.js VERSIONS and
// COMPUTER), so tests run the way a user's splat is made; iters=, dim= and lean= override.
const ENGINE = q.get('engine'), VERSION = q.get('version') || 'stamp';
const ENGV = ENGINE ? (m => (ENGINE === 'phone' ? m.VERSIONS : m.COMPUTER)[VERSION])(await import('/js/phone.js')) : null;
const ITERS = +q.get('iters') || ENGV?.iters || 3000, MAX_FRAMES = +q.get('frames') || 80, EVAL_EVERY = 8;
const SOLVE = q.get('solve') || 'quick'; // Splat.js solve tier: quick (phone default) | standard
const LEAN = ENGINE ? ENGINE === 'phone' : q.get('lean') !== '0';       // the lab's iPhone memory settings (default) or Splat.js's desktop defaults
const DIST = q.get('dist') !== '0';       // let the solver estimate lens distortion (iPhone video is already corrected)
const EXP = q.get('exp') === '1';         // per-frame exposure compensation (iPhone auto-exposure drifts as you move)
const CAMOPT = q.get('camopt') === '1';   // refine camera poses during training
const OVERLAP = q.has('overlap') ? +q.get('overlap') : undefined;  // sharp picker: overlap kept between frames (Splat.js default 0.9)
const OUTLIER = q.has('outlier') ? +q.get('outlier') : undefined;  // sharp picker: blur-dip rejection, 0 off (default 0.6)
const BOOST = q.get('boost') === '1';     // low light: stretch each frame's levels before solving and training
const SOLVE_ONLY = q.get('solveonly') === '1'; // stop after placing cameras: no GPU training (this PC crashes on long runs)
const PEAK = q.has('peak') ? +q.get('peak') : undefined;   // SIFT peak threshold scale: below 1 finds more, fainter features
const THIN = q.get('thin') === '1';
const SAVE = q.get('save');                 // name: keep the finished splat as a local job (see the end of run())
const ASPECT = q.get('aspect') !== '0';     // let the solver stretch pixels (refineAspect); iPhone pixels are square
const IMAGES = q.get('images');             // a folder in _bench/ with list.txt and JPEGs, used as the frames instead of a video
const KNOWN = q.get('known') === '1';       // with images=: use the folder's cameras.json (COLMAP's cameras and points) instead of solving
const FOCAL = q.has('focal') ? +q.get('focal') : 0; // starting focal, times the frame's long side (an iPhone's 1x camera in video: about 0.89)
const ISOLATE = ['train', 'cutout'].includes(q.get('isolate')) ? q.get('isolate') : q.get('isolate') === '1' || q.get('isolate') === 'crop' ? 'crop' : null; // keep only the object (js/isolate.js): crop after training, or train on box masks too
const INIT = +q.get('init') || 60000;      // splats to start from (the app's phone setting is 60,000)
const focalPrior = ses => FOCAL ? { focalPrior: FOCAL * Math.max(ses.frames[0].fw, ses.frames[0].fh) } : {};
const DEBLUR = q.get('deblur') === '1';     // second-pass motion-blur filter (js/deblur.js) on the sharp picker's picks
const DIM = q.has('dim') ? +q.get('dim') : ENGV?.dim || null;          // training size (long side, px); default 720 lean, 960 not
let walkKeep = [];
const TRIM = q.get('trim') === '1'; // pick up to 150, solve 80 of them, keep the walk's span (js/walk.js walkSpan), solve again on up to 80 of it
const WALK = q.has('walk') ? +q.get('walk') : 0;     // train only on the walk around: cameras at least this share of the median distance (js/walk.js), e.g. 0.6
const TRAINER = q.has('trainer') ? JSON.parse(q.get('trainer')) : {}; // any Splat.js trainer options, e.g. {"needleReg":0.1}       // the app before 2026-11-30: sharp picker up to 150, then evenly down to the cap
const FEATDIM = q.has('featdim') ? { featMaxDim: +q.get('featdim') } : {}; // the frame size features are found at (Splat.js default 960)
const SOLVER = q.get('solver') || 'splatjs'; // splatjs | colmap (colmap-wasm: COLMAP 4.2.1 SIFT + GLOMAP global mapper, in the browser)
const PAIRS = q.get('pairs') || 'seq';        // colmap: seq (video order, a window plus long jumps, closed loop) | all (every pair)
const EVAL_NAMES = q.get('evalframes')?.split(','); // a fixed test set by frame name, so runs on different frame sets share one ruler
const UNDIST = q.has('undist') ? +q.get('undist') : 0; // straighten every frame with this radial k1 first (COLMAP SIMPLE_RADIAL, f = focal x long side)
const BA = q.get('ba') === '1'; // colmap: then Splat.js's bundle adjustment over colmap-wasm's tracks, refining poses, focal and lens (k1, k2); frames straightened with the measured lens
const HEAD = q.get('head'); // colmap: full-resolution head crops (js/head.js) as extra cameras. train: every frame's crop trains; eval: only the held-out frames' crops, to score the face region (R.psnrHead) without training on any
const APPFLOW = q.get('appflow'); // a _bench folder: the app's own camera route (js/colmap.js appCameras) on the picked frames, with that folder's frames named in evalframes (as mac-<name>) slotted in by time, never trained on, and scored
const SCORE = q.get('score'); // a finished .ply to score on this run's held-out frames instead of training (use with images=&known=1)
const SFMX = q.has('sfm') ? JSON.parse(q.get('sfm')) : {}; // any other Splat.js solver options, as JSON (e.g. {"graph":"orbit","globalInit":true})
const $ = id => document.getElementById(id);
const t0 = performance.now(), secs = () => +((performance.now() - t0) / 1000).toFixed(1);
const R = { engine: ENGINE, version: ENGINE ? VERSION : undefined, isolateMode: ISOLATE, walk: WALK, deblur: DEBLUR, dim: DIM, trainer: TRAINER, set: SET, pick: PICK, solve: SOLVE, lean: LEAN, dist: DIST, exp: EXP, camopt: CAMOPT, overlap: OVERLAP, outlier: OUTLIER, boost: BOOST, thin: THIN, iters: ITERS, maxFrames: MAX_FRAMES, times: {} };
window.benchResult = null;

const log = m => { $('log').textContent += `[${secs()}s] ${m}\n`; };
const say = (m, cls = '') => { $('status').textContent = m; $('status').className = cls; };
const mark = k => { R.times[k] = secs(); };

// COLMAP's cameras, solved in this browser by colmap-wasm (public/vendor/colmap-wasm-0.1.0-p2: maxImageSize per call): { cams, points } as
// Session.useKnownCameras takes them, plus the measured lens { f, k1, k2 } when BA refined it.
async function colmapSolve(frames) {
  const { estimatePoses, sequentialPairs, exhaustivePairs } = await import('/vendor/colmap-wasm-0.1.0-p2/dist/index.js');
  const n = frames.length, pairs = PAIRS === 'all' ? exhaustivePairs(n) : sequentialPairs(n, { window: +q.get('pwin') || 10, jumps: [16, 32, 64, 128], loop: q.get('loop') !== '0' });
  log(`colmap-wasm: ${n} frames, ${pairs.length} pairs (${PAIRS})`);
  const { reconstruction: rc, features, timings } = await estimatePoses(frames, {
    pairs, onLog: m => log(`· colmap: ${m}`), onProgress: e => say(`COLMAP: ${e.stage} ${e.done} / ${e.total}`),
  });
  let { focal } = rc.camera; const { cx, cy, width, height } = rc.camera;
  // drop a camera the mapper threw far off (the straightened person walk: one at 40x the others' distance)
  const centre = im => [0, 1, 2].map(k => -(im.R[k] * im.t[0] + im.R[3 + k] * im.t[1] + im.R[6 + k] * im.t[2]));
  const reg = rc.images.filter(im => im.registered), C = reg.map(centre);
  const med = a => [...a].sort((x, y) => x - y)[a.length >> 1], mid = [0, 1, 2].map(k => med(C.map(c => c[k])));
  const dist = C.map(c => Math.hypot(c[0] - mid[0], c[1] - mid[1], c[2] - mid[2])), cut = 3 * med(dist);
  const placed = reg.filter((_, i) => dist[i] <= cut);
  if (placed.length < reg.length) log(`colmap-wasm: dropped ${reg.length - placed.length} camera(s) placed far from the rest`);
  R.colmap = { placed: placed.length, dropped: reg.length - placed.length, of: n, points: rc.points.length, sec: Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, +(v / 1000).toFixed(1)])) };
  log(`colmap-wasm: placed ${placed.length} / ${n}, ${rc.points.length} points, ${JSON.stringify(R.colmap.sec)} s`);
  let poses = placed.map(im => ({ R: Array.from(im.R), t: [...im.t] })), points = rc.points.map(p => ({ X: p.xyz, rgb: p.color.map(c => c / 255) })), lens = null;
  if (BA) { // every observation of every point (colmap-wasm's tracks: [frame, keypoint]) in pixels, as Splat.js's BA takes them
    const { bundleAdjust } = await import('/vendor/splatjs-a84620c/sfm/ba.js');
    const ciOf = new Map(placed.map((im, i) => [rc.images.indexOf(im), i])), pts = [], rgb = [], obs = [];
    for (const p of rc.points) {
      const seen = p.track.filter(([img]) => ciOf.has(img)); if (seen.length < 2) continue;
      const pi = pts.length; pts.push([...p.xyz]); rgb.push(p.color.map(c => c / 255));
      for (const [img, kp] of seen) { const k = features[img].keypoints; obs.push({ ci: ciOf.get(img), pi, u: k[6 * kp], v: k[6 * kp + 1] }); }
    }
    const problem = { cams: poses, points: pts, obs, f: focal, cx, cy }, t0 = performance.now();
    const ba = await bundleAdjust(problem, { refineDistortion: true, refineK2: q.get('bak2') === '1', refineF: true, maxIters: 40, log: m => log(`· ba: ${m}`) }); // k1 alone unless bak2=1
    focal = ba.f; lens = { f: ba.f, k1: ba.k1, k2: ba.k2 }; poses = problem.cams; points = problem.points.map((X, i) => ({ X, rgb: rgb[i] }));
    R.ba = { f: +(ba.f / Math.max(width, height)).toFixed(4), k1: +ba.k1.toFixed(4), k2: +ba.k2.toFixed(4), rmsBefore: +ba.rmsBefore.toFixed(3), rmsAfter: +ba.rmsAfter.toFixed(3), obs: obs.length, sec: +((performance.now() - t0) / 1000).toFixed(1) };
    log(`bundle adjustment: ${JSON.stringify(R.ba)}`);
  }
  const cams = parseCameras({ cameras: placed.map((im, i) => ({ image: im.name, R_w2c_rowmajor: poses[i].R, t_w2c: poses[i].t, fx: focal, fy: focal, cx, cy, width, height })) });
  return { cams, points, lens };
}

// A frame with radial distortion (x_d = x_u (1 + k1 r^2 + k2 r^4), normalised by f: COLMAP's RADIAL, Splat.js's BA)
// redrawn as a pinhole frame of the same size and focal: each output pixel samples the source where the lens put it
// (bilinear). focal: pixels, or a share of the long side when under 10.
async function undistortFile(file, k1, focal, k2 = 0) {
  const bmp = await createImageBitmap(file), W = bmp.width, H = bmp.height, f = focal < 10 ? focal * Math.max(W, H) : focal, cx = W / 2, cy = H / 2;
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close();
  const src = g.getImageData(0, 0, W, H).data, out = new ImageData(W, H), o = out.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5 - cx) / f, v = (y + 0.5 - cy) / f, r2 = u * u + v * v, k = 1 + k1 * r2 + k2 * r2 * r2;
    const sx = Math.min(W - 1.001, Math.max(0, u * k * f + cx - 0.5)), sy = Math.min(H - 1.001, Math.max(0, v * k * f + cy - 0.5));
    const x0 = sx | 0, y0 = sy | 0, ax = sx - x0, ay = sy - y0, i = (y * W + x) * 4;
    for (let ch = 0; ch < 3; ch++) {
      const p = (yy, xx) => src[(yy * W + xx) * 4 + ch];
      o[i + ch] = (p(y0, x0) * (1 - ax) + p(y0, x0 + 1) * ax) * (1 - ay) + (p(y0 + 1, x0) * (1 - ax) + p(y0 + 1, x0 + 1) * ax) * ay;
    }
    o[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], file.name, { type: 'image/jpeg' });
}

// a tiny IndexedDB key-value store: idb(key) reads, idb(key, value) writes
function idb(key, value) {
  return new Promise((res, rej) => { const o = indexedDB.open('bench', 1); o.onupgradeneeded = () => o.result.createObjectStore('kv'); o.onerror = () => rej(o.error);
    o.onsuccess = () => { const tx = o.result.transaction('kv', value === undefined ? 'readonly' : 'readwrite'), st = tx.objectStore('kv');
      const r = value === undefined ? st.get(key) : st.put(value, key); r.onsuccess = () => res(r.result ?? null); r.onerror = () => rej(r.error); }; });
}

async function pickFrames(file) {
  if (PICK === 'ours') {
    const v = await openVideo(file);
    v.count = Math.min(v.count, MAX_FRAMES);
    const out = []; let i = 0;
    for await (const jpg of videoFrames(v)) { out.push(new File([jpg], `f${String(i).padStart(3, '0')}.jpg`, { type: 'image/jpeg' })); say(`Picking frames ${++i} / ${v.count}`); }
    v.close();
    return out;
  }
  const r = await extractSharpFrames(file, {
    maxFrames: THIN ? 150 : MAX_FRAMES, ...(PICK === 'uniform' ? { pick: 'uniform', uniformFps: 2.5 } : {}),
    ...(OVERLAP != null ? { overlap: OVERLAP } : {}), ...(OUTLIER != null ? { outlierSensitivity: OUTLIER } : {}),
    log: m => log(`· ${m}`), onProgress: e => say(`Picking frames: ${e.stage} ${e.done} / ${e.total}`),
    // Always measure how blurry the picks are; swap the blurry ones only with ?deblur=1.
    review: ({ frames, picks }) => { const d = deblurPicks(frames, picks); R.blur = { blurryPicks: +d.before.toFixed(2), afterFilter: +d.after.toFixed(2), swapped: d.swapped, dropped: d.dropped }; return DEBLUR ? { picks: d.picks } : { picks }; },
  });
  R.video = { w: r.videoW, h: r.videoH, fps: r.fps, scanned: r.sampled, engine: r.engine, picked: r.frames.length, duration: r.duration };
  if (q.get('hlg') !== '0' && tonemapsHlg() && await isHlg(file)) { for (const f of r.frames) f.source = await undoChromeHlg(f.source); R.video.hlgUndone = true; } // as js/frames.js does
  if (THIN && r.frames.length > MAX_FRAMES) return Array.from({ length: MAX_FRAMES }, (_, i) => r.frames[Math.round(i * (r.frames.length - 1) / (MAX_FRAMES - 1))]);
  return r.frames;
}

// Low light: map the 1st–99th percentile of brightness to the full range (same stretch on R, G and B, so colours keep
// their balance) and lift the shadows a little with a gamma, so SIFT finds corners in dark frames.
async function boostLevels(f) {
  const src = f.source || f, bmp = await createImageBitmap(src);
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d');
  g.drawImage(bmp, 0, 0); bmp.close();
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 16) hist[(d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8]++;
  const total = hist.reduce((a, b) => a + b, 0), at = p => { let s = 0; for (let v = 0; v < 256; v++) if ((s += hist[v]) >= p * total) return v; return 255; };
  const lo = at(0.01), hi = Math.max(lo + 16, at(0.99)), gamma = 0.8, lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(Math.min(1, Math.max(0, (v - lo) / (hi - lo))), gamma);
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  g.putImageData(img, 0, 0);
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  return f.source ? { ...f, source: blob } : new File([blob], f.name, { type: 'image/jpeg' });
}

async function run() {
  log(`${SET} / ${PICK} / ${ITERS} steps / up to ${MAX_FRAMES} frames`);
  mark('start');
  let frames;
  if (IMAGES) { // e.g. the frames the Mac trained on, to tell the phone's frame reading apart from its solving and training
    const names = (await fetch(`_bench/${IMAGES}/list.txt`).then(r => r.text())).split('\n').filter(Boolean);
    frames = await Promise.all(names.map(async n => new File([await fetch(`_bench/${IMAGES}/${n}`).then(r => r.blob())], n, { type: 'image/jpeg' })));
  } else {
    const blob = await fetch(`_bench/${SET}.mov`).then(r => { if (!r.ok) throw new Error(`_bench/${SET}.mov: ${r.status}`); return r.blob(); });
    frames = await pickFrames(new File([blob], `${SET}.mov`, { type: 'video/quicktime' }));
  }
  if (BOOST) { frames = await Promise.all(frames.map(boostLevels)); log('boosted levels'); }
  if (UNDIST) { frames = await Promise.all(frames.map(f => undistortFile(f, UNDIST, FOCAL || 0.876))); log(`undistorted every frame (k1 ${UNDIST})`); }
  R.frames = frames.length; mark('picked');
  log(`picked ${frames.length} frames`);
  let pre = null; // the cameras placed before Splat.js sees the frames (COLMAP in the browser)
  if (APPFLOW) { // what a computer does with a video sent from a phone, scored on frames from elsewhere (the Mac's held-out walk frames)
    const ts = frames.map(f => f.t ?? 0), D = R.video?.duration || ts.at(-1) || 1;
    frames = frames.map((f, i) => (f instanceof File ? f : new File([f.source], `${String(i).padStart(4, '0')}.jpg`, { type: 'image/jpeg', lastModified: i })));
    const scored = IMAGES || !EVAL_NAMES ? [] : EVAL_NAMES.map(n => n.replace(/^mac-/, '')); // a frame folder (images=) already holds the scored frames; without evalframes every 8th frame is held out
    for (const n of scored) { // the Mac's 150 frames were spread evenly over the video: frame k sits at (k - 1) / 149 of it
      const t = (parseInt(n, 10) - 1) / 149 * D, at = ts.findIndex(x => x > t), k = at < 0 ? frames.length : at;
      frames.splice(k, 0, new File([await fetch(`_bench/${APPFLOW}/${n}`).then(r => r.blob())], `mac-${n}`, { type: 'image/jpeg' })); ts.splice(k, 0, t);
    }
    const { appCameras } = await import('/js/colmap.js'), keep = EVAL_NAMES ? EVAL_NAMES.slice() : [];
    // ?reuse=1: the cameras from an earlier run of the same query in this browser profile, so variants of training share one solve
    const key = `appflow:${SET}:${APPFLOW}:${(EVAL_NAMES || []).join(',')}:${q.get('lens') || ''}:${q.get('amax') || ''}`, cache = q.get('reuse') === '1' ? await idb(key) : null;
    const lensQ = q.get('lens')?.split(',').map(Number), c = cache || await appCameras(frames, { keep, ...(q.has('amax') ? { max: +q.get('amax') } : {}), ...(lensQ ? { lens: { f: lensQ[0], k1: lensQ[1] } } : {}), log: m => log(`· ${m}`), onProgress: (p, w) => say(w) });
    if (cache) log('app route: cameras reused from an earlier run'); else if (q.get('reuse') === '1' && c.cams) await idb(key, c);
    if (q.get('nohead') === '1' && c.cams) { const crop = n => /-head\.jpg$/.test(n); c.files = c.files.filter(f => !crop(f.name)); c.cams = c.cams.filter(k => !crop(k.name)); c.windows = []; log('app route: head crops left out'); }
    if (!c.cams) throw new Error(`COLMAP placed ${c.placed} of ${c.of}`);
    if (EVAL_NAMES) for (const w of c.windows) if (keep.includes(w.frame)) EVAL_NAMES.push(w.name); // a scored frame's head crop is scored too
    const used = c.sel.map(i => frames[i].name);
    R.app = { used: c.sel.length, placed: c.placed, crops: c.windows.length, k1: +c.lens.k1.toFixed(4), scoredIn: keep.filter(n => c.cams.some(k => k.name === n)).length, span: [used.find(n => !n.startsWith('mac-')), [...used].reverse().find(n => !n.startsWith('mac-'))] };
    log(`app route: ${JSON.stringify(R.app)}`);
    R.appLog = $('log').textContent.split('\n').filter(l => /colmap: placed|walk|lens|dropped|second look|last look|walk detail|depth/i.test(l)).slice(-30); // why frames were or weren't used
    frames = c.files; pre = { cams: c.cams, points: c.points };
    if (q.get('keepframes') === '1') window.__keep = { files: c.files, cams: c.cams.map(k => ({ name: k.name, R: Array.from(k.R), t: Array.from(k.t), f: k.f ?? k.fx, fy: k.fy ?? k.f ?? k.fx, cx: k.cx, cy: k.cy, w: k.w ?? k.width, h: k.h ?? k.height })) }; // the frames and cameras as trained, for texturing models from real photos (scratchpad benchdump.mjs)
    if (q.has('depthseed')) { // dense starting points from estimated depth (js/depth.js), added to the solve's
      // depthaway=1: none on or near the subject (its box from js/isolate.js, grown by a half)
      let away = null;
      if (q.get('depthaway') === '1') { const { isolationBox } = await import('/js/isolate.js'), box = isolationBox(c.cams.filter(k => !/-head\.jpg$/.test(k.name)), c.points.map(p => p.X)); log(`· depth: subject box ${box ? `r ${box.r.toFixed(2)} top ${box.top.toFixed(2)}` : 'none'}`); if (box) { const { insideOf } = await import('/js/mesh.js'), inside = insideOf({ ...box, r: box.r * 1.5, top: box.top * 1.2, floor: null }); away = (x, y, z) => !inside(x, y, z); } }
      const { depthPoints } = await import('/js/depth.js'), dense = await depthPoints(c.files, c.cams, c.points, { frames: +q.get('depthseed') || 16, max: +q.get('depthmax') || 60000, gaps: +q.get('depthgaps') || 0, behind: q.get('depthbehind') === '1', away, log: m => log(`· ${m}`), onProgress: p => say(`depth ${Math.round(100 * p)}%`) });
      pre.points = c.points.concat(dense); R.depthSeed = { added: dense.length, solvePoints: c.points.length };
    }
  }

  // The lab's phone settings, plus every 8th frame held out of training to score the splat on views it never saw.
  const evenly = (n, k) => (n <= k ? [...Array(n).keys()] : Array.from({ length: k }, (_, i) => Math.round(i * (n - 1) / (k - 1))));
  if (TRIM) {
    const all = frames, idx = evenly(all.length, 80);
    const probe = createSession({ sfm: { ...solveTierOpts(SOLVE), workers: 3, uiYield: true, ...SFMX }, lowMem: true, frames: { trainMaxDim: 720 } });
    probe.on('stage', e => say(`first solve: ${e.stage} ${e.total ? `${e.done} / ${e.total}` : ''}`));
    await probe.load(idx.map(i => all[i]));
    const r0 = await probe.solve(focalPrior(probe)); probe.dispose();
    const span = walkSpan(r0.cams, { frames: idx.length });
    R.trim = { first: `${r0.cams.length} / ${idx.length}`, span: span && [all[idx[span[0]]].t, all[idx[span[1]]].t].map(t => +(+t).toFixed(1)) };
    if (span) { const sub = all.slice(idx[span[0]], idx[span[1]] + 1); frames = evenly(sub.length, 80).map(i => sub[i]); }
    else frames = idx.map(i => all[i]);
    R.frames = frames.length; mark('trimmed');
    log(`trim: first solve placed ${R.trim.first}; ${span ? `kept ${R.trim.span[0]}-${R.trim.span[1]} s, ${frames.length} frames` : 'kept the whole video'}`);
  }
  const s = createSession({
    maxIters: ITERS, evalSplit: EVAL_EVERY, holdout: -1, ...(EVAL_NAMES ? { evalFrames: EVAL_NAMES } : {}),
    sfm: { ...solveTierOpts(SOLVE), workers: 3, uiYield: true, ...(PEAK != null ? { siftPeak: PEAK } : {}), ...(DIST ? {} : { refineDistortion: false }), ...(ASPECT ? {} : { refineAspect: false }), ...SFMX },
    ...(LEAN ? { initTarget: INIT, lowMem: true, frames: { trainMaxDim: DIM || 720, ...FEATDIM } } : { ...(q.has('init') ? { initTarget: INIT } : {}), frames: { trainMaxDim: DIM || 960, ...FEATDIM } }),
    ...(q.has('sess') ? JSON.parse(q.get('sess')) : {}), // any other Splat.js session options, e.g. {"refineEvery":1000}
    trainer: { ...(LEAN ? { maxSplats: 250000, shDeg: 1 } : ENGV?.maxSplats ? { maxSplats: ENGV.maxSplats } : {}), ...(EXP ? { expComp: true } : {}), ...(CAMOPT ? { camOpt: true } : {}), ...TRAINER },
  });
  s.on('log', m => log(`· ${m}`));
  s.on('stage', e => say(`${e.stage} ${e.total ? `${e.done} / ${e.total}` : ''}`));
  let last = {};
  s.on('metrics', m => { last = m; say(`train ${m.iter} / ${ITERS} · ${m.splats} splats · ${m.itersPerSec?.toFixed(0)} it/s`); });
  const done = new Promise((res, rej) => s.on('event', e => {
    if (e.kind === 'train-complete') res(e);
    if (e.kind === 'device-lost') rej(new Error('GPU device lost'));
  }));

  // colmap-wasm solves the frames as filmed; with BA the frames are then straightened with the lens it measured
  if (SOLVER === 'colmap' && !KNOWN && !APPFLOW) {
    pre = await colmapSolve(frames);
    if (pre.lens) { frames = await Promise.all(frames.map(f => undistortFile(f, pre.lens.k1, pre.lens.f, pre.lens.k2))); log(`straightened every frame with the measured lens`); }
    if (HEAD) {
      const { headSphere, headWindows, windowCamera } = await import('/js/head.js'), head = headSphere(pre.cams, pre.points.map(p => p.X));
      if (!head) log('head: not found');
      else {
        const byName = new Map(frames.map(f => [f.name, f])), wins = headWindows(pre.cams, head), crops = [], cams = [];
        for (const w of wins) {
          const k = pre.cams[w.i], held = EVAL_NAMES?.includes(k.name);
          if (HEAD === 'eval' && !held) continue;
          const name = k.name.replace(/\.\w+$/, '') + '-head.jpg';
          const bmp = await createImageBitmap(byName.get(k.name), w.x0, w.y0, w.w, w.h), c = new OffscreenCanvas(w.w, w.h);
          c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
          crops.push(new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], name, { type: 'image/jpeg' }));
          cams.push(windowCamera(k, w, name));
          if (held) EVAL_NAMES.push(name); // a held-out frame's crop is held out too
        }
        frames = frames.concat(crops); pre.cams = pre.cams.concat(cams);
        R.head = { seen: wins.length, crops: cams.length, px: Math.round(cams.map(c => c.w).sort((a, b) => a - b)[cams.length >> 1] || 0), r: +(head.r).toFixed(3) };
        log(`head: ${wins.length} frames see the whole head; ${cams.length} crops of about ${R.head.px} px added`);
      }
    }
  }
  await s.load(frames); mark('decoded');
  let recon;
  if (KNOWN) { const j = await fetch(`_bench/${IMAGES}/cameras.json`).then(r => r.json()); if (q.get('tint') === '1') { const { tintsOf, evened } = await import('/js/tint.js'), t0 = Date.now(), t = tintsOf(s.frames, parseCameras(j).map((c, i) => ({ ...c, name: j.cameras[i].image, fx: j.cameras[i].fx, fy: j.cameras[i].fy, cx: j.cameras[i].cx, cy: j.cameras[i].cy })), j.points); if (t) evened(s.frames, t.by); log(`tint: ${t ? [t.spread, t.was, t.now].map(v => v.toFixed(3)) : 'none'}, ${Date.now() - t0} ms`); } recon = s.useKnownCameras(parseCameras(j), { points: j.points });
    if (q.has('depths')) { // the app's own depth for each frame, put right by its house (saved with the set)
      const b = await fetch(`_bench/${IMAGES}/${q.get('depthfile') || 'depths'}.bin`).then(r => r.arrayBuffer()), [n, w, h] = new Uint32Array(b, 0, 3), at = new Map(j.cameras.map((c, i) => [c.image, i])), G = +q.get('depths') || 1;
      for (const f of s.frames) { const i = at.get(f.name); if (i < n) f.depth = { d: new Float32Array(b, 12 + 4 * w * h * i, w * h), w, h, k: 1 }; } s.opts.trainer = { ...s.opts.trainer, depthW: 0.2, depthRange: [0.1 * G, 30 * G] };
    } else if (q.has('depthw')) { // depth in training (rooms): each frame's metric depth, its scale against the set's points seen in it
      const { loadDepth, estimateMetric } = await import('/js/depth.js'), model = await loadDepth('metric'), byName = new Map(j.cameras.map(c => [c.image, c])), P = j.points.filter((_, i) => i % 7 === 0).map(p => p.X);
      for (let i = 0; i < s.frames.length; i++) {
        const fr = s.frames[i], c = byName.get(fr.name); if (!c) continue;
        const b = await createImageBitmap(frames[i]), r = await estimateMetric(model, b); b.close();
        const Rm = c.R_w2c_rowmajor, t = c.t_w2c, rat = [];
        for (const X of P) { const z = Rm[6] * X[0] + Rm[7] * X[1] + Rm[8] * X[2] + t[2]; if (z < 0.1) continue; const u = c.fx * (Rm[0] * X[0] + Rm[1] * X[1] + Rm[2] * X[2] + t[0]) / z + c.cx, v = c.fy * (Rm[3] * X[0] + Rm[4] * X[1] + Rm[5] * X[2] + t[1]) / z + c.cy; if (u < 0 || v < 0 || u >= c.width || v >= c.height) continue; const d = r.d[Math.floor(v * r.h / c.height) * r.w + Math.floor(u * r.w / c.width)]; if (d > 0) rat.push(z / d); }
        rat.sort((x, y) => x - y); fr.depth = { d: r.d, w: r.w, h: r.h, k: rat.length >= 20 ? rat[rat.length >> 1] : 0 };
        if (i % 50 === 0) say(`depth ${i} of ${s.frames.length}`);
      }
      // the set's own scale first (COLMAP's units are arbitrary), each frame then within 0.7-1.4x of it
      const G = (ks0 => ks0.length ? ks0[ks0.length >> 1] : 1)(s.frames.map(f => f.depth?.k).filter(Boolean).sort((a, b) => a - b));
      for (const f of s.frames) if (f.depth) f.depth.k = f.depth.k ? G * Math.min(1.4, Math.max(0.7, f.depth.k / G)) : G;
      log(`· depth: the set's scale ${G.toFixed(3)} per metre`);
      { const ks = s.frames.map(f => f.depth?.k).filter(Boolean).sort((a, b) => a - b); log(`· depth scale per frame: 10% ${ks[ks.length / 10 | 0]?.toFixed(2)}, median ${ks[ks.length >> 1]?.toFixed(2)}, 90% ${ks[ks.length * 0.9 | 0]?.toFixed(2)}; at the limits ${ks.filter(k => k <= 0.7 || k >= 1.4).length} of ${ks.length}`); }
      s.opts.trainer = { ...s.opts.trainer, depthW: +q.get('depthw'), depthRange: [0.1 * G, 30 * G] }; R.depthW = +q.get('depthw');
    } }
  else if (SOLVER === 'colmap' || APPFLOW) recon = s.useKnownCameras(pre.cams, { points: pre.points });
  else recon = await s.solve(focalPrior(s));
  mark('solved');
  R.registered = recon.cams.length; R.points = recon.points.length; R.rms = +(recon.rmsBA ?? NaN).toFixed(3);
  log(`solve: ${R.registered} / ${R.frames} placed, ${R.points} points`);
  if (SOLVE_ONLY) {
    Object.assign(R, { peak: PEAK, placedPct: Math.round(100 * R.registered / R.frames), secSolve: +(R.times.solved - R.times.picked).toFixed(1) });
    // the placed cameras (world-to-camera), so a solve can be compared with COLMAP's for the same frames
    R.log = $('log').textContent.split('\n').filter(l => /registration|registered|connect|component|reject|pair|gate|retry|bridge|init|seed|walk|app route|lens|placed/i.test(l)).slice(-80);
    R.cams = recon.cams.map(c => ({ name: frames[c.imgIdx]?.name, R: Array.from(c.R), t: Array.from(c.t), f: c.f }));
    window.benchResult = R; $('result').textContent = JSON.stringify(R, null, 1);
    say(`Solved: ${R.registered}/${R.frames} placed`, 'ok'); s.dispose(); return;
  }
  if (q.get('good')) { const G = new Set((await fetch(`_bench/${IMAGES}/${q.get('good')}`).then(r => r.text())).split('\n')); s.opts.lossCams = c => G.has(frames[c.imgIdx]?.name); log(`· ${G.size} of ${recon.cams.length} frames teach, as the app does with badly placed ones`); }
  if (WALK) {
    const w = walkAround(recon.cams, { near: WALK }); walkKeep = w.keep; R.walkRun = w.run;
    s.opts.lossCams = (c, i) => w.keep[i];
    R.walk = { near: WALK, dropped: w.dropped, of: recon.cams.length, dist: w.dist.map(d => +(d / w.median).toFixed(2)) };
    log(`walk: ${w.dropped} of ${recon.cams.length} cameras out of the loss (closer than ${WALK} or further than 1.8 x the median)`);
  }
  let isoBox = null;
  if (ISOLATE) {
    const { isolationBox, maskFrames } = await import('/js/isolate.js');
    isoBox = isolationBox(recon.cams, recon.points.map(p => p.X));
    if (isoBox && ISOLATE === 'train') log(`isolate: masked ${maskFrames(s.frames, recon.cams, isoBox)} frames with the box's outline`);
    if (isoBox && ISOLATE === 'cutout') { // computers: the model's cut-outs, inside the box's outline (js/cutout.js)
      const { boxAlphas } = await import('/js/isolate.js'), { cutoutFrames } = await import('/js/cutout.js');
      const { cutouts, seconds, ep } = await cutoutFrames(s.frames, recon.cams, boxAlphas(s.frames, recon.cams, isoBox), { url: q.get('model') || undefined, onProgress: (d, n) => say(`cut-outs ${d} / ${n}`) });
      R.cutoutSec = +seconds.toFixed(1); R.cutoutOn = ep;
      log(`isolate: cut out ${maskFrames(s.frames, recon.cams, isoBox, { cutouts })} frames in ${seconds.toFixed(1)} s`);
    }
  }
  if (SCORE) { // score a splat made elsewhere (the Mac's Brush) with the same ruler: no opacity compensation, as Brush renders
    const { plyToGaussians } = await import('./ply-read.js');
    const g = plyToGaussians(await fetch(SCORE).then(r => { if (!r.ok) throw new Error(`${SCORE}: ${r.status}`); return r.arrayBuffer(); }));
    await s.seedFrom(g, { trainer: { mipComp: false } });
    const test = await s.evalTestPsnr();
    Object.assign(R, { splats: g.n, psnrTest: test ? +test.psnr.toFixed(2) : null, testFrames: test ? test.frames.length : 0, worstTest: test ? +Math.min(...test.frames.map(f => f.psnr)).toFixed(2) : null });
    window.benchResult = R; $('result').textContent = JSON.stringify(R, null, 1);
    say(`Scored: ${R.psnrTest} dB on ${R.testFrames} held-out frames`, 'ok'); s.dispose(); return;
  }
  // noise=1: noise infill under a room's floor (js/noise.js), as the app does for rooms
  let noise = null;
  if (q.get('noise') === '1') { const { floorNoise } = await import('../js/noise.js?v=1'); noise = floorNoise(s.recon.cams, s.recon.points); say(noise ? noise.note : 'noise: no floor and ceiling found'); }
  await s.seed(noise ? { appendGaussians: { ...noise, note: 'noise under the floor' } } : {});
  if (noise) { const { attachNoise } = await import('../js/noise.js?v=1'); attachNoise(s.trainer, s._appendedSeed.from, noise.data, { horizon: ITERS }); }
  if (q.get('air')) { const { shape, air } = await fetch(`_bench/${IMAGES}/${q.get('air')}.json`).then(r => r.json()), { inAir } = await import('../js/houseair.js?v=2'); let kill = inAir({ ...air, shown: air.shown && Object.values(air.shown), air: Uint8Array.from(atob(air.air), c => c.charCodeAt(0)) }, shape);
    if (q.get('behind') === '1') { const { behindWalls, shownBehind } = await import('../js/houseair.js?v=2'), D = new Map(s.frames.map(f => [f.name, f.depth])), j = await fetch(`_bench/${IMAGES}/cameras.json`).then(r => r.json()), was = kill, b = behindWalls(shownBehind(j.cameras.filter(c => D.get(c.image)).map(c => { const d = D.get(c.image); return { R: c.R_w2c_rowmajor, t: c.t_w2c, w: d.w, h: d.h, fx: c.fx * d.w / c.width, fy: c.fy * d.h / c.height, cx: c.cx * d.w / c.width, cy: c.cy * d.h / c.height, depth: d.d }; }), shape), shape); kill = (x, y, z) => was(x, y, z) || b(x, y, z); }
    s.trainer.hullKill = kill; log('· air kept clear, as the app does in a house'); } // a house's empty air (js/houseair.js), saved with the set
  const metas = s.trainer.camMeta, canvas = document.createElement('canvas');
  canvas.width = metas[0].w; canvas.height = metas[0].h;
  $('stage').prepend(canvas); s.view.attach(canvas);
  window.labOrbit = mountOrbit($('stage'), s.view, metas, { w: canvas.width, h: canvas.height });
  s.start();
  const end = await done; mark('trained');

  const test = await s.evalTestPsnr();
  if (test && (HEAD || APPFLOW)) { // full frames and head crops scored apart, so psnrTest stays comparable with runs that have no crops
    const isCrop = f => /-head\.jpg$/.test(s.frames[f.imgIdx].name), avg = a => a.length ? a.reduce((x, f) => x + f.psnr, 0) / a.length : null;
    const crops = test.frames.filter(isCrop), whole = test.frames.filter(f => !isCrop(f));
    R.psnrHead = crops.length ? +avg(crops).toFixed(2) : null; R.headTestFrames = crops.length;
    test.frames = whole; test.psnr = avg(whole);
  }
  // refine=1: each held-out picture again after its own camera is fitted to the splat (150 steps): a big gain means cameras are the limit, not training
  if (test && q.get('refine') === '1') { R.fitPer = []; for (const f of test.frames) R.fitPer.push([s.frames[f.imgIdx].name, +(await s.trainer.evalCamPsnr(f.cam)).toFixed(2), +(await s.trainer.evalCamPsnrRefined(f.cam, 150)).toFixed(2)]); const m = k => +(R.fitPer.reduce((a, x) => a + x[k], 0) / R.fitPer.length).toFixed(2); R.asPlaced = m(1); R.fitted = m(2); }
  // how close to the video, out of 100: the likeness (SSIM) of held-out pictures at 640 px; likeWorst is the mean of the worst tenth
  // likeTrain: the same for 1 in 8 of the pictures it was trained on: what is missing even there is the splat's own softness, the rest of the gap is places it got wrong
  if (test) { const { sameSize, drawing, photo } = await import('../js/ruler.js?v=1'), t = s.trainer, like = async c => { const m = t.camMeta[c]; await t.evalCamPsnr(c); const r = sameSize(await drawing(t, m), await photo(t, m), m.w, m.h, 640); return r && [s.frames[m.imgIdx].name, +(100 * r.ssim).toFixed(1)]; }; R.likePer = []; for (const f of test.frames) { const r = await like(f.cam); if (r) R.likePer.push(r); }
    const out = new Set(test.frames.map(f => f.cam)), own = []; for (let c = 0; c < t.camMeta.length; c += 8) if (!out.has(c)) { const r = await like(c); if (r) own.push(r[1]); } if (own.length) R.likeTrain = +(own.reduce((x, y) => x + y, 0) / own.length).toFixed(1);
    const v = R.likePer.map(x => x[1]).sort((x, y) => x - y), avg = a => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1); if (v.length) { R.like = avg(v); R.likeWorst = avg(v.slice(0, Math.ceil(v.length / 10))); } }
  Object.assign(R, {
    placedPct: Math.round(100 * R.registered / R.frames), splats: end.splats,
    testPer: test ? test.frames.map(f => [s.frames?.[f.imgIdx]?.name, +f.psnr.toFixed(2)]) : null, // each held-out frame's score, to compare runs on a subset
    psnrTrain: +(last.psnrTrain ?? NaN).toFixed(2),
    psnrTest: test ? +test.psnr.toFixed(2) : null, testFrames: test ? test.frames.length : 0,
    worstTest: test ? +Math.min(...test.frames.map(f => f.psnr)).toFixed(2) : null,
    // the walk's own test frames only (close-ups out), to compare with a video trimmed to its walk
    psnrTestWalk: test && R.walk ? (fs => fs.length ? +(fs.reduce((x, f) => x + f.psnr, 0) / fs.length).toFixed(2) : null)(test.frames.filter(f => walkKeep[f.cam])) : null,
    secPick: +(R.times.picked - R.times.start).toFixed(1), secSolve: +(R.times.solved - R.times.picked).toFixed(1),
    secTrain: +(R.times.trained - R.times.solved).toFixed(1),
  });
  if (SAVE) { // keep the splat as a local job (dev server only), to view or copy out: /api/jobs/<id>/splat.ply
    const { compressPlyBlob } = await import('/js/ply-compress.js?v=3'), { cameraView } = await import('./orbit.js');
    let raw = await s.exportPlyBlob();
    if (ISOLATE) {
      const { isolatePly } = await import('/js/isolate.js'), box = isoBox;
      R.isolate = box ? { floor: box.floor != null ? +(box.floor / box.reach).toFixed(3) : null, r: +(box.r / box.reach).toFixed(2), top: +(box.top / box.reach).toFixed(2) } : 'no box';
      if (box) { const o = await isolatePly(raw, box); raw = o.blob; R.isolate.kept = `${o.kept} of ${o.of}`; }
    }
    const ply = await compressPlyBlob(raw);
    const api = (p, init) => fetch(`/api/jobs${p}`, init).then(r => r.json());
    const n = LIMITS.min; // the API takes a job of at least this many frames, all sent, before it takes a splat
    const job = await api('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: SAVE, kind: 'video', frames: n }) });
    if (!job.id) throw new Error(`save: ${job.error}`);
    for (let i = 0; i < n; i++) await fetch(`/api/jobs/${job.id}/frames/${i}`, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: frames[i].source || frames[i] });
    const { token, error } = await api(`/${job.id}/submit`, { method: 'POST', body: JSON.stringify({ phone: true }) });
    if (!token) throw new Error(`save: ${error}`);
    const put = (p, body) => fetch(`/api/jobs/${job.id}/${p}`, { method: 'PUT', body, headers: { 'x-phone-token': token } });
    await put('view.json', JSON.stringify(cameraView(metas)));
    await put('splat.ply', ply);
    R.saved = { id: job.id, mb: +(ply.size / 1048576).toFixed(1) };
  }
  window.benchResult = R;
  $('result').textContent = JSON.stringify(R, null, 1);
  say(`Done: ${R.registered}/${R.frames} placed, test PSNR ${R.psnrTest} dB`, 'ok');
}

run().catch(e => { R.error = e.message; window.benchResult = R; say(`Failed: ${e.message}`, 'bad'); log(`ERROR ${e.stack || e.message}`); });
