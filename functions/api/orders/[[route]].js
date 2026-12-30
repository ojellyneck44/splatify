// Figurine orders (functions/_lib/orders.js). OTTO_API, STRIPE_API and RESEND_API: other addresses for the services, for tests.
//   GET  /api/orders/config            → { open, owner }
//   POST /api/orders?job=&mm=&longest= body: the model (.glb) → a draft: { id, status: 'pricing' }
//   GET  /api/orders/<id>              → the order; while pricing, asks Otto
//   POST /api/orders/<id>/code { code } → the order, at Otto's own price (BETA_CODE)
//   POST /api/orders/<id>/checkout { agreed: true } → { url }, Stripe's page
//   POST /api/orders/stripe            → Stripe's webhook: paid
//   owner only (OWNER_EMAIL, signed in): GET /api/orders, GET /api/orders/<id>/model, POST /api/orders/<id>/status { status, tracking }
import { currentUser, sameOrigin, rateOk, isOwner } from '../../_lib/auth.js';
import { newId } from '../../_lib/jobs.js';
import { sizeOk, MODEL_BYTES, DRAFT_MS, ID, NEXT, isOpen, customerPrice, costPrice, SHIP_TO, cheapest, atCost, betaCode, ordersDb, modelKey, publicOrder, stripeSigned, checkoutForm, checkoutEnds } from '../../_lib/orders.js';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const err = (status, error) => json({ error }, status);

