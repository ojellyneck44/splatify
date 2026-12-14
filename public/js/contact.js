// The contact page's form: sent without leaving the page, and what was typed stays if it doesn't go.
const f = document.getElementById('contact'), say = document.getElementById('contact-say'), b = f.querySelector('button');
f.addEventListener('submit', async e => {
  e.preventDefault(); if (!f.reportValidity()) return; b.disabled = true; b.textContent = 'Sending…'; say.textContent = '';
  const r = await fetch('/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(f))) }).catch(() => null), j = await r?.json().catch(() => ({})) ?? {};
  if (r?.ok) { f.innerHTML = '<p class="callout" role="status" tabindex="-1"><strong>Sent.</strong> You’ll get a reply at the address you gave.</p>'; f.firstChild.focus(); return; }
  say.textContent = j.error || 'That didn’t send. Check your connection and try again.'; b.disabled = false; b.textContent = 'Send';
});
