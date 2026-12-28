// Optional accounts (after Any Day Now's lib/auth.js): sign in with an emailed code, Google or GitHub, so the list of
// your splats follows you across devices. The splats themselves already live in R2 by id; an account keeps the list.
// Sessions are random tokens in an HttpOnly cookie; only their SHA-256 is stored. Each sign-in option turns on when its
// secrets are set (npx wrangler pages secret put NAME): RESEND_API_KEY (+ optional EMAIL_FROM) for email codes,
// GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET. DEV_LOG_CODES=1 (.dev.vars only)
// prints email codes to the dev server's log instead of sending them.

const DAY = 86400000;
// Sessions never end from inactivity in practice: 400 days is the longest browsers keep a cookie (Chrome caps Max-Age
// there), and every visit restarts it (renewSession), so only someone gone for over a year signs in again. The cookie is
// set by the server and HttpOnly, so Safari's 7-day wipe of site data (localStorage) doesn't touch it, and the splat
// list comes back from the account after such a wipe.
const SESSION_DAYS = 400;
export const COOKIE = '__Host-splatify_session';
const STATE_COOKIE = '__Host-splatify_oauth';
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;

let ready = false;
export async function authDb(env) {
  const db = env.DB;
  if (!db) throw { status: 503, error: 'accounts_not_configured' };
  if (!ready) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT, google_sub TEXT UNIQUE, github_id TEXT UNIQUE, apple_sub TEXT,
        created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL)`),
      db.prepare('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)'),
      db.prepare('CREATE TABLE IF NOT EXISTS login_codes (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)'),
      db.prepare('CREATE TABLE IF NOT EXISTS user_data (user_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)'),
      db.prepare('CREATE TABLE IF NOT EXISTS keepers (job TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (job, user_id))'), // who else may delete a splat (functions/_lib/jobs.js mayDelete)
      db.prepare('CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)'),
    ]);
    await db.batch([db.prepare('ALTER TABLE users ADD COLUMN apple_sub TEXT')]).catch(() => {});
    await db.batch([db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_apple_sub ON users (apple_sub)')]).catch(() => {});
    ready = true;
  }
  return db;
}

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const token = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export const providers = env => ({
  email: !!env.DB && (!!env.RESEND_API_KEY || env.DEV_LOG_CODES === '1'),
  google: !!(env.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  github: !!(env.DB && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
  apple: !!env.DB,
});

// At most `max` tries per key in `windowMs`.
export async function rateOk(db, key, max, windowMs) {
  // counted in one statement: read first and written after, a hundred requests sent at once all passed
  const now = Date.now(), row = await db.prepare(`INSERT INTO rate (key, count, reset_at) VALUES (?1, 1, ?2) ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN reset_at < ?3 THEN 1 ELSE count + 1 END, reset_at = CASE WHEN reset_at < ?3 THEN ?2 ELSE reset_at END RETURNING count`).bind(key, now + windowMs, now).first();
  return row.count <= max;
}

/* ── Cookies ── */
export function readCookie(request, name) {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
const cookie = (name, value, maxAgeSec) => `${name}=${encodeURIComponent(value)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
export const clearCookie = (name = COOKIE) => cookie(name, '', 0);

// Requests that change account state must be same-origin JSON (blocks cross-site form posts).
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return (!origin || origin === new URL(request.url).origin) && (request.headers.get('content-type') || '').includes('application/json');
}