const otto = (env, path, init = {}) => fetch(`${env.OTTO_API || 'https://api.ottomfg.com/api/v1'}${path}`, { ...init, headers: { authorization: `Bearer ${env.OTTO_API_KEY}`, 'content-type': 'application/json' } }).then(async r => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }));
const stripe = (env, path, form, key) => fetch(`${env.STRIPE_API || 'https://api.stripe.com/v1'}${path}`, { method: 'POST', body: form, headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': key } }).then(async r => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }));
const get = (db, id) => db.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
const set = (db, id, v) => { const k = Object.keys(v); return db.prepare(`UPDATE orders SET ${k.map(x => `${x} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...k.map(x => v[x]), Date.now(), id).run(); };

async function mail(env, to, subject, lines) { // told by email as well as on the order's page; a failed email never fails the order
  if (!env.RESEND_API_KEY || !to) return;
  await fetch(env.RESEND_API || 'https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: env.EMAIL_FROM || 'splatify <hello@splatify.net>', to: [to], subject, text: lines.join('\n\n') }) }).catch(() => {});
}

// What Otto asks to ship it, in cents, or null. Asking orders and charges nothing
async function shipping(env, o) {
  const r = await otto(env, '/quotes', { method: 'POST', body: JSON.stringify({ items: [{ model_id: o.otto_model, longest_dimension_mm: o.longest, quantity: 1 }], shipping_address: SHIP_TO, allow_unverified_address: true }) }).catch(e => ({ body: String(e) })), c = r.ok ? cheapest(r.body) : null;
  if (!c) console.log('shipping quote', r.status, JSON.stringify(r.body).slice(0, 300)); return c;
}

// Stripe says this order's payment page was paid. Once only, however often it's said
async function paidFor(env, db, o, s, origin) {
  const done = await db.prepare("UPDATE orders SET status = 'paid', payment = ?, email = ?, updated_at = ? WHERE id = ? AND status = 'quoted'").bind(s.payment_intent || null, s.customer_details?.email || null, Date.now(), o.id).run(); if (!done.meta.changes) return;
  await mail(env, s.customer_details?.email, `We've got your figurine order: ${o.name}`, [`Thank you. Your ${o.mm / 10} cm figurine of ${o.name} is ordered.`, 'Next, we check your model by eye before anything is printed. We email you again when it ships.', `Follow it here: ${origin}/#/order/${o.id}`]);
  await mail(env, env.OWNER_EMAIL, `New figurine order: ${o.name}, ${o.mm / 10} cm`, [`Paid $${(s.amount_total / 100).toFixed(2)}${atCost(o) ? `, the beta price: $${(o.otto_price / 100).toFixed(2)} for the print and $${(o.ship / 100).toFixed(2)} for shipping, the rest is Stripe’s fee` : ''}. Check the model, then order the print.`, `${origin}/#/orders`]);
}

export async function onRequest({ request, env, params }) {
  const route = params.route || [], [id, sub] = route, m = request.method, url = new URL(request.url);
  try {
    if (id === 'config' && m === 'GET') return json({ open: isOpen(env), owner: env.DB ? isOwner(env, await currentUser(env, request).catch(() => null)) : false });

    if (id === 'stripe' && m === 'POST') {
      const body = await request.text(); if (!(await stripeSigned(body, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET))) return err(400, 'bad signature');
      const e = JSON.parse(body), s = e.data?.object; if (!/^checkout\.session\.(completed|async_payment_succeeded)$/.test(e.type) || s?.payment_status !== 'paid') return json({ ok: true });
      const db = await ordersDb(env), o = ID.test(s.client_reference_id || '') && await get(db, s.client_reference_id);
      if (!o) { await mail(env, env.OWNER_EMAIL, 'splatify: a payment without an order', [`Stripe took $${(s.amount_total / 100).toFixed(2)} for order ${s.client_reference_id || '(none)'}, which isn't here any more. Refund it, or write to the buyer.`, `Payment: ${s.payment_intent}`]); return json({ ok: true }); }
      await paidFor(env, db, o, s, url.origin);
      return json({ ok: true });
    }

    if (!id && m === 'POST') { // a model to be priced
      if (!isOpen(env)) return err(503, 'Ordering isn’t open yet.');
      const origin = request.headers.get('origin'); if (origin && origin !== url.origin) return err(403, 'forbidden');
      const job = url.searchParams.get('job') || '', mm = +url.searchParams.get('mm'), longest = Math.round(+url.searchParams.get('longest'));
      if (!ID.test(job) || !sizeOk(mm) || !(longest >= mm - 1 && longest <= 200)) return err(400, longest > 200 ? 'That’s wider than the 20 cm the printer can make. Pick a smaller size.' : 'That order isn’t one we can read.');
      const rec = await env.BUCKET.get(`jobs/${job}/job.json`).then(o => o?.json()); if (!rec || rec.status !== 'ready') return err(404, 'That scan is gone, or isn’t ready.');
      const db = await ordersDb(env); if (!(await rateOk(db, `order-ip:${request.headers.get('cf-connecting-ip') || 'unknown'}`, 20, 3600000))) return err(429, 'That’s a lot of tries in an hour. Wait a little, then try again.');
      const len = Number(request.headers.get('content-length') || 0); if (len > MODEL_BYTES) return err(413, 'That model is too big to send.');
      const bytes = new Uint8Array(await request.arrayBuffer()); if (bytes.length < 100 || bytes.length > MODEL_BYTES || new TextDecoder().decode(bytes.subarray(0, 4)) !== 'glTF') return err(400, 'That model isn’t one we can read.');
      // drafts nobody paid for are dropped, their models with them
      const old = await db.prepare("SELECT id, otto_model FROM orders WHERE status IN ('pricing', 'quoted', 'failed') AND updated_at < ? AND (session_at IS NULL OR session_at < ?) LIMIT 10").bind(Date.now() - DRAFT_MS, Date.now() - 14 * 86400000).all(); for (const o of old.results) { await env.BUCKET.delete(modelKey(o.id)); await otto(env, `/models/${o.otto_model}`, { method: 'DELETE' }).catch(() => {}); await db.prepare('DELETE FROM orders WHERE id = ?').bind(o.id).run(); }
      const oid = newId(), now = Date.now(); await env.BUCKET.put(modelKey(oid), bytes, { httpMetadata: { contentType: 'model/gltf-binary' } });
      const f = await otto(env, '/files', { method: 'POST', body: JSON.stringify({ filename: `${oid}.glb`, size_bytes: bytes.length }) }); if (!f.ok) { await env.BUCKET.delete(modelKey(oid)); return err(502, 'The printer’s price didn’t come back. Try again in a minute.'); }
      const form = new FormData(); for (const [k, v] of Object.entries(f.body.upload.fields)) form.append(k, v); form.append('file', new Blob([bytes], { type: 'model/gltf-binary' }), `${oid}.glb`);
      const up = await fetch(f.body.upload.url, { method: 'POST', body: form }), mod = up.ok && await otto(env, '/models', { method: 'POST', body: JSON.stringify({ source: { file_id: f.body.id }, longest_dimension_mm: longest, name: `splatify order ${oid}`, external_id: oid }) });
      if (!mod?.ok) { await env.BUCKET.delete(modelKey(oid)); return err(502, 'The printer couldn’t take the model. Try again in a minute.'); }
      await db.prepare("INSERT INTO orders (id, job, name, mm, longest, status, otto_model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pricing', ?, ?, ?)").bind(oid, job, String(rec.name || 'Your scan').slice(0, 60), mm, longest, mod.body.id, now, now).run();
      return json({ id: oid, status: 'pricing' });
    }

    const user = !id || sub === 'model' || sub === 'status' ? await currentUser(env, request) : null;
    if (!id || sub === 'model' || sub === 'status') if (!isOwner(env, user)) return err(404, 'Not found.');
    const db = await ordersDb(env);
    if (!id && m === 'GET') { const r = await db.prepare("SELECT * FROM orders WHERE status IN ('paid', 'printing', 'shipped', 'refunded') ORDER BY created_at DESC LIMIT 200").all(); return json({ orders: r.results.map(o => ({ ...publicOrder(o), longest: o.longest, ottoPrice: o.otto_price, ottoModel: o.otto_model, payment: o.payment, email: o.email, next: NEXT[o.status] || [] })) }); }
    if (!ID.test(id || '')) return err(404, 'Not found.');
    let o = await get(db, id); if (!o) return err(404, 'We can’t find that order. If it was never paid for, it has been cleared away.');

    if (sub === 'model' && m === 'GET') { const f = await env.BUCKET.get(modelKey(id)); return f ? new Response(f.body, { headers: { 'content-type': 'model/gltf-binary', 'content-disposition': `attachment; filename="${id}-${o.longest}mm.glb"` } }) : err(404, 'The model is gone.'); }

    if (!sub && m === 'GET') {
      if (o.status === 'pricing') {
        const r = await otto(env, `/models/${o.otto_model}`);
        if (r.ok && r.body.status === 'ready') {
          const p = await otto(env, '/prices', { method: 'POST', body: JSON.stringify({ items: [{ model_id: o.otto_model, longest_dimension_mm: o.longest, quantity: 1 }] }) }), it = p.ok && p.body.items?.[0];
          if (it) { const cost = it.unit_price + (it.repair?.fee || 0), ship = await shipping(env, o); await db.prepare("UPDATE orders SET status = 'quoted', otto_price = ?, ship = ?, price = ?, updated_at = ? WHERE id = ? AND status = 'pricing'").bind(cost, ship, customerPrice(cost), Date.now(), id).run(); } // once: a second answer, late, put the full price back over a beta code's
        } else if (r.ok && r.body.status !== 'processing') await set(db, id, { status: 'failed', reason: (r.body.status_reasons || []).map(x => x.message || x.code).join('; ').slice(0, 300) || 'the printer refused it' });
        o = await get(db, id);
      } else if (o.status === 'quoted' && o.session) { // Stripe is asked, not only waited for: the first live order stood unconfirmed for minutes after it was paid (2026-12-30)
        const r = await fetch(`${env.STRIPE_API || 'https://api.stripe.com/v1'}/checkout/sessions/${o.session}`, { headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } }).catch(() => null), s = await r?.json().catch(() => null);
        if (r && !r.ok) console.log('stripe session', r.status, s?.error?.code);
        if (r?.ok && s?.payment_status === 'paid' && s.client_reference_id === id) { await paidFor(env, db, o, s, url.origin); o = await get(db, id); }
      }
      return json(publicOrder(o));
    }

    if (m !== 'POST') return err(405, 'Not allowed.');
    if (!sameOrigin(request)) return err(403, 'forbidden');
    const body = await request.json().catch(() => ({}));
    if (sub === 'code') {
      if (!(await rateOk(db, `order-code:${request.headers.get('cf-connecting-ip') || 'unknown'}`, 10, 3600000))) return err(429, 'That’s a lot of tries in an hour. Wait a little, then try again.');
      if (!betaCode(env, body.code)) return err(400, 'That code isn’t one we know.');
      if (o.status !== 'quoted') return err(409, o.status === 'pricing' ? 'The price isn’t back yet.' : 'This order has already been paid for.');
      if (!o.ship) { const ship = await shipping(env, o); if (!ship) return err(502, 'The shipping price didn’t come back. Try again in a minute.'); await set(db, id, { ship }); o = await get(db, id); }
      // a payment page already open still asks the old price: closed first, so it can't be paid as well
      if (!atCost(o) && o.session && Date.now() - o.session_at < 22 * 3600000 && !(await stripe(env, `/checkout/sessions/${o.session}/expire`, '', `${o.session}-expire`)).ok) return err(409, 'A payment page for this order is still open. Try again in a minute.');
      if (!atCost(o)) await set(db, id, { price: costPrice(o), session: null, session_url: null, session_at: null });
      return json(publicOrder(await get(db, id)));
    }
    if (sub === 'checkout') {
      if (!isOpen(env)) return err(503, 'Ordering isn’t open yet.');
      if (o.status !== 'quoted') return err(409, o.status === 'pricing' ? 'The price isn’t back yet.' : 'This order has already been paid for.');
      if (body.agreed !== true) return err(400, 'Tick the box first.');
      // the same page again while it lasts (it runs out after 22 hours), so one order can't be paid for twice
      if (o.session_url && Date.now() - o.session_at < 22 * 3600000) return json({ url: o.session_url });
      const ends = checkoutEnds(), r = await stripe(env, '/checkout/sessions', checkoutForm(o, url.origin, ends), `${id}-${o.price}-${ends}`); if (!r.ok || !r.body.url) return err(502, 'The payment page didn’t open. Nothing was charged. Try again in a minute.');
      await set(db, id, { session: r.body.id, session_url: r.body.url, session_at: (ends - 22 * 3600) * 1000 }); return json({ url: r.body.url });
    }
    if (sub === 'status') {
      if (!(NEXT[o.status] || []).includes(body.status)) return err(409, `An order that’s ${o.status} can’t become ${body.status}.`);
      const tracking = body.status === 'shipped' ? String(body.tracking || '').trim().slice(0, 300) : o.tracking; if (tracking && !/^https:\/\/\S+$/.test(tracking)) return err(400, 'The tracking link must start with https://');
      await set(db, id, { status: body.status, tracking: tracking || null });
      if (body.status === 'shipped') await mail(env, o.email, `Your figurine is on its way: ${o.name}`, [`Your ${o.mm / 10} cm figurine of ${o.name} has shipped.`, ...(tracking ? [`Track it: ${tracking}`] : []), `Your order: ${url.origin}/#/order/${id}`]);
      return json(publicOrder(await get(db, id)));
    }
    return err(404, 'Not found.');
  } catch (e) { console.log('orders', e?.stack || JSON.stringify(e)); return err(500, 'Something went wrong on our side. Nothing was charged.'); }
}
