// Posable figures from a rigged scan (rig.mjs): a skinned .glb (one surface that bends at the joints, for Blender, game
// engines, web viewers) and an action-figure .glb (each body part its own closed piece, pivoting at its joint).
// mesh: { positions (rigged, y up), indices, outward }, uv: 2 per triangle corner, jpeg: the texture.

const glb = (json, parts) => {
  const views = []; let off = 0;
  const bufs = parts.map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  for (const b of bufs) { views.push({ buffer: 0, byteOffset: off, byteLength: b.length }); off += (b.length + 3) & ~3; }
  json.bufferViews = views; json.buffers = [{ byteLength: off }];
  const js = new TextEncoder().encode(JSON.stringify(json)), jl = (js.length + 3) & ~3, out = new Uint8Array(28 + jl + off), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.fill(0x20, 20, 20 + jl); out.set(js, 20);
  dv.setUint32(20 + jl, off, true); dv.setUint32(24 + jl, 0x004e4942, true);
  let o = 28 + jl; for (const b of bufs) { out.set(b, o); o += (b.length + 3) & ~3; }
  return out;
};
const minmax = (p) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[i + a]); hi[a] = Math.max(hi[a], p[i + a]); } return { min: lo, max: hi }; };
const material = { name: 'scan', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 }, extensions: { KHR_materials_unlit: {} } };

// one vertex per (vertex, texture point), normals out of the surface; keeps which vertex each came from
function split(P, T, uv, outward = true) {
  const nv = P.length / 3, vn = new Float32Array(3 * nv);
  for (let f = 0; f < T.length / 3; f++) {
    const [a, b, c] = [T[3 * f], T[3 * f + 1], T[3 * f + 2]], e1 = [0, 1, 2].map(i => P[3 * b + i] - P[3 * a + i]), e2 = [0, 1, 2].map(i => P[3 * c + i] - P[3 * a + i]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]].map(v => (outward ? v : -v));
    for (const v of [a, b, c]) for (let i = 0; i < 3; i++) vn[3 * v + i] += n[i];
  }
  const key = new Map(), pos = [], nrm = [], st = [], from = [], idx = new Uint32Array(T.length);
  for (let k = 0; k < T.length; k++) {
    const v = T[k], u = uv[2 * k], w = uv[2 * k + 1], id = `${v},${Math.round(u * 65536)},${Math.round(w * 65536)}`;
    let i = key.get(id);
    if (i == null) { key.set(id, i = from.length); from.push(v); pos.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); const l = Math.hypot(vn[3 * v], vn[3 * v + 1], vn[3 * v + 2]) || 1; nrm.push(vn[3 * v] / l, vn[3 * v + 1] / l, vn[3 * v + 2] / l); st.push(u, w); }
    idx[k] = i;
  }
  if (!outward) for (let k = 0; k < idx.length; k += 3) { const x = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = x; }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), st: Float32Array.from(st), idx, from };
}

const jointNodes = (rig, base) => rig.joints.map((j, i) => {
  const par = j.parent >= 0 ? rig.joints[j.parent].pos : [0, 0, 0];
  return { name: j.name, translation: j.pos.map((v, a) => v - par[a]), children: rig.joints.map((k, c) => (k.parent === i ? base + c : -1)).filter(c => c >= 0) };
});

