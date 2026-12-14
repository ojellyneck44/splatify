// The true distance of what each frame shows, measured by matching small patches between frames (multi-view stereo). A splat looks
// right from where it was filmed whatever its depth: on a plain sofa or cabinet its blobs are 5-10 cm out both ways, and a
// model made from them is dented (a made-up room, scripts/dev/roommodel.mjs, 2026-12-13). The faint grain of real surfaces is
// enough to match, with the cameras known to a millimetre. PatchMatch (Bleyer 2011; Schönberger 2016; Xu & Tao 2019, ACMH),
// on the graphics card: each pixel holds a small plane, tries its neighbours' and a few changes of its own, and keeps the one
// under which its patch looks the same in the other frames.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mul = (R, v) => [0, 1, 2].map(i => R[3 * i] * v[0] + R[3 * i + 1] * v[1] + R[3 * i + 2] * v[2]);
const K = 8; // frames each is matched against

const WGSL = /* wgsl */`
struct Src { r0: vec4f, r1: vec4f, r2: vec4f, k: vec4f };                  // the camera from the reference's: rows with the shift, f fy cx cy
struct U { size: vec4u, k: vec4f, range: vec4f, src: array<Src, ${K}> };   // size: w h layer pass, range: near far seed sources
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var img: texture_2d_array<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<storage, read_write> plane: array<vec4f>;        // normal, depth
@group(0) @binding(4) var<storage, read_write> cost: array<f32>;
@group(0) @binding(5) var<storage, read> layers: array<u32>;
var<private> seed: u32;
var<private> ref_: array<f32, 36>;
var<private> wt: array<f32, 36>;
var<private> mr: f32;
var<private> vr: f32;
fn rnd() -> f32 { seed = seed * 747796405u + 2891336453u; let w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u; return f32((w >> 22u) ^ w) / 4294967296.0; }
fn ray(p: vec2f) -> vec3f { return vec3f((p - u.k.zw) / u.k.xy, 1.0); }
fn load(p: vec2i) {
  let c = textureLoad(img, clamp(p, vec2i(0), vec2i(u.size.xy) - 1), u.size.z, 0).r; var s = 0.0; var a = 0.0; var b = 0.0;
  for (var i = 0; i < 36; i++) { let o = vec2i(i % 6, i / 6) * 2 - 5; let v = textureLoad(img, clamp(p + o, vec2i(0), vec2i(u.size.xy) - 1), u.size.z, 0).r; let w = exp(-abs(v - c) / 0.12 - dot(vec2f(o), vec2f(o)) / 60.0); ref_[i] = v; wt[i] = w; s += w; a += w * v; b += w * v * v; }
  mr = a / s; vr = b / s - mr * mr; for (var i = 0; i < 36; i++) { wt[i] /= s; }
}
fn match_(p: vec2i, h: vec4f) -> f32 {
  let q = vec2f(p) + 0.5; let r = ray(q); let c = dot(h.xyz, r) * h.w; if (abs(dot(h.xyz, normalize(r))) < 0.1 || h.w < u.range.x || h.w > u.range.y) { return 2.0; }
  let N = i32(u.range.w); var best = vec4f(2.0); // the four frames that agree best: what stands in the way in some others is no evidence
  for (var s = 0; s < N; s++) {
    let S = u.src[s]; var a = 0.0; var b = 0.0; var x = 0.0; var ok = true; let L = layers[s];
    for (var i = 0; i < 36; i++) {
      let o = vec2f(vec2i(i % 6, i / 6) * 2 - 5); let g = ray(q + o); let X = vec4f(g * (c / dot(h.xyz, g)), 1.0); let z = dot(S.r2, X); if (z <= 0.0) { ok = false; break; }
      let t = (S.k.xy * vec2f(dot(S.r0, X), dot(S.r1, X)) / z + S.k.zw) / vec2f(u.size.xy); if (any(t < vec2f(0.0)) || any(t > vec2f(1.0))) { ok = false; break; }
      let v = textureSampleLevel(img, smp, t, L, 0.0).r; a += wt[i] * v; b += wt[i] * v * v; x += wt[i] * v * ref_[i];
    }
    if (!ok) { continue; }
    let e = 1.0 - clamp((x - a * mr) / sqrt((vr + 2e-6) * (max(b - a * a, 0.0) + 2e-6)), -1.0, 1.0);
    if (e < best.x) { best = vec4f(e, best.xyz); } else if (e < best.y) { best = vec4f(best.x, e, best.yz); } else if (e < best.z) { best = vec4f(best.xy, e, best.z); } else if (e < best.w) { best.w = e; }
  }
  return dot(best, vec4f(0.25));
}
fn turned(n: vec3f, r: vec3f, by: f32) -> vec3f { var m = normalize(n + by * (vec3f(rnd(), rnd(), rnd()) * 2.0 - 1.0)); if (dot(m, r) > 0.0) { m = -m; } return m; }
@compute @workgroup_size(8, 8) fn start(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size.xy)) { return; } let i = g.y * u.size.x + g.x; seed = i * 1973u + u32(u.range.z) * 9277u; rnd(); load(vec2i(g.xy)); let r = normalize(ray(vec2f(g.xy) + 0.5));
  var h = plane[i]; if (h.w <= 0.0) { h = vec4f(turned(-r, r, 0.8), 1.0 / mix(1.0 / u.range.x, 1.0 / u.range.y, rnd())); } if (dot(h.xyz, h.xyz) < 0.5) { h = vec4f(turned(-r, r, 0.8), h.w * (0.9 + 0.2 * rnd())); }
  plane[i] = h; cost[i] = match_(vec2i(g.xy), h);
}
@compute @workgroup_size(8, 8) fn step(@builtin(global_invocation_id) g: vec3u) {
  let p = vec2i(i32(g.x) * 2 + i32((g.y + u.size.w) & 1u), i32(g.y)); let wh = vec2i(u.size.xy); if (any(p >= wh)) { return; } let i = p.y * wh.x + p.x;
  seed = u32(i) * 1973u + u32(u.range.z) * 9277u + u.size.w * 26699u; rnd(); load(p); let r = ray(vec2f(p) + 0.5); let n1 = normalize(r); var h = plane[i]; var e = cost[i];
  let O = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
  for (var k = 0; k < 12; k++) { // neighbours beside it, a little way off and further, whichever way is best so far
    let far = array<i32, 3>(1, 5, 17)[k / 4]; let q = p + O[k % 4] * far; if (any(q < vec2i(0)) || any(q >= wh)) { continue; } let m = plane[q.y * wh.x + q.x]; if (cost[q.y * wh.x + q.x] > e + 0.3) { continue; }
    let d = dot(m.xyz, r); if (abs(d) < 1e-4) { continue; } let t = vec4f(m.xyz, dot(m.xyz, ray(vec2f(q) + 0.5)) * m.w / d); let c = match_(p, t); if (c < e) { e = c; h = t; }
  }
  let s = pow(0.5, f32(u.size.w) / 2.0);
  for (var k = 0; k < 4; k++) { var t = h; let j = 0.1 * s * (rnd() * 2.0 - 1.0); if (k == 0) { t.w *= 1.0 + j; } else if (k == 1) { t = vec4f(turned(h.xyz, n1, s), h.w); } else if (k == 2) { t = vec4f(turned(h.xyz, n1, 0.5 * s), h.w * (1.0 + 0.2 * j)); } else { t = vec4f(turned(h.xyz, n1, 1.0), 1.0 / mix(1.0 / u.range.x, 1.0 / u.range.y, rnd())); } let c = match_(p, t); if (c < e) { e = c; h = t; } }
  plane[i] = h; cost[i] = e;
}`;

