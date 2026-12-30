// Touching up a splat (functions/api/[[path]].js): only its maker can, and the splat as it was made is always there to go back to.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { onRequest } from '../functions/api/[[path]].js';
const R2 = new Map(), bytes = b => new Uint8Array(b), obj = v => ({ size: v.length, httpEtag: '"x"', body: new Response(v).body, text: async () => new TextDecoder().decode(v), json: async () => JSON.parse(new TextDecoder().decode(v)) });
const BUCKET = { head: async k => (R2.has(k) ? { size: R2.get(k).length } : null), get: async (k, o) => (R2.has(k) ? obj(o?.range ? R2.get(k).slice(o.range.offset, o.range.offset + o.range.length) : R2.get(k)) : null), put: async (k, v) => (R2.set(k, bytes(await new Response(v).arrayBuffer())), {}), delete: async k => { for (const x of [k].flat()) R2.delete(x); }, list: async ({ prefix }) => ({ objects: [...R2.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }) };
const id = 'a'.repeat(22), key = 'k'.repeat(22), at = f => `jobs/${id}/${f}`, read = f => Buffer.from(R2.get(at(f)) || []).toString();
const call = async (path, method, body, k = key) => (await onRequest({ request: new Request(`https://splatify.test/api/jobs/${id}/${path}`, { method, body, headers: { ...(body ? { 'content-length': String(body.length) } : {}), ...(k ? { 'x-delete-key': k } : {}) } }), env: { BUCKET }, params: { path: ['jobs', id, path] } })).status;
const ply = c => `ply\n${c.repeat(5000)}`, put = (f, v) => R2.set(at(f), bytes(Buffer.from(v)));

test('touch up, twice, and back to the first', async () => {
  put('job.json', JSON.stringify({ id, name: 'Mug', status: 'ready', format: 'ply', deleteKey: key })); put('splat.ply', ply('a')); put('view.json', JSON.stringify({ up: [0, 1, 0] }));
  for (const [f, m, b] of [['healed.json', 'PUT', '[]'], ['touched.ply', 'PUT', ply('b')], ['touched.ply', 'DELETE']]) for (const k of [null, 'x'.repeat(22)]) assert.equal(await call(f, m, b, k), 403, `${m} ${f}`);
  assert.equal(await call('touched.ply', 'PUT', '<html>' + 'x'.repeat(5000)), 415); assert.equal(await call('healed.json', 'PUT', '[["x",1,2,3]]'), 400); assert.equal(read('splat.ply'), ply('a'));
  assert.equal(await call('healed.json', 'PUT', '[[1,2,3,0.1]]'), 200); assert.equal(await call('touched.ply', 'PUT', ply('b')), 200);
  assert.equal(read('splat.ply'), ply('b')); assert.deepEqual(JSON.parse(read('view.json')), { up: [0, 1, 0], healed: [[1, 2, 3, 0.1]] });
  assert.equal(await call('touched.ply', 'PUT', ply('c')), 200); assert.equal(read('splat-0.ply'), ply('a'), 'the first one is kept, not the second');
  assert.equal(await call('touched.ply', 'DELETE'), 200); assert.equal(read('splat.ply'), ply('a')); assert.deepEqual(JSON.parse(read('view.json')), { up: [0, 1, 0] }); assert.ok(!R2.has(at('splat-0.ply')) && !R2.has(at('touched.ply')));
});
