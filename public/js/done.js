// Leave and be told: the tab's title shows how far a scan or a model is, and a note pops up when it's done while you're in another tab
// or app. Notes are for computers only: a phone's browser stops making things when you leave it, and can't show one from a page anyway.
const canNote = 'Notification' in globalThis && !!globalThis.matchMedia?.('(pointer: fine)').matches, home = globalThis.document?.title;
export const canAsk = () => canNote && Notification.permission === 'default';
export const askNotes = () => Notification.requestPermission().then(p => p === 'granted', () => false);
export const showProgress = (p, name) => { document.title = `${Math.round(100 * p)}% · ${name}`; };
export const endProgress = () => { document.title = home; };
export function tellDone(text, hash) {
  if (!document.hidden) return endProgress();
  document.title = `✓ ${text}`; document.addEventListener('visibilitychange', endProgress, { once: true });
  if (!canNote || Notification.permission !== 'granted') return;
  try { const n = new Notification(text, { icon: '/icon-512.png', tag: hash }); n.onclick = () => { window.focus(); if (hash) location.hash = hash; n.close(); }; } catch { /* not from a page here */ }
}
