// Accounts (functions/_lib/auth.js): sign in with an emailed code, Google or GitHub, and the list of your splats is
// kept with your account as well as on this device, so it shows up on every device you sign in on. The list is merged:
// every splat on any of your devices, minus the ones you removed (`gone`) on any of them.
import { ask } from './ask.js?v=1';
import { openSheet, closeSheet } from './motion.js?v=9';

const LIST = 'splatlet.v1', ROOMS = 'splatlet.rooms', GONE = 'splatlet.gone', SIGNED = 'splatlet.account', CARD_HIDDEN = 'splatlet.syncCard';
const read = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
const $ = id => document.getElementById(id);

// A removal is the splat's id, and one saved again after that carries a count (v): only a removal with that count (id~v) takes it off again. Without it a splat
// you took off your list and saved once more was gone at the next sync. The server's copy: functions/_lib/auth.js.
const goneAt = gone => { const m = new Map(); for (const g of gone) { const [id, v] = g.split('~'); m.set(id, Math.max(m.get(id) ?? 0, +v || 0)); } return m; };
// The count for a splat saved now: over any removal of it (undefined: it was never removed)
export const savedAgain = (id, gone = read(GONE)) => { const v = goneAt(gone).get(id); return v == null ? undefined : v + 1; };
// Pure, for tests: two copies of the list (this device's and the account's) as one.
export function mergeLists(a, b) {
  const gone = [...new Set([...(a.gone || []), ...(b.gone || [])])].slice(-1000), off = goneAt(gone);
  const byId = new Map();
  for (const j of [...(b.splats || []), ...(a.splats || [])]) { // a (this device) wins for an entry both have…
    if ((j.v || 0) <= (off.get(j.id) ?? -1)) continue;
    const old = byId.get(j.id);
    const done = s => s === 'ready' || s === 'failed';
    byId.set(j.id, old && done(old.status) && !done(j.status) ? { ...j, status: old.status } : { ...old, ...j }); // …except a finished status
  }
  const splats = [...byId.values()].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  const rooms = [...new Set([...(a.rooms || []), ...(b.rooms || [])])].filter(id => !off.has(id) || byId.has(id)).slice(-200);
  return { splats, rooms, gone };
}

let user = null, providers = {}, onChange = () => {}, pushTimer = null, count = 0;
const local = () => ({ splats: read(LIST), rooms: read(ROOMS), gone: read(GONE) });
const api = async (path, opts = {}) => {
  const r = await fetch(`/api/auth/${path}`, { ...opts, headers: opts.body ? { 'content-type': 'application/json' } : {} });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'server_error'), { status: r.status });
  return j;
};

async function pull() {
  if (!user) return;
  const remote = await api('data').catch(() => null);
  if (!remote) return;
  const before = JSON.stringify(local()), m = mergeLists(local(), remote);
  localStorage.setItem(LIST, JSON.stringify(m.splats)); localStorage.setItem(ROOMS, JSON.stringify(m.rooms)); localStorage.setItem(GONE, JSON.stringify(m.gone));
  if (JSON.stringify(m) !== before) onChange();
  await push(true);
  // splats made here before signing in: their keys let the account delete them from any device
  for (const k of Object.keys(localStorage).filter(k => /^splatlet\.d\.[\w-]{22}$/.test(k))) { const id = k.slice(11), done = `splatlet.dk.${id}`; if (localStorage.getItem(done) === user.email) continue; const r = await fetch(`/api/jobs/${id}/keeper`, { method: 'PUT', headers: { 'x-delete-key': localStorage.getItem(k) } }).catch(() => null); if (r?.ok) localStorage.setItem(done, user.email || ''); else if (r?.status === 404) localStorage.removeItem(k); }
}
// After any change to the list here (app.js calls it), the account gets the new list a moment later.
export function push(now = false) {
  if (!user) return Promise.resolve();
  clearTimeout(pushTimer);
  const send = () => api('data', { method: 'PUT', body: JSON.stringify(local()) }).catch(() => {});
  if (now) return send();
  pushTimer = setTimeout(send, 800);
  return Promise.resolve();
}
// A splat removed from the list on this device stays removed on the others.
export function removed(id, v = 0) { const mark = v ? `${id}~${v}` : id; localStorage.setItem(GONE, JSON.stringify([...read(GONE).filter(x => x !== mark), mark].slice(-1000))); push(); }

