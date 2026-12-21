// Packs a standard 3DGS .ply (float32, INRIA layout) into PlayCanvas's compressed .ply, the one SuperSplat writes:
import { NEW_COMMENT } from './ply-rot.js';
// splats sorted along a Morton curve and cut into chunks of 256, each chunk storing its own min/max bounds, so a
// splat's position, scale, rotation and colour fit in four 32-bit words and its view-dependent colour in a byte per
// coefficient. About 6x smaller than the float file (250,000 splats: 26 MB down to about 6 MB), so a phone can
// upload it and a phone can download it. The PlayCanvas viewer reads it as is.
const SH_C0 = 0.28209479177387814, CHUNK = 256;

const unorm = (v, bits) => { const t = (1 << bits) - 1; return Math.max(0, Math.min(t, Math.floor(v * t + 0.5))); };
const frac = (v, lo, hi) => (hi - lo > 0 ? (v - lo) / (hi - lo) : 0);

// Spreads the low 10 bits of v so there are two zero bits between each, for a 30-bit 3-D Morton code.
function spread10(v) {
  v &= 0x3ff;
  v = (v | (v << 16)) & 0x30000ff;
  v = (v | (v << 8)) & 0x300f00f;
  v = (v | (v << 4)) & 0x30c30c3;
  v = (v | (v << 2)) & 0x9249249;
  return v;
}

export function readPly(buf) {
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 16)));
  const endAt = head.indexOf('end_header\n');
  if (!head.startsWith('ply') || endAt < 0 || !/binary_little_endian/.test(head)) throw new Error('Not a binary .ply');
  const lines = head.slice(0, endAt).split('\n');
  const n = +lines.find(l => l.startsWith('element vertex')).split(/\s+/)[2];
  const props = lines.filter(l => l.startsWith('property')).map(l => {
    const [, type, name] = l.trim().split(/\s+/);
    if (type !== 'float') throw new Error(`Only float .ply properties are supported, not ${type}`);
    return name;
  });
  const start = endAt + 'end_header\n'.length;
  return { n, props, data: new Float32Array(buf.slice(start, start + n * props.length * 4)) };
}

