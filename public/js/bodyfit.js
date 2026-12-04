// The body model (build-body.mjs) fitted to a scanned person: its shape (the first principal shapes), its pose (the
// figure's bones) and where it stands, so that its surface meets the scan's. Starts from the scan's own skeleton
// (rig.js): scale and position from the hips and head, each limb turned to point where the scan's limb points; then
// refines everything by lowering the mean squared distance between the two surfaces (each way, from samples), with a
// pull towards a typical shape and a relaxed pose. Model and scan in the same frame: y up, facing +z, metres.
// model: { json, bin }. Returns { positions (posed model, vertices then joints), joints (posed), shape, pose, error }.

export function makeModel(json, bin) {
  const N = json.vertices, NJ = json.joints, D = 3 * (N + NJ), K = json.components;
  const shape = c => { const P = Float32Array.from(bin.subarray(0, D)); for (let k = 0; k < c.length; k++) { const x = c[k]; if (!x) continue; const o = D * (k + 1); for (let i = 0; i < D; i++) P[i] += x * bin[o + i]; } return P; };
  return { N, NJ, D, K, bones: json.bones, parents: json.parents, T: json.triangles, J: json.J, W: json.W, shape };
}

const rot = ([x, y, z]) => { // degrees, Z·Y·X as figure.mjs
  const r = Math.PI / 180, [cx, sx, cy, sy, cz, sz] = [Math.cos(x * r), Math.sin(x * r), Math.cos(y * r), Math.sin(y * r), Math.cos(z * r), Math.sin(z * r)];
  return [cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz, cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz, -sy, sx * cy, cx * cy];
};
const mul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]));
const app = (m, v) => [0, 1, 2].map(i => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);

// the shaped model posed and placed: pose { bone: [x, y, z] degrees }, place { s, t: [x, y, z], yaw }
export function posedModel(M, rest, pose, place, verts = null) {
  const R = [], G = [], jp = j => [rest[3 * (M.N + j)], rest[3 * (M.N + j) + 1], rest[3 * (M.N + j) + 2]];
  for (let i = 0; i < M.NJ; i++) {
    const L = rot(pose[M.bones[i]] || [0, 0, 0]), p = M.parents[i];
    if (p < 0) { R[i] = L; G[i] = jp(i); continue; }
    R[i] = mul(R[p], L); G[i] = app(R[p], jp(i).map((v, a) => v - jp(p)[a])).map((v, a) => v + G[p][a]);
  }
  const Y = rot([0, place.yaw || 0, 0]), s = place.s, t = place.t;
  const fin = v => { const q = app(Y, v); return [s * q[0] + t[0], s * q[1] + t[1], s * q[2] + t[2]]; };
  const list = verts || [...Array(M.N).keys()], out = new Float32Array(3 * list.length);
  list.forEach((v, n) => {
    const acc = [0, 0, 0];
    for (let k = 0; k < 4; k++) { const w = M.W[4 * v + k]; if (!w) continue; const b = M.J[4 * v + k], loc = [0, 1, 2].map(a => rest[3 * v + a] - jp(b)[a]), q = app(R[b], loc); for (let a = 0; a < 3; a++) acc[a] += w * (q[a] + G[b][a]); }
    const f = fin(acc); out[3 * n] = f[0]; out[3 * n + 1] = f[1]; out[3 * n + 2] = f[2];
  });
  return { positions: out, joints: G.map(fin) };
}

// nearest-point lookups through a grid
function grid(P, cell) {
  const m = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < P.length / 3; i++) { const k = key(P[3 * i], P[3 * i + 1], P[3 * i + 2]); let a = m.get(k); if (!a) m.set(k, a = []); a.push(i); }
  const f = (x, y, z, cap) => { // squared distance to the nearest point, at most cap² (f.at: that point's index, or -1)
    let best = cap * cap; f.at = -1; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell), r = Math.ceil(cap / cell);
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) { const a = m.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!a) continue; for (const i of a) { const d = (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2 + (P[3 * i + 2] - z) ** 2; if (d < best) { best = d; f.at = i; } } }
    return best;
  };
  return f;
}

