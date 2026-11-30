#!/usr/bin/env node
// splattle Mac worker: checks in with the API every 15 s, takes one job at a time, and turns its frames into a splat.
// Pipeline: COLMAP (features → matches → global mapper → undistort) → Brush (training, Metal) → splat-transform (.sog).
// Runs as a launchd agent (see install.sh). Heavy steps run at utility QoS and half the cores, so the Mac stays usable.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync, createWriteStream } from 'node:fs';
import { homedir, availableParallelism } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameraView } from './view.mjs';
import { decide } from './policy.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SUPPORT = join(homedir(), 'Library/Application Support/Splatlet');
const WORK = join(homedir(), 'Library/Caches/Splatlet');
const CONFIG = join(SUPPORT, 'config.json');
const CURRENT = join(SUPPORT, 'current.json');
const cfg = JSON.parse(readFileSync(CONFIG, 'utf8'));
const API = (process.env.SPLATLET_API || cfg.api).replace(/\/$/, '');
const TOKEN = process.env.SPLATLET_TOKEN || cfg.token;
const BRUSH = join(SUPPORT, 'bin/brush_app');
const SPLAT_TRANSFORM = join(HERE, '../node_modules/.bin/splat-transform');
const THREADS = String(Math.max(2, Math.floor(availableParallelism() / 2)));
const STEPS = 7000;
const POLL_MS = 15_000;

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const r = await fetch(`${API}/api/worker/${path}`, { method, body, headers: { authorization: `Bearer ${TOKEN}`, ...headers } });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r;
}
// If the person deletes the splat mid-run, the API answers 404: stop the running tool and drop the job.
let cancelled = false, child = null;
const report = (id, u) => api(`jobs/${id}`, { method: 'POST', body: JSON.stringify(u), headers: { 'content-type': 'application/json' } })
  .catch(e => { log('report failed', e.message); if (/: 404 /.test(e.message)) { cancelled = true; child?.kill('SIGTERM'); } });