// For each frame the others to match it with: many of the measured points in both, seen 4° to 40° apart.
export function partners(cams, points, most = K) {
  const C = cams.map(c => [0, 1, 2].map(a => -(c.R[a] * c.t[0] + c.R[3 + a] * c.t[1] + c.R[6 + a] * c.t[2]))), some = points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 3000)) === 0);
  const sees = cams.map(c => some.map(X => { const q = mul(c.R, X), z = q[2] + c.t[2]; if (z <= 0) return 0; const x = c.f * (q[0] + c.t[0]) / z + c.cx, y = (c.fy ?? c.f) * (q[1] + c.t[1]) / z + c.cy; return x > 0 && y > 0 && x < c.w && y < c.h ? z : 0; }));
  return cams.map((c, i) => cams.map((_, j) => {
    if (i === j) return [0, j]; const base = Math.hypot(...C[i].map((v, a) => v - C[j][a])); if (dot(c.R.slice(6), cams[j].R.slice(6)) < 0.5) return [0, j]; let s = 0;
    some.forEach((X, p) => { if (!sees[i][p] || !sees[j][p]) return; const a = X.map((v, k) => v - C[i][k]), b = X.map((v, k) => v - C[j][k]), la = Math.hypot(...a), lb = Math.hypot(...b), t = Math.acos(Math.min(1, dot(a, b) / la / lb)) * 180 / Math.PI; s += Math.exp(-((t - 10) ** 2) / (t < 10 ? 18 : 200)) * Math.min(la / lb, lb / la) ** 2; });
    return [base > 0 ? s : 0, j];
  }).filter(v => v[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, most).map(v => v[1]));
}

