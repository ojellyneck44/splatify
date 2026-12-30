// Where each paid figurine has got to, without anyone pressing a button (2026-12-30, at the owner's word): Otto's own order for its
// model gives confirmed, in production and shipped with the tracking number (https://ottomfg.com/docs/order-object); Any Day Now, the
// owner's tracking site, says when it's delivered; Stripe says if it was refunded.
//   paid → confirmed → printing → shipped → delivered, or refunded
import { rateOk } from './auth.js';
import { ordersDb } from './orders.js';

export const LIVE = ['paid', 'confirmed', 'printing', 'shipped'];
const FROM = { confirmed: 'confirmed', in_production: 'printing', shipped: 'shipped', delivered: 'delivered' }, wait = () => AbortSignal.timeout(20000);

export const otto = (env, path, init = {}) => fetch(`${env.OTTO_API || 'https://api.ottomfg.com/api/v1'}${path}`, { ...init, headers: { authorization: `Bearer ${env.OTTO_API_KEY}`, 'content-type': 'application/json', ...init.headers } }).then(async r => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }));

export async function mail(env, to, subject, lines) { // told by email as well as on the order's page; a failed email never fails the order
  if (!env.RESEND_API_KEY || !to) return;
  await fetch(env.RESEND_API || 'https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: env.EMAIL_FROM || 'splatify <hello@splatify.net>', to: [to], subject, text: lines.join('\n\n') }) }).catch(() => {});
}

// What Otto's orders for this model, newest first, make of ours. None yet: as it was. All cancelled: back to waiting for one.
export function follow(o, list) {
  const x = list.find(x => FROM[x.status] || x.status === 'on_hold'); if (!x) return list.length ? { status: 'paid', tracking: null, hold: null } : {};
  const n = String(x.shipment?.tracking_number || '').replace(/[^a-z0-9]/gi, '').toUpperCase(), link = x.shipment?.tracking_url || '';
  return { status: FROM[x.status] || (o.status === 'paid' ? 'confirmed' : o.status), hold: x.hold?.message || null, tracking: n ? `https://anydaynow.net/?ref=splatify#${n}` : /^https:\/\/\S+$/.test(link) ? link : null };
}

async function refunded(env, o) {
  if (!o.payment) return false;
  const r = await fetch(`${env.STRIPE_API || 'https://api.stripe.com/v1'}/payment_intents/${o.payment}?expand[]=latest_charge`, { headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }, signal: wait() }).then(r => r.json()).catch(() => null);
  return r?.latest_charge ? r.latest_charge.refunded === true : null; // null: Stripe didn't say. Refunded is the whole of it: a part given back for small damage isn't a cancelled order
}
async function delivered(env, o) {
  const n = /^https:\/\/anydaynow\.net\/.*#([A-Z0-9]+)$/.exec(o.tracking || '')?.[1]; if (!n) return false;
  const r = await fetch(`${env.ANYDAYNOW || 'https://anydaynow.net'}/api/track?number=${n}&lang=en`, { signal: wait() }).then(r => r.json()).catch(() => null);
  return r?.stage === 'delivered';
}

// One order brought up to date. all: Stripe and Any Day Now asked too, which can take a while.
export async function syncOrder(env, db, o, { origin, all = false } = {}) {
  if (!LIVE.includes(o.status)) return o;
  const r = await otto(env, `/orders?model_id=${encodeURIComponent(o.otto_model)}&sort=-created_at`, { signal: wait() }).catch(e => ({ body: String(e) })); if (!r.ok) console.log('otto orders', r.status, JSON.stringify(r.body).slice(0, 200));
  const now = { ...o, ...(r.ok ? follow(o, r.body.data || []) : {}) };
  if (all) { if (await refunded(env, o)) now.status = 'refunded'; else if (now.status === 'shipped' && await delivered(env, now)) now.status = 'delivered'; }
  if (['status', 'tracking', 'hold'].every(k => (now[k] ?? null) === (o[k] ?? null))) return o;
  const done = await db.prepare('UPDATE orders SET status = ?, tracking = ?, hold = ?, updated_at = ? WHERE id = ? AND status = ?').bind(now.status, now.tracking ?? null, now.hold ?? null, Date.now(), o.id, o.status).run();
  if (done.meta.changes && now.status === 'shipped' && o.status !== 'shipped') await mail(env, o.email, `Your figurine is on its way: ${o.name}`, [`Your ${o.mm / 10} cm figurine of ${o.name} has shipped.`, ...(now.tracking ? [`Track it: ${now.tracking}`] : []), `Your order: ${origin}/#/order/${o.id}`]);
  return now;
}

