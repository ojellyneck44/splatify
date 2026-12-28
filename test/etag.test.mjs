// A browser that already has a splat is told so, instead of sent it again (functions/api/[[path]].js)
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { onRequest } from '../functions/api/[[path]].js';
const id = 'a'.repeat(22), file = (text, etag) => ({ etag, json: async () => JSON.parse(text), body: text, text: async () => text, arrayBuffer: async () => new TextEncoder().encode(text).buffer, writeHttpMetadata: () => {} });
const R2 = new Map([[`jobs/${id}/job.json`, file(JSON.stringify({ id, name: 'Mug', status: 'ready', frames: 20 }), 'j')], [`jobs/${id}/splat.ply`, file('ply'.repeat(50), 'one')]]); let sent = 0;
const BUCKET = { get: async (k, o) => { if (k.endsWith('.ply') && !o?.range) sent++; return R2.get(k) ?? null; }, head: async k => R2.get(k) ?? null };
const ask = (tag, what = 'splat.ply') => onRequest({ request: new Request(`https://splatify.test/api/jobs/${id}/${what}`, { headers: tag ? { 'if-none-match': tag } : {} }), env: { BUCKET }, params: { path: ['jobs', id, what] } });
test('the splat is sent once, then only when it changed', async () => {
  const first = await ask(), tag = first.headers.get('etag'); assert.equal(first.status, 200); assert.ok(tag); assert.equal(first.headers.get('cache-control'), 'no-cache'); assert.equal(sent, 1);
  for (const t of [tag, `W/${tag}`, `"other", ${tag}`]) { const r = await ask(t); assert.equal(r.status, 304); assert.equal(r.headers.get('etag'), tag); } assert.equal(sent, 1);
  R2.set(`jobs/${id}/splat.ply`, file('new'.repeat(50), 'two')); const r = await ask(tag); assert.equal(r.status, 200); assert.notEqual(r.headers.get('etag'), tag);
  R2.delete(`jobs/${id}/splat.ply`); assert.equal((await ask(tag)).status, 404);
});

test('only a splat with its rotations in the old order is held whole; the rest pass straight through', async () => {
  let whole = 0; const put = text => R2.set(`jobs/${id}/splat.ply`, { ...file(text, 'e' + text.length), arrayBuffer: async () => { whole++; return new TextEncoder().encode(text).buffer; } });
  put('ply\ncomment splattle, rotations w x y z\nend_header\n'); assert.equal((await ask()).status, 200); assert.equal(whole, 0);
  put('ply\ncomment made on a phone by splattle\nelement chunk 0\nelement vertex 0\nend_header\n'); assert.match(await (await ask()).text(), /rotations w x y z/); assert.equal(whole, 1);
});
