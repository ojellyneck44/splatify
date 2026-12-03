// Round trip: random splats → float .ply → compressed .ply → decoded the way PlayCanvas decodes it.
import assert from 'node:assert/strict';
import { readPly, compressPly } from '../public/js/ply-compress.js';

const SH_C0 = 0.28209479177387814, K = 9;
const props = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', ...Array.from({ length: K }, (_, k) => `f_rest_${k}`), 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
const n = 1000, P = props.length, src = new Float32Array(n * P);
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
for (let i = 0; i < n; i++) {
  const v = Object.fromEntries(props.map(p => [p, 0]));
  Object.assign(v, { x: rnd() * 4 - 2, y: rnd() * 2, z: rnd() * 4 - 2, f_dc_0: rnd() * 2 - 1, f_dc_1: rnd() * 2 - 1, f_dc_2: rnd() * 2 - 1,
    opacity: rnd() * 8 - 4, scale_0: -5 + rnd() * 3, scale_1: -5 + rnd() * 3, scale_2: -5 + rnd() * 3 });
  for (let k = 0; k < K; k++) v[`f_rest_${k}`] = rnd() * 0.6 - 0.3;
  const q = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], l = Math.hypot(...q);
  [v.rot_0, v.rot_1, v.rot_2, v.rot_3] = q.map(x => x / l);
  props.forEach((p, j) => { src[i * P + j] = v[p]; });
}
src[5 * P] = NaN; // one broken splat is dropped
const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${props.map(p => `property float ${p}`).join('\n')}\nend_header\n`);
const file = new Uint8Array(head.length + src.byteLength); file.set(head); file.set(new Uint8Array(src.buffer), head.length);

const ply = readPly(file.buffer);
assert.equal(ply.n, n);
const { n: m, chunks, parts } = compressPly(ply);
assert.equal(m, n - 1);
assert.equal(chunks, Math.ceil(m / 256));
const bytes = Buffer.concat(parts.map(p => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
const text = bytes.subarray(0, 2000).toString('latin1'), hEnd = text.indexOf('end_header\n') + 11;
assert.match(text, /element chunk \d+\nproperty float min_x/);
assert.match(text, /element sh 999\n/);
assert.ok(bytes.length < src.byteLength / 3, `compressed to ${bytes.length} of ${src.byteLength} bytes`);

// Decode, as PlayCanvas's GSplatCompressedData does.
assert.match(text, /comment splattle, rotations w x y z\n/);
const body = bytes.buffer.slice(bytes.byteOffset + hEnd, bytes.byteOffset + bytes.length);
const ch = new Float32Array(body, 0, chunks * 18), vt = new Uint32Array(body, chunks * 72, m * 4), shb = new Uint8Array(body, chunks * 72 + m * 16, m * K);
const un = (v, bits) => (v & ((1 << bits) - 1)) / ((1 << bits) - 1), lerp = (a, b, t) => a + (b - a) * t;
const decoded = [];
for (let k = 0; k < m; k++) {
  const c = ch.subarray((k >> 8) * 18, (k >> 8) * 18 + 18), [p, r, s, col] = vt.subarray(k * 4, k * 4 + 4);
  const pos = [lerp(c[0], c[3], un(p >>> 21, 11)), lerp(c[1], c[4], un(p >>> 11, 10)), lerp(c[2], c[5], un(p, 11))];
  const sc = [lerp(c[6], c[9], un(s >>> 21, 11)), lerp(c[7], c[10], un(s >>> 11, 10)), lerp(c[8], c[11], un(s, 11))];
  const norm = 1 / (Math.SQRT2 * 0.5), a = (un(r >>> 20, 10) - 0.5) * norm, b = (un(r >>> 10, 10) - 0.5) * norm, cc = (un(r, 10) - 0.5) * norm;
  const mm = Math.sqrt(Math.max(0, 1 - (a * a + b * b + cc * cc)));
  const xyzw = [[a, b, cc, mm], [mm, b, cc, a], [b, mm, cc, a], [b, cc, mm, a]][r >>> 30]; // PlayCanvas 2.24's unpackRot, case for case
  const rgb = [lerp(c[12], c[15], un(col >>> 24, 8)), lerp(c[13], c[16], un(col >>> 16, 8)), lerp(c[14], c[17], un(col >>> 8, 8))];
  decoded.push({ pos, sc, q: [xyzw[3], xyzw[0], xyzw[1], xyzw[2]], dc: rgb.map(v => (v - 0.5) / SH_C0), alpha: un(col, 8), sh: [...shb.subarray(k * K, k * K + K)].map(v => (v / 255 - 0.5) * 8) });
}

// Match each decoded splat back to its source by position, then check every field is close.
const srcRows = [...Array(n).keys()].filter(i => i !== 5).map(i => Object.fromEntries(props.map((p, j) => [p, src[i * P + j]])));
let worst = { pos: 0, sc: 0, q: 0, dc: 0, alpha: 0, sh: 0 };
for (const d of decoded) {
  let best = null, bd = Infinity;
  for (const s of srcRows) { const e = Math.hypot(s.x - d.pos[0], s.y - d.pos[1], s.z - d.pos[2]); if (e < bd) { bd = e; best = s; } }
  worst.pos = Math.max(worst.pos, bd);
  worst.sc = Math.max(worst.sc, ...[0, 1, 2].map(a => Math.abs(best[`scale_${a}`] - d.sc[a])));
  const dq = Math.abs(best.rot_0 * d.q[0] + best.rot_1 * d.q[1] + best.rot_2 * d.q[2] + best.rot_3 * d.q[3]); // same rotation up to sign
  worst.q = Math.max(worst.q, 1 - dq);
  worst.dc = Math.max(worst.dc, ...[0, 1, 2].map(a => Math.abs(best[`f_dc_${a}`] - d.dc[a])));
  worst.alpha = Math.max(worst.alpha, Math.abs(1 / (1 + Math.exp(-best.opacity)) - d.alpha));
  worst.sh = Math.max(worst.sh, ...[...Array(K).keys()].map(k => Math.abs(best[`f_rest_${k}`] - d.sh[k])));
}
assert.ok(worst.pos < 0.01, `position error ${worst.pos}`);
assert.ok(worst.sc < 0.01, `scale error ${worst.sc}`);
assert.ok(worst.q < 1e-3, `rotation error ${worst.q}`);
assert.ok(worst.dc < 0.03, `colour error ${worst.dc}`);
assert.ok(worst.alpha < 0.003, `opacity error ${worst.alpha}`);
assert.ok(worst.sh < 0.02, `sh error ${worst.sh}`);
console.log('ply-compress ok', Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toExponential(2)])));

// A file from before 2026-12-03 (rotations packed x, y, z, w) is repacked to exactly what the fixed compressor writes.
{
  const { repackOldRotations, OLD_COMMENT, NEW_COMMENT } = await import('../public/js/ply-rot.js');
  const fixed = new Uint8Array(bytes), old = new Uint8Array(bytes), dv = new DataView(old.buffer);
  for (let i = 0; i < m; i++) { // the old packing, written from the new: index back one, w to the end of the three
    const o = hEnd + chunks * 72 + i * 16 + 4, r = dv.getUint32(o, true), big = r >>> 30, a = (r >>> 20) & 1023, b = (r >>> 10) & 1023, c = r & 1023;
    const [p, q, s] = big === 0 ? [a, b, c] : [b, c, a];
    dv.setUint32(o, (((big + 3) & 3) << 30 | p << 20 | q << 10 | s) >>> 0, true);
  }
  const at = text.indexOf(NEW_COMMENT); old.set(new TextEncoder().encode(OLD_COMMENT), at);
  assert.ok(repackOldRotations(old), 'an old file is recognised');
  assert.deepEqual(old, fixed);
  assert.equal(repackOldRotations(fixed), false, 'a new file is left alone');
  console.log('ply-rot ok');
}
