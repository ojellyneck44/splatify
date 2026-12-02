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
import { mountOrbit } from './orbit.js';

const q = new URLSearchParams(location.search);
const SET = q.get('set') || 'normal', PICK = q.get('pick') || 'ours';
const ITERS = +q.get('iters') || 3000, MAX_FRAMES = +q.get('frames') || 80, EVAL_EVERY = 8;
const SOLVE = q.get('solve') || 'quick'; // Splat.js solve tier: quick (phone default) | standard
const LEAN = q.get('lean') !== '0';       // the lab's iPhone memory settings (default) or Splat.js's desktop defaults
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
const ISOLATE = q.get('isolate') === '1';   // keep only the object (js/isolate.js) in the saved splat
const INIT = +q.get('init') || 60000;      // splats to start from (the app's phone setting is 60,000)
const focalPrior = ses => FOCAL ? { focalPrior: FOCAL * Math.max(ses.frames[0].fw, ses.frames[0].fh) } : {};
const DEBLUR = q.get('deblur') === '1';     // second-pass motion-blur filter (js/deblur.js) on the sharp picker's picks
const DIM = q.has('dim') ? +q.get('dim') : null;          // training size (long side, px); default 720 lean, 960 not
let walkKeep = [];
const TRIM = q.get('trim') === '1'; // pick up to 150, solve 80 of them, keep the walk's span (js/walk.js walkSpan), solve again on up to 80 of it
const WALK = q.has('walk') ? +q.get('walk') : 0;     // train only on the walk around: cameras at least this share of the median distance (js/walk.js), e.g. 0.6
const TRAINER = q.has('trainer') ? JSON.parse(q.get('trainer')) : {}; // any Splat.js trainer options, e.g. {"needleReg":0.1}       // the app before 2026-11-30: sharp picker up to 150, then evenly down to the cap
const $ = id => document.getElementById(id);
const t0 = performance.now(), secs = () => +((performance.now() - t0) / 1000).toFixed(1);
const R = { walk: WALK, deblur: DEBLUR, dim: DIM, trainer: TRAINER, set: SET, pick: PICK, solve: SOLVE, lean: LEAN, dist: DIST, exp: EXP, camopt: CAMOPT, overlap: OVERLAP, outlier: OUTLIER, boost: BOOST, thin: THIN, iters: ITERS, maxFrames: MAX_FRAMES, times: {} };
window.benchResult = null;