// turns: each joint's turn from its parent (9 per joint, row-major) to open posed; anim: { title, fps, frames, L (9 per
// joint per frame), T (the hips' move per frame) } for an animation any glTF viewer plays (js/retarget.js).
export function toRiggedGlb(mesh, uv, jpeg, rig, name = 'splatify', { turns = null, anim = null } = {}) {
  const { pos, nrm, st, idx, from } = split(mesh.positions, mesh.indices, uv, mesh.outward !== false);
  const nv = from.length, J = new Uint16Array(4 * nv), W = new Float32Array(4 * nv);
  from.forEach((v, i) => { for (let k = 0; k < 4; k++) { J[4 * i + k] = rig.J[4 * v + k]; W[4 * i + k] = rig.W[4 * v + k]; } });
  const nj = rig.joints.length, ibm = new Float32Array(16 * nj);
  rig.joints.forEach((j, i) => { ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j.pos[0], -j.pos[1], -j.pos[2], 1], 16 * i); });
  const json = {
    asset: { version: '2.0', generator: 'splatify' }, extensionsUsed: ['KHR_materials_unlit'], scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [{ name, mesh: 0, skin: 0 }, ...jointNodes(rig, 1).map((nd, i) => (turns ? { ...nd, rotation: quat3(Array.from(turns.slice(9 * i, 9 * i + 9))) } : nd))],
    skins: [{ joints: rig.joints.map((_, i) => 1 + i), inverseBindMatrices: 6, skeleton: 1 }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 }, indices: 5, material: 0 }] }],
    materials: [material], textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], images: [{ bufferView: 7, mimeType: 'image/jpeg' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: nv, type: 'VEC3', ...minmax(pos) }, { bufferView: 1, componentType: 5126, count: nv, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: nv, type: 'VEC2' }, { bufferView: 3, componentType: 5123, count: nv, type: 'VEC4' },
      { bufferView: 4, componentType: 5126, count: nv, type: 'VEC4' }, { bufferView: 5, componentType: 5125, count: idx.length, type: 'SCALAR' },
      { bufferView: 6, componentType: 5126, count: nj, type: 'MAT4' },
    ],
  };
  const bufs = [pos, nrm, st, J, W, idx, ibm, jpeg];
  if (anim) {
    const F = anim.frames, add = (arr, type) => { bufs.push(arr); json.accessors.push({ bufferView: bufs.length - 1, componentType: 5126, count: arr.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type], type }); return json.accessors.length - 1; };
    const time = Float32Array.from({ length: F }, (_, f) => f / anim.fps), ti = add(time, 'SCALAR'); json.accessors[ti].min = [0]; json.accessors[ti].max = [time[F - 1]];
    const samplers = [], channels = [];
    rig.joints.forEach((j, i) => {
      const q = new Float32Array(4 * F); for (let f = 0; f < F; f++) q.set(quat3(Array.from(anim.L.slice(9 * (f * nj + i), 9 * (f * nj + i) + 9))), 4 * f);
      samplers.push({ input: ti, output: add(q, 'VEC4'), interpolation: 'LINEAR' }); channels.push({ sampler: samplers.length - 1, target: { node: 1 + i, path: 'rotation' } });
      if (j.parent < 0) { const t = new Float32Array(3 * F); for (let f = 0; f < F; f++) for (let a = 0; a < 3; a++) t[3 * f + a] = j.pos[a] + anim.T[3 * f + a]; samplers.push({ input: ti, output: add(t, 'VEC3'), interpolation: 'LINEAR' }); channels.push({ sampler: samplers.length - 1, target: { node: 1 + i, path: 'translation' } }); }
    });
    json.animations = [{ name: anim.title || 'dance', samplers, channels }];
  }
  return glb(json, bufs);
}

