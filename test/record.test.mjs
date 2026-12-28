// A splat's record is read, then written: what others wrote in between must survive (functions/api/[[path]].js)
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { onRequest } from '../functions/api/[[path]].js';
const id = 'b'.repeat(22), key = `jobs/${id}/job.json`, R2 = new Map(); let version = 0, between = null;
const BUCKET = {
  get: async k => { const o = R2.get(k); return o ? { etag: o.etag, body: o.v, json: async () => JSON.parse(o.v), text: async () => String(o.v).slice(0, 3) } : null; }, head: async k => R2.get(k) ?? null,
  put: async (k, v, o) => { if (typeof v !== 'string') v = 'ply'; if (between && (k.endsWith('.ply') || o?.onlyIf)) { const f = between; between = null; f(); } if (o?.onlyIf && R2.get(k)?.etag !== o.onlyIf.etagMatches) return null; R2.set(k, { v, etag: `v${++version}` }); return {}; },
  delete: async k => { for (const x of [k].flat()) R2.delete(x); }, list: async ({ prefix }) => ({ objects: [...R2.keys()].filter(k => k.startsWith(prefix)).map(k => ({ key: k })) }),
};
const write = j => R2.set(key, { v: JSON.stringify({ id, name: 'Mug', frames: 20, status: 'processing', liveAs: 'processing', worker: 'phone', phoneToken: 't', owner: 'u', ...j }), etag: `v${++version}` }), read = () => JSON.parse(R2.get(key).v);
const send = (what, method, body, more = {}) => onRequest({ request: new Request(`https://splatify.test/api/jobs/${id}/${what}`, { method, headers: { 'x-phone-token': 't', 'content-length': '5000', ...more }, body }), env: { BUCKET }, params: { path: ['jobs', id, what] } });
test('progress that crosses the finished splat does not put it back to being made', async () => {
  write({}); assert.equal((await send('progress', 'POST', '{"progress":0.5}')).status, 200); assert.equal(read().progress, 0.5);
  between = () => write({ status: 'ready', progress: 1 }); assert.equal((await send('progress', 'POST', '{"progress":0.9}')).status, 200); assert.equal(read().status, 'ready'); assert.equal(read().progress, 1);
});
test('a video kept while the splat was being sent stays with it, and a splat deleted meanwhile stays deleted', async () => {
  write({}); between = () => write({ video: 'film' }); assert.equal((await send('splat.ply', 'PUT', 'ply...')).status, 200); assert.equal(read().status, 'ready'); assert.equal(read().video, 'film');
  write({}); between = () => R2.delete(key); assert.equal((await send('splat.ply', 'PUT', 'ply...')).status, 404); assert.deepEqual([...R2.keys()].filter(k => k.startsWith('jobs/')), []);
});
test('a send whose answer was lost gets its token on asking again, but only with the key of the device that made it', async () => {
  write({ deleteKey: 'k' }); const ask = async h => (await (await send('submit', 'POST', '{}', h)).json()).token;
  assert.equal(await ask({ 'x-delete-key': 'k' }), 't'); assert.equal(await ask({ 'x-delete-key': 'z' }), undefined); assert.equal(await ask({}), undefined);
});
