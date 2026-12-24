// Optional accounts (functions/_lib/auth.js).
//   GET  /api/auth/me                           → { user, providers }
//   POST /api/auth/email/start  { email }       → emails a 6-digit code
//   POST /api/auth/email/verify { email, code } → signs in (sets the session cookie)
//   GET  /api/auth/google | github              → provider sign-in; …/callback comes back here, then to /#/?signin=ok|failed
//   GET  /api/auth/data, PUT /api/auth/data     → the signed-in person's list of splats
//   POST /api/auth/logout, POST /api/auth/delete
import { providers, currentUser, renewSession, publicUser, emailStart, emailVerify, oauthStart, oauthCallback, appleSignIn, signOut, deleteAccount, sameOrigin, clearCookie, readData, writeData } from '../../_lib/auth.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const withCookie = (res, c) => { res.headers.append('set-cookie', c); return res; };

// The iPhone app keeps its session token itself . A page never gets it (every browser says Sec-Fetch-Site, and no script can stop it): there the cookie is HttpOnly, out of any script's reach.
const appToken = (request, token) => (request.headers.get('sec-fetch-site') ? {} : { token });

export async function onRequest({ request, env, params }) {
  const route = (params.route || []).join('/'), method = request.method;
  try {
    if (route === 'me' && method === 'GET') {
      const user = await currentUser(env, request);
      const res = json({ user: publicUser(user), providers: providers(env) });
      const renewed = await renewSession(env, request, user).catch(() => null);
      return renewed ? withCookie(res, renewed) : res;
    }
    if ((route === 'google' || route === 'github') && method === 'GET') {
      if (!providers(env)[route]) return json({ error: 'not_configured' }, 503);
      return oauthStart(env, request, route);
    }
    if ((route === 'google/callback' || route === 'github/callback') && method === 'GET') return oauthCallback(env, request, route.split('/')[0]);
    if (route === 'data' && method === 'GET') {
      const user = await currentUser(env, request);
      return user ? json(await readData(env, user)) : json({ error: 'signed_out' }, 401);
    }
    if (method !== 'POST' && !(route === 'data' && method === 'PUT')) return json({ error: 'not_found' }, 404);
    if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
    const body = await request.json().catch(() => ({}));
    if (route === 'data') {
      const user = await currentUser(env, request);
      return user ? json(await writeData(env, user, body)) : json({ error: 'signed_out' }, 401);
    }
    if (route === 'email/start') return json(await emailStart(env, body.email, request.headers.get('cf-connecting-ip') || 'unknown'));
    if (route === 'email/verify') {
      const { user, setCookie, token } = await emailVerify(env, body.email, body.code);
      return withCookie(json({ user: publicUser(user), ...appToken(request, token) }), setCookie);
    }
    if (route === 'apple') {
      const { user, setCookie, token } = await appleSignIn(env, body);
      return withCookie(json({ user: publicUser(user), ...appToken(request, token) }), setCookie);
    }
    if (route === 'logout') { await signOut(env, request); return withCookie(json({ ok: true }), clearCookie()); }
    if (route === 'delete') {
      const user = await currentUser(env, request);
      if (!user) return json({ error: 'signed_out' }, 401);
      await deleteAccount(env, user);
      // the videos kept with the account (and its render queue's markers) go with it
      for (const prefix of [`videos/${user.id}/`, `rq/${user.id}/`]) {
        let cursor; do { const l = await env.BUCKET.list({ prefix, cursor }); if (l.objects.length) await env.BUCKET.delete(l.objects.map(o => o.key)); cursor = l.truncated ? l.cursor : undefined; } while (cursor);
      }
      return withCookie(json({ ok: true }), clearCookie());
    }
    return json({ error: 'not_found' }, 404);
  } catch (e) {
    return json({ error: e?.error || 'server_error' }, e?.status || 500);
  }
}