// cams: [{ R, t, f, fy?, cx, cy, w, h }] (world to camera), gray: one Uint8Array W x H each, points: [[x, y, z]] measured by the camera solve.
// Returns per frame { depth, normal (camera's directions), cost }, W x H.
export async function stereo(device, cams, gray, W, H, points, { rounds = 8, onProgress = () => {}, only = null } = {}) {
  const tex = device.createTexture({ size: [W, H, cams.length], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }), pad = Math.ceil(W / 256) * 256;
  gray.forEach((g, i) => { const b = new Uint8Array(pad * H); for (let y = 0; y < H; y++) b.set(g.subarray(y * W, (y + 1) * W), y * pad); device.queue.writeTexture({ texture: tex, origin: [0, 0, i] }, b, { bytesPerRow: pad }, [W, H]); });
  const B = GPUBufferUsage, buf = (size, usage) => device.createBuffer({ size, usage }), ub = buf(48 + 64 * K, B.UNIFORM | B.COPY_DST), plane = buf(16 * W * H, B.STORAGE | B.COPY_DST | B.COPY_SRC), cost = buf(4 * W * H, B.STORAGE | B.COPY_SRC), lay = buf(4 * K, B.STORAGE | B.COPY_DST), back = buf(20 * W * H, B.MAP_READ | B.COPY_DST);
  const module = device.createShaderModule({ code: WGSL }), layout = device.createBindGroupLayout({ entries: [{ binding: 0, buffer: {} }, { binding: 1, texture: { viewDimension: '2d-array' } }, { binding: 2, sampler: {} }, { binding: 3, buffer: { type: 'storage' } }, { binding: 4, buffer: { type: 'storage' } }, { binding: 5, buffer: { type: 'read-only-storage' } }].map(e => ({ ...e, visibility: GPUShaderStage.COMPUTE })) }), pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const [start, step] = await Promise.all(['start', 'step'].map(entryPoint => device.createComputePipelineAsync({ layout: pl, compute: { module, entryPoint } })));
  const group = device.createBindGroup({ layout, entries: [{ buffer: ub }, tex.createView({ dimension: '2d-array' }), device.createSampler({ magFilter: 'linear', minFilter: 'linear' }), { buffer: plane }, { buffer: cost }, { buffer: lay }].map((resource, binding) => ({ binding, resource })) });
  const near = partners(cams, points), out = new Array(cams.length).fill(null), cam = cams.map(c => ({ ...c, kx: W / c.w, ky: H / c.h }));
  for (let i = 0; i < cams.length; i++) {
    if (only && !only.has(i)) continue; const c = cam[i], src = near[i]; if (src.length < 4) continue;
    // where a pixel starts from: the nearest measured point about it (or anywhere), so most begin near the truth
    const init = new Float32Array(4 * W * H), z = [], G = 24, gw = Math.ceil(W / G), gh = Math.ceil(H / G), cell = new Float32Array(gw * gh);
    for (const X of points) { const q = mul(c.R, X), d = q[2] + c.t[2]; if (d <= 0) continue; const x = (c.f * (q[0] + c.t[0]) / d + c.cx) * c.kx, y = ((c.fy ?? c.f) * (q[1] + c.t[1]) / d + c.cy) * c.ky; if (x < 0 || y < 0 || x >= W || y >= H) continue; z.push(d); const k = Math.floor(y / G) * gw + Math.floor(x / G); if (!cell[k] || d < cell[k]) cell[k] = d; }
    if (z.length < 20) continue; z.sort((a, b) => a - b); const lo = 0.6 * z[Math.floor(0.01 * z.length)], hi = 1.5 * z[Math.floor(0.99 * z.length)];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) init[4 * (y * W + x) + 3] = cell[Math.floor(y / G) * gw + Math.floor(x / G)];
    device.queue.writeBuffer(plane, 0, init); device.queue.writeBuffer(lay, 0, new Uint32Array(K).map((_, k) => src[k] ?? 0));
    const run = async (pass, pipe, w) => {
      const u = new ArrayBuffer(48 + 64 * K), n = new Uint32Array(u), f = new Float32Array(u); n.set([W, H, i, pass]); f.set([c.f * c.kx, (c.fy ?? c.f) * c.ky, c.cx * c.kx, c.cy * c.ky, lo, hi, i * 31 + pass, src.length], 4);
      src.forEach((j, k) => { const s = cam[j], R = [0, 1, 2].map(a => [0, 1, 2].map(b => dot(s.R.slice(3 * a, 3 * a + 3), c.R.slice(3 * b, 3 * b + 3)))), t = R.map((r, a) => s.t[a] - dot(r, c.t)); f.set([...R[0], t[0], ...R[1], t[1], ...R[2], t[2], s.f * s.kx, (s.fy ?? s.f) * s.ky, s.cx * s.kx, s.cy * s.ky], 12 + 16 * k); });
      device.queue.writeBuffer(ub, 0, u); const e = device.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(pipe); p.setBindGroup(0, group); p.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(H / 8)); p.end(); return e;
    };
    device.queue.submit([(await run(0, start, W)).finish()]); for (let k = 0; k < rounds; k++) device.queue.submit([(await run(k, step, Math.ceil(W / 2))).finish()]);
    const e = device.createCommandEncoder(); e.copyBufferToBuffer(plane, 0, back, 0, 16 * W * H); e.copyBufferToBuffer(cost, 0, back, 16 * W * H, 4 * W * H); device.queue.submit([e.finish()]); await back.mapAsync(GPUMapMode.READ);
    const m = new Float32Array(back.getMappedRange()), N = W * H, depth = new Float32Array(N), normal = new Float32Array(3 * N); for (let p = 0; p < N; p++) { depth[p] = m[4 * p + 3]; normal[3 * p] = m[4 * p]; normal[3 * p + 1] = m[4 * p + 1]; normal[3 * p + 2] = m[4 * p + 2]; } out[i] = { depth, normal, cost: m.slice(4 * N), src }; back.unmap();
    onProgress((i + 1) / cams.length);
  }
  for (const b of [ub, plane, cost, lay, back]) b.destroy(); tex.destroy(); return out;
}

