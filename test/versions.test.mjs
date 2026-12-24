import assert from 'node:assert/strict';
import { VERSIONS as SERVER, versionOf, validateCreate } from '../functions/_lib/jobs.js';
import { PRESETS } from '../mac/pipeline.mjs';

// Every version the app offers exists on the server and on the Mac, so a phone's choice is honoured if the Mac makes it.
globalThis.localStorage = { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } };
const { VERSIONS, COMPUTER, phoneMinutes, computerMinutes, focalFor } = await import('../public/js/phone.js');
for (const v of Object.keys(VERSIONS)) { assert.ok(SERVER.includes(v), `server knows ${v}`); assert.ok(PRESETS[v], `Mac knows ${v}`); }
assert.deepEqual([phoneMinutes('stamp'), phoneMinutes('chisel'), phoneMinutes('forge')], [10, 16, 16], 'defaults from the measured iPhone time (forge, sent by an older page, is made as chisel)');
assert.deepEqual(Object.keys(VERSIONS), ['stamp', 'chisel'], 'two versions since 2026-12-05');

// Stamp is quicker on a computer. Chisel and forge since 2026-12-03 train 20,000 steps at 1280 and 1600 px, growing
// splats every 1,000 steps, for sharper faces (a phone: 7,000 at 960), so they may take up to 10 minutes longer and make
// far more detailed splats.
for (const v of Object.keys(VERSIONS)) assert.ok(COMPUTER[v] && (v === 'stamp' ? computerMinutes(v) < phoneMinutes(v) : computerMinutes(v) <= phoneMinutes(v) + 10), `${v} has computer settings (stamp quicker than a phone, the others at most 10 minutes longer)`);
assert.ok(computerMinutes('stamp') <= computerMinutes('chisel') && computerMinutes('forge') === computerMinutes('chisel'), 'on a computer chisel costs more; forge is chisel');
assert.ok(COMPUTER.stamp.dim < COMPUTER.chisel.dim, 'on a computer chisel trains larger');
localStorage.setItem('splatlet.speed.720', 33.4); // this phone trains twice as fast as the default
assert.ok(phoneMinutes('chisel') < 12, 'a faster phone gets shorter estimates');
{ // a video's solve starts at the iPhone's 1x focal; photos keep their EXIF focal
  const ses = { frames: [{ fw: 540, fh: 960 }] };
  assert.equal(Math.round(focalFor(ses, 'video').focalPrior), 854, 'video: 0.89 x the long side');
  assert.deepEqual(focalFor(ses, 'photos'), {}, 'photos: no prior from us');
}
assert.equal(versionOf('v2fast'), 'chisel', 'old jobs read as the new names');
assert.equal(validateCreate({ name: 'a', kind: 'video', frames: 40, method: 'v1' }), null, 'an app still open on the old names can still send');
assert.ok(validateCreate({ name: 'a', kind: 'video', frames: 40, method: 'Stamp' }), 'names are case sensitive');
console.log('versions match');

// Every script reads as a script: a comment that swallowed the end of a line in app.js passed all the other tests (2026-12-24)
import { execFileSync as run } from 'node:child_process'; import { readdirSync as ls } from 'node:fs';
{ const dir = new URL('../public/js/', import.meta.url); for (const f of ls(dir).filter(f => f.endsWith('.js'))) run(process.execPath, ['--check', new URL(f, dir).pathname], { stdio: 'pipe' }); }
