// Frames put back in the order they're shown (inOrder, vendored io/video.js): WebKit hands them over as they're stored.
import test from 'node:test'; import assert from 'node:assert/strict';
import { inOrder } from '../public/vendor/splatjs-a84620c/io/video.js';
const run = (times, arrive) => { const o = inOrder([...times].sort((a, b) => a - b).map(t => t * 1000)); let most = 0, n = 0; const out = []; for (const t of arrive) { n++; const go = o({ timestamp: t * 1000 }); n -= go.length; most = Math.max(most, n); out.push(...go); } out.push(...o(null, true)); return { out: out.map(f => f.timestamp / 1000), most }; };
const stored = [0, 67, 33, 17, 50, 133, 100, 83, 117], shown = [...stored].sort((a, b) => a - b);
test('stored order comes out as shown', () => { const r = run(stored, stored); assert.deepEqual(r.out, shown); assert.ok(r.most <= 3); });
test('a decoder that keeps the order has nothing held back', () => { const r = run(stored, shown); assert.deepEqual(r.out, shown); assert.equal(r.most, 0); });
test('two packets a picture: every frame comes, in order', () => assert.deepEqual(run(shown, [0, 33, 67, 100]).out, [0, 33, 67, 100]));
