// What keeps a busy day, or a bot, from running up a bill: scans an hour, the owner's pause, and half-sent scans cleared away
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/api/[[path]].js'; import { onRequest as price } from '../functions/api/print/price.js'; import { LIMITS, PAUSED } from '../functions/_lib/jobs.js';
const sql = new DatabaseSync(':memory:'), st = (q, a = []) => ({ bind: (...b) => st(q, b), first: async () => sql.prepare(q).get(...a) ?? null, all: async () => ({ results: sql.prepare(q).all(...a) }), run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...a).changes) } }) });
const DB = { prepare: q => st(q), batch: async l => { for (const s of l) await s.run(); } }, R2 = new Map();
const BUCKET = { get: async k => (R2.has(k) ? { json: async () => JSON.parse(R2.get(k)) } : null), head: async k => (R2.has(k) ? {} : null), put: async (k, v) => { R2.set(k, v); }, delete: async k => { for (const x of [k].flat()) R2.delete(x); },
  list: async ({ prefix, limit = 1000 }) => ({ objects: [...R2.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(key => ({ key, size: 1 })), truncated: false }) };
const env = { DB, BUCKET, OTTO_API_KEY: 'o' }, scan = (ip = '1.1.1.1') => onRequest({ env, params: { path: ['jobs'] }, request: new Request('https://splatify.test/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ name: 'Mug', kind: 'video', frames: 20 }) }) });

test('a scan never fully sent goes after a week, a finished one stays', async () => {
  const old = 'a'.repeat(22), done = 'b'.repeat(22), t = String(Date.now() - 8 * 864e5).padStart(15, '0');
  for (const [id, status] of [[old, 'uploading'], [done, 'ready']]) { R2.set(`jobs/${id}/job.json`, JSON.stringify({ id, status })); R2.set(`jobs/${id}/frames/0000.jpg`, ''); R2.set(`up/${t}-${id}`, ''); }
  const r = await scan(), { id } = await r.json(); assert.equal(r.status, 201);
  assert.ok(!R2.has(`jobs/${old}/job.json`) && !R2.has(`jobs/${old}/frames/0000.jpg`)); assert.ok(R2.has(`jobs/${done}/job.json`)); assert.ok(R2.has(`jobs/${id}/job.json`));
  assert.deepEqual([...R2.keys()].filter(k => k.startsWith('up/')).map(k => k.slice(19)), [id]);
});
test('one address gets so many scans an hour; others still can', async () => {
  for (let i = 1; i < LIMITS.scansIp; i++) assert.equal((await scan()).status, 201);
  assert.equal((await scan()).status, 429); assert.equal((await scan('2.2.2.2')).status, 201);
});
test('paused: no new scans or prices, and only the owner can switch it', async () => {
  const sw = await onRequest({ env, params: { path: ['pause'] }, request: new Request('https://splatify.test/api/pause', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"on":true}' }) }); assert.equal(sw.status, 404); assert.ok(!R2.has(PAUSED));
  R2.set(PAUSED, ''); assert.equal((await scan('3.3.3.3')).status, 503);
  const p = await price({ env, request: new Request(`https://splatify.test/api/print/price?job=${'b'.repeat(22)}&opts=x&mm=100`, { method: 'POST', body: 'x'.repeat(200) }) }); assert.equal(p.status, 429);
});
test('a reported splat reaches the owner by email, a few times an hour from one address', async () => {
  const mails = [], real = globalThis.fetch, id = 'b'.repeat(22), e = { ...env, RESEND_API_KEY: 'r', OWNER_EMAIL: 'owner@example.com' };
  const report = (body, { ip = '9', env: x = e, job = id } = {}) => onRequest({ env: x, params: { path: ['jobs', job, 'report'] }, request: new Request(`https://splatify.test/api/jobs/${job}/report`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(body) }) }).then(r => r.status);
  globalThis.fetch = async (u, i) => { mails.push(JSON.parse(i.body)); return new Response('{}'); };
  try {
    assert.equal(await report({ reason: 'It shows a child', note: 'Please look' }), 200); assert.equal(mails[0].to[0], 'owner@example.com'); assert.match(mails[0].text, new RegExp(`It shows a child[^]*Please look[^]*/s/${id}`));
    assert.equal(await report({}), 400); assert.equal(await report(null), 400); assert.equal(await report({ reason: 'x' }, { job: 'z'.repeat(22) }), 404); assert.equal(await report({ reason: 'x' }, { env }), 503); assert.equal(mails.length, 1);
    for (let i = 0; i < 9; i++) await report({ reason: 'x' }); assert.equal(await report({ reason: 'x' }), 429);
  } finally { globalThis.fetch = real; }
});
