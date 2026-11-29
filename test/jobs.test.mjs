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
