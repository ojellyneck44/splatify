// Where each paid figurine has got to, without anyone pressing a button (2026-12-30, at the owner's word): Otto's own order for its
// model gives confirmed, in production and shipped with the tracking number (https://ottomfg.com/docs/order-object); Any Day Now, the
// owner's tracking site, says when it's delivered; Stripe says if it was refunded.
//   paid → confirmed → printing → shipped → delivered, or refunded
import { rateOk } from './auth.js';
import { ordersDb } from './orders.js';

export const LIVE = ['paid', 'confirmed', 'printing', 'shipped'];
const FROM = { confirmed: 'confirmed', in_production: 'printing', shipped: 'shipped', delivered: 'delivered' }, wait = () => AbortSignal.timeout(20000);

export const otto = (env, path, init = {}) => fetch(`${env.OTTO_API || 'https://api.ottomfg.com/api/v1'}${path}`, { ...init, headers: { authorization: `Bearer ${env.OTTO_API_KEY}`, 'content-type': 'application/json' } }).then(async r => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }));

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
  return r?.latest_charge?.refunded === true; // the whole of it: a part given back for small damage isn't a cancelled order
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

// All of them, every half an hour at most, on the back of whoever opens the site: so the buyer's email doesn't wait for a visit to the order's page.
let last = 0;
export async function syncOrders(env, origin) {
  if (!env.DB || !env.OTTO_API_KEY || Date.now() - last < 1800000) return; last = Date.now();
  const db = await ordersDb(env); if (!(await rateOk(db, 'orders-sync', 1, 1800000))) return;
  const r = await db.prepare(`SELECT * FROM orders WHERE status IN (${LIVE.map(s => `'${s}'`).join(', ')}) AND created_at > ? ORDER BY created_at LIMIT 20`).bind(Date.now() - 90 * 86400000).all();
  for (const o of r.results) await syncOrder(env, db, o, { origin, all: true }).catch(e => console.log('order sync', String(e)));
}
