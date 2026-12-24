// The holes found on 2026-12-24 (the owner's security reels), kept shut.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { DatabaseSync } from 'node:sqlite'; import { generateKeyPairSync, createSign } from 'node:crypto';
import { authDb, rateOk, emailVerify, appleSignIn } from '../functions/_lib/auth.js'; import { onRequest as auth } from '../functions/api/auth/[[route]].js'; import { cleanProgress, isJpeg } from '../functions/_lib/jobs.js';
const sq = new DatabaseSync(':memory:'), st = (q, a = []) => ({ bind: (...b) => st(q, b), first: async () => { await null; return sq.prepare(q).get(...a) ?? null; }, all: async () => ({ results: sq.prepare(q).all(...a) }), run: async () => ({ meta: { changes: sq.prepare(q).run(...a).changes } }) });
const env = { DB: { prepare: q => st(q), batch: async l => { for (const s of l) await s.run(); } } }, db = await authDb(env);
const hash = async s => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex');
const code = async (email, c) => sq.prepare('INSERT OR REPLACE INTO login_codes (email, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)').run(email, await hash(`${email}:${c}`), Date.now() + 60000);

test('a limit holds when every request comes at once', async () => {
  const got = await Promise.all(Array.from({ length: 100 }, () => rateOk(db, 'k', 5, 60000))); assert.equal(got.filter(Boolean).length, 5);
  sq.prepare('UPDATE rate SET reset_at = 1').run(); assert.equal(await rateOk(db, 'k', 5, 60000), true); assert.equal(sq.prepare('SELECT count FROM rate').get().count, 1);
});
test('five guesses at a sign-in code, even all at once; then the right one is refused too', async () => {
  await code('a@example.com', '123456'); const r = await Promise.all(Array.from({ length: 50 }, (_, i) => emailVerify(env, 'a@example.com', String(i).padStart(6, '0')).catch(e => e.error)));
  assert.equal(r.filter(x => x === 'wrong_code').length, 5); await assert.rejects(emailVerify(env, 'a@example.com', '123456'), { error: 'code_expired' });
});
test('a page never gets the session token, the app does', async () => {
  for (const [page, want] of [[true, false], [false, true]]) {
    await code('b@example.com', '111111'); const res = await auth({ env, params: { route: ['email', 'verify'] }, request: new Request('https://splatify.net/api/auth/email/verify', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://splatify.net', ...(page ? { 'sec-fetch-site': 'same-origin' } : {}) }, body: JSON.stringify({ email: 'b@example.com', code: '111111' }) }) });
    assert.equal(res.status, 200); assert.equal('token' in await res.json(), want); assert.match(res.headers.get('set-cookie'), /HttpOnly/);
  }
});
test('Sign in with Apple can’t be pointed at someone else’s account', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), body = `${b64({ kid: 'k', alg: 'RS256' })}.${b64({ iss: 'https://appleid.apple.com', aud: 'net.splatify.app', sub: 'mallory', exp: Date.now() / 1000 + 60 })}`;
  const real = globalThis.fetch; globalThis.fetch = async () => Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] });
  try { const { user } = await appleSignIn(env, { identityToken: `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey).toString('base64url')}`, email: 'b@example.com' }); assert.equal(user.email, null); assert.notEqual(user.id, sq.prepare("SELECT id FROM users WHERE email = 'b@example.com'").get().id); } finally { globalThis.fetch = real; }
});
test('progress keeps to its kinds and sizes; a JPEG is one by its first bytes', () => {
  assert.deepEqual(cleanProgress({ stage: 'x'.repeat(99), progress: 7, eta: '<b>', detail: { a: 1 }, owner: 'me' }), { stage: 'x'.repeat(40), progress: 1 });
  assert.equal(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), true); assert.equal(isJpeg(new TextEncoder().encode('<html>')), false); assert.equal(isJpeg(new Uint8Array()), false);
});