// Each body part (the bone each triangle mostly follows) as its own closed piece: the cut where it meets its neighbour
// is capped (each open loop fanned to its middle), and the piece hangs from a node at its joint, so turning that node
// poses it like an action figure's limb. Returns the .glb and a count of pieces and caps.
export function toPartsGlb(mesh, uv, jpeg, rig, name = 'splatify', { removed = null, extras = [] } = {}) {
  const P = mesh.positions, T = mesh.indices, nt = T.length / 3, nj = rig.joints.length;
  const tri = Array.from({ length: nj }, () => []);
  for (let f = 0; f < nt; f++) { if (removed && (removed[T[3 * f]] || removed[T[3 * f + 1]] || removed[T[3 * f + 2]])) continue; const c = new Map(); for (let k = 0; k < 3; k++) { const r = rig.region[T[3 * f + k]]; c.set(r, (c.get(r) || 0) + 1); } let best = -1, bc = 0; for (const [r, n] of c) if (n > bc) { bc = n; best = r; } tri[best].push(f); }
  const nodes = [], meshes = [], accessors = [], bufs = [], add = (arr, comp, type, mm) => { bufs.push(arr); accessors.push({ bufferView: bufs.length - 1, componentType: comp, count: arr.length / { VEC3: 3, VEC2: 2, SCALAR: 1 }[type], type, ...(mm ? minmax(arr) : {}) }); return accessors.length - 1; };
  let caps = 0;
  const jn = jointNodes(rig, 0); // joint nodes first, then one mesh node per piece as a child of its joint
  for (let b = 0; b < nj; b++) {
    if (!tri[b].length) continue;
    const Tp = new Uint32Array(tri[b].length * 3), uvp = new Float32Array(tri[b].length * 6);
    tri[b].forEach((f, i) => { for (let k = 0; k < 3; k++) { Tp[3 * i + k] = T[3 * f + k]; uvp[6 * i + 2 * k] = uv[6 * f + 2 * k]; uvp[6 * i + 2 * k + 1] = uv[6 * f + 2 * k + 1]; } });
    // open edges (one triangle on them) form the cut's loops; each loop is fanned to its middle
    const half = new Map(); for (let i = 0; i < Tp.length / 3; i++) for (let k = 0; k < 3; k++) { const a = Tp[3 * i + k], c = Tp[3 * i + (k + 1) % 3]; half.set(`${a},${c}`, [a, c, i, k]); }
    const nextOf = new Map(); for (const [a, c] of half.values()) if (!half.has(`${c},${a}`)) nextOf.set(a, c);
    const capT = [], capUv = [], extraP = []; const seen = new Set(), base = P.length / 3;
    for (const start of nextOf.keys()) {
      if (seen.has(start)) continue; const loop = []; let v = start;
      while (v != null && !seen.has(v)) { seen.add(v); loop.push(v); v = nextOf.get(v); }
      if (loop.length < 3) continue;
      const m = [0, 1, 2].map(a => loop.reduce((s, q) => s + P[3 * q + a], 0) / loop.length), mi = base + extraP.length / 3; extraP.push(...m);
      // the cap's texture: the colour at one loop corner (a flat patch), so the cut face reads as the part's own colour
      const anyTri = [...half.values()].find(h => h[0] === loop[0]), u0 = anyTri ? uvp[6 * anyTri[2] + 2 * anyTri[3]] : 0, v0 = anyTri ? uvp[6 * anyTri[2] + 2 * anyTri[3] + 1] : 0;
      for (let k = 0; k < loop.length; k++) { capT.push(loop[(k + 1) % loop.length], loop[k], mi); capUv.push(u0, v0, u0, v0, u0, v0); }
      caps++;
    }
    const Pall = new Float32Array(P.length + extraP.length); Pall.set(P); Pall.set(extraP, P.length);
    const sp = split(Pall, Uint32Array.from([...Tp, ...capT]), Float32Array.from([...uvp, ...capUv]), mesh.outward !== false);
    const j = rig.joints[b].pos; for (let i = 0; i < sp.pos.length; i += 3) { sp.pos[i] -= j[0]; sp.pos[i + 1] -= j[1]; sp.pos[i + 2] -= j[2]; }
    meshes.push({ name: rig.joints[b].name, primitives: [{ attributes: { POSITION: add(sp.pos, 5126, 'VEC3', true), NORMAL: add(sp.nrm, 5126, 'VEC3'), TEXCOORD_0: add(sp.st, 5126, 'VEC2') }, indices: add(sp.idx, 5125, 'SCALAR'), material: 0 }] });
    nodes.push({ name: `${rig.joints[b].name}_piece`, mesh: meshes.length - 1, joint: b });
  }
  // rebuilt pieces (armfill.mjs): their own colour per vertex, no texture, seen from both sides
  for (const ex of extras) {
    const b = rig.joints.findIndex(j => j.name === ex.bone); if (b < 0) continue;
    const j = rig.joints[b].pos, pos = Float32Array.from(ex.positions), nrm = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) { pos[i] -= j[0]; pos[i + 1] -= j[1]; pos[i + 2] -= j[2]; }
    for (let k = 0; k < ex.indices.length; k += 3) { const [a, c, d] = [ex.indices[k], ex.indices[k + 1], ex.indices[k + 2]], e1 = [0, 1, 2].map(q => pos[3 * c + q] - pos[3 * a + q]), e2 = [0, 1, 2].map(q => pos[3 * d + q] - pos[3 * a + q]), nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; for (const v of [a, c, d]) for (let q = 0; q < 3; q++) nrm[3 * v + q] += nn[q]; }
    for (let i = 0; i < nrm.length; i += 3) { const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1; nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l; }
    meshes.push({ name: `${ex.bone}_rebuilt`, primitives: [{ attributes: { POSITION: add(pos, 5126, 'VEC3', true), NORMAL: add(nrm, 5126, 'VEC3'), COLOR_0: add(Float32Array.from(ex.colors, c => Math.pow(Math.max(0, c), 2.2)), 5126, 'VEC3') }, indices: add(Uint32Array.from(ex.indices), 5125, 'SCALAR'), material: 1 }] });
    nodes.push({ name: `${ex.bone}_rebuilt`, mesh: meshes.length - 1, joint: b });
  }
  const all = [...jn];
  for (const nd of nodes) { const ni = all.length; all.push({ name: nd.name, mesh: nd.mesh }); all[nd.joint].children.push(ni); }
  for (const nd of all) if (nd.children && !nd.children.length) delete nd.children;
  bufs.push(jpeg);
  const json = {
    asset: { version: '2.0', generator: 'splatify' }, extensionsUsed: ['KHR_materials_unlit'], scene: 0, scenes: [{ nodes: [0] }], nodes: all, meshes, accessors,
    materials: [material, { name: 'rebuilt', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true, extensions: { KHR_materials_unlit: {} } }], textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], images: [{ bufferView: bufs.length - 1, mimeType: 'image/jpeg' }],
  };
  return { glb: glb(json, bufs), pieces: nodes.length, caps };
}

