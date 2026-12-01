#!/usr/bin/env node
// splattle Mac worker: checks in with the API every 15 s, takes one job at a time, and turns its frames into a splat.
// The pipeline itself is in pipeline.mjs (COLMAP → Brush → clean-up → splat-transform), shared with retrain.mjs.
// Runs as a launchd agent (see install.sh). Heavy steps run at utility QoS and half the cores, so the Mac stays usable.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { decide } from './policy.mjs';
import { SUPPORT, THREADS, PRESETS, LIVE, Friendly, solveWalk, train, pack } from './pipeline.mjs';

const WORK = join(homedir(), 'Library/Caches/Splatlet');
const CONFIG = join(SUPPORT, 'config.json');
const CURRENT = join(SUPPORT, 'current.json');
const cfg = JSON.parse(readFileSync(CONFIG, 'utf8'));
const API = (process.env.SPLATLET_API || cfg.api).replace(/\/$/, '');
const TOKEN = process.env.SPLATLET_TOKEN || cfg.token;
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

const hooks = { cancelled: () => cancelled, onChild: p => { child = p; } };

async function processJob(job) {
  const preset = PRESETS[job.method] ? job.method : LIVE, STEPS = PRESETS[preset].steps; // the version the job asked for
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

    await report(id, { stage: 'cameras', progress: 0.05, eta: estimate(job, 'cameras') });
    const { und, view, trimmed } = await solveWalk({ dir, kind: job.kind, frames: job.frames, logFile, hooks, onStep: progress => report(id, { stage: 'cameras', progress }) });
    if (trimmed) log(`job ${id}: kept the walk around, frames ${trimmed.first}-${trimmed.last} of ${trimmed.of}`);

    await report(id, { stage: 'training', progress: 0.25, eta: estimate(job, 'training'), detail: trimmed ? `${view.registered} frames placed, from the walk around (frames ${trimmed.first + 1} to ${trimmed.last + 1} of ${trimmed.of})` : `${view.registered} of ${job.frames} frames placed` });
    const out = join(dir, 'out');
    const tTrain = Date.now();
    let expect = secPerStep(preset) * STEPS * 1000;
    const tick = setInterval(() => {
      const spent = Date.now() - tTrain;
      if (spent > expect * 0.9) expect = spent / 0.9; // running long: stretch the estimate instead of sitting at "almost done"
      report(id, { progress: 0.25 + (spent / expect) * 0.65, eta: Math.round((expect - spent) / 1000) + 20 });
    }, 5000);
    let trained;
    try { trained = await train({ und, out, preset, logFile, hooks }); } finally { clearInterval(tick); }
    cfg.secPerStep = { ...(typeof cfg.secPerStep === 'object' ? cfg.secPerStep : {}), [preset]: (Date.now() - tTrain) / 1000 / STEPS }; // this Mac's speed with these settings, for the next ETA
    writeFileSync(CONFIG, JSON.stringify(cfg, null, 2));
    log(`job ${id} trained (${preset}):`, JSON.stringify(trained.stats));

    await report(id, { stage: 'packing', progress: 0.93, eta: 15 });
    const sog = join(out, 'splat.sog');
    await pack(trained.ply, sog, { logFile, hooks });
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


// Rough seconds left for each stage on this Mac, shown to the person waiting.
// Seconds per training step, learned per preset (more gaussians make later presets slower per step).
// Starting points measured on an M5 (sneaker, 120 frames, 2026-11-30 round 2 settings).
const secPerStep = (preset = LIVE) => (typeof cfg.secPerStep === 'object' && cfg.secPerStep[preset]) || { stamp: 0.029, chisel: 0.035, forge: 0.033 }[preset] || 0.06;

// Minutes this Mac takes for a typical splat (a 100-frame video), shown in the app when choosing where to make one.
const typicalMin = () => Math.ceil(estimate({ frames: 100, kind: 'video' }, 'download') / 60); // for the default version

function estimate(job, stage) {
  const preset = PRESETS[job.method] ? job.method : LIVE, train = Math.round(secPerStep(preset) * PRESETS[preset].steps), cams = Math.round(job.frames * (job.kind === 'video' ? 0.4 : 1.2));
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
    const r = await api('heartbeat', { method: 'POST', body: JSON.stringify({ ...p, accepting, busy: false, reason, etaMin: typicalMin() }), headers: { 'content-type': 'application/json' } });
    setAwake(awake); // after the heartbeat, so the site hears why before the Mac goes to sleep
    const { job } = await r.json();
    if (job) {
      log('claimed', job.id, job.name, job.frames, 'frames');
      const beat = setInterval(() => api('heartbeat', { method: 'POST', body: JSON.stringify({ ...power(), accepting: false, busy: true, etaMin: typicalMin() }), headers: { 'content-type': 'application/json' } }).catch(() => {}), POLL_MS);
      try { await processJob(job); } finally { clearInterval(beat); }
      continue;
    }
  } catch (e) { log('loop:', e.message); }
  await sleep(POLL_MS);
}