const POSED = ['spine', 'chest', 'neck', 'shoulder_L', 'elbow_L', 'shoulder_R', 'elbow_R', 'hip_L', 'knee_L', 'hip_R', 'knee_R'];
// scan: { positions (Float32, y up, facing +z), indices (its triangles, for which way is out), outward, joints: { name: [x, y, z] } from rig.js }, opts: { shapes, iters, log }
// Two starts, arms hanging and arms folded across the chest, each fitted briefly, the better one fitted on: folded arms
// otherwise get filled in by a heavier chest (Thomas, 2026-12-04).
export function fitBody(M, scan, opts = {}) {
  const { iters = 60, log = () => {} } = opts;
  const FOLD = { shoulder_L: [-10, 0, -48], shoulder_R: [-10, 0, 48], elbow_L: [-45, 45, -150], elbow_R: [-45, -45, 150] }; // upper arms down, each wrist before the chest on the other side (found by search)
  // the scan's own evidence decides when it has some (opts.folded: no arm ever hangs free and no hand by the hips): the
  // surface alone can't tell folded arms from hanging ones tucked inside a baggy top (Thomas: 4.5 cm hanging, 4.9 folded)
  let best;
  if (opts.folded != null) best = opts.folded ? 1 : 0;
  else {
    const tries = [null, FOLD].map(start => fitOnce(M, scan, { ...opts, start, iters: Math.round(iters / 3), log: () => {} }));
    tries.forEach((t, k) => log(`start ${k ? 'arms folded' : 'arms hanging'}: error ${t.error.toFixed(4)} m`));
    best = tries[0].error <= tries[1].error ? 0 : 1;
  }
  const out = fitOnce(M, scan, { ...opts, start: best ? FOLD : null, iters });
  return { ...out, folded: best === 1 };
}

