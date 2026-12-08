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
assert.ok(!macMayTake({ prefer: 'link', queuedAt: 0 }, 1e12), 'the Mac never takes a job waiting for its link');
assert.ok(canClaim({ status: 'queued' }, 0), 'a waiting job can be claimed');
assert.ok(!canClaim({ status: 'processing' }, 1e12), "the Mac's jobs can't be claimed");
assert.ok(!canClaim({ status: 'processing', worker: 'phone', updatedAt: 0, phoneToken: 'a' }, 1000), 'a busy phone keeps its job');
assert.ok(canClaim({ status: 'processing', worker: 'phone', updatedAt: 0, phoneToken: 'a' }, 1000, 'a'), 'the same phone can take it back');
assert.ok(canClaim({ status: 'processing', worker: 'phone', updatedAt: 0 }, PHONE_STALE_MS + 1), 'a quiet phone loses it');
assert.ok(!canClaim({ status: 'ready', worker: 'phone', updatedAt: 0 }, 1e12));
assert.ok(!canClaim({ status: 'queued', prefer: 'link', linkToken: 'k' }, 0), 'a job waiting for its link needs the link');
assert.ok(!canClaim({ status: 'queued', prefer: 'link', linkToken: 'k' }, 0, 'x'), 'a wrong token is refused');
assert.ok(canClaim({ status: 'queued', prefer: 'link', linkToken: 'k' }, 0, 'k'), 'the device with the link can take it');
assert.equal(publicJob({ id: 'a', phoneToken: 'secret' }).phoneToken, undefined);
console.log('claims ok');
assert.equal(publicJob({ id: 'a', keepFrames: true }).keepFrames, true, 'test mode shows on the job');

import { macMayTake, PHONE_HOLD_MS } from '../functions/_lib/jobs.js';
assert.ok(!canClaim({ status: 'queued', prefer: 'mac' }, 0), "a phone can't take a job its owner sent to the Mac");
assert.ok(canClaim({ status: 'queued', prefer: 'phone' }, 0), 'a phone can take a phone job');
assert.ok(!macMayTake({ prefer: 'phone', queuedAt: 0 }, 1000), 'the Mac leaves a fresh phone job alone');
assert.ok(macMayTake({ prefer: 'phone', queuedAt: 0 }, PHONE_HOLD_MS + 1), '...but takes it after 20 minutes');
assert.ok(macMayTake({ prefer: 'mac' }, 0) && macMayTake({}, 0));
assert.ok(validateCreate({ name: 'a', kind: 'video', frames: 80, prefer: 'gpu' }));
assert.equal(macState({ at: 0, etaMin: 17 }, 1000).etaMin, 17);
console.log('method ok');

assert.equal(validateCreate({ name: 'a', kind: 'video', frames: 80, method: 'v2fast' }), null);
assert.ok(validateCreate({ name: 'a', kind: 'video', frames: 80, method: 'v9' }));
assert.equal(publicJob({ id: 'a', method: 'v2' }).method, 'v2');
console.log('versions ok');
// the render queue (2026-12-07): a job asks for it with queue: true; the owner never leaves the server
assert.equal(validateCreate({ name: 'a', kind: 'video', frames: 80, queue: true }), null);
assert.ok(validateCreate({ name: 'a', kind: 'video', frames: 80, queue: 'yes' }));
assert.deepEqual(Object.keys(publicJob({ id: 'a', owner: 'u1', renderQueue: true, linkToken: 't' })).sort(), ['id', 'renderQueue']);
console.log('render queue ok');
// a remake names the kept video it's made from (2026-12-07)
assert.equal(validateCreate({ name: 'a', kind: 'video', frames: 80, video: 'TWtgg8bvKTIheKFhZDsDXw' }), null);
assert.ok(validateCreate({ name: 'a', kind: 'video', frames: 80, video: '../other' }));
assert.equal(publicJob({ id: 'a', video: 'v1' }).video, 'v1');
console.log('kept videos ok');