function sessionToken(request) {
  const c = readCookie(request, COOKIE);
  if (c) return c;
  const auth = request.headers.get('authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() || null : null;
}

/* ── Users and sessions ── */
export async function currentUser(env, request) {
  const t = sessionToken(request);
  if (!t || !env.DB) return null;
  const db = await authDb(env);
  return (await db.prepare('SELECT u.*, s.expires_at AS session_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await sha256(t), Date.now()).first()) || null;
}

// Sliding sessions: each visit restarts the 400 days (at most one database write a day per device).
export async function renewSession(env, request, user) {
  const now = Date.now();
  if (!user?.session_expires || user.session_expires - now > (SESSION_DAYS - 1) * DAY) return null;
  const t = sessionToken(request);
  if (!t) return null;
  await (await authDb(env)).prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + SESSION_DAYS * DAY, await sha256(t)).run();
  return cookie(COOKIE, t, SESSION_DAYS * 86400);
}

export const publicUser = u => u && ({ email: u.email, name: u.name || '', google: !!u.google_sub, github: !!u.github_id, apple: !!u.apple_sub });

async function startSessionRaw(db, userId) {
  const t = token(), now = Date.now();
  await db.batch([
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(t), userId, now + SESSION_DAYS * DAY),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    db.prepare('DELETE FROM rate WHERE reset_at < ?').bind(now), db.prepare('DELETE FROM login_codes WHERE expires_at < ?').bind(now), // addresses and emails aren't kept past their use
    db.prepare('UPDATE users SET seen_at = ? WHERE id = ?').bind(now, userId),
  ]);
  return { token: t, setCookie: cookie(COOKIE, t, SESSION_DAYS * 86400) };
}
const startSession = async (db, userId) => (await startSessionRaw(db, userId)).setCookie;

// One account per verified email: a Google, GitHub or Apple sign-in with the same verified email joins the same account.
async function findOrCreateUser(db, { email, name = '', googleSub = null, githubId = null, appleSub = null }) {
  email = email ? email.toLowerCase() : null;
  let u = null;
  if (googleSub) u = await db.prepare('SELECT * FROM users WHERE google_sub = ?').bind(googleSub).first();
  if (!u && githubId) u = await db.prepare('SELECT * FROM users WHERE github_id = ?').bind(githubId).first();
  if (!u && appleSub) u = await db.prepare('SELECT * FROM users WHERE apple_sub = ?').bind(appleSub).first();
  if (!u && email) u = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  const now = Date.now();
  if (!u) {
    const id = token(12);
    await db.prepare('INSERT INTO users (id, email, name, google_sub, github_id, apple_sub, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, email, name.slice(0, 80) || null, googleSub, githubId, appleSub, now, now).run();
    return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  }
  await db.prepare('UPDATE users SET email = COALESCE(email, ?), name = COALESCE(name, ?), google_sub = COALESCE(google_sub, ?), github_id = COALESCE(github_id, ?), apple_sub = COALESCE(apple_sub, ?) WHERE id = ?')
    .bind(email, name.slice(0, 80) || null, googleSub, githubId, appleSub, u.id).run();
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(u.id).first();
}

// The site's owner: OWNER_EMAIL, signed in. They see the orders and can take any splat down.
export const isOwner = (env, user) => !!(env.OWNER_EMAIL && user?.email && user.email.toLowerCase() === env.OWNER_EMAIL.toLowerCase());

/* ── Email code ── */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function sendCode(env, to, code) {
  if (!env.RESEND_API_KEY && env.DEV_LOG_CODES === '1') { console.log(`sign-in code for ${to}: ${code}`); return; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_FROM || 'splatify <hello@splatify.net>', to: [to], subject: `${code} is your splatify sign-in code`,
      text: `Your sign-in code is ${code}\n\nIt works for 10 minutes. If you didn't try to sign in, ignore this email.`,
      html: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:480px;margin:24px auto;color:#111"><p style="color:#666;font-weight:600">splatify</p><h1 style="font-size:22px">Your sign-in code: ${esc(code)}</h1><p>Type this code on splatify to sign in. It works for 10 minutes.</p><p style="color:#666">If you didn't try to sign in, ignore this email; nothing changes.</p></div>`,
    }),
  });
  if (!r.ok) { console.log('resend refused', r.status, (await r.text()).slice(0, 300)); throw { status: 502, error: 'email_failed' }; }
}

export async function emailStart(env, rawEmail, ip) {
  if (!providers(env).email) throw { status: 503, error: 'email_not_configured' };
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw { status: 400, error: 'invalid_email' };
  const db = await authDb(env);
  if (!(await rateOk(db, `login-ip:${ip}`, 10, 3600000)) || !(await rateOk(db, `login-email:${email}`, 5, 3600000)) || !(await rateOk(db, 'login-all', 1000, 86400000))) throw { status: 429, error: 'rate_limited' };
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
  await db.prepare('INSERT OR REPLACE INTO login_codes (email, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)')
    .bind(email, await sha256(`${email}:${code}`), Date.now() + 10 * 60000).run();
  await sendCode(env, email, code);
  return { ok: true };
}

