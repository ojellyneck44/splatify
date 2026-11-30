// Phone-only test: Splat.js solves the cameras and trains the splat in this tab, on WebGPU. No upload.
// Settings are chosen to match the Mac pipeline (7,000 steps) at a phone-friendly size.
import { createSession, solveTierOpts, extractSharpFrames } from '/vendor/splatjs-a84620c/index.js';
import { openVideo, videoFrames } from '/js/frames.js';
import { mountOrbit } from './orbit.js';

const MAX_ITERS = +new URLSearchParams(location.search).get('iters') || 7000, TRAIN_MAX_DIM = 960;
const PHONE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const PHONE_MAX_FRAMES = 80;
const $ = id => document.getElementById(id);
const status = $('status'), logEl = $('log');
const t0 = performance.now(), marks = {};
let session = null, wake = null;
// The screen wake lock has to be asked for while the tap that picked the file still counts as a user gesture, not
// after the frames are cut.
let wakePending = Promise.resolve(null);
const askWake = () => { wakePending = navigator.wakeLock?.request('screen').catch(() => null) ?? Promise.resolve(null); };

const secs = () => ((performance.now() - t0) / 1000).toFixed(1);
function log(m) { logEl.textContent += `[${secs()}s] ${m}\n`; logEl.scrollTop = logEl.scrollHeight; }
function say(m, cls = '') { status.textContent = m; status.className = cls; }
function mark(name) { marks[name] = +secs(); }

log(`device: ${navigator.userAgent}`);
log(`screen: ${screen.width}x${screen.height} @${devicePixelRatio}x, cores: ${navigator.hardwareConcurrency ?? '?'}, memory: ${navigator.deviceMemory ?? '?'} GB`);
if (!navigator.gpu) { say('No WebGPU in this browser. This test needs it.', 'bad'); log('navigator.gpu is missing'); }
else navigator.gpu.requestAdapter().then(a => {
  if (!a) return log('WebGPU adapter: none');
  const i = a.info || {};
  log(`WebGPU adapter: ${[i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' / ') || 'unnamed'}`);
  log(`maxBufferSize: ${(a.limits.maxBufferSize / 2 ** 20) | 0} MB, maxStorageBuffer: ${(a.limits.maxStorageBufferBindingSize / 2 ** 20) | 0} MB`);
}).catch(e => log(`requestAdapter failed: ${e.message}`));

addEventListener('error', e => fail(e.error || e.message));
addEventListener('unhandledrejection', e => fail(e.reason));
document.addEventListener('visibilitychange', async () => {
  log(`tab ${document.visibilityState}`);
  if (document.visibilityState === 'visible' && session && !wake) wake = await navigator.wakeLock?.request('screen').catch(() => null);
});

function fail(err) {
  const m = err?.message || String(err);
  say(`Failed: ${m}`, 'bad');
  log(`ERROR ${m}${err?.stack ? '\n' + err.stack : ''}`);
}

// Frames from a video. The default is Splat.js's picker: it decodes every frame, scores sharpness and camera motion,
// and keeps the sharpest frame each time the camera has moved enough, so fast stretches get more frames and blurry
// ones are skipped. On the benchmark videos it placed 99% / 64% / 57% of frames (normal / shaky / dark) against
// 21% / 18% / 0% for even 2.5-a-second sampling (test/BENCHMARK.md). ?pick=even keeps the old sampler for comparison.
async function fromVideo(file) {
  if (new URLSearchParams(location.search).get('pick') === 'even') return evenFrames(file);
  say('Picking the sharpest frames…');
  const r = await extractSharpFrames(file, {
    maxFrames: PHONE_MAX_FRAMES,
    log: m => log(`· ${m}`),
    onProgress: e => say(`${e.stage === 'scan' ? 'Scanning the video' : 'Saving frames'} ${e.done} / ${e.total}`),
  });
  log(`video: ${r.duration.toFixed(1)} s, ${r.videoW}x${r.videoH}, ${(file.size / 2 ** 20).toFixed(1)} MB, ${r.sampled} frames scanned (${r.engine}) → ${r.frames.length} picked`);
  return r.frames;
}

async function evenFrames(file) {
  say('Cutting frames from the video…');
  const v = await openVideo(file);
  if (PHONE) v.count = Math.min(v.count, PHONE_MAX_FRAMES);
  log(`video: ${v.duration.toFixed(1)} s, ${v.video.videoWidth}x${v.video.videoHeight}, ${(file.size / 2 ** 20).toFixed(1)} MB → ${v.count} frames, evenly spaced`);
  const files = []; let i = 0;
  for await (const jpg of videoFrames(v)) {
    files.push(new File([jpg], `frame-${String(i).padStart(3, '0')}.jpg`, { type: 'image/jpeg', lastModified: i }));
    say(`Cutting frames ${++i} / ${v.count}`);
  }
  v.close();
  return files;
}

