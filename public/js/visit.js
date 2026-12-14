// Tells the server a page was seen, and which site or ?ref= link led here (functions/api/visit.js keeps daily totals only).
// Put ?ref=reddit (tiktok, instagram, youtube…) on links you post. Opening splatify.net/?ref=me once stops a browser counting.
const HOSTS = { google: /(^|\.)google\./, bing: /(^|\.)bing\.com$/, duckduckgo: /(^|\.)duckduckgo\.com$/, chatgpt: /(^|\.)(chatgpt|openai)\.com$/, claude: /(^|\.)claude\.ai$/, perplexity: /(^|\.)perplexity\.ai$/, gemini: /^gemini\.google\.com$/, reddit: /(^|\.)reddit\.com$/, tiktok: /(^|\.)tiktok\.com$/, instagram: /(^|\.)instagram\.com$/, youtube: /(^|\.)(youtube\.com|youtu\.be)$/, pinterest: /(^|\.)(pinterest\.[a-z.]+|pin\.it)$/, facebook: /(^|\.)facebook\.com$/, x: /^(t\.co|x\.com|twitter\.com)$/, linkedin: /(^|\.)(linkedin\.com|lnkd\.in)$/, github: /(^|\.)github\.com$/, hn: /^news\.ycombinator\.com$/, producthunt: /(^|\.)producthunt\.com$/ };
export function refOf(search, referrer, host) {
  const tag = new URLSearchParams(search).get('ref'); if (tag) return tag.toLowerCase().slice(0, 24);
  let h = ''; try { h = new URL(referrer).hostname; } catch { return 'direct'; }
  if (h === host) return 'direct';
  return HOSTS.gemini.test(h) ? 'gemini' : Object.keys(HOSTS).find(k => HOSTS[k].test(h)) || 'other';
}
const kept = (s, k, v) => { try { if (v !== undefined) s().setItem(k, v); return s().getItem(k); } catch { return null; } }; // storage can be switched off
let page = 'home';
export function count(what) {
  if (navigator.webdriver || kept(() => localStorage, 'splatlet.nocount')) return;
  fetch('/api/visit', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ what, page, ref: kept(() => sessionStorage, 'splatlet.ref') || 'direct' }) }).catch(() => {});
}
export function visit(name) {
  page = name; const u = new URL(location.href), tag = u.searchParams.get('ref');
  if (tag === 'me') kept(() => localStorage, 'splatlet.nocount', '1');
  if (tag || !kept(() => sessionStorage, 'splatlet.ref')) kept(() => sessionStorage, 'splatlet.ref', refOf(u.search, document.referrer, u.hostname)); // the whole visit belongs to what brought it
  if (tag) { u.searchParams.delete('ref'); history.replaceState(history.state, '', u); } // so a copied address doesn't carry it on
  count('view');
  const day = new Date().toISOString().slice(0, 10), last = kept(() => localStorage, 'splatlet.seen');
  if (last !== day && name !== 'embed') { count(last ? 'back' : 'new'); kept(() => localStorage, 'splatlet.seen', day); }
}
if (globalThis.document?.body?.dataset.view === 'doc') visit(location.pathname.replace(/^\/|\/$|\.html$/g, ''));