// What other frames bear out: a depth stays when at least `least` of the frames it was matched with measured the same place
// (within `tol` of its distance, and 2 pixels), and becomes the average of theirs; the rest is 0.
export function agreed(maps, cams, W, H, { least = 2, tol = 0.01, worst = 0.8, step = 1 } = {}) {
  return maps.map((m, i) => {
    if (!m) return null; const c = cams[i], kx = W / c.w, ky = H / c.h, fx = c.f * kx, fy = (c.fy ?? c.f) * ky, cx = c.cx * kx, cy = c.cy * ky, out = new Float32Array(W * H), votes = new Uint8Array(W * H);
    for (let y = step >> 1; y < H; y += step) for (let x = step >> 1; x < W; x += step) {
      const o = y * W + x, d = m.depth[o]; if (!(d > 0) || m.cost[o] > worst) continue; const q = [(x + 0.5 - cx) / fx * d - c.t[0], (y + 0.5 - cy) / fy * d - c.t[1], d - c.t[2]], X = [0, 1, 2].map(a => c.R[a] * q[0] + c.R[3 + a] * q[1] + c.R[6 + a] * q[2]); let n = 1, sum = d;
      for (const j of m.src) { const s = maps[j], k = cams[j]; if (!s) continue; const p = mul(k.R, X), z = p[2] + k.t[2]; if (z <= 0) continue; const sx = W / k.w, sy = H / k.h, u = (k.f * (p[0] + k.t[0]) / z + k.cx) * sx, v = ((k.fy ?? k.f) * (p[1] + k.t[1]) / z + k.cy) * sy; if (u < 0 || v < 0 || u >= W || v >= H) continue;
        const e = s.depth[(v | 0) * W + (u | 0)]; if (Math.abs(e - z) > tol * z) continue;
        const b = [(Math.floor(u) + 0.5 - k.cx * sx) / (k.f * sx) * e - k.t[0], (Math.floor(v) + 0.5 - k.cy * sy) / ((k.fy ?? k.f) * sy) * e - k.t[1], e - k.t[2]], Y = [0, 1, 2].map(a => k.R[a] * b[0] + k.R[3 + a] * b[1] + k.R[6 + a] * b[2]), r = mul(c.R, Y), w = r[2] + c.t[2]; if (Math.hypot(fx * (r[0] + c.t[0]) / w + cx - x - 0.5, fy * (r[1] + c.t[1]) / w + cy - y - 0.5) > 2 || Math.abs(w - d) > tol * d) continue; n++; sum += w; }
      if (n > least) { out[o] = sum / n; votes[o] = n - 1; }
    }
    return { ...m, depth: out, votes };
  });
}