async function run(files) {
  $('video').disabled = $('photos').disabled = true;
  wake = await wakePending;
  log(`wake lock: ${wake ? 'on' : 'not available, keep the screen on yourself'}`);

  // iPhones: iOS kills the tab for memory long before the GPU is the limit, so use Splat.js's own phone settings
  // (lowMem frees each stage's buffers, fewer SIFT workers) plus a smaller training size, a splat ceiling and
  // degree-1 colour instead of degree 3. ?phone=1 forces them on a desktop for testing.
  const lean = PHONE || new URLSearchParams(location.search).has('phone');
  log(`settings: ${lean ? 'phone' : 'desktop'} (train ${lean ? 720 : TRAIN_MAX_DIM}px, ${MAX_ITERS} steps)`);
  session = createSession({
    maxIters: MAX_ITERS,
    initTarget: 60000,
    ...(lean ? { lowMem: true } : {}),
    // 'standard' solve: on the normal benchmark video it placed 67/68 frames against 57/68 for 'quick', for ~30% more
    // solve time.
    sfm: { ...solveTierOpts('standard'), ...(lean ? { workers: 3, uiYield: true } : {}) },
    frames: { trainMaxDim: lean ? 720 : TRAIN_MAX_DIM },
    trainer: lean ? { maxSplats: 250000, shDeg: 1 } : {},
  });
  session.on('log', m => log(`· ${m}`));
  let lastStage = '';
  session.on('stage', e => {
    if (e.stage !== lastStage) { log(`stage ${e.stage}`); mark(e.stage); lastStage = e.stage; }
    const n = e.total ? ` ${e.done} / ${e.total}` : '';
    const label = { decode: 'Reading frames', features: 'Finding features', matching: 'Matching frames', focal: 'Solving cameras',
      pass: 'Solving cameras', register: 'Solving cameras', solved: 'Cameras solved', seed: 'Placing splats', train: 'Training' }[e.stage];
    say(`${label || e.stage}${n}`);
  });
  let lastMetric = 0;
  session.on('metrics', m => {
    say(`Training ${m.iter} / ${MAX_ITERS} · ${m.splats.toLocaleString()} splats · ${m.itersPerSec?.toFixed(1) ?? '?'} steps/s`);
    if (m.iter - lastMetric >= 500 || m.iter >= MAX_ITERS) { lastMetric = m.iter; log(`iter ${m.iter}, splats ${m.splats}, ${m.itersPerSec?.toFixed(1)} it/s, psnr ${m.psnrTrain?.toFixed?.(2) ?? '-'}`); }
  });
  session.on('event', e => {
    if (e.kind === 'train-complete') {
      mark('done');
      say(`Done: ${e.iter} steps, ${e.splats.toLocaleString()} splats in ${secs()} s. Drag to turn, pinch to zoom, double-tap to reset.`, 'ok');
      log(`DONE iter ${e.iter}, splats ${e.splats}, timings ${JSON.stringify(marks)}`);
      $('stop').disabled = true; $('save').disabled = false;
      wake?.release(); wake = null;
    } else if (e.kind === 'device-lost') log(`lost at step ${e.iter}, tab was ${document.visibilityState}`), fail(new Error('The phone took the GPU back (tab went to the background or ran out of memory).'));
    else log(`event ${e.kind}`);
  });

  log(`input: ${files.length} images, ${(files.reduce((s, f) => s + f.size, 0) / 2 ** 20).toFixed(1)} MB`);
  mark('start');
  await session.load(files);
  await session.solve();
  const r = session.recon;
  if (r) log(`solve: ${r.cams?.length ?? r.cameras?.length ?? '?'} cameras registered of ${files.length}, ${r.points?.length ?? r.points?.n ?? '?'} points`);
  await session.seed();
  // A free orbit around what was filmed. The canvas keeps the training frames' shape and size (the view's GPU buffers
  // are sized for those), and starts at the first placed camera.
  const metas = session.trainer.camMeta, canvas = document.createElement('canvas');
  canvas.width = metas[0].w; canvas.height = metas[0].h;
  canvas.style.objectFit = 'contain';
  $('stage').prepend(canvas);
  session.view.attach(canvas);
  const orbit = mountOrbit($('stage'), session.view, metas, { w: canvas.width, h: canvas.height });
  log(`orbit: ${metas.length} cameras, distance ${orbit.home.dist.toFixed(2)}, filmed ${(orbit.home.el * 180 / Math.PI).toFixed(0)}° above the subject`);
  window.labOrbit = orbit; // for poking at the view from the console
  $('stop').disabled = false;
  session.start();
}

$('video').onchange = e => { askWake(); const f = e.target.files[0]; if (f) fromVideo(f).then(run).catch(fail); };
$('photos').onchange = e => {
  askWake();
  const fs = [...e.target.files];
  if (fs.length < 20) return say('Pick at least 20 photos, taken walking around the subject.', 'bad');
  run(fs.slice(0, PHONE ? PHONE_MAX_FRAMES : 150)).catch(fail);
};
// Desktop testing without a file picker: /lab/?scene=48 loads the synthetic frames from test/make-scene.mjs.
const scene = new URLSearchParams(location.search).get('scene');
if (scene) Promise.all(Array.from({ length: +scene }, (_, i) => {
  const name = `${String(i).padStart(4, '0')}.jpg`;
  return fetch(`_scene/${name}`).then(r => r.blob()).then(b => new File([b], name, { type: 'image/jpeg', lastModified: i }));
})).then(run).catch(fail);
// ...and /lab/?bench=normal|motion|dark runs a benchmark video (git-ignored, local only) through the real video path.
const benchSet = new URLSearchParams(location.search).get('bench');
if (benchSet) fetch(`_bench/${benchSet}.mov`).then(r => r.blob())
  .then(b => fromVideo(new File([b], `${benchSet}.mov`, { type: 'video/quicktime' }))).then(run).catch(fail);

$('stop').onclick =() => session?.finish();
$('save').onclick = async () => {
  const blob = await session.exportPlyBlob();
  log(`ply: ${(blob.size / 2 ** 20).toFixed(1)} MB`);
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'splat.ply' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(logEl.textContent); $('copy').textContent = 'Copied'; }
  catch { getSelection().selectAllChildren(logEl); $('copy').textContent = 'Selected, copy it'; }
};
