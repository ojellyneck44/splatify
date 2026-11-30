import assert from 'node:assert/strict';
import { VERSIONS as SERVER } from '../functions/_lib/jobs.js';
import { PRESETS } from '../mac/pipeline.mjs';

// Every version the app offers exists on the server and on the Mac, so a phone's choice is honoured if the Mac makes it.
globalThis.localStorage = { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } };
const { VERSIONS, phoneMinutes } = await import('../public/js/phone.js');
for (const v of Object.keys(VERSIONS)) { assert.ok(SERVER.includes(v), `server knows ${v}`); assert.ok(PRESETS[v], `Mac knows ${v}`); }
assert.deepEqual([phoneMinutes('v1'), phoneMinutes('v2fast'), phoneMinutes('v2')], [10, 18, 39], 'defaults from the measured iPhone time');
localStorage.setItem('splatlet.ips.720', 33.4); // this phone trains twice as fast as the default
assert.ok(phoneMinutes('v2fast') < 12, 'a faster phone gets shorter estimates');
console.log('versions match');
