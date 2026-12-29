// The ways a good run was lost, or a ruined one kept, found 2026-12-14.
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { sendFile, sendSure } from '../public/js/send.js'; import { oneScale } from '../public/js/colmap.js'; import { compressPly } from '../public/js/ply-compress.js';
test('an upload is tried again when the connection drops, not when it’s refused, and a lost answer isn’t a failure', async () => {
  const seq = (...a) => { let n = 0; const f = async () => { const r = a[n++]; if (r === 'drop') throw new Error('x'); return r; }; f.n = () => n; return f; }, ok = { ok: true, status: 200 }, no = { ok: false, status: 409, error: 'No longer yours' };
  const go = (send, done) => sendSure('u', null, {}, { send, wait: 0, done });
  let f = seq('drop', { ok: false, status: 503 }, ok); await go(f); assert.equal(f.n(), 3);
  f = seq(no); await assert.rejects(go(f, async () => true), /No longer yours/); assert.equal(f.n(), 1);
  f = seq('drop', no); await go(f, async () => true); f = seq('drop', no); await assert.rejects(go(f, async () => false), /No longer yours/);
  f = seq('drop', 'drop', 'drop', 'drop'); await assert.rejects(go(f), /connection dropped/); assert.equal(f.n(), 4);
});
test('a slow upload goes on as long as it moves; one that stops is given up', async () => {
  let x; globalThis.XMLHttpRequest = class { constructor() { x = this; this.upload = {}; } open() {} setRequestHeader() {} send() {} abort() { this.aborted = true; this.onabort(); } };
  const seen = [], p = sendFile('u', { size: 10 }, { type: 'a', quiet: 40, onProgress: n => seen.push(n) }); for (let i = 1; i <= 5; i++) { await new Promise(r => setTimeout(r, 20)); x.upload.onprogress({ loaded: i, total: 10 }); }
  assert.deepEqual(seen, [1, 2, 3, 4, 5]); await assert.rejects(p, /dropped/); assert.ok(x.aborted); delete globalThis.XMLHttpRequest;
});
test('a solve in two pieces: what’s kept is brought to the usual size, without the other piece’s points', () => {
  const ring = (n, r, at) => Array.from({ length: n }, (_, i) => [at + r * Math.cos(i), 0, r * Math.sin(i)]), C = ring(30, 0.006, 1);
  const pts = [...Array.from({ length: 200 }, (_, i) => ({ X: [1 + 0.001 * Math.sin(i), 0.001 * Math.cos(i), 0], seen: 5 })), ...Array.from({ length: 200 }, (_, i) => ({ X: [90 + i, 0, 0], seen: 0 }))];
  const o = oneScale(C, pts, true); assert.ok(o); assert.equal(o.keep.filter(Boolean).length, 200); assert.ok(Math.abs(0.006 * o.k - 3.6) < 0.1);
  assert.equal(oneScale(ring(30, 3.6, 0), pts, false), null, 'a whole solve is left as it is'); const w = oneScale(ring(30, 3.6, 0), pts, true); assert.equal(w.k, 1); assert.equal(w.keep.filter(Boolean).length, 200);
});
test('splats with broken numbers are counted, so an empty result can’t pass for a finished one', () => {
  const props = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'], n = 10, data = new Float32Array(n * props.length).fill(0.5); for (let i = 0; i < 9; i++) data[i * props.length] = NaN;
  const o = compressPly({ n, props, data }); assert.equal(o.n, 1); assert.equal(o.of, 10);
});

test('a place with nothing to teach the depth stays so through the browser\'s store', async () => { const { packDepths, unpackDepths } = await import('../public/js/phone.js'); assert.equal(unpackDepths(packDepths(new Map([['a.jpg', { d: Float32Array.of(-1, 2), w: 2, h: 1, k: 1 }]]))).get('a.jpg').d[0], -1); });
test('a room\'s depth maps come back from the browser\'s store as they were, to a fraction of a millimetre', async () => {
  const { packDepths, unpackDepths } = await import('../public/js/phone.js'), d = Float32Array.of(0, 0.5, 3.25, 9.87, NaN), back = unpackDepths(packDepths(new Map([['0007.jpg', { d, w: 5, h: 1, k: 1.3 }], ['0008.jpg', { d: new Float32Array(5), w: 5, h: 1, k: 1 }]]))), a = back.get('0007.jpg');
  assert.equal(a.w, 5); assert.equal(a.k, 1.3); for (const i of [0, 1, 2, 3]) assert.ok(Math.abs(a.d[i] - d[i]) < 2e-4); assert.equal(a.d[4], 0); assert.deepEqual([...back.get('0008.jpg').d], [0, 0, 0, 0, 0]);
});
