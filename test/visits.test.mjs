// Visit counts, the one address for search engines, and frames on other sites.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { DatabaseSync } from 'node:sqlite';
import { onRequestPost, REFS } from '../functions/api/visit.js'; import { onRequest } from '../functions/_middleware.js'; import { refOf } from '../public/js/visit.js'; import { OLD } from '../public/js/move.js';
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sq = new DatabaseSync(':memory:'), DB = { prepare: sql => { const mk = (a = []) => ({ bind: (...b) => mk(b), run: async () => sq.prepare(sql).run(...a) }); return mk(); } }, rows = () => sq.prepare('SELECT what, page, ref, n FROM visits ORDER BY ref').all().map(r => ({ ...r }));
const post = async (b, ua = 'Mozilla/5.0 Safari') => (await onRequestPost({ request: new Request('https://splatify.net/api/visit', { method: 'POST', headers: { 'user-agent': ua }, body: typeof b === 'string' ? b : JSON.stringify(b) }), env: { DB } })).status;
test('a visit adds to the day’s total; made-up names don’t get in', async () => {
  assert.equal(await post({ what: 'view', page: 'home', ref: 'reddit' }), 204); await post({ what: 'view', page: 'home', ref: 'reddit' }); await post({ what: 'view', page: 'home', ref: 'zzz' });
  assert.deepEqual(rows(), [{ what: 'view', page: 'home', ref: 'other', n: 1 }, { what: 'view', page: 'home', ref: 'reddit', n: 2 }]);
  for (const b of [{ what: 'x', page: 'home' }, { what: 'view', page: 'nope' }, 'not json', 'null']) assert.equal(await post(b), 400); await post({ what: 'view', page: 'home', ref: 'reddit' }, 'Googlebot/2.1'); assert.equal(rows()[1].n, 2);
});
test('where a visit came from: the tag first, then the site before', () => {
  for (const [s, r, want] of [['?ref=TikTok', 'https://www.google.com/', 'tiktok'], ['', 'https://www.google.co.uk/', 'google'], ['', 'https://gemini.google.com/app', 'gemini'], ['', 'https://chatgpt.com/', 'chatgpt'], ['', 'https://out.reddit.com/x', 'reddit'], ['', 'https://t.co/x', 'x'], ['', 'https://notreddit.com/', 'other'], ['', 'https://splatify.net/about', 'direct'], ['', '', 'direct']]) assert.equal(refOf(s, r, 'splatify.net'), want, r);
  for (const r of ['google', 'gemini', 'chatgpt', 'reddit', 'x', 'direct', 'other', 'embed']) assert.ok(REFS.includes(r));
});
test('other addresses lead to splatify.net, except the API, the app’s own page and the previews', async () => {
  const at = async (url, method = 'GET') => { const r = await onRequest({ request: new Request(url, { method }), next: () => new Response('here') }); return r.status === 301 ? r.headers.get('location') : await r.text(); };
  assert.equal(await at('https://www.splatify.net/figurines?ref=x'), 'https://splatify.net/figurines?ref=x'); assert.equal(await at('https://splatlet.pages.dev/s/abc'), 'https://splatify.net/s/abc');
  for (const u of ['https://splatify.net/figurines', 'https://legal.splatlet.pages.dev/figurines', 'https://splatlet.pages.dev/api/worker/claim', 'https://www.splatify.net/', 'http://localhost:8797/guides']) assert.equal(await at(u), 'here', u);
  for (const h of ['www.splatify.net', 'splatlet.pages.dev', 'splattle.com', 'www.splattle.com']) assert.ok(OLD.test(h), h); for (const h of ['splatify.net', 'legal.splatlet.pages.dev', 'localhost', 'notsplattle.com']) assert.ok(!OLD.test(h), h);
});
test('the server runs for every page it must, and for nothing else', () => { const r = JSON.parse(read('public/_routes.json')).include; for (const p of ['/api/*', '/s/*', '/embed/*', '/guides', '/figurines']) assert.ok(r.includes(p)); assert.ok(r.length <= 100 && !r.includes('/*')); });
test('a frame is kept out of search results', () => assert.match(read('public/embed.html'), /name="robots" content="noindex"/));
