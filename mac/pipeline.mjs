// The Mac's splat pipeline, shared by the worker (live jobs) and retrain.mjs (comparing settings on kept frames):
// COLMAP (features → matches → global mapper → undistort) → Brush (training, Metal) → clean-up → splat-transform (.sog).
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync, createWriteStream, copyFileSync } from 'node:fs';
import { homedir, availableParallelism } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameraView } from './view.mjs';
import { walkSpan } from '../public/js/walk.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SUPPORT = join(homedir(), 'Library/Application Support/Splatlet');
const BRUSH = join(SUPPORT, 'bin/brush_app');
const SPLAT_TRANSFORM = join(HERE, '../node_modules/.bin/splat-transform');
export const THREADS = String(Math.max(2, Math.floor(availableParallelism() / 2)));

// Training settings. v1 is what every Mac splat used until 2026-11-30 (Splat 1: 20k gaussians, half of them needles):
// Brush grows new gaussians until step 15,000 by default, so stopping at 7,000 cut growth off halfway.
// v2 trains long enough to finish growing, grows more eagerly, uses the full 1600 px frames, then cleans up.
export const PRESETS = {
  // The versions the app offers (stamp, chisel, forge; called v1, v2fast and v2 until 2026-11-30), as of 2026-11-30 round 2 (see the README's table). All train at 960 px: on phone
  // video it loses almost nothing measured at full size, and every step is about 2x cheaper than at 1280-1600 px.
  // Full colour (degree 3) costs ~6% time and gained 0.8 dB on the sneaker. Growth is front-loaded (a larger share of
  // candidates split each refinement, and growth stops at 2/3 of training) so the late steps refine instead of adding.
  stamp: { steps: 6000, maxRes: 960, flags: ['--max-splats', '100000', '--growth-stop-iter', '4000', '--growth-select-fraction', '0.4'], clean: true },
  chisel: { steps: 12000, maxRes: 960, flags: ['--max-splats', '150000', '--growth-stop-iter', '8000', '--growth-select-fraction', '0.3'], clean: true },
  // forge: 12,000 steps since 2026-12-01 (was 15,000). On walks trimmed to ~55 frames the extra steps overfit: shoe 32.5 -> 33.3 dB,
  // your friend 29.3 -> 29.0, about 3 min faster. It keeps forge's own growth (no splat cap, 20% per refinement).
  forge: { steps: 12000, maxRes: 960, flags: ['--growth-stop-iter', '8000', '--growth-select-fraction', '0.2'], clean: true },
  // Earlier versions, kept for retrain.mjs comparisons:
  v1_2026_11_29: { steps: 7000, maxRes: 1280, flags: [], clean: false },
  v2_2026_11_30a: { steps: 20000, maxRes: 1600, flags: ['--growth-stop-iter', '14000', '--growth-select-fraction', '0.2'], clean: true },
  v2fast_2026_11_30a: { steps: 15000, maxRes: 1280, flags: ['--growth-stop-iter', '10000', '--growth-select-fraction', '0.2'], clean: true },
  // Experiments (round 1, simple colour): e4 = stamp with degree-1 colour, 0.8 dB worse at the same time.
  e4: { steps: 6000, maxRes: 960, flags: ['--sh-degree', '1', '--max-splats', '100000', '--growth-stop-iter', '4000', '--growth-select-fraction', '0.4'], clean: true },
  // forge before 2026-12-01:
  forge_2026_11_30: { steps: 15000, maxRes: 960, flags: ['--growth-stop-iter', '10000', '--growth-select-fraction', '0.2'], clean: true },
};
export const LIVE = 'chisel'; // for jobs that don't say which version

export class Friendly extends Error {}

// Runs a tool at utility QoS (lower CPU/GPU/IO priority, so whatever you're doing on the Mac comes first).
// hooks.onChild gets the process (so the worker can stop it); hooks.cancelled() stops before starting.
export function run(cmd, args, { cwd, logFile, hooks = {} }) {
  return new Promise((resolve, reject) => {
    if (hooks.cancelled?.()) return reject(new Error('cancelled'));
    const p = spawn('/usr/sbin/taskpolicy', ['-c', 'utility', cmd, ...args], { cwd });
    hooks.onChild?.(p);
    const out = createWriteStream(logFile, { flags: 'a' });
    p.stdout.pipe(out); p.stderr.pipe(out);
    p.on('error', reject);
    p.on('close', code => (code === 0 ? resolve() : reject(new Error(`${cmd.split('/').pop()} exited ${code}`))));
  });
}
const colmap = (args, o) => run('/opt/homebrew/bin/colmap', args, o);