// All of them in one: the agreed depths as points, one to a cube `cell` across (the average of what fell in it), the cubes hit at
// least `least` times. colours(i): frame i's picture, W x H x 4 bytes, or nothing. Returns { pos: x, y, z, ..., rgb: 0-255, cell }.
export async function fuse(maps, cams, W, H, cell, { least = 2, step = 1, colours = null } = {}) {
  const at = new Map(), sum = []; // x, y, z, r, g, b, hits
  for (let i = 0; i < maps.length; i++) { if (!maps[i]) continue; const c = cams[i], kx = W / c.w, ky = H / c.h, depth = maps[i].depth, im = await colours?.(i);
    for (let y = step >> 1; y < H; y += step) for (let x = step >> 1; x < W; x += step) { const p = y * W + x, d = depth[p]; if (!d) continue; const q = [((x + 0.5) / kx - c.cx) / c.f * d - c.t[0], ((y + 0.5) / ky - c.cy) / (c.fy ?? c.f) * d - c.t[1], d - c.t[2]], X = [0, 1, 2].map(a => c.R[a] * q[0] + c.R[3 + a] * q[1] + c.R[6 + a] * q[2]);
      const k = (Math.floor(X[0] / cell) + 4096) + 8192 * (Math.floor(X[1] / cell) + 4096) + 67108864 * (Math.floor(X[2] / cell) + 4096); let o = at.get(k); if (o === undefined) { o = sum.length; at.set(k, o); sum.push(0, 0, 0, 0, 0, 0, 0); } for (let a = 0; a < 3; a++) { sum[o + a] += X[a]; if (im) sum[o + 3 + a] += im[4 * p + a]; } sum[o + 6]++; } }
  // a surface fills the cubes about it: a point with hardly any near it is a wrong match hanging in the air (two in three of those over 5 cm out)
  const on = [], block = new Map(), key = (o, i = 0, j = 0, k = 0) => (Math.floor(sum[o] / sum[o + 6] / (3 * cell)) + i + 4096) + 8192 * (Math.floor(sum[o + 1] / sum[o + 6] / (3 * cell)) + j + 4096) + 67108864 * (Math.floor(sum[o + 2] / sum[o + 6] / (3 * cell)) + k + 4096);
  for (let o = 0; o < sum.length; o += 7) if (sum[o + 6] >= least) { on.push(o); const k = key(o); block.set(k, (block.get(k) || 0) + 1); }
  const pos = [], rgb = []; for (const o of on) { let n = 0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) n += block.get(key(o, i, j, k)) || 0; if (n >= 20) for (let a = 0; a < 3; a++) { pos.push(sum[o + a] / sum[o + 6]); rgb.push(sum[o + 3 + a] / sum[o + 6]); } }
  return { pos: Float32Array.from(pos), rgb: Uint8Array.from(rgb), cell };
}

// Kept with the splat for its 3D model (points.bin): the cube's size, the least of each of x, y, z and the step, then each point as three 16-bit steps.
export function writeCloud({ pos, cell }) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const k = Math.max(...hi.map((v, a) => v - lo[a]), 1e-6) / 65535, b = new ArrayBuffer(20 + 2 * pos.length); new Float32Array(b, 0, 5).set([cell, ...lo, k]); const q = new Uint16Array(b, 20); for (let i = 0; i < pos.length; i++) q[i] = Math.round((pos[i] - lo[i % 3]) / k); return b;
}
export function readCloud(b) { const [cell, x, y, z, k] = new Float32Array(b, 0, 5), lo = [x, y, z], q = new Uint16Array(b, 20), pos = new Float32Array(q.length); for (let i = 0; i < q.length; i++) pos[i] = lo[i % 3] + k * q[i]; return { pos, cell }; }
