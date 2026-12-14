// The app moved from splattle.com to splatify.net (2026-12-05). A browser keeps each site's saved data apart, so the old
// domain hands its saved data (the splats this device made and their keys, settings) to the new one in the address's
// fragment, which never reaches a server, and the new one takes it in once. A run still in progress on the old domain
// (its checkpoints in IndexedDB, too big to carry) finishes there first: the next visit after it moves.
// www and pages.dev too (2026-12-14): the same app at other addresses, each with its own saved data. Not the previews, <name>.splatlet.pages.dev.
export const OLD = /(^|\.)splattle\.com$|^www\.splatify\.net$|^splatlet\.pages\.dev$/;
export const NEW_ORIGIN = 'https://splatify.net';

const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));

// runs in progress on this device (js/phone.js keeps them in IndexedDB 'splattle', store 'runs')
const unfinishedRuns = () => new Promise(res => {
  try {
    const o = indexedDB.open('splattle', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('runs');
    o.onerror = () => res(0);
    o.onsuccess = () => { const d = o.result; try { const q = d.transaction('runs', 'readonly').objectStore('runs').count(); q.onsuccess = () => { d.close(); res(q.result); }; q.onerror = () => { d.close(); res(0); }; } catch { d.close(); res(0); } };
  } catch { res(0); }
});

// The address for the same page on the new domain, carrying this device's saved data.
export function movedUrl(store, loc) {
  const data = {}; for (let i = 0; i < store.length; i++) { const k = store.key(i); data[k] = store.getItem(k); }
  return `${NEW_ORIGIN}/${loc.search}#moved=${b64(JSON.stringify(data))}&to=${encodeURIComponent(loc.hash || '')}`;
}

// On the new domain: take in the old domain's saved data (keys already here win), then put the original address back.
export function takeIn(store, loc, history) {
  const m = /^#moved=([\w-]*)&to=(.*)$/.exec(loc.hash || ''); if (!m) return false;
  try { const data = JSON.parse(unb64(m[1])); for (const [k, v] of Object.entries(data)) if (store.getItem(k) == null && typeof v === 'string') store.setItem(k, v); } catch { /* a damaged address: nothing to take in */ }
  history.replaceState(null, '', `${loc.pathname}${loc.search}${decodeURIComponent(m[2])}`);
  return true;
}

// Call first thing. Resolves to true when this page is leaving for the new domain (the caller stops there).
export async function moveHome() {
  if (!OLD.test(location.hostname)) { takeIn(localStorage, location, history); return false; }
  if (await unfinishedRuns() > 0) return false; // a run in progress finishes here first
  location.replace(movedUrl(localStorage, location));
  return true;
}
