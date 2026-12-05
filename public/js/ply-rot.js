// Splats compressed by splatify before 2026-12-03 packed each rotation in the order (x, y, z, w), while the compressed
// .ply format (PlayCanvas, splat-transform) reads (w, x, y, z): every splat rendered turned the wrong way, which showed
// as smeared, streaky backgrounds and dark faces (a splat scored 27.6 dB in training and looked smeared everywhere).
// Those files say "comment made on a phone by splatify"; repackOldRotations rewrites their rotations in place, and
// the comment (same length, so nothing moves) to the one the fixed compressor writes.
export const OLD_COMMENT = 'comment made on a phone by splattle';
export const NEW_COMMENT = 'comment splattle, rotations w x y z'; // same length as OLD_COMMENT. Both keep the app's old name (splattle, before splatify): they mark files already saved

// bytes: Uint8Array of a whole .ply. Returns true when it was an old file (now fixed).
export function repackOldRotations(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const at = head.indexOf(OLD_COMMENT), end = head.indexOf('end_header\n');
  if (at < 0 || end < 0 || at > end) return false;
  const chunks = +(head.match(/element chunk (\d+)/)?.[1] ?? NaN), n = +(head.match(/element vertex (\d+)/)?.[1] ?? NaN);
  if (!Number.isFinite(chunks) || !Number.isFinite(n)) return false;
  const start = new TextEncoder().encode(head.slice(0, end + 11)).length, words = start + chunks * 72;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < n; i++) {
    const o = words + i * 16 + 4, r = dv.getUint32(o, true), big = r >>> 30;
    const a = (r >>> 20) & 1023, b = (r >>> 10) & 1023, c = r & 1023;
    // old index counts (x, y, z, w), new counts (w, x, y, z); the three kept values move w to the front
    const [p, q, s] = big === 3 ? [a, b, c] : [c, a, b];
    dv.setUint32(o, (((big + 1) & 3) << 30 | p << 20 | q << 10 | s) >>> 0, true);
  }
  bytes.set(new TextEncoder().encode(NEW_COMMENT), new TextEncoder().encode(head.slice(0, at)).length);
  return true;
}
