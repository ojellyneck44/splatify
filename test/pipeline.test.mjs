import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanPly, plyStats, PRESETS, LIVE } from '../mac/pipeline.mjs';

// Three gaussians: a solid round one, near-invisible fog, and a faint needle. Clean-up keeps only the first.
const props = ['x', 'y', 'z', 'opacity', 'scale_0', 'scale_1', 'scale_2'];
const rows = [
  [0, 0, 0, 3, Math.log(0.1), Math.log(0.1), Math.log(0.1)],      // solid
  [1, 0, 0, -5, Math.log(0.1), Math.log(0.1), Math.log(0.1)],     // fog, opacity ~0.007
  [4, 0, 0, 3, Math.log(0.001), Math.log(0.5), Math.log(0.5)],    // flat disc (a bit of floor): kept as it is
  [2, 0, 0, 0, Math.log(0.001), Math.log(0.001), Math.log(1)],    // needle 1000:1, opacity 0.5... borderline: kept but thickened
  [3, 0, 0, -1, Math.log(0.001), Math.log(0.001), Math.log(1)],   // faint needle, opacity ~0.27: dropped
];
const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${rows.length}\n${props.map(p => `property float ${p}`).join('\n')}\nend_header\n`;
const dir = mkdtempSync(join(tmpdir(), 'pipe-')), src = join(dir, 'in.ply'), dst = join(dir, 'out.ply');
writeFileSync(src, Buffer.concat([Buffer.from(header), Buffer.from(new Float32Array(rows.flat()).buffer)]));

assert.deepEqual(plyStats(src), { gaussians: 5, needlePct: 40, fogPct: 20 });
const s = cleanPly(src, dst);
assert.equal(s.before, 5);
assert.equal(s.gaussians, 3, 'fog and the faint needle are dropped; the disc stays');
assert.equal(plyStats(dst).needlePct, 0, 'the kept needle is thickened to 20:1');
for (const v of ['stamp', 'chisel', 'forge']) { // growth has to finish before training ends, so the last steps refine (the first v1's flaw)
  const f = PRESETS[v].flags, stop = f.includes('--growth-stop-iter') ? +f[f.indexOf('--growth-stop-iter') + 1] : 15000;
  assert.ok(stop < PRESETS[v].steps, `${v} stops growing before it stops training`);
}
{ // the disc's shape is untouched (flat surfaces must stay flat)
  const buf = readFileSync(dst), body = new Float32Array(buf.buffer.slice(buf.byteOffset + buf.indexOf('end_header\n') + 11, buf.byteOffset + buf.length));
  const disc = [...Array(body.length / props.length).keys()].map(k => body.subarray(k * props.length, (k + 1) * props.length)).find(r => r[0] === 4);
  assert.ok(disc && Math.abs(disc[4] - Math.log(0.001)) < 1e-6, 'disc kept flat');
}
console.log('pipeline ok');