const log = m => { $('log').textContent += `[${secs()}s] ${m}\n`; };
const say = (m, cls = '') => { $('status').textContent = m; $('status').className = cls; };
const mark = k => { R.times[k] = secs(); };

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
  R.video = { w: r.videoW, h: r.videoH, fps: r.fps, scanned: r.sampled, engine: r.engine, picked: r.frames.length };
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
  R.frames = frames.length; mark('picked');
  log(`picked ${frames.length} frames`);

  // The lab's phone settings, plus every 8th frame held out of training to score the splat on views it never saw.
  const evenly = (n, k) => (n <= k ? [...Array(n).keys()] : Array.from({ length: k }, (_, i) => Math.round(i * (n - 1) / (k - 1))));
  if (TRIM) {
    const all = frames, idx = evenly(all.length, 80);
    const probe = createSession({ sfm: { ...solveTierOpts(SOLVE), workers: 3, uiYield: true }, lowMem: true, frames: { trainMaxDim: 720 } });
    probe.on('stage', e => say(`first solve: ${e.stage} ${e.total ? `${e.done} / ${e.total}` : ''}`));
    await probe.load(idx.map(i => all[i]));
    const r0 = await probe.solve(focalPrior(probe)); probe.dispose();
    const span = walkSpan(r0.cams);
    R.trim = { first: `${r0.cams.length} / ${idx.length}`, span: span && [all[idx[span[0]]].t, all[idx[span[1]]].t].map(t => +(+t).toFixed(1)) };
    if (span) { const sub = all.slice(idx[span[0]], idx[span[1]] + 1); frames = evenly(sub.length, 80).map(i => sub[i]); }
    else frames = idx.map(i => all[i]);
    R.frames = frames.length; mark('trimmed');
    log(`trim: first solve placed ${R.trim.first}; ${span ? `kept ${R.trim.span[0]}-${R.trim.span[1]} s, ${frames.length} frames` : 'kept the whole video'}`);
  }
  const s = createSession({
    maxIters: ITERS, evalSplit: EVAL_EVERY, holdout: -1,
    sfm: { ...solveTierOpts(SOLVE), workers: 3, uiYield: true, ...(PEAK != null ? { siftPeak: PEAK } : {}), ...(DIST ? {} : { refineDistortion: false }), ...(ASPECT ? {} : { refineAspect: false }) },
    ...(LEAN ? { initTarget: INIT, lowMem: true, frames: { trainMaxDim: DIM || 720 } } : { frames: { trainMaxDim: DIM || 960 } }),
    trainer: { ...(LEAN ? { maxSplats: 250000, shDeg: 1 } : {}), ...(EXP ? { expComp: true } : {}), ...(CAMOPT ? { camOpt: true } : {}), ...TRAINER },
  });
  s.on('log', m => log(`· ${m}`));
  s.on('stage', e => say(`${e.stage} ${e.total ? `${e.done} / ${e.total}` : ''}`));
  let last = {};
  s.on('metrics', m => { last = m; say(`train ${m.iter} / ${ITERS} · ${m.splats} splats · ${m.itersPerSec?.toFixed(0)} it/s`); });
  const done = new Promise((res, rej) => s.on('event', e => {
    if (e.kind === 'train-complete') res(e);
    if (e.kind === 'device-lost') rej(new Error('GPU device lost'));
  }));

  await s.load(frames); mark('decoded');
  let recon;
  if (KNOWN) { const j = await fetch(`_bench/${IMAGES}/cameras.json`).then(r => r.json()); recon = s.useKnownCameras(parseCameras(j), { points: j.points }); }
  else recon = await s.solve(focalPrior(s));
  mark('solved');
  R.registered = recon.cams.length; R.points = recon.points.length; R.rms = +(recon.rmsBA ?? NaN).toFixed(3);
  log(`solve: ${R.registered} / ${R.frames} placed, ${R.points} points`);
  if (SOLVE_ONLY) {
    Object.assign(R, { peak: PEAK, placedPct: Math.round(100 * R.registered / R.frames), secSolve: +(R.times.solved - R.times.picked).toFixed(1) });
    window.benchResult = R; $('result').textContent = JSON.stringify(R, null, 1);
    say(`Solved: ${R.registered}/${R.frames} placed`, 'ok'); s.dispose(); return;
  }
  if (WALK) {
    const w = walkAround(recon.cams, { near: WALK }); walkKeep = w.keep; R.walkRun = w.run;
    s.opts.lossCams = (c, i) => w.keep[i];
    R.walk = { near: WALK, dropped: w.dropped, of: recon.cams.length, dist: w.dist.map(d => +(d / w.median).toFixed(2)) };
    log(`walk: ${w.dropped} of ${recon.cams.length} cameras out of the loss (closer than ${WALK} or further than 1.8 x the median)`);
  }
  await s.seed();
  const metas = s.trainer.camMeta, canvas = document.createElement('canvas');
  canvas.width = metas[0].w; canvas.height = metas[0].h;
  $('stage').prepend(canvas); s.view.attach(canvas);
  window.labOrbit = mountOrbit($('stage'), s.view, metas, { w: canvas.width, h: canvas.height });
  s.start();
  const end = await done; mark('trained');

  const test = await s.evalTestPsnr();
  Object.assign(R, {
    placedPct: Math.round(100 * R.registered / R.frames), splats: end.splats,
    psnrTrain: +(last.psnrTrain ?? NaN).toFixed(2),
    psnrTest: test ? +test.psnr.toFixed(2) : null, testFrames: test ? test.frames.length : 0,
    worstTest: test ? +Math.min(...test.frames.map(f => f.psnr)).toFixed(2) : null,
    // the walk's own test frames only (close-ups out), to compare with a video trimmed to its walk
    psnrTestWalk: test && R.walk ? (fs => fs.length ? +(fs.reduce((x, f) => x + f.psnr, 0) / fs.length).toFixed(2) : null)(test.frames.filter(f => walkKeep[f.cam])) : null,
    secPick: +(R.times.picked - R.times.start).toFixed(1), secSolve: +(R.times.solved - R.times.picked).toFixed(1),
    secTrain: +(R.times.trained - R.times.solved).toFixed(1),
  });
  if (SAVE) { // keep the splat as a local job (dev server only), to view or copy out: /api/jobs/<id>/splat.ply
    const { compressPlyBlob } = await import('/js/ply-compress.js?v=2'), { cameraView } = await import('./orbit.js');
    let raw = await s.exportPlyBlob();
    if (ISOLATE) {
      const { isolationBox, isolatePly } = await import('/js/isolate.js'), box = isolationBox(recon.cams, recon.points.map(p => p.X));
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
