import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanData, mergeData } from '../functions/_lib/auth.js';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.addEventListener ??= () => {}; // motion.js listens for taps
const { mergeLists, savedAgain } = await import('../public/js/account.js');

const id = c => c.repeat(22);
test('merge: union of both lists, newest first, minus anything removed on either', () => {
  const phone = { splats: [{ id: id('a'), name: 'A', createdAt: 1, status: 'ready' }, { id: id('b'), name: 'B', createdAt: 3, status: 'ready' }], gone: [id('c')] };
  const acct = { splats: [{ id: id('c'), name: 'C', createdAt: 2, status: 'ready' }, { id: id('d'), name: 'D', createdAt: 4, status: 'ready' }], gone: [id('b')] };
  const m = mergeLists(phone, acct);
  assert.deepEqual(m.splats.map(j => j.name), ['D', 'A']);
  assert.deepEqual(m.gone.sort(), [id('b'), id('c')].sort());
});
test('a splat removed and saved again stays, on every device, until it is removed again', () => {
  const acct = { splats: [], rooms: [], gone: [id('a')] }, again = { splats: [{ id: id('a'), createdAt: 1, status: 'ready', saved: true, v: savedAgain(id('a'), [id('a')]) }], rooms: [id('a')], gone: [id('a')] };
  for (const merge of [mergeLists, mergeData]) {
    const m = cleanData(merge(again, acct)); assert.equal(m.splats[0].v, 1); assert.deepEqual(m.rooms, [id('a')]);
    assert.equal(merge({ splats: [{ id: id('a'), createdAt: 1, status: 'ready' }], gone: [] }, m).splats[0].v, 1); // an old copy elsewhere doesn't undo it
    const off = cleanData({ gone: [`${id('a')}~1`] }); assert.deepEqual(merge(off, m).splats, []); assert.equal(savedAgain(id('a'), merge(off, m).gone), 2);
  }
  assert.equal(savedAgain(id('b'), [id('a')]), undefined);
});
test('merge: a finished status is never undone by an older copy', () => {
  const m = mergeLists({ splats: [{ id: id('a'), status: 'processing' }] }, { splats: [{ id: id('a'), status: 'ready' }] });
  assert.equal(m.splats[0].status, 'ready');
});
test('cleanData keeps only well-formed entries', () => {
  const d = cleanData({ splats: [{ id: id('a'), name: 'x'.repeat(99), createdAt: 5, status: 'ready', saved: true, evil: 1 }, { id: 'nope' }], rooms: [id('a'), 'bad'], gone: 'x' });
  assert.deepEqual(d, { splats: [{ id: id('a'), name: 'x'.repeat(60), createdAt: 5, status: 'ready', saved: true }], rooms: [id('a')], gone: [] });
});

test('a visit renews the session for 400 days, at most once a day', async () => {
  const { renewSession, COOKIE } = await import('../functions/_lib/auth.js');
  const writes = [], db = { prepare: () => ({ bind: (...a) => ({ run: async () => writes.push(a), first: async () => null }) }), batch: async () => [] };
  const env = { DB: db }, req = { headers: new Map([['cookie', `${COOKIE}=abc`]]) }, DAY = 86400000, now = Date.now();
  assert.equal(await renewSession(env, req, { session_expires: now + 400 * DAY - 1000 }), null, 'renewed within the last day: no write');
  const c = await renewSession(env, req, { session_expires: now + 30 * DAY }); // a year without a visit, nearly
  assert.match(c, /Max-Age=34560000/);
  assert.ok(writes.at(-1)[0] > now + 399 * DAY);
});

test('a device saving a stale list keeps splats added elsewhere, and its removals still win', () => {
  const stored = { splats: [{ id: id('a'), status: 'ready', createdAt: 1 }, { id: id('b'), status: 'ready', createdAt: 2 }], rooms: [], gone: [] };
  const mine = { splats: [{ id: id('a'), status: 'ready', createdAt: 1, name: 'renamed' }, { id: id('c'), status: 'queued', createdAt: 3 }], rooms: [], gone: [id('d')] };
  const m = mergeData(mine, stored);
  assert.deepEqual(m.splats.map(j => j.id).sort(), [id('a'), id('b'), id('c')].sort()); // b, added on another device, survives
  assert.equal(m.splats.find(j => j.id === id('a')).name, 'renamed');
  const m2 = mergeData({ splats: [], rooms: [], gone: [id('b')] }, stored);
  assert.deepEqual(m2.splats.map(j => j.id), [id('a')]); // removed on this device: gone everywhere
});