// ── Power, heat and sleep ──
function power() {
  const out = execFileSync('/usr/bin/pmset', ['-g', 'batt'], { encoding: 'utf8' });
  const pct = Number((out.match(/(\d+)%/) || [])[1] ?? 100);
  return { power: out.includes("'AC Power'") ? 'ac' : 'battery', battery: pct };
}
function hot() {
  try { const m = execFileSync('/usr/bin/pmset', ['-g', 'therm'], { encoding: 'utf8' }).match(/CPU_Speed_Limit\s*=\s*(\d+)/); return m && +m[1] < 100; }
  catch { return false; }
}
// Seconds since the last keyboard, mouse or trackpad input. A closed lid means no input, so this keeps growing.
function idleSeconds() {
  try { return Number(execFileSync('/usr/sbin/ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { encoding: 'utf8' }).match(/"HIDIdleTime" = (\d+)/)[1]) / 1e9; }
  catch { return 0; }
}
function lidClosed() {
  try { return /"AppleClamshellState" = Yes/.test(execFileSync('/usr/sbin/ioreg', ['-r', '-k', 'AppleClamshellState', '-d', '1'], { encoding: 'utf8' })); }
  catch { return false; }
}
// With lid-closed.sh installed, the worker turns macOS's lid-closed sleep off while policy.mjs says to stay awake,
// and back on when it says to sleep. It must already be off before the lid closes, because the Mac sleeps the moment it does.
let noSleep = null;
function setAwake(on) {
  if (noSleep === on) return;
  try { execFileSync('/usr/bin/sudo', ['-n', '/usr/bin/pmset', '-a', 'disablesleep', on ? '1' : '0'], { stdio: 'ignore' }); log('stay awake with lid closed:', on); }
  catch { /* helper not installed: normal macOS sleep */ }
  noSleep = on;
  // Lid already shut and it's time to rest: sleep now rather than waiting for macOS to notice.
  if (!on && lidClosed()) { log('sleeping now'); try { execFileSync('/usr/bin/pmset', ['sleepnow'], { stdio: 'ignore' }); } catch {} }
}

// ── Running tools ──
function run(cmd, args, { cwd, logFile }) {
  return new Promise((resolve, reject) => {
    if (cancelled) return reject(new Error('cancelled'));
    // taskpolicy -c utility: lower CPU/GPU/IO priority so whatever you're doing on the Mac comes first.
    const p = child = spawn('/usr/sbin/taskpolicy', ['-c', 'utility', cmd, ...args], { cwd });
    const out = createWriteStream(logFile, { flags: 'a' });
    p.stdout.pipe(out); p.stderr.pipe(out);
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve() : reject(new Error(`${cmd.split('/').pop()} exited ${code}`)));
  });
}
const colmap = (args, o) => run('/opt/homebrew/bin/colmap', args, o);

class Friendly extends Error {}

async function processJob(job) {
  const id = job.id, dir = join(WORK, id), images = join(dir, 'images'), logFile = join(dir, 'log.txt');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(images, { recursive: true });
  writeFileSync(CURRENT, JSON.stringify(job));
  cancelled = false;
  const caf = spawn('/usr/bin/caffeinate', ['-i']); // no idle sleep mid-job
  const t0 = Date.now();
  try {
    await report(id, { stage: 'download', progress: 0, eta: estimate(job, 'download') });
    let done = 0;
    const next = { i: 0 };
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next.i < job.frames) {
        const i = next.i++;
        const r = await api(`jobs/${id}/frames/${i}`);
        writeFileSync(join(images, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(await r.arrayBuffer()));
        done++;
      }
    }));

    const db = join(dir, 'db.db'), sparse = join(dir, 'sparse'), und = join(dir, 'und');
    await report(id, { stage: 'cameras', progress: 0.05, eta: estimate(job, 'cameras') });
    await colmap(['feature_extractor', '--database_path', db, '--image_path', images, '--ImageReader.single_camera', '1', '--ImageReader.camera_model', 'SIMPLE_RADIAL',
      '--FeatureExtraction.use_gpu', '0', '--FeatureExtraction.num_threads', THREADS, '--FeatureExtraction.max_image_size', '1600', '--SiftExtraction.max_num_features', '4096'], { logFile });
    await report(id, { stage: 'cameras', progress: 0.12 });
    const matcher = job.kind === 'video'
      ? ['sequential_matcher', '--SequentialMatching.overlap', '15', '--SequentialMatching.quadratic_overlap', '1']
      : ['exhaustive_matcher'];
    await colmap([...matcher, '--database_path', db, '--FeatureMatching.use_gpu', '0', '--FeatureMatching.num_threads', THREADS], { logFile });
    await report(id, { stage: 'cameras', progress: 0.2 });
    mkdirSync(sparse);
    await colmap(['global_mapper', '--database_path', db, '--image_path', images, '--output_path', sparse, '--GlobalMapper.num_threads', THREADS], { logFile });
    const model = biggestModel(sparse);
    if (!model) throw new Friendly("Couldn't work out where the camera was. Move slower, keep more of the scene in view, and avoid plain walls.");
    await colmap(['image_undistorter', '--image_path', images, '--input_path', model, '--output_path', und, '--output_type', 'COLMAP'], { logFile });
    await colmap(['model_converter', '--input_path', join(und, 'sparse'), '--output_path', join(und, 'sparse'), '--output_type', 'TXT'], { logFile });
    const view = cameraView(readFileSync(join(und, 'sparse/images.txt'), 'utf8'));
    if (view.registered < Math.max(15, job.frames * 0.5))
      throw new Friendly(`Only ${view.registered} of ${job.frames} frames lined up. Move slower and keep the subject in frame the whole time.`);

    await report(id, { stage: 'training', progress: 0.25, eta: estimate(job, 'training'), detail: `${view.registered} of ${job.frames} frames placed` });
    const out = join(dir, 'out');
    mkdirSync(out);
    const tTrain = Date.now(), expect = (cfg.secPerStep || 0.032) * STEPS * 1000;
    const tick = setInterval(() => {
      const f = Math.min(0.95, (Date.now() - tTrain) / expect);
      report(id, { progress: 0.25 + f * 0.65, eta: Math.max(5, Math.round((expect - (Date.now() - tTrain)) / 1000) + 10) });
    }, 5000);
    try {
      await run(BRUSH, [und, '--total-steps', String(STEPS), '--max-resolution', '1280', '--export-every', String(STEPS), '--export-path', out, '--export-name', 'splat.ply', '--eval-every', '1000000'], { logFile, cwd: SUPPORT }); // Brush keeps its GPU autotune cache in cwd
    } finally { clearInterval(tick); }
    cfg.secPerStep = (Date.now() - tTrain) / 1000 / STEPS; // learn this Mac's speed for the next ETA
    writeFileSync(CONFIG, JSON.stringify(cfg, null, 2));

    await report(id, { stage: 'packing', progress: 0.93, eta: 15 });
    const sog = join(out, 'splat.sog');
    await run(SPLAT_TRANSFORM, ['-w', join(out, 'splat.ply'), sog], { logFile });
    await api(`jobs/${id}/view.json`, { method: 'PUT', body: JSON.stringify(view), headers: { 'content-type': 'application/json' } });
    const bytes = readFileSync(sog);
    await api(`jobs/${id}/splat.sog`, { method: 'PUT', body: bytes, headers: { 'content-length': String(bytes.length) } });
    log(`job ${id} ready in ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) {
    if (cancelled) { log(`job ${id} was deleted; stopped`); return; }
    log(`job ${id} failed:`, e.message);
    const tail = existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n').slice(-6).join('\n') : '';
    await report(id, { status: 'failed', stage: 'failed', error: e instanceof Friendly ? e.message : 'The Mac hit a problem making this splat. Try again with a slower, steadier video.', detail: tail.slice(-600) });
  } finally {
    caf.kill();
    if (!process.env.SPLATLET_KEEP) rmSync(dir, { recursive: true, force: true }); // SPLATLET_KEEP=1 keeps the work folder for debugging
    rmSync(CURRENT, { force: true });
  }
}

function biggestModel(sparse) {
  const models = existsSync(sparse) ? readdirSync(sparse).map(d => join(sparse, d)).filter(d => existsSync(join(d, 'images.bin'))) : [];
  return models.sort((a, b) => statSync(join(b, 'images.bin')).size - statSync(join(a, 'images.bin')).size)[0];
}

// Rough seconds left for each stage on this Mac, shown to the person waiting.
function estimate(job, stage) {
  const train = Math.round((cfg.secPerStep || 0.032) * STEPS), cams = Math.round(job.frames * (job.kind === 'video' ? 0.4 : 1.2));
  return { download: 10 + cams + train + 20, cameras: cams + train + 20, training: train + 20 }[stage];
}

// ── Main loop ──
log(`splattle worker: ${API}, ${THREADS} threads`);
mkdirSync(WORK, { recursive: true });
if (existsSync(CURRENT)) { // the Mac restarted mid-job: start that job again
  const job = JSON.parse(readFileSync(CURRENT, 'utf8'));
  log('resuming', job.id);
  await processJob(job);
}
for (;;) {
  try {
    const p = power(), { awake, accepting, reason } = decide({ ...p, hot: hot(), idleS: idleSeconds() });
    const r = await api('heartbeat', { method: 'POST', body: JSON.stringify({ ...p, accepting, busy: false, reason }), headers: { 'content-type': 'application/json' } });
    setAwake(awake); // after the heartbeat, so the site hears why before the Mac goes to sleep
    const { job } = await r.json();
    if (job) {
      log('claimed', job.id, job.name, job.frames, 'frames');
      const beat = setInterval(() => api('heartbeat', { method: 'POST', body: JSON.stringify({ ...power(), accepting: false, busy: true }), headers: { 'content-type': 'application/json' } }).catch(() => {}), POLL_MS);
      try { await processJob(job); } finally { clearInterval(beat); }
      continue;
    }
  } catch (e) { log('loop:', e.message); }
  await sleep(POLL_MS);
}