function biggestModel(sparse) {
  const models = existsSync(sparse) ? readdirSync(sparse).map(d => join(sparse, d)).filter(d => existsSync(join(d, 'images.bin'))) : [];
  return models.sort((a, b) => statSync(join(b, 'images.bin')).size - statSync(join(a, 'images.bin')).size)[0];
}

// Frames in dir/images → camera poses in dir/und (undistorted, COLMAP text model) and the viewer's start view.
export async function solveCameras({ dir, kind, frames, logFile, hooks, onStep = () => {}, strict = true }) {
  const images = join(dir, 'images'), db = join(dir, 'db.db'), sparse = join(dir, 'sparse'), und = join(dir, 'und');
  const o = { logFile, hooks };
  await colmap(['feature_extractor', '--database_path', db, '--image_path', images, '--ImageReader.single_camera', '1', '--ImageReader.camera_model', 'SIMPLE_RADIAL',
    '--FeatureExtraction.use_gpu', '0', '--FeatureExtraction.num_threads', THREADS, '--FeatureExtraction.max_image_size', '1600', '--SiftExtraction.max_num_features', '4096'], o);
  onStep(0.12);
  const matcher = kind === 'video' ? ['sequential_matcher', '--SequentialMatching.overlap', '15', '--SequentialMatching.quadratic_overlap', '1'] : ['exhaustive_matcher'];
  await colmap([...matcher, '--database_path', db, '--FeatureMatching.use_gpu', '0', '--FeatureMatching.num_threads', THREADS], o);
  onStep(0.2);
  mkdirSync(sparse, { recursive: true });
  await colmap(['global_mapper', '--database_path', db, '--image_path', images, '--output_path', sparse, '--GlobalMapper.num_threads', THREADS], o);
  const model = biggestModel(sparse);
  if (!model) throw new Friendly("Couldn't work out where the camera was. Move slower, keep more of the scene in view, and avoid plain walls.");
  await colmap(['image_undistorter', '--image_path', images, '--input_path', model, '--output_path', und, '--output_type', 'COLMAP'], o);
  await colmap(['model_converter', '--input_path', join(und, 'sparse'), '--output_path', join(und, 'sparse'), '--output_type', 'TXT'], o);
  const view = cameraView(readFileSync(join(und, 'sparse/images.txt'), 'utf8'));
  if (view.registered < (strict ? Math.max(15, frames * 0.5) : 15))
    throw new Friendly(`Only ${view.registered} of ${frames} frames lined up. Move slower and keep the subject in frame the whole time.`);
  return { und, view };
}

// COLMAP's text model as the cameras walk.js reads: R row-major world→camera, t, and imgIdx (position among `names`,
// the frames in filming order), sorted by imgIdx.
export function colmapCams(imagesTxt, names) {
  const lines = imagesTxt.split('\n').filter(l => !l.startsWith('#')), cams = [];
  for (let i = 0; i < lines.length; i += 2) {
    const f = lines[i].trim().split(/\s+/);
    if (f.length < 10) continue;
    const [w, x, y, z] = f.slice(1, 5).map(Number);
    const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
    cams.push({ R, t: f.slice(5, 8).map(Number), imgIdx: names.indexOf(f[9]) });
  }
  return cams.filter(c => c.imgIdx >= 0).sort((a, b) => a.imgIdx - b.imgIdx);
}

// solveCameras, and when the video is a walk around the subject plus close-ups, solved again on the walk's frames alone
// (public/js/walk.js: a person video went from 14.5 to 20.4 dB). `trimmed` says which frames were kept.
export async function solveWalk(o) {
  const first = await solveCameras({ ...o, strict: false });
  const names = readdirSync(join(o.dir, 'images')).filter(f => /\.jpe?g$/i.test(f)).sort();
  const points = readFileSync(join(first.und, 'sparse/points3D.txt'), 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split(' ').slice(1, 4).map(Number));
  const span = walkSpan(colmapCams(readFileSync(join(first.und, 'sparse/images.txt'), 'utf8'), names), { points, frames: names.length });
  if (!span) {
    if (first.view.registered < Math.max(15, o.frames * 0.5)) // the check solveCameras skipped
      throw new Friendly(`Only ${first.view.registered} of ${o.frames} frames lined up. Move slower and keep the subject in frame the whole time.`);
    return { ...first, trimmed: null };
  }
  const keep = names.slice(span[0], span[1] + 1), sub = join(o.dir, 'walk');
  mkdirSync(join(sub, 'images'), { recursive: true });
  for (const n of keep) copyFileSync(join(o.dir, 'images', n), join(sub, 'images', n));
  const second = await solveCameras({ ...o, dir: sub, frames: keep.length });
  return { ...second, trimmed: { first: span[0], last: span[1], of: names.length } };
}