export async function emailVerify(env, rawEmail, rawCode) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const code = String(rawCode || '').replace(/\D/g, '');
  const db = await authDb(env);
  // the try is counted before the code is looked at, so guesses sent all at once are still only five
  const row = await db.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ? AND expires_at > ? AND attempts < 5 RETURNING code_hash').bind(email, Date.now()).first();
  if (!row) throw { status: 400, error: 'code_expired' };
  if (row.code_hash !== (await sha256(`${email}:${code}`))) throw { status: 400, error: 'wrong_code' };
  await db.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run();
  const user = await findOrCreateUser(db, { email });
  const sess = await startSessionRaw(db, user.id);
  return { user, setCookie: sess.setCookie, token: sess.token };
}

/* ── Google and GitHub (OAuth 2.0 authorization code flow) ── */
export function oauthStart(env, request, provider) {
  const reqUrl = new URL(request.url), origin = reqUrl.origin, state = token(16), redirect = `${origin}/api/auth/${provider}/callback`;
  const native = reqUrl.searchParams.get('native') === '1';
  const cookieState = native ? `${state}:native` : state;
  const url = provider === 'google'
    ? `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' })}`
    : `https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: redirect, scope: 'read:user user:email', state, allow_signup: 'true' })}`;
  return new Response(null, { status: 302, headers: { location: url, 'set-cookie': cookie(STATE_COOKIE, cookieState, 600), 'cache-control': 'no-store' } });
}

export async function oauthCallback(env, request, provider) {
  const url = new URL(request.url), params = url.searchParams;
  const rawState = readCookie(request, STATE_COOKIE) || '';
  const [state, mode] = rawState.split(':');
  const native = mode === 'native';
  const back = (q, extra = '', extraCookies = []) => new Response(null, {
    status: 302,
    headers: [
      ['location', native ? `splatify://auth-callback?signin=${q}${extra}` : `/#/?signin=${q}`],
      ['set-cookie', clearCookie(STATE_COOKIE)],
      ...extraCookies.map(c => ['set-cookie', c]),
      ['cache-control', 'no-store'],
    ],
  });
  if (!state || params.get('state') !== state || !params.get('code')) return back('failed');
  const redirect = `${url.origin}/api/auth/${provider}/callback`;
  let profile;
  try { profile = provider === 'google' ? await googleProfile(env, params.get('code'), redirect) : await githubProfile(env, params.get('code'), redirect); } catch { return back('failed'); }
  if (!profile) return back('failed');
  const db = await authDb(env);
  const user = await findOrCreateUser(db, profile);
  const sess = await startSessionRaw(db, user.id);
  return back('ok', native ? `&token=${encodeURIComponent(sess.token)}` : '', [sess.setCookie]);
}

/* ── Sign in with Apple (native iOS identityToken) ── */
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
export async function appleSignIn(env, body) {
  const idToken = String(body?.identityToken || '');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw { status: 400, error: 'invalid_apple_token' };
  const header = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  if (claims.iss !== 'https://appleid.apple.com' || claims.aud !== (env.APPLE_CLIENT_ID || 'net.splatify.app') || !claims.sub || (claims.exp || 0) * 1000 < Date.now()) {
    throw { status: 401, error: 'invalid_apple_token' };
  }
  const jwks = await fetch('https://appleid.apple.com/auth/keys').then(r => r.json());
  const jwk = (jwks?.keys || []).find(k => k.kid === header.kid);
  if (!jwk) throw { status: 401, error: 'invalid_apple_key' };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw { status: 401, error: 'invalid_apple_signature' };
  const db = await authDb(env);
  const verifiedEmail = claims.email_verified === true || claims.email_verified === 'true' ? claims.email : null; // never an address the app sends: anyone could name someone else's and be let into their account
  const user = await findOrCreateUser(db, { appleSub: String(claims.sub), email: verifiedEmail, name: String(body?.name || '') });
  const sess = await startSessionRaw(db, user.id);
  return { user, setCookie: sess.setCookie, token: sess.token };
}