export const FOLDED = { shoulder_L: [-10, 0, -48], shoulder_R: [-10, 0, 48], elbow_L: [-45, 45, -150], elbow_R: [-45, -45, 150] };
export function fitOnce(M, scan, { shapes = 10, iters = 60, start = null, log = () => {} } = {}) {
  const S = scan.positions;
  let SN = null; if (scan.indices) { const I = scan.indices; SN = new Float32Array(S.length); for (let f = 0; f < I.length / 3; f++) { const [a, b, c] = [I[3 * f], I[3 * f + 1], I[3 * f + 2]], e1 = [0, 1, 2].map(k => S[3 * b + k] - S[3 * a + k]), e2 = [0, 1, 2].map(k => S[3 * c + k] - S[3 * a + k]), n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) SN[3 * v + k] += n[k]; } if (scan.outward !== false) for (let i = 0; i < SN.length; i++) SN[i] = -SN[i]; } // the figure's surface winds the other way round from what its triangles' order says (measured: flipped, the fit's error halved)
  const H = Math.max(...Array.from({ length: S.length / 3 }, (_, i) => S[3 * i + 1]));
  const rest0 = M.shape([]), J0 = j => M.N + M.bones.indexOf(j), rj = (P, j) => [P[3 * J0(j)], P[3 * J0(j) + 1], P[3 * J0(j) + 2]];
  // start: scale from the height (the model's top is its head's top), feet on the floor, centred on the scan's hips
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < M.N; i++) { lo = Math.min(lo, rest0[3 * i + 1]); hi = Math.max(hi, rest0[3 * i + 1]); }
  const s0 = H / (hi - lo), sj = scan.joints, hipMid = [0, 2].map(a => (sj.hip_L[a] + sj.hip_R[a]) / 2);
  const mh = rj(rest0, 'hips');
  let place = { s: s0, t: [hipMid[0] - s0 * mh[0], -s0 * lo, hipMid[1] - s0 * mh[2]], yaw: 0 };
  // limbs: turn each so it points along the scan's (shoulder->elbow, elbow->wrist, hip->knee, knee->ankle), in the frame
  // where the model's rest limb points; only the main angles (forward/back, in/out)
  const pose = {};
  const aim = (bone, child, from, to) => { // rest direction from model joints, target from scan joints
    const a = rj(rest0, child).map((v, i) => v - rj(rest0, bone)[i]), b = sj[to].map((v, i) => v - sj[from][i]);
    const ang = (u, i, j) => Math.atan2(u[i], -u[1]) * 180 / Math.PI; // angle of a downward limb towards axis i (x: out, z: forward)
    pose[bone] = [-(ang(b, 2) - ang(a, 2)), 0, (ang(b, 0) - ang(a, 0))];
  };
  for (const L of ['L', 'R']) { aim(`shoulder_${L}`, `elbow_${L}`, `shoulder_${L}`, `elbow_${L}`); aim(`hip_${L}`, `knee_${L}`, `hip_${L}`, `knee_${L}`); }
  if (start) Object.assign(pose, JSON.parse(JSON.stringify(start)));
  // samples: the scan's surface (up to 3000 points), the model's (2000 vertices)
  const step = Math.max(1, Math.floor(S.length / 3 / 1500)), scanPts = []; for (let i = 0; i < S.length / 3; i += step) scanPts.push(S[3 * i], S[3 * i + 1], S[3 * i + 2]);
  const SP = Float32Array.from(scanPts), mStep = Math.max(1, Math.floor(M.N / 1200)), mIdx = []; for (let i = 0; i < M.N; i += mStep) mIdx.push(i);
  const cap = 0.06 * H, nearScan = grid(S, cap); // within 6% of the height, one cell around: the start is already close
  const params = { c: new Array(shapes).fill(0), pose, place }, pose0 = JSON.parse(JSON.stringify(pose)); // the prior pulls towards the start, not the model's rest (arms out): folded arms otherwise unfolded themselves
  const flat = () => [...params.c, ...POSED.flatMap(b => params.pose[b] || [0, 0, 0]), params.place.s, ...params.place.t, params.place.yaw];
  const unflat = v => { let k = 0; params.c = v.slice(0, shapes); k = shapes; for (const b of POSED) { params.pose[b] = v.slice(k, k + 3); k += 3; } params.place = { s: v[k], t: v.slice(k + 1, k + 4), yaw: v[k + 4] }; };
  const energy = v => {
    unflat(v); const rest = M.shape(params.c);
    // the height is the scan's: whatever the shape, the body is scaled to stand exactly as tall (the shapes change build
    // and proportions, not size; free, the height shape and the scale traded off and the body grew past the scan)
    let lo2 = Infinity, hi2 = -Infinity; for (let i = 0; i < M.N; i += 7) { lo2 = Math.min(lo2, rest[3 * i + 1]); hi2 = Math.max(hi2, rest[3 * i + 1]); }
    params.place.s = H / (hi2 - lo2); params.place.t[1] = -params.place.s * lo2;
    const mp = posedModel(M, rest, params.pose, params.place, mIdx).positions;
    // a body point outside the scan's surface costs 4x one inside it: clothes leave room under them, skin can't poke out
    let e1 = 0; for (let i = 0; i < mIdx.length; i++) { const d = nearScan(mp[3 * i], mp[3 * i + 1], mp[3 * i + 2], cap), q = nearScan.at; let w = 1; if (q >= 0 && SN) { const o = (mp[3 * i] - S[3 * q]) * SN[3 * q] + (mp[3 * i + 1] - S[3 * q + 1]) * SN[3 * q + 1] + (mp[3 * i + 2] - S[3 * q + 2]) * SN[3 * q + 2]; w = o > 0 ? 4 : 0.35; } e1 += w * d; }
    const nearModel = grid(mp, cap); let e2 = 0; for (let i = 0; i < SP.length / 3; i++) e2 += nearModel(SP[3 * i], SP[3 * i + 1], SP[3 * i + 2], cap);
    let reg = 0; for (const x of params.c) reg += x * x; let preg = 0; for (const b of POSED) (params.pose[b] || []).forEach((a, k) => { const d = a - ((pose0[b] || [0, 0, 0])[k]); preg += d * d; });
    return e1 / mIdx.length + 0.3 * e2 / (SP.length / 3) + 2e-5 * H * H * reg + 2e-7 * H * H * preg;
  };
  // finite-difference gradient descent with a step that grows while it helps and shrinks when it doesn't
  let v = flat(), e = energy(v), lr = 1;
  const scale = v.map((_, i) => (i < shapes ? 1 : i < shapes + 3 * POSED.length ? 6 : i === v.length - 5 || i === v.length - 3 ? 0 : i === v.length - 1 ? 4 : 0.02 * H)); // scale and height set from the scan, not searched
  for (let it = 0; it < iters; it++) {
    const g = v.map((x, i) => { if (!scale[i]) return 0; const h = scale[i] * 0.05, u = v.slice(); u[i] = x + h; const ep = energy(u); u[i] = x - h; const em = energy(u); return (ep - em) / (2 * h); });
    const gn = Math.hypot(...g.map((x, i) => x * scale[i])) || 1;
    let tried = 0;
    while (tried++ < 6) { const u = v.map((x, i) => x - lr * scale[i] * scale[i] * g[i] / gn); const eu = energy(u); if (eu < e) { v = u; e = eu; lr *= 1.4; break; } lr *= 0.4; }
    if (it % 10 === 0) log(`fit ${it}: error ${Math.sqrt(e).toFixed(4)} m (rms)`);
  }
  energy(v); // sets the scale for the final shape
  const rest = M.shape(params.c), all = posedModel(M, rest, params.pose, params.place);
  return { ...all, rest, shape: params.c, pose: params.pose, place: params.place, error: Math.sqrt(e) };
}