// The owner has looked at the model and tapped: the print is ordered at Otto, to the buyer's address, and paid with the card saved there. It spends the
// owner's money, so: never a second order for a model that has one, a retry pays the order already made, and never more than the buyer paid.
// Resolves to { order } or { error }.
const WHY = { permission_denied: 'Otto doesn’t let splatify pay yet. In Otto, open Developers, API keys, and allow orders and spending on splatify’s key.', shipping_address_unverified: 'The post office doesn’t know this address. Check it with the buyer.', payment_method_unavailable: 'The card saved at Otto can’t be charged. Check it in Otto, under Billing.' };
export async function printOrder(env, db, o, { origin, now = Date.now() }) {
  if (o.status !== 'paid') return { error: 'This one has already gone to the printer.' };
  const post = (path, key, body) => otto(env, path, { method: 'POST', headers: { 'idempotency-key': key }, body: JSON.stringify(body), signal: wait() }).catch(() => ({ body: {} }));
  const no = (what, r) => { const code = r.body?.code || r.body?.error?.code; console.log('print', what, r.status, code); return { error: WHY[code] || `${what} Nothing was paid. Try again in a minute.` }; };
  const back = await refunded(env, o); if (back) return { order: await syncOrder(env, db, o, { origin, all: true }) }; if (back === null) return { error: 'Stripe didn’t say whether this was refunded. Nothing was ordered. Try again in a minute.' };
  const had = await otto(env, `/orders?model_id=${encodeURIComponent(o.otto_model)}&sort=-created_at`, { signal: wait() }).catch(() => ({ body: {} })); if (!had.ok || !Array.isArray(had.body.data)) return no('Otto’s orders couldn’t be looked up.', had);
  const open = had.body.data.filter(x => !['cancelled', 'expired'].includes(x.status)); if (open.some(x => x.status !== 'awaiting_payment')) return { order: await syncOrder(env, db, o, { origin }) };
  const cards = await otto(env, '/payment-methods', { signal: wait() }).catch(() => ({ body: {} })); if (!cards.ok) return no('The card saved at Otto couldn’t be looked up.', cards); const card = cards.body.data?.[0]; if (!card) return { error: 'There’s no card saved at Otto yet. Add one in Otto, under Billing.' };
  const tooDear = t => (!(t > 0) || t > o.price) && { error: `Otto asks $${(t / 100).toFixed(2)} for this one, more than the $${(o.price / 100).toFixed(2)} that was paid. Nothing was paid: order it in Otto yourself if that’s all right.` };
  let x = open[0];
  if (!x) {
    const s = await fetch(`${env.STRIPE_API || 'https://api.stripe.com/v1'}/checkout/sessions/${o.session}`, { headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }, signal: wait() }).then(r => r.json()).catch(() => null), to = s?.collected_information?.shipping_details || s?.shipping_details, a = to?.address;
    if (s?.payment_status !== 'paid' || !a?.line1) return { error: 'The buyer’s address didn’t come back from Stripe. Nothing was ordered. Try again in a minute.' };
    const q = await post('/quotes', `quote-${o.id}-${Math.floor(now / 1200000)}`, { items: [{ model_id: o.otto_model, longest_dimension_mm: o.longest, quantity: 1 }], shipping_address: { name: to.name || 'Resident', line1: a.line1, ...(a.line2 ? { line2: a.line2 } : {}), city: a.city, state: a.state, postal_code: String(a.postal_code).slice(0, 5), country: 'US' } }); if (!q.ok) return no('Otto’s price for this address didn’t come back.', q);
    const by = (q.body.shipping_options || []).filter(v => v.totals?.total > 0).sort((m, n) => m.totals.total - n.totals.total)[0]; if (!by) return no('Otto can’t ship to this address.', q); const dear = tooDear(by.totals.total); if (dear) return dear;
    const made = await post('/orders', `order-${q.body.id}`, { quote_id: q.body.id, shipping_option_id: by.id, external_id: o.id }); if (!made.ok) return no('Otto didn’t take the order.', made); x = made.body;
  }
  const unsure = { error: 'Otto hasn’t said whether the payment went through. Look at this order in Otto before you tap again.' }; if (['processing', 'requires_action', 'authorized'].includes(x.payment?.status)) return unsure;
  const dear = tooDear(x.payment?.amount); if (dear) return dear;
  const paid = await post(`/orders/${x.id}/payments`, `pay-${x.id}-${Math.floor(now / 60000)}`, { type: 'saved_method', payment_method_id: card.id }); if (!paid.ok) return !paid.status || paid.status >= 500 || /reconciliation|in_progress/.test(paid.body?.code || paid.body?.error?.code) ? unsure : no('The order is at Otto, but isn’t paid for yet.', paid);
  const p = paid.body.payment?.status; if (p === 'requires_action') return { error: 'The bank wants you to confirm this payment. Open the order in Otto to do that.' }; if (!['paid', 'processing'].includes(p)) return { error: 'The card saved at Otto was refused. Check it in Otto, then tap again: it pays for the same order.' };
  return { order: await syncOrder(env, db, o, { origin }) };
}

// All of them, every half an hour at most, on the back of whoever opens the site: so the buyer's email doesn't wait for a visit to the order's page.
let last = 0;
export async function syncOrders(env, origin) {
  if (!env.DB || !env.OTTO_API_KEY || Date.now() - last < 1800000) return; last = Date.now();
  const db = await ordersDb(env); if (!(await rateOk(db, 'orders-sync', 1, 1800000))) return;
  const r = await db.prepare(`SELECT * FROM orders WHERE status IN (${LIVE.map(s => `'${s}'`).join(', ')}) AND created_at > ? ORDER BY created_at LIMIT 20`).bind(Date.now() - 90 * 86400000).all();
  for (const o of r.results) await syncOrder(env, db, o, { origin, all: true }).catch(e => console.log('order sync', String(e)));
}
