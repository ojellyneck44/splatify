#!/usr/bin/env node
// Trains one capture several ways and compares them, so pipeline changes are judged on real captures, not guesses.
//   node mac/retrain.mjs <jobId>        frames kept in test mode (the job page says "frames kept for testing")
//   node mac/retrain.mjs --images <dir> a local folder of frames (e.g. from test/make-scene.mjs)
// Options: --presets stamp,forge (see PRESETS in pipeline.mjs)   --kind video|photos   --publish forge (replace the job's splat)
// Each preset holds back every 8th frame and is scored on how closely it redraws those unseen frames (PSNR, dB,
// higher is better), plus gaussian count, needle and haze shares, size and time. Output: <work>/report.md and .sog files.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, basename, dirname } from 'node:path';
import { SUPPORT, PRESETS, solveWalk, train, pack } from './pipeline.mjs';

const args = process.argv.slice(2), opt = k => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : null; };
const jobId = args[0] && !args[0].startsWith('--') ? args[0] : null, local = opt('images');
if (!jobId && !local) { console.error('usage: node mac/retrain.mjs <jobId> | --images <dir> [--presets stamp,forge] [--publish forge]'); process.exit(1); }
const presets = (opt('presets') || 'stamp,forge').split(',');
for (const p of presets) if (!PRESETS[p]) throw new Error(`unknown preset ${p}`);
const cfg = JSON.parse(readFileSync(join(SUPPORT, 'config.json'), 'utf8'));
const api = (path, init = {}) => fetch(`${cfg.api.replace(/\/$/, '')}/api/worker/${path}`, { ...init, headers: { authorization: `Bearer ${cfg.token}`, ...init.headers } })
  .then(async r => { if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r; });

// A local folder's cache is named after the folder and its parent: two folders both called 'images' once shared one, and
// the second run silently reused the first one's frames and cameras.
const dir = join(homedir(), 'Library/Caches/Splatlet/retrain', jobId || `${basename(dirname(local))}-${basename(local)}`), images = join(dir, 'images'), logFile = join(dir, 'log.txt');
mkdirSync(images, { recursive: true });
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);
// Same battery rules as the worker: on battery it won't start below 50% and stops below 20% (--force skips the start check).
const battery = () => { const o = spawnSync('/usr/bin/pmset', ['-g', 'batt'], { encoding: 'utf8' }).stdout || ''; return { ac: o.includes("'AC Power'"), pct: +(o.match(/(\d+)%/) || [0, 100])[1] }; };
{ const b = battery(); if (!b.ac && b.pct < 50 && !args.includes('--force')) { console.error(`On battery at ${b.pct}%: plug in first (or --force).`); process.exit(1); } }
setInterval(() => { const b = battery(); if (!b.ac && b.pct < 20) { console.error(`Battery at ${b.pct}%: stopping.`); spawnSync('pkill', ['-f', 'brush_app']); process.exit(1); } }, 30_000).unref();

// 1. Frames (cached, so a second run skips this)
let kind = opt('kind') || 'video', frames = readdirSync(images).length;
if (!frames && jobId) {
  const job = await fetch(`${cfg.api}/api/jobs/${jobId}`).then(r => r.json());
  if (!job.keepFrames) log('note: this job was not made in test mode; its frames may already be deleted');
  kind = job.kind; frames = job.frames;
  log(`downloading ${frames} frames of "${job.name}"`);
  for (let i = 0; i < frames; i++)
    writeFileSync(join(images, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(await (await api(`jobs/${jobId}/frames/${i}`)).arrayBuffer()));
} else if (!frames) {
  for (const f of readdirSync(local).filter(f => /\.(jpe?g|png)$/i.test(f))) copyFileSync(join(local, f), join(images, f));
  frames = readdirSync(images).length;
}

// 2. Cameras (cached)
let und = existsSync(join(dir, 'walk/und/sparse/images.txt')) ? join(dir, 'walk/und') : join(dir, 'und'), view; // walk/: solved again on the walk around
if (!existsSync(join(und, 'sparse/images.txt'))) {
  log('solving cameras');
  let trimmed;
  ({ und, view, trimmed } = await solveWalk({ dir, kind, frames, logFile }));
  if (trimmed) log(`kept the walk around: frames ${trimmed.first}-${trimmed.last} of ${trimmed.of}`);
} else log('cameras cached');

// 3. Train and score each preset
// Average PSNR of the held-back frames: Brush's render of each, scaled up to the real frame's full size, against it
// (so presets trained at a smaller size pay for the detail they lose).
function score(evalDir) {
  const vals = [];
  for (const f of readdirSync(evalDir).filter(f => f.endsWith('.png'))) {
    const truth = join(und, 'images', f.replace(/\.png$/, '.jpg'));
    if (!existsSync(truth)) continue;
    const r = spawnSync('ffmpeg', ['-hide_banner', '-i', join(evalDir, f), '-i', truth, '-lavfi', '[0][1]scale2ref=flags=bicubic[r][g];[r][g]psnr', '-f', 'null', '-'], { encoding: 'utf8' });
    const m = (r.stderr || '').match(/average:([\d.]+)/);
    if (m) vals.push(+m[1]);
  }
  return vals.length ? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : null;
}
const rows = [];
for (const p of presets) {
  const out = join(dir, `out-${p}`), t0 = Date.now();
  log(`training ${p} (${PRESETS[p].steps} steps)`);
  const r = await train({ und, out, preset: p, logFile, evalEvery: 8 });
  const sog = join(dir, `${p}.sog`);
  await pack(r.ply, sog, { logFile });
  const row = { preset: p, minutes: +((Date.now() - t0) / 60000).toFixed(1), psnr: score(r.evalDir), ...r.stats, sogKB: Math.round(statSync(sog).size / 1024) };
  rows.push(row);
  log(JSON.stringify(row));
}

// 4. Report
const cols = ['preset', 'psnr', 'gaussians', 'needlePct', 'fogPct', 'sogKB', 'minutes'];
const md = `# Retrain ${jobId || local}\n\n${frames} frames, every 8th held back for scoring.\n\n| ${cols.join(' | ')} |\n|${cols.map(() => '---').join('|')}|\n${rows.map(r => `| ${cols.map(c => r[c] ?? '-').join(' | ')} |`).join('\n')}\n`;
writeFileSync(join(dir, 'report.md'), md);
console.log('\n' + md + `\nFiles: ${dir}`);

// 5. Optionally replace the job's splat with one preset, trained on every frame
const pub = opt('publish');
if (pub && jobId) {
  log(`training ${pub} on every frame to publish`);
  const r = await train({ und, out: join(dir, `pub-${pub}`), preset: pub, logFile });
  const sog = join(dir, `pub-${pub}.sog`);
  await pack(r.ply, sog, { logFile });
  const bytes = readFileSync(sog);
  await api(`jobs/${jobId}/splat.sog`, { method: 'PUT', body: bytes, headers: { 'content-length': String(bytes.length) } });
  log(`published ${pub} to ${jobId}`);
}