async function googleProfile(env, code, redirect) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirect, grant_type: 'authorization_code' }),
  });
  const j = await r.json();
  if (!j.id_token) return null;
  // The ID token came straight from Google's token endpoint over TLS, so its claims can be read without re-verifying.
  const claims = JSON.parse(atob(j.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  if (claims.aud !== env.GOOGLE_CLIENT_ID || !claims.sub) return null;
  return { googleSub: String(claims.sub), email: claims.email_verified ? claims.email : null, name: claims.name || '' };
}

async function githubProfile(env, code, redirect) {
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: redirect }),
  });
  const { access_token } = await r.json();
  if (!access_token) return null;
  const gh = path => fetch(`https://api.github.com${path}`, { headers: { authorization: `Bearer ${access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'splatify.net' } }).then(x => x.json());
  const [user, emails] = await Promise.all([gh('/user'), gh('/user/emails')]);
  if (!user?.id) return null;
  const primary = Array.isArray(emails) ? emails.find(e => e.primary && e.verified) : null;
  return { githubId: String(user.id), email: primary?.email || null, name: user.name || user.login || '' };
}

/* ── Sign out, delete ── */
export async function signOut(env, request) {
  const t = sessionToken(request);
  if (t && env.DB) await (await authDb(env)).prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(t)).run();
}

// Deletes the account and its list; the splats stay on the server (their links still work), like clearing a device.
export async function deleteAccount(env, user) {
  const db = await authDb(env);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM user_data WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM keepers WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
}

/* ── The synced list: your splats, which of them are rooms, and the ones you removed ── */
const ID = /^[A-Za-z0-9_-]{22}$/;
const STATUS = new Set(['uploading', 'queued', 'processing', 'ready', 'failed']);
export function cleanData(input) {
  const splats = (Array.isArray(input?.splats) ? input.splats : []).filter(j => ID.test(String(j?.id || ''))).slice(0, 1000).map(j => ({
    id: j.id, name: typeof j.name === 'string' ? j.name.slice(0, 60) : '', createdAt: Number.isFinite(j.createdAt) ? j.createdAt : 0,
    status: STATUS.has(j.status) ? j.status : 'queued', ...(j.saved === true ? { saved: true } : {}), ...(Number.isInteger(j.v) && j.v > 0 && j.v < 1e6 ? { v: j.v } : {}),
  }));
  const ids = (a, re = ID) => (Array.isArray(a) ? a : []).filter(id => re.test(String(id))).slice(-1000);
  return { splats, rooms: ids(input?.rooms), gone: ids(input?.gone, /^[A-Za-z0-9_-]{22}(~\d{1,6})?$/) };
}

export async function readData(env, user) {
  const row = await (await authDb(env)).prepare('SELECT data, updated_at FROM user_data WHERE user_id = ?').bind(user.id).first();
  return row ? { ...JSON.parse(row.data), updatedAt: row.updated_at } : { splats: [], rooms: [], gone: [], updatedAt: 0 };
}

// A device's list merged into the stored one, as js/account.js mergeLists does on a device: every splat either has, minus the ones
// removed on any device; the device's own entry wins for one both have, except that a finished status stays finished. Replacing
// the list outright let a device that hadn't fetched lately wipe splats added since on another device or by the dev scripts
// (a test scan vanished from the owner's account a minute after it was added, 2026-12-20).
// A removal is the splat's id, and one saved again after that carries a count (v): only a removal with that count (id~v) takes it off again. As in js/account.js.
const goneAt = gone => { const m = new Map(); for (const g of gone) { const [id, v] = g.split('~'); m.set(id, Math.max(m.get(id) ?? 0, +v || 0)); } return m; };
export function mergeData(mine, stored) {
  const gone = [...new Set([...(stored.gone || []), ...(mine.gone || [])])].slice(-1000), off = goneAt(gone), byId = new Map(), done = st => st === 'ready' || st === 'failed';
  for (const j of [...(stored.splats || []), ...(mine.splats || [])]) {
    if ((j.v || 0) <= (off.get(j.id) ?? -1)) continue;
    const old = byId.get(j.id);
    byId.set(j.id, old && done(old.status) && !done(j.status) ? { ...j, status: old.status } : { ...old, ...j });
  }
  const splats = [...byId.values()].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 1000);
  const rooms = [...new Set([...(stored.rooms || []), ...(mine.rooms || [])])].filter(id => !off.has(id) || byId.has(id)).slice(-200);
  return { splats, rooms, gone };
}

export async function writeData(env, user, input) {
  const db = await authDb(env), row = await db.prepare('SELECT data FROM user_data WHERE user_id = ?').bind(user.id).first();
  const data = cleanData(row ? mergeData(cleanData(input), JSON.parse(row.data)) : input), updatedAt = Date.now();
  await db.prepare('INSERT OR REPLACE INTO user_data (user_id, data, updated_at) VALUES (?, ?, ?)').bind(user.id, JSON.stringify(data), updatedAt).run();
  return { updatedAt };
}