// Trains with a preset; evalEvery holds back every nth frame and saves renders of them to out/eval_<steps>/ for scoring.
export async function train({ und, out, preset, logFile, hooks, evalEvery = 0 }) {
  const p = PRESETS[preset];
  mkdirSync(out, { recursive: true });
  const evalArgs = evalEvery ? ['--eval-split-every', String(evalEvery), '--eval-every', String(p.steps), '--eval-save-to-disk'] : ['--eval-every', '1000000'];
  await run(BRUSH, [und, '--total-steps', String(p.steps), '--max-resolution', String(p.maxRes), ...p.flags, ...evalArgs,
    '--export-every', String(p.steps), '--export-path', out, '--export-name', 'raw.ply'], { logFile, hooks, cwd: SUPPORT }); // Brush keeps its GPU autotune cache in cwd
  const raw = join(out, 'raw.ply'), ply = join(out, 'splat.ply');
  const stats = p.clean ? cleanPly(raw, ply) : (writeFileSync(ply, readFileSync(raw)), plyStats(raw));
  return { ply, stats, evalDir: evalEvery ? join(out, `eval_${p.steps}`) : null };
}

export async function pack(ply, sog, { logFile, hooks }) {
  await run(SPLAT_TRANSFORM, ['-w', ply, sog], { logFile, hooks });
}

// ── .ply analysis and clean-up (Brush writes little-endian floats only) ──
function readPly(path) {
  const buf = readFileSync(path), end = buf.indexOf('end_header\n') + 11, header = buf.subarray(0, end).toString();
  const props = header.split('\n').filter(l => l.startsWith('property')).map(l => l.split(' ').pop());
  if (!header.split('\n').filter(l => l.startsWith('property')).every(l => l.startsWith('property float ')))
    throw new Error('expected a float-only .ply');
  const n = +header.match(/element vertex (\d+)/)[1], stride = props.length;
  const data = new Float32Array(buf.buffer.slice(buf.byteOffset + end, buf.byteOffset + end + n * stride * 4));
  return { header, props, n, stride, data, idx: Object.fromEntries(props.map((p, i) => [p, i])) };
}
const sigmoid = x => 1 / (1 + Math.exp(-x));
function shapeOf(ply, k) {
  const { data, stride, idx } = ply, o = k * stride;
  const s = [0, 1, 2].map(j => Math.exp(data[o + idx[`scale_${j}`]])).sort((a, b) => a - b);
  return { opacity: sigmoid(data[o + idx.opacity]), small: s[0], mid: s[1], big: s[2] };
}
function summarize(ply, keep = null) {
  let n = 0, needles = 0, fog = 0;
  for (let k = 0; k < ply.n; k++) {
    if (keep && !keep[k]) continue;
    const g = shapeOf(ply, k); n++;
    if (g.big / Math.max(g.mid, 1e-9) > 20.2) needles++; // long in one direction only; 1% margin for clamped ones landing on 20:1
    if (g.opacity < 0.1) fog++;
  }
  return { gaussians: n, needlePct: Math.round(100 * needles / Math.max(n, 1)), fogPct: Math.round(100 * fog / Math.max(n, 1)) };
}
export const plyStats = path => summarize(readPly(path));

// Drops near-invisible gaussians (haze) and faint needles, and thickens the remaining needles to at most 20:1,
// so thin streaks don't shoot across the scene from angles the video never saw.
// A needle is long in one direction only (longest axis ÷ middle axis). Flat discs (longest ÷ shortest is large, but
// the middle axis is long too) are how surfaces like floors are drawn and are left alone: an earlier version counted
// them as needles and fattened them, which speckled the floor. Haze is dropped only below 2% opacity for the same reason.
export function cleanPly(inPath, outPath) {
  const ply = readPly(inPath), { data, stride, idx, n } = ply, keep = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const g = shapeOf(ply, k), needle = g.big / Math.max(g.mid, 1e-9);
    if (g.opacity < 0.02) continue;
    if (needle > 200 && g.opacity < 0.5) continue;
    keep[k] = 1;
    if (needle <= 20) continue;
    const floor = Math.log(g.big / 20), o = k * stride; // raise the two short axes of a needle to 1/20 of its length
    for (let j = 0; j < 3; j++) if (data[o + idx[`scale_${j}`]] < floor) data[o + idx[`scale_${j}`]] = floor;
  }
  const kept = keep.reduce((a, b) => a + b, 0), out = new Float32Array(kept * stride);
  for (let k = 0, w = 0; k < n; k++) if (keep[k]) out.set(data.subarray(k * stride, (k + 1) * stride), w++ * stride);
  writeFileSync(outPath, Buffer.concat([Buffer.from(ply.header.replace(/element vertex \d+/, `element vertex ${kept}`)), Buffer.from(out.buffer)]));
  return { ...summarize(ply, keep), before: n };
}
