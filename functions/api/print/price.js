// Otto's price for a model made ready to print (the Model export page, js/print-page.js), through Otto's API (v1 preview,
// https://ottomfg.com/docs): its key is a server secret (npx wrangler pages secret put OTTO_API_KEY), never sent to the
// browser. Without it the page shows its own estimate.
//   POST /api/print/price?job=<id>&opts=<settings>&mm=<longest side, mm>[,…]  body: the model (.3mf)
//        → uploads it to Otto once per splat and settings (its model id kept in R2), then as GET
//   GET  /api/print/price?job=<id>&opts=<settings>&mm=…  → { status: 'processing' } until Otto has read the model,
//        then { status: 'ready', prices: [{ mm, usd, volumeMm3, repairUsd, meshCheck }] } (or { status: 'failed', reason })
const API = 'https://api.ottomfg.com/api/v1';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function onRequest({ request, env }) {
  const q = new URL(request.url).searchParams, job = q.get('job') || '', opts = q.get('opts') || '';
  if (!env.OTTO_API_KEY) return json({ status: 'no_key' }, 501);
  // ?check: is the key accepted? (a made-up model: 404 when the key is good, 401/403 when not)
  if (q.has('check')) { const r = await fetch(`${API}/models/mdl_check`, { headers: { authorization: `Bearer ${env.OTTO_API_KEY}` } }); return json({ status: r.status === 401 || r.status === 403 ? 'bad_key' : 'key_ok', otto: r.status }); }
  if (!/^[A-Za-z0-9_-]{22}$/.test(job) || !/^[a-z0-9.-]{1,80}$/.test(opts)) return json({ error: 'bad request' }, 400);
  const mm = (q.get('mm') || '').split(',').map(Number).filter(v => v >= 30 && v <= 200).slice(0, 10);
  if (!mm.length) return json({ error: 'sizes must be 30 to 200 mm' }, 400);
  if (!(await env.BUCKET.head(`jobs/${job}/job.json`))) return json({ error: 'no such splat' }, 404);
  const otto = (path, init = {}) => fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${env.OTTO_API_KEY}`, 'content-type': 'application/json', ...(init.headers || {}) } })
    .then(async r => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }));
  const keyR2 = `jobs/${job}/otto-t4-${opts}.json`; // t4: print textures at 4096 (8192 ones were refused, 2026-12-06)
  let rec = await env.BUCKET.get(keyR2).then(o => (o ? o.json() : null));
  if (!rec) {
    if (request.method !== 'POST') return json({ status: 'not_sent' }, 404);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length < 100 || bytes.length > 60e6) return json({ error: 'the model must be 100 B to 60 MB' }, 400);
    const f = await otto('/files', { method: 'POST', body: JSON.stringify({ filename: `${job}.3mf`, size_bytes: bytes.length }) });
    if (!f.ok) return json({ status: 'failed', reason: f.body.code || `files ${f.status}` }, 502);
    // the bytes to Otto's storage: its signed fields unchanged, the file last as "file", no key, no content type set
    const form = new FormData(); for (const [k, v] of Object.entries(f.body.upload.fields)) form.append(k, v);
    form.append('file', new Blob([bytes], { type: 'model/3mf' }), `${job}.3mf`);
    const up = await fetch(f.body.upload.url, { method: 'POST', body: form });
    if (!up.ok) return json({ status: 'failed', reason: `upload ${up.status}` }, 502);
    const m = await otto('/models', { method: 'POST', body: JSON.stringify({ source: { file_id: f.body.id }, longest_dimension_mm: mm[0], name: `splatify ${job}`, external_id: `${job}-${opts}` }) });
    if (!m.ok) return json({ status: 'failed', reason: m.body.code || `models ${m.status}` }, 502);
    rec = { model: m.body.id, at: Date.now() }; await env.BUCKET.put(keyR2, JSON.stringify(rec));
  }
  const m = await otto(`/models/${rec.model}`);
  if (!m.ok) return json({ status: 'failed', reason: m.body.code || `model ${m.status}` }, 502);
  if (m.body.status === 'processing') return json({ status: 'processing', model: rec.model });
  if (m.body.status !== 'ready') {
    // refused (too big to process, broken mesh…): forget it, so the page's next visit sends the model again, made anew
    await env.BUCKET.delete(keyR2);
    return json({ status: 'failed', reason: (m.body.status_reasons || []).map(r => r.message || r.code).join('; ') || m.body.status });
  }
  const p = await otto('/prices', { method: 'POST', body: JSON.stringify({ items: mm.map(v => ({ model_id: rec.model, longest_dimension_mm: v, quantity: 1 })) }) });
  if (!p.ok) return json({ status: p.status === 409 ? 'processing' : 'failed', reason: p.body.code }, p.status === 409 ? 200 : 502);
  return json({ status: 'ready', prices: p.body.items.map(it => ({ mm: it.longest_dimension_mm, usd: it.unit_price / 100, volumeMm3: it.volume?.value_mm3, repairUsd: (it.repair?.fee || 0) / 100, meshCheck: it.mesh_check_passed })) });
}
