// js/hands.js: work shared out to helpers comes back as it would from one thread, and gets done here when they fail
import test from 'node:test'; import assert from 'node:assert/strict'; import { hands, FNS } from '../public/js/hands.js';
FNS.square = (shared, job) => shared.k * job * job;
const steps = function* () { const a = yield { fn: 'square', shared: { k: 2 }, jobs: [1, 2, 3, 4, 5] }; const b = yield { fn: 'square', shared: { k: 1 }, jobs: a, last: true }; return b; }, want = [4, 64, 324, 1024, 2500];
class Helper { // a worker, in this thread; `broken`: every job fails
  static broken = false; static made = 0; constructor() { Helper.made++; this.shared = new Map(); }
  postMessage({ id, group, fn, shared, job, drop }) { if (drop) return; if (shared) this.shared.set(group, shared); setTimeout(() => this.onmessage?.({ data: Helper.broken ? { id, error: 'broken' } : { id, out: FNS[fn](this.shared.get(group), job) } }), Math.random() * 5); }
  terminate() { this.onmessage = null; }
}
test('shared out, in order, with and without a progress report', async () => {
  globalThis.Worker = Helper; const crew = hands(3); assert.deepEqual(await crew.run(steps()), want); assert.equal(Helper.made, 3);
  const seen = []; assert.deepEqual(await crew.all({ fn: 'square', shared: { k: 1 }, jobs: [3, 4], each: d => seen.push(d) }, { within: 1 }), [9, 16]); assert.deepEqual(seen, [1, 2]); crew.end();
});
test('helpers that fail, or no helpers at all: done here', async () => {
  Helper.broken = true; let crew = hands(2); assert.deepEqual(await crew.run(steps()), want); crew.end();
  delete globalThis.Worker; crew = hands(2); assert.deepEqual(await crew.run(steps()), want); crew.end();
});
