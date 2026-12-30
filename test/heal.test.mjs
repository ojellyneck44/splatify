import test from 'node:test';
import assert from 'node:assert/strict';
import { compressPly } from '../public/js/ply-compress.js';
import { readSplats } from '../public/js/mesh.js';
import { openSplat, bandsTurned } from '../public/js/heal.js';

const PROPS = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', ...Array.from({ length: 9 }, (_, i) => `f_rest_${i}`), 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
const dc = v => (v - 0.5) / 0.28209479177387814;
// A dome of radius 1, blue-green getting lighter one way, with a red bump on its top
function dome() {
  const rows = []; let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 24000; i++) { const z = rnd(), a = rnd() * 6.283, r = Math.sqrt(1 - z * z), n = [r * Math.cos(a), r * Math.sin(a), z], red = Math.hypot(n[0], n[1]) < 0.06, h = red ? 1.03 : 1, q = [1 + n[2], -n[1], n[0], 0], l = Math.hypot(...q);
    rows.push([...n.map(v => v * h), ...(red ? [0.9, 0.1, 0.1] : [0.2, 0.5 + 0.2 * n[0], 0.6]).map(dc), ...new Array(9).fill(0.1), 3, Math.log(0.012), Math.log(0.012), Math.log(0.002), ...q.map(v => v / l)]); }
  return { n: rows.length, props: PROPS, data: Float32Array.from(rows.flat()) };
}
const file = async () => new Blob(compressPly(dome()).parts).arrayBuffer();

test('a red bump is healed: gone, the dome closed in its own colour, everything else untouched', async () => {
  const buf = await file(), before = readSplats(buf.slice(0)), H = openSplat(buf), eye = [0, 0, 3], hit = H.pick(eye, [0, 0, -1]); assert.ok(Math.abs(hit[2] - 1.03) < 0.02, `${hit}`);
  const r = H.stroke([hit], 0.1, eye); assert.ok(r.added > 0.6 * r.changed, JSON.stringify(r));
  const s = readSplats(await H.save().arrayBuffer()); let red = 0, off = 0, green = 0, inside = 0;
  for (let i = 0; i < s.n; i++) { if (s.alpha[i] < 0.01) continue; const p = s.pos.subarray(3 * i, 3 * i + 3), e = Math.hypot(p[0], p[1]); if (p[2] < 0 || e > 0.09) continue; inside++; red += s.rgb[3 * i] > 0.5; off = Math.max(off, Math.abs(Math.hypot(...p) - 1)); green += Math.abs(s.rgb[3 * i + 1] - 0.5 - 0.2 * p[0]); }
  assert.equal(red, 0); assert.ok(inside > 60, `${inside} there`); assert.ok(off < 0.02, `${off} off the dome`); assert.ok(green / inside < 0.02, `${green / inside} off in colour`);
  for (let i = 0; i < before.n; i++) if (!H.gone(i)) assert.equal(s.pos[3 * i], before.pos[3 * i]);
});
test('a hole across two things keeps the line between them, each side in its own colour', async () => {
  const d = dome(), P = PROPS.length; for (let i = 0; i < d.n; i++) { const x = d.data[i * P], dark = x < 0, bad = Math.hypot(x, d.data[i * P + 1]) < 0.06; if (bad) for (let a = 0; a < 3; a++) d.data[i * P + a] /= 1.03; (bad ? [0.9, 0.1, 0.1] : dark ? [0.2, 0.15, 0.12] : [0.85, 0.7, 0.62]).forEach((v, c) => { d.data[i * P + 3 + c] = dc(v); }); }
  const H = openSplat(await new Blob(compressPly(d).parts).arrayBuffer()), eye = [0, 0, 3]; assert.ok(H.stroke([H.pick(eye, [0, 0, -1])], 0.1, eye).added);
  const s = readSplats(await H.save().arrayBuffer()); let n = 0, wrong = 0; for (let i = 0; i < s.n; i++) { const p = s.pos.subarray(3 * i, 3 * i + 3); if (s.alpha[i] < 0.01 || p[2] < 0 || Math.hypot(p[0], p[1]) > 0.09 || Math.abs(p[0]) < 0.02) continue; n++; wrong += Math.abs(s.rgb[3 * i] - (p[0] < 0 ? 0.2 : 0.85)) > 0.15; }
  assert.ok(n > 20 && wrong < 0.05 * n, `${wrong} of ${n}`);
});
test('undo puts it back, and erasing closes nothing', async () => {
  const buf = await file(), H = openSplat(buf), eye = [0, 0, 3], hit = H.pick(eye, [0, 0, -1]), was = new Uint8Array(await H.save().arrayBuffer());
  const e = H.stroke([hit], 0.08, eye, true); assert.ok(e.changed > 20 && !e.added); H.stroke([[0.3, 0, 0.954]], 0.08, eye); assert.equal(H.healed.length, 2);
  assert.ok(H.undo() && H.undo() && !H.undo()); assert.deepEqual(new Uint8Array(await H.save().arrayBuffer()), was);
});
test('view-dependent colour turns with its splat', () => {
  const R = [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [M] = bandsTurned(R, 3); // a quarter turn about z: what shone along x shines along y
  const c = [0, 0, -1], t = M.map(r => r.reduce((s, v, i) => s + v * c[i], 0)); assert.ok(Math.abs(t[0] + 1) < 1e-6 && Math.abs(t[2]) < 1e-6, `${t}`);
});