export function compressPly({ n: n0, props, data }) {
  const P = props.length, at = name => { const i = props.indexOf(name); if (i < 0) throw new Error(`.ply has no ${name}`); return i; };
  const X = at('x'), Y = at('y'), Z = at('z'), DC = [at('f_dc_0'), at('f_dc_1'), at('f_dc_2')], OP = at('opacity');
  const SC = [at('scale_0'), at('scale_1'), at('scale_2')], ROT = [at('rot_0'), at('rot_1'), at('rot_2'), at('rot_3')];
  const restIdx = props.map((p, i) => (p.startsWith('f_rest_') ? i : -1)).filter(i => i >= 0);
  const K = restIdx.length;

  // Keep only splats with finite numbers (one NaN would wreck its chunk's bounds).
  const keep = [];
  for (let i = 0; i < n0; i++) {
    const b = i * P;
    if (Number.isFinite(data[b + X] + data[b + Y] + data[b + Z] + data[b + OP] + data[b + SC[0]] + data[b + SC[1]] + data[b + SC[2]])) keep.push(i);
  }
  const n = keep.length;

  // Morton order, so neighbours in the file are neighbours in space and each chunk's bounds stay tight.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const i of keep) for (let a = 0; a < 3; a++) { const v = data[i * P + [X, Y, Z][a]]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  const code = new Uint32Array(n);
  for (let k = 0; k < n; k++) {
    const b = keep[k] * P;
    const q = a => Math.min(1023, Math.floor(1024 * frac(data[b + [X, Y, Z][a]], lo[a], hi[a])));
    code[k] = (spread10(q(0)) << 2 | spread10(q(1)) << 1 | spread10(q(2))) >>> 0;
  }
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => code[a] - code[b]).map(k => keep[k]);

  const chunks = Math.ceil(n / CHUNK);
  const chunkData = new Float32Array(chunks * 18), verts = new Uint32Array(n * 4), sh = new Uint8Array(n * K);
  const val = (i, c) => data[i * P + c];
  const scale = (i, a) => Math.max(-20, Math.min(20, val(i, SC[a])));
  const color = (i, a) => val(i, DC[a]) * SH_C0 + 0.5;

  for (let c = 0; c < chunks; c++) {
    const from = c * CHUNK, to = Math.min(n, from + CHUNK);
    const mn = new Array(9).fill(Infinity), mx = new Array(9).fill(-Infinity);
    for (let k = from; k < to; k++) {
      const i = order[k], v = [val(i, X), val(i, Y), val(i, Z), scale(i, 0), scale(i, 1), scale(i, 2), color(i, 0), color(i, 1), color(i, 2)];
      for (let j = 0; j < 9; j++) { if (v[j] < mn[j]) mn[j] = v[j]; if (v[j] > mx[j]) mx[j] = v[j]; }
    }
    // min_x.. max_x.., min_scale.. max_scale.., min_r.. max_r..
    chunkData.set([mn[0], mn[1], mn[2], mx[0], mx[1], mx[2], mn[3], mn[4], mn[5], mx[3], mx[4], mx[5], mn[6], mn[7], mn[8], mx[6], mx[7], mx[8]], c * 18);

    for (let k = from; k < to; k++) {
      const i = order[k], o = k * 4;
      verts[o] = (unorm(frac(val(i, X), mn[0], mx[0]), 11) << 21 | unorm(frac(val(i, Y), mn[1], mx[1]), 10) << 11 | unorm(frac(val(i, Z), mn[2], mx[2]), 11)) >>> 0;
      // Rotation, "smallest three": drop the largest of (w, x, y, z) (rot_0..rot_3, the format's order: before
      // 2026-12-03 this packed (x, y, z, w) and every splat rendered turned the wrong way, see ply-rot.js), store its
      // index and the other three in 10 bits.
      let q = [val(i, ROT[0]), val(i, ROT[1]), val(i, ROT[2]), val(i, ROT[3])];
      const ql = Math.hypot(...q) || 1; q = q.map(v => v / ql);
      if (!q.every(Number.isFinite)) q = [1, 0, 0, 0];
      let big = 0; for (let j = 1; j < 4; j++) if (Math.abs(q[j]) > Math.abs(q[big])) big = j;
      if (q[big] < 0) q = q.map(v => -v);
      let r = big;
      for (let j = 0; j < 4; j++) if (j !== big) r = (r << 10) | unorm(q[j] * Math.SQRT1_2 + 0.5, 10);
      verts[o + 1] = r >>> 0;
      verts[o + 2] = (unorm(frac(scale(i, 0), mn[3], mx[3]), 11) << 21 | unorm(frac(scale(i, 1), mn[4], mx[4]), 10) << 11 | unorm(frac(scale(i, 2), mn[5], mx[5]), 11)) >>> 0;
      const alpha = 1 / (1 + Math.exp(-val(i, OP)));
      verts[o + 3] = (unorm(frac(color(i, 0), mn[6], mx[6]), 8) << 24 | unorm(frac(color(i, 1), mn[7], mx[7]), 8) << 16 | unorm(frac(color(i, 2), mn[8], mx[8]), 8) << 8 | unorm(alpha, 8)) >>> 0;
      for (let j = 0; j < K; j++) sh[k * K + j] = unorm(val(i, restIdx[j]) / 8 + 0.5, 8);
    }
  }

  const f = s => `property float ${s}\n`;
  const header = `ply\nformat binary_little_endian 1.0\n${NEW_COMMENT}\n`
    + `element chunk ${chunks}\n`
    + ['min_x', 'min_y', 'min_z', 'max_x', 'max_y', 'max_z', 'min_scale_x', 'min_scale_y', 'min_scale_z', 'max_scale_x', 'max_scale_y', 'max_scale_z', 'min_r', 'min_g', 'min_b', 'max_r', 'max_g', 'max_b'].map(f).join('')
    + `element vertex ${n}\n` + ['packed_position', 'packed_rotation', 'packed_scale', 'packed_color'].map(s => `property uint ${s}\n`).join('')
    + (K ? `element sh ${n}\n` + restIdx.map((_, j) => `property uchar f_rest_${j}\n`).join('') : '')
    + 'end_header\n';
  const parts = [new TextEncoder().encode(header), chunkData, verts];
  if (K) parts.push(sh);
  return { n, of: n0, chunks, parts };
}

export async function compressPlyBlob(blob) {
  const { parts, n, of } = compressPly(readPly(await blob.arrayBuffer()));
  return Object.assign(new Blob(parts, { type: 'application/octet-stream' }), { n, of }); // how many of them had sound numbers
}
