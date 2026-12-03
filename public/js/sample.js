// Sample mode (a phone opened once with #sample=<key>): each video this phone makes a splat of is also sent whole, as
// filmed, to the developer's test set (/api/samples), so changes can be tested on many captures, not one. In 48 MB
// pieces; a piece that fails is tried again three times.
const PART = 48 * 1024 * 1024;

export async function sendSample(file, key, { note = '', onProgress = () => {} } = {}) {
  const api = (path, init = {}) => fetch(`/api/samples${path}`, { ...init, headers: { 'x-sample-key': key, ...(init.headers || {}) } })
    .then(async r => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error || `${r.status}`); return b; });
  const { id, uploadId } = await api('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: file.name, type: file.type, size: file.size, note }) });
  const parts = [], n = Math.max(1, Math.ceil(file.size / PART));
  for (let i = 0; i < n; i++) {
    const body = file.slice(i * PART, Math.min(file.size, (i + 1) * PART));
    for (let a = 0; ; a++) {
      try { const { etag } = await api(`/${id}/${i + 1}?u=${encodeURIComponent(uploadId)}`, { method: 'PUT', body }); parts.push({ partNumber: i + 1, etag }); break; }
      catch (e) { if (a >= 3) throw e; await new Promise(r => setTimeout(r, 2000 * (a + 1))); }
    }
    onProgress((i + 1) / n);
  }
  await api(`/${id}/done`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ uploadId, parts }) });
  return id;
}
