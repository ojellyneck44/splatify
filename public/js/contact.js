// The contact page's form: sent without leaving the page, and what was typed stays if it doesn't go.
const f = document.getElementById('contact'), say = document.getElementById('contact-say'), b = f.querySelector('button');
const KEPT = 'splatlet.contact'; try { for (const [k, v] of Object.entries(JSON.parse(sessionStorage.getItem(KEPT) || '{}'))) if (f.elements[k]) f.elements[k].value = v; } catch {} // left halfway and back again
f.addEventListener('input', () => { try { sessionStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(new FormData(f)))); } catch {} });
f.addEventListener('submit', async e => {
  e.preventDefault(); if (!f.reportValidity()) return; b.disabled = true; b.textContent = 'Sending…'; say.textContent = '';
  const r = await fetch('/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(f))) }).catch(() => null), j = await r?.json().catch(() => ({})) ?? {};
  if (r?.ok) { try { sessionStorage.removeItem(KEPT); } catch {} f.innerHTML = '<p class="callout" role="status" tabindex="-1"><strong>Sent.</strong> You’ll get a reply at the address you gave.</p>'; f.firstChild.focus(); return; }
  say.textContent = j.error || 'That didn’t send. Check your connection and try again.'; b.disabled = false; b.textContent = 'Send';
});
