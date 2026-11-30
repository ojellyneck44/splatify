import assert from 'node:assert/strict';
import { newId, queueKey, validateCreate, publicJob, macState } from '../functions/_lib/jobs.js';

assert.match(newId(), /^[A-Za-z0-9_-]{22}$/);
assert.ok(queueKey(5, 'a') < queueKey(40, 'a'), 'queue keys sort by time');
assert.equal(validateCreate({ name: 'Mug', kind: 'video', frames: 80 }), null);
assert.ok(validateCreate({ name: 'Mug', kind: 'video', frames: 5 }));
assert.ok(validateCreate({ name: 'x'.repeat(61), kind: 'video', frames: 80 }));
assert.ok(validateCreate({ name: 'Mug', kind: 'gif', frames: 80 }));
assert.equal(publicJob({ id: 'a', queueKey: 'secret' }).queueKey, undefined);
assert.equal(macState({ at: 0, busy: true }, 10_000).online, true);
assert.equal(macState({ at: 0 }, 100_000).online, false);
assert.equal(macState(null, 0).online, false);
console.log('jobs ok');

import { canClaim, PHONE_STALE_MS } from '../functions/_lib/jobs.js';
assert.ok(canClaim({ status: 'queued' }, 0), 'a waiting job can be claimed');
assert.ok(!canClaim({ status: 'processing' }, 1e12), "the Mac's jobs can't be claimed");
assert.ok(!canClaim({ status: 'processing', worker: 'phone', updatedAt: 0, phoneToken: 'a' }, 1000), 'a busy phone keeps its job');
assert.ok(canClaim({ status: 'processing', worker: 'phone', updatedAt: 0, phoneToken: 'a' }, 1000, 'a'), 'the same phone can take it back');
assert.ok(canClaim({ status: 'processing', worker: 'phone', updatedAt: 0 }, PHONE_STALE_MS + 1), 'a quiet phone loses it');
assert.ok(!canClaim({ status: 'ready', worker: 'phone', updatedAt: 0 }, 1e12));
assert.equal(publicJob({ id: 'a', phoneToken: 'secret' }).phoneToken, undefined);
console.log('claims ok');
assert.equal(publicJob({ id: 'a', keepFrames: true }).keepFrames, true, 'test mode shows on the job');
