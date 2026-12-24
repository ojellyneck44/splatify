// Otto's price for a model made ready to print (the Model export page, js/print-page.js), through Otto's API (v1 preview,
// https://ottomfg.com/docs): its key is a server secret (npx wrangler pages secret put OTTO_API_KEY), never sent to the
// browser. Without it the page shows its own estimate.
//   POST /api/print/price?job=<id>&opts=<settings>&mm=<longest side, mm>[,…]  body: the model (.glb: Y up, as Otto's
//        previews read it; a Z-up 3MF showed the figure lying down) → uploads it to Otto once per splat and settings
//        (its model id kept in R2), then as GET. Once priced, the prices are kept in R2 and the model is deleted from
//        Otto, so the business's dashboard doesn't fill with every model priced (the user, 2026-12-06).
//   GET  /api/print/price?job=<id>&opts=<settings>&mm=…  → { status: 'processing' } until Otto has read the model,
//        then { status: 'ready', prices: [{ mm, usd, volumeMm3, repairUsd, meshCheck }] } (or { status: 'failed', reason })
import { authDb, rateOk } from '../../_lib/auth.js';
import { LIMITS, PAUSED } from '../../_lib/jobs.js';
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
  const keyR2 = `jobs/${job}/otto-g2-${opts}.json`; // g2: limbs no longer hollowed (g1: GLB uploads, priced then deleted from Otto), 2026-12-06
  let rec = await env.BUCKET.get(keyR2).then(o => (o ? o.json() : null));
  if (rec?.prices) return json({ status: 'ready', prices: rec.prices });
  if (!rec) {
    if (request.method !== 'POST') return json({ status: 'not_sent' }, 404);
    const from = request.headers.get('origin'); if (from && from !== new URL(request.url).origin) return json({ error: 'forbidden' }, 403); // our printer account, our page
    const db = env.DB && await authDb(env), ip = request.headers.get('cf-connecting-ip') || 'unknown'; // the page keeps its own estimate when it's refused
    if (await env.BUCKET.head(PAUSED) || (db && (!(await rateOk(db, `price-ip:${ip}`, LIMITS.pricesIp, 3600000)) || !(await rateOk(db, 'price-all', LIMITS.pricesAll, 86400000))))) return json({ status: 'failed', reason: 'busy' }, 429);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length < 100 || bytes.length > 60e6) return json({ error: 'the model must be 100 B to 60 MB' }, 400);
    const f = await otto('/files', { method: 'POST', body: JSON.stringify({ filename: `${job}.glb`, size_bytes: bytes.length }) });
    if (!f.ok) return json({ status: 'failed', reason: f.body.code || `files ${f.status}` }, 502);
    // the bytes to Otto's storage: its signed fields unchanged, the file last as "file", no key, no content type set
    const form = new FormData(); for (const [k, v] of Object.entries(f.body.upload.fields)) form.append(k, v);
    form.append('file', new Blob([bytes], { type: 'model/gltf-binary' }), `${job}.glb`);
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
    await env.BUCKET.delete(keyR2); await otto(`/models/${rec.model}`, { method: 'DELETE' });
    return json({ status: 'failed', reason: (m.body.status_reasons || []).map(r => r.message || r.code).join('; ') || m.body.status });
  }
  const p = await otto('/prices', { method: 'POST', body: JSON.stringify({ items: mm.map(v => ({ model_id: rec.model, longest_dimension_mm: v, quantity: 1 })) }) });
  if (!p.ok) return json({ status: p.status === 409 ? 'processing' : 'failed', reason: p.body.code }, p.status === 409 ? 200 : 502);
  const prices = p.body.items.map(it => ({ mm: it.longest_dimension_mm, usd: it.unit_price / 100, volumeMm3: it.volume?.value_mm3, repairUsd: (it.repair?.fee || 0) / 100, meshCheck: it.mesh_check_passed }));
  // the price kept, the model gone from Otto (409: an order uses it, so it stays)
  const del = await otto(`/models/${rec.model}`, { method: 'DELETE' });
  await env.BUCKET.put(keyR2, JSON.stringify({ prices, at: Date.now(), ottoDeleted: del.ok || del.status === 404 }));
  return json({ status: 'ready', prices });
}