// The skinned surface posed (for previews): pose = { bone: [x, y, z] degrees }, rotations about each joint in the
// parent's frame (joints carry no rotation of their own), returns new positions.
export function posed(P, rig, pose) {
  const nj = rig.joints.length, R = [], G = []; // global rotation (3x3) and translation per joint
  const rot = ([x, y, z]) => { const r = Math.PI / 180, [cx, sx, cy, sy, cz, sz] = [Math.cos(x * r), Math.sin(x * r), Math.cos(y * r), Math.sin(y * r), Math.cos(z * r), Math.sin(z * r)];
    return [cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz, cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz, -sy, sx * cy, cx * cy]; };
  const mul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]));
  const app = (m, v) => [0, 1, 2].map(i => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
  for (let i = 0; i < nj; i++) {
    const j = rig.joints[i], L = rot(pose[j.name] || [0, 0, 0]);
    if (j.parent < 0) { R[i] = L; G[i] = j.pos.slice(); continue; }
    const p = j.parent, rel = j.pos.map((v, a) => v - rig.joints[p].pos[a]);
    R[i] = mul(R[p], L); G[i] = app(R[p], rel).map((v, a) => v + G[p][a]);
  }
  const out = new Float32Array(P.length);
  for (let v = 0; v < P.length / 3; v++) for (let k = 0; k < 4; k++) {
    const w = rig.W[4 * v + k]; if (!w) continue; const b = rig.J[4 * v + k], local = [0, 1, 2].map(a => P[3 * v + a] - rig.joints[b].pos[a]), q = app(R[b], local);
    for (let a = 0; a < 3; a++) out[3 * v + a] += w * (q[a] + G[b][a]);
  }
  return out;
}

