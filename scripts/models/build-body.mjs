// node build-body.mjs MPFB2_DIR OUT_DIR: a compact adult body shape model for the browser, from MakeHuman's CC0 assets as
// Anny (NAVER, Apache-2.0) blends them: adult phenotypes sampled (gender, age, muscle, weight, height, proportions, race),
// each body the base mesh plus its macro targets weighted as Anny does (the product of each variation's linear
// interpolation weight), then compressed to the mean and K principal shapes. Joints ride along as extra points (each the
// middle of its joint cube in the base mesh), so they follow every shape. Writes body.json (faces, bones, skin weights,
// sizes) and body.bin (float32: mean then components, positions in metres, y up).
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { join } from 'node:path';
const [MP, OUT, K = 24, S = 420] = process.argv.slice(2).map((v, i) => (i >= 2 ? +v : v));
mkdirSync(OUT, { recursive: true });
// the mesh: all vertices (targets index them all), the body group's faces, the joint cubes' vertex sets
const obj = readFileSync(join(MP, '3dobjs/base.obj'), 'utf8').split('\n'), V = [], groups = new Map(); let g = '';
const faces = [];
for (const l of obj) {
  if (l.startsWith('v ')) { const [, x, y, z] = l.split(/\s+/).map(Number); V.push(x, y, z); }
  else if (l.startsWith('g ')) g = l.slice(2).trim();
  else if (l.startsWith('f ')) { const ids = l.slice(2).trim().split(/\s+/).map(t => parseInt(t, 10) - 1); if (g === 'body') faces.push(ids); else { if (!groups.has(g)) groups.set(g, new Set()); for (const i of ids) groups.get(g).add(i); } }
}
const NV = V.length / 3;
const bodyIdx = [...new Set(faces.flat())].sort((a, b) => a - b), remap = new Map(bodyIdx.map((v, i) => [v, i]));
const tris = []; for (const f of faces) for (let k = 1; k + 1 < f.length; k++) tris.push(remap.get(f[0]), remap.get(f[k]), remap.get(f[k + 1]));
// the rig: bones (head joint = middle of its cube), mapped onto the figure's 17 bones
const rig = JSON.parse(readFileSync(join(MP, 'rigs/standard/rig.default.json'), 'utf8')), wts = JSON.parse(readFileSync(join(MP, 'rigs/standard/weights.default.json'), 'utf8')).weights;
const OURS = { hips: 'root', spine: 'spine03', chest: 'spine01', neck: 'neck01', head: 'head', shoulder_L: 'upperarm01.L', elbow_L: 'lowerarm01.L', wrist_L: 'wrist.L', shoulder_R: 'upperarm01.R', elbow_R: 'lowerarm01.R', wrist_R: 'wrist.R', hip_L: 'upperleg01.L', knee_L: 'lowerleg01.L', ankle_L: 'foot.L', hip_R: 'upperleg01.R', knee_R: 'lowerleg01.R', ankle_R: 'foot.R' };
const BONES = Object.keys(OURS);
const mapBone = n => {
  const s = n.endsWith('.L') ? '_L' : n.endsWith('.R') ? '_R' : '';
  if (/^(root|spine05|spine04|pelvis)/.test(n)) return n.startsWith('pelvis') ? 'hips' : n === 'spine04' ? 'spine' : 'hips';
  if (/^spine03/.test(n)) return 'spine';
  if (/^(spine02|spine01|breast|clavicle)/.test(n)) return 'chest';
  if (/^neck/.test(n)) return 'neck';
  if (/^(shoulder01|upperarm)/.test(n)) return `shoulder${s}`;
  if (/^lowerarm/.test(n)) return `elbow${s}`;
  if (/^(wrist|metacarpal|finger)/.test(n)) return `wrist${s}`;
  if (/^upperleg/.test(n)) return `hip${s}`;
  if (/^lowerleg/.test(n)) return `knee${s}`;
  if (/^(foot|toe)/.test(n)) return `ankle${s}`;
  return 'head'; // the face and its muscles, eyes, jaw, tongue
};
const jointCube = b => { const h = rig[b].head; return h.strategy === 'VERTEX' ? new Set([h.vertex_index]) : groups.get(h.cube_name); }; // CUBE: a joint cube's vertices; VERTEX: one vertex
for (const [ours, mh] of Object.entries(OURS)) if (!jointCube(mh)) throw new Error(`no joint cube for ${mh} (${ours})`);
// skin weights onto the 17 bones, the four largest kept, per body vertex
const acc = Array.from({ length: bodyIdx.length }, () => new Map());
for (const [bone, list] of Object.entries(wts)) { const ours = BONES.indexOf(mapBone(bone)); for (const [v, w] of list) { const i = remap.get(v); if (i == null) continue; acc[i].set(ours, (acc[i].get(ours) || 0) + w); } }
const J4 = new Uint8Array(4 * bodyIdx.length), W4 = new Float32Array(4 * bodyIdx.length);
acc.forEach((m, i) => { const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, [, w]) => s + w, 0) || 1; if (!top.length) top.push([BONES.indexOf('hips'), 1]); top.forEach(([b, w], k) => { J4[4 * i + k] = b; W4[4 * i + k] = w / sum; }); });
// the macro targets and the variations each is a product of
const VAR = { race: ['african', 'asian', 'caucasian'], gender: ['male', 'female'], age: ['newborn', 'baby', 'child', 'young', 'old'], muscle: ['minmuscle', 'averagemuscle', 'maxmuscle'], weight: ['minweight', 'averageweight', 'maxweight'], height: ['minheight', 'maxheight'], proportions: ['idealproportions', 'uncommonproportions'] };
const varOf = Object.fromEntries(Object.entries(VAR).flatMap(([k, l]) => l.map(v => [v, k])));
const targets = [];
for (const sub of ['', 'height', 'proportions']) for (const f of readdirSync(join(MP, 'targets/macrodetails', sub)).filter(x => x.endsWith('.target.gz'))) {
  const names = f.replace('.target.gz', '').split('-').filter(t => t !== 'universal'); if (!names.every(t => varOf[t])) continue;
  const txt = gunzipSync(readFileSync(join(MP, 'targets/macrodetails', sub, f))).toString().split('\n').filter(l => l && !l.startsWith('#'));
  if (!txt.length) continue;
  const idx = new Int32Array(txt.length), d = new Float32Array(3 * txt.length); txt.forEach((l, k) => { const p = l.trim().split(/\s+/).map(Number); idx[k] = p[0]; d[3 * k] = p[1]; d[3 * k + 1] = p[2]; d[3 * k + 2] = p[3]; });
  targets.push({ names, idx, d });
}
const anchors = l => (l === 'age' ? VAR.age.map((_, i) => -1 / 3 + (4 / 3) * i / (VAR.age.length - 1)) : VAR[l].map((_, i) => i / (VAR[l].length - 1)));
const interp = (v, a) => { v = Math.min(a.at(-1), Math.max(a[0], v)); let i = a.findIndex(x => x >= v); i = Math.min(a.length - 1, Math.max(1, i)); const t = (v - a[i - 1]) / (a[i] - a[i - 1]), w = new Array(a.length).fill(0); w[i - 1] = 1 - t; w[i] = t; return w; };
// the joints' extra points: the middle of each mapped bone's joint cube
const jointSets = BONES.map(b => [...jointCube(OURS[b])]);
const D = 3 * (bodyIdx.length + BONES.length);
function bodyOf(ph) { // ph: { gender, age, muscle, weight, height, proportions, race: [a, b, c] }
  const w = {}; for (const l of ['gender', 'age', 'muscle', 'weight', 'height', 'proportions']) interp(ph[l], anchors(l)).forEach((x, i) => { w[VAR[l][i]] = x; });
  const rs = ph.race.reduce((s, x) => s + x, 0); VAR.race.forEach((r, i) => { w[r] = ph.race[i] / rs; });
  const P = Float64Array.from(V);
  for (const t of targets) { let c = 1; for (const n of t.names) c *= w[n]; if (!c) continue; for (let k = 0; k < t.idx.length; k++) { const i = t.idx[k]; P[3 * i] += c * t.d[3 * k]; P[3 * i + 1] += c * t.d[3 * k + 1]; P[3 * i + 2] += c * t.d[3 * k + 2]; } }
  const out = new Float64Array(D); bodyIdx.forEach((v, i) => { out[3 * i] = P[3 * v]; out[3 * i + 1] = P[3 * v + 1]; out[3 * i + 2] = P[3 * v + 2]; });
  jointSets.forEach((set, j) => { const o = 3 * (bodyIdx.length + j); for (const v of set) for (let a = 0; a < 3; a++) out[o + a] += P[3 * v + a] / set.length; });
  return out;
}
// sample adults (teens to old), PCA through the samples' Gram matrix
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const samples = []; for (let s = 0; s < S; s++) samples.push(bodyOf({ gender: rnd(), age: 0.45 + 0.55 * rnd(), muscle: rnd(), weight: rnd(), height: rnd(), proportions: rnd(), race: [rnd() + 0.05, rnd() + 0.05, rnd() + 0.05] }));
const mean = new Float64Array(D); for (const x of samples) for (let i = 0; i < D; i++) mean[i] += x[i] / S;
for (const x of samples) for (let i = 0; i < D; i++) x[i] -= mean[i];
const G = new Float64Array(S * S); for (let a = 0; a < S; a++) for (let b = a; b < S; b++) { let s = 0; const xa = samples[a], xb = samples[b]; for (let i = 0; i < D; i++) s += xa[i] * xb[i]; G[a * S + b] = G[b * S + a] = s; }
const comps = [], evals = [];
for (let k = 0; k < K; k++) { // power iteration with deflation
  let v = Float64Array.from({ length: S }, () => rnd() - 0.5), lam = 0;
  for (let it = 0; it < 300; it++) { const u = new Float64Array(S); for (let a = 0; a < S; a++) { let s = 0; for (let b = 0; b < S; b++) s += G[a * S + b] * v[b]; u[a] = s; } for (const [c, l] of comps.map((c, i) => [c.v, evals[i]])) { let d = 0; for (let a = 0; a < S; a++) d += c[a] * v[a]; for (let a = 0; a < S; a++) u[a] -= l * d * c[a]; } lam = Math.hypot(...u); for (let a = 0; a < S; a++) v[a] = u[a] / lam; }
  const comp = new Float64Array(D); for (let a = 0; a < S; a++) for (let i = 0; i < D; i++) comp[i] += v[a] * samples[a][i]; const nrm = Math.sqrt(lam); for (let i = 0; i < D; i++) comp[i] /= nrm; // unit vector
  comps.push({ v, comp }); evals.push(lam);
}
const total = [...Array(S).keys()].reduce((s, a) => s + G[a * S + a], 0), kept = evals.reduce((s, x) => s + x, 0) / total;
// units: MakeHuman decimetres, y up -> metres; each component scaled by its standard deviation (a coefficient of 1 = 1 sd)
const sd = evals.map(l => Math.sqrt(l / S)), bin = new Float32Array(D * (K + 1));
for (let i = 0; i < D; i++) bin[i] = mean[i] / 10;
comps.forEach((c, k) => { for (let i = 0; i < D; i++) bin[D * (k + 1) + i] = c.comp[i] * sd[k] / 10; });
writeFileSync(join(OUT, 'body.bin'), Buffer.from(bin.buffer));
writeFileSync(join(OUT, 'body.json'), JSON.stringify({ about: 'Adult body shape model from MakeHuman assets (CC0) as blended by Anny (NAVER, Apache-2.0): mean and principal shapes, metres, y up, facing +z', vertices: bodyIdx.length, joints: BONES.length, components: K, bones: BONES, parents: BONES.map(b => ({ hips: -1, spine: 0, chest: 1, neck: 2, head: 3, shoulder_L: 2, elbow_L: 5, wrist_L: 6, shoulder_R: 2, elbow_R: 8, wrist_R: 9, hip_L: 0, knee_L: 11, ankle_L: 12, hip_R: 0, knee_R: 14, ankle_R: 15 })[b]), triangles: tris, J: Array.from(J4), W: Array.from(W4, x => Math.round(x * 1000) / 1000) }));
let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < bodyIdx.length; i++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], bin[3 * i + a]); hi[a] = Math.max(hi[a], bin[3 * i + a]); }
console.log(JSON.stringify({ vertices: bodyIdx.length, triangles: tris.length / 3, targets: targets.length, samples: S, components: K, variance: +kept.toFixed(4), meanBox: [lo.map(v => +v.toFixed(2)), hi.map(v => +v.toFixed(2))], sizeMB: +(bin.byteLength / 1048576).toFixed(1) }));
