import assert from 'node:assert/strict';
import { decide } from '../mac/policy.mjs';

const ac = { power: 'ac', battery: 10, hot: false, idleS: 1e6 };
assert.deepEqual(decide(ac), { awake: true, accepting: true, reason: '' }, 'plugged in: always works');
assert.equal(decide({ ...ac, hot: true }).accepting, false, 'plugged in and hot: awake but no new jobs');

const bat = { power: 'battery', battery: 80, hot: false, idleS: 60 };
assert.equal(decide(bat).awake, true, 'battery, charged, recently used: works');
assert.equal(decide({ ...bat, battery: 49 }).awake, false, 'below 50%: sleeps');
assert.equal(decide({ ...bat, battery: 49 }).reason, 'low-battery');
assert.equal(decide({ ...bat, idleS: 3 * 3600 + 1 }).awake, false, 'closed or unused over 3 hours: sleeps');
assert.equal(decide({ ...bat, idleS: 3 * 3600 + 1 }).reason, 'resting');
assert.equal(decide({ ...bat, hot: true }).awake, false, 'hot on battery: sleeps to cool');
console.log('policy ok');