// ── The sheet ──
const sheet = () => $('account-sheet');
const ERR = { invalid_email: "That doesn't look like an email address.", rate_limited: 'Too many tries. Wait a while and try again.', wrong_code: "That code isn't right.", code_expired: 'That code has run out. Ask for a new one.', email_failed: "The email couldn't be sent. Try again in a minute." };
const canSignIn = () => !!(providers.email || providers.google || providers.github);
// Who's signed in (null when nobody); app.js listens for 'splatify-account' to show the render queue.
export const accountUser = () => user;
function paint() {
  dispatchEvent(new Event('splatify-account'));
  $('account-btn').hidden = !canSignIn() && !user;
  $('account-btn').classList.toggle('on', !!user);
  $('account-btn').setAttribute('aria-label', user ? 'Your account, signed in' : 'Sign in to save your splats');
  $('account-btn-text').textContent = user ? '' : 'Sign in';
  $('account-title').textContent = user ? 'Your account' : 'Save your splats';
  paintCard();
  $('acct-out').hidden = !!user; $('acct-in').hidden = !user;
  $('acct-email-form').hidden = !providers.email; $('acct-google').hidden = !providers.google; $('acct-github').hidden = !providers.github;
  $('acct-or').hidden = !providers.email || !(providers.google || providers.github);
  if (user) $('acct-who').textContent = user.email || user.name;
}
// The card above your splats (after Any Day Now's): once there's one to keep, until you sign in or tap Not now (30 days).
export function syncCard(n) { count = n; paintCard(); }
function paintCard() {
  const hiddenAt = +localStorage.getItem(CARD_HIDDEN) || 0;
  $('sync-card').hidden = !!user || !canSignIn() || count < 1 || Date.now() - hiddenAt < 30 * 86400000;
  $('sync-card-title').textContent = count > 1 ? `Keep these ${count} splats on all your devices` : 'Keep this splat on all your devices';
  $('sync-card-text').textContent = `${count > 1 ? 'They’re' : 'It’s'} only on this browser now: clearing it or switching phones loses ${count > 1 ? 'them' : 'it'}. Optional and free; no password.`;
}
function showCode(on) { $('acct-code-form').hidden = !on; $('acct-email-form').hidden = on || !providers.email; $('acct-err').textContent = ''; if (on) $('acct-code').focus(); }
async function signedIn(u, toast) {
  user = u; localStorage.setItem(SIGNED, '1'); paint();
  if (sheet().open) closeSheet(sheet());
  toast(`Signed in${u.email ? ` as ${u.email}` : ''}. Your splats are saved to your account.`);
  await pull();
}

export async function initAccount({ toast, changed }) {
  onChange = changed;
  const s = sheet();
  const open = () => { showCode(false); paint(); openSheet(s); };
  $('account-btn').addEventListener('click', open);
  $('sync-card-yes').addEventListener('click', open);
  $('sync-card-no').addEventListener('click', () => { localStorage.setItem(CARD_HIDDEN, String(Date.now())); paintCard(); });
  s.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === s) closeSheet(s); });
  $('acct-google').addEventListener('click', () => { location.href = '/api/auth/google'; });
  $('acct-github').addEventListener('click', () => { location.href = '/api/auth/github'; });
  $('acct-email-form').addEventListener('submit', async e => {
    e.preventDefault(); $('acct-err').textContent = '';
    try { await api('email/start', { method: 'POST', body: JSON.stringify({ email: $('acct-email').value }) }); $('acct-sent').textContent = `We emailed a 6-digit code to ${$('acct-email').value.trim()}.`; showCode(true); }
    catch (err) { $('acct-err').textContent = ERR[err.message] || "That didn't work. Try again."; }
  });
  $('acct-code-form').addEventListener('submit', async e => {
    e.preventDefault(); $('acct-err').textContent = '';
    try { const r = await api('email/verify', { method: 'POST', body: JSON.stringify({ email: $('acct-email').value, code: $('acct-code').value }) }); $('acct-code').value = ''; await signedIn(r.user, toast); }
    catch (err) { $('acct-err').textContent = ERR[err.message] || "That didn't work. Try again."; }
  });
  $('acct-back').addEventListener('click', () => showCode(false));
  $('acct-signout').addEventListener('click', async () => {
    try { await api('logout', { method: 'POST', body: '{}' }); } catch { return toast('You’re still signed in: splatify couldn’t be reached. Try again.'); }
    user = null; localStorage.removeItem(SIGNED); paint(); closeSheet(s); toast('Signed out. Your splats stay on this device too.');
  });
  $('acct-delete').addEventListener('click', async () => {
    if (await ask({ title: 'Delete your account?', text: 'The list and the videos kept with your account are deleted, and that can’t be undone. Your splats stay on this device and their links keep working.', buttons: [['stay', 'Keep my account', ''], ['go', 'Delete my account', 'danger']] }) !== 'go') return;
    try { await api('delete', { method: 'POST', body: '{}' }); } catch { return toast('Your account wasn’t deleted: splatify couldn’t be reached. Try again.'); } // it said it was, whatever the server answered
    user = null; localStorage.removeItem(SIGNED); paint(); closeSheet(s); toast('Account deleted');
  });

  const back = location.hash.match(/[?&]signin=(ok|failed)/);
  if (back) history.replaceState(null, '', '#/');
  let known = true; // false: the check didn't get through (offline), which says nothing about being signed in
  try { ({ user, providers } = await api('me')); } catch { known = false; }
  paint();
  if (back?.[1] === 'failed') toast("Signing in didn't work. Try again.");
  if (user) { if (back?.[1] === 'ok') await signedIn(user, toast); else await pull(); }
  else if (known && localStorage.getItem(SIGNED)) { localStorage.removeItem(SIGNED); toast('You were signed out. Sign in again to keep your splats in sync.'); }
  addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
}