// ── The Pose page (js/pose-page.js, 2026-12-07) ──
// One surface that bends at the joints, as the rigged figure: each point follows one bone, or two blended where they
// meet (js/rig.js J, W). The user asked for this over rigid pieces: a bent knee or elbow stretches smoothly instead of
// showing a cut. Arrays for drawing: one vertex per texture point, its two bones and weights, and the part it belongs to.
// Bridges cut: where the scan touched two parts that aren't joined in the body (a hand against the thigh, two legs
// pressed together), the surface ran across between them, and posing them apart drew it out as a long thin spike (the
// user's raised hand, 2026-12-07). A triangle is cut only when it joins two different limbs, or the body and a limb
// past its first bone (forearm, hand, shin, foot). Cutting every pair not joined bone to bone also cut where the upper
// arm meets the waist at the armpit, and moving the arm opened a hole there (2026-12-07). Returns { indices, uv, cut }.
const TORSO = new Set(['hips', 'spine', 'chest', 'neck', 'head']);
export function cutBridges(indices, uv, rig) {
  const J = rig.joints, limb = J.map((j, i) => { if (TORSO.has(j.name)) return -1; let k = i; while (J[k].parent >= 0 && !TORSO.has(J[J[k].parent].name)) k = J[k].parent; return k; });
  const first = J.map((j, i) => limb[i] === i); // a limb's first bone: upper arm, thigh
  const ok = (a, b) => (limb[a] < 0 && limb[b] < 0) || (limb[a] >= 0 && limb[a] === limb[b]) || (limb[a] < 0 ? first[b] : limb[b] < 0 ? first[a] : false);
  const keep = [];
  for (let f = 0; f < indices.length / 3; f++) { const r = [0, 1, 2].map(k => rig.region[indices[3 * f + k]]); if (ok(r[0], r[1]) && ok(r[1], r[2]) && ok(r[0], r[2])) keep.push(f); }
  const T = new Uint32Array(3 * keep.length), U = new Float32Array(6 * keep.length);
  keep.forEach((f, i) => { T.set(indices.subarray(3 * f, 3 * f + 3), 3 * i); U.set(uv.subarray(6 * f, 6 * f + 6), 6 * i); });
  return { indices: T, uv: U, cut: indices.length / 3 - keep.length };
}

export function skinArrays(mesh, uv, rig, outward = true) {
  const sp = split(mesh.positions, mesh.indices, uv, outward), n = sp.from.length, j = new Uint8Array(2 * n), w = new Float32Array(2 * n), region = new Uint8Array(n);
  sp.from.forEach((v, i) => { j[2 * i] = rig.J[4 * v]; j[2 * i + 1] = rig.J[4 * v + 1]; w[2 * i] = rig.W[4 * v]; w[2 * i + 1] = rig.W[4 * v + 1]; region[i] = rig.region[v]; });
  return { pos: sp.pos, st: sp.st, idx: sp.idx, j, w, region };
}

// pose: { bone: [x, y, z] degrees }, each a turn about the joint in its parent's frame (the figure faces +z, y up, its
// left +x: x bends forward and back, z raises to the side, y twists). Per joint: R (3x3, row-major) and G (its place).
export const turn3 = ([x, y, z]) => { const r = Math.PI / 180, [cx, sx, cy, sy, cz, sz] = [Math.cos(x * r), Math.sin(x * r), Math.cos(y * r), Math.sin(y * r), Math.cos(z * r), Math.sin(z * r)];
  return [cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz, cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz, -sy, sx * cy, cx * cy]; };
const mul3 = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]));
const app3 = (m, v) => [0, 1, 2].map(i => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
export function poseTransforms(joints, pose) {
  const R = [], G = [];
  joints.forEach((j, i) => {
    const L = turn3(pose[j.name] || [0, 0, 0]);
    if (j.parent < 0) { R[i] = L; G[i] = j.pos.slice(); return; }
    const p = j.parent; R[i] = mul3(R[p], L); G[i] = app3(R[p], j.pos.map((v, a) => v - joints[p].pos[a])).map((v, a) => v + G[p][a]);
  });
  return { R, G };
}
// a 3x3 rotation as a quaternion [x, y, z, w]
export function quat3(m) {
  const [a, b, c, d, e, f, g, h, i] = m, t = a + e + i;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); return [(h - f) * s, (c - g) * s, (d - b) * s, 0.25 / s]; }
  if (a > e && a > i) { const s = 2 * Math.sqrt(1 + a - e - i); return [0.25 * s, (b + d) / s, (c + g) / s, (h - f) / s]; }
  if (e > i) { const s = 2 * Math.sqrt(1 + e - a - i); return [(b + d) / s, 0.25 * s, (f + h) / s, (c - g) / s]; }
  const s = 2 * Math.sqrt(1 + i - a - e); return [(c + g) / s, (f + h) / s, 0.25 * s, (d - b) / s];
}

