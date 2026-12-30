// Figurines by mail (2026-12-14): an order is one 3D model, approved on screen by the person ordering, printed in colour by Otto
// (https://ottomfg.com/docs) and mailed to them. The customer pays splatify on Stripe's own page, which also takes the
// address, so neither card nor address ever reaches this server. Someone checks every model by eye before it's printed.
//   pricing → quoted → paid → printing → shipped, or failed (Otto can't print it), refunded
// The price is worked out here from Otto's price for the very file that will be printed, never taken from the browser.
import { authDb } from './auth.js';

// any whole millimetre from 50 to 200: three sizes to pick from, or one's own, to match a figurine they have (2026-12-29: someone sitting, beside themself standing)
export const sizeOk = mm => Number.isInteger(mm) && mm >= 50 && mm <= 200, MODEL_BYTES = 60e6, DRAFT_MS = 2 * 86400000;
export const ID = /^[A-Za-z0-9_-]{22}$/;
// Ordering is on only when everything it needs is there and ORDERS_OPEN = 1, so a half-set-up shop can't take money (the emails
// promised on the page are part of it).
export const isOpen = env => !!(env.DB && env.BUCKET && env.OTTO_API_KEY && env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.RESEND_API_KEY && env.ORDERS_OPEN === '1');

// What the customer pays, shipping in the US included, from Otto's price (both in cents): 60% over it and $25 for shipping, the
// card fee and the odd reprint, up to the next $10 less $1. $34 → $79. The owner's to change; js/figurine.js `about` follows it.
export const customerPrice = otto => Math.max(4900, Math.ceil((otto * 1.6 + 2500) / 1000) * 1000 - 100);

// The beta code (2026-12-27): BETA_CODE, a server setting so it isn't in the public code; without it no code works. The order then costs what Otto asks for
// the print and to ship it, to the cent (shipping since 2026-12-30, at the owner's word). The buyer's address is only asked for on Stripe's page, after the
// price, so shipping is Otto's cheapest to the far side of the country from its Nevada shop: the State House in Boston.
export const SHIP_TO = { name: 'splatify quote', line1: '24 Beacon St', city: 'Boston', state: 'MA', postal_code: '02133', country: 'US' };
export const cheapest = q => { const c = (q?.shipping_options || []).map(x => x.totals?.shipping).filter(v => Number.isInteger(v) && v > 0); return c.length ? Math.min(...c) : null; };
// and Stripe's fee on a US card, 2.9% and 30 cents of the whole, so what's left is what Otto asks
export const costPrice = o => Math.ceil((o.otto_price + o.ship + 30) / (1 - 0.029)), atCost = o => !!o.price && !!o.ship && o.price === costPrice(o), betaCode = (env, code) => !!env.BETA_CODE && String(code || '').replace(/\s/g, '').toUpperCase() === env.BETA_CODE.replace(/\s/g, '').toUpperCase();

let ready = false;
export async function ordersDb(env) {
  const db = await authDb(env);
  if (!ready) { await db.prepare(`CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, job TEXT NOT NULL, name TEXT NOT NULL, mm INTEGER NOT NULL, longest INTEGER NOT NULL,
    status TEXT NOT NULL, price INTEGER, otto_price INTEGER, otto_model TEXT, reason TEXT, session TEXT, session_url TEXT, session_at INTEGER, payment TEXT, email TEXT, tracking TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ship INTEGER)`).run(); await db.prepare('ALTER TABLE orders ADD COLUMN ship INTEGER').run().catch(() => {}); /* there already */ ready = true; }
  return db;
}
export const modelKey = id => `orders/${id}/model.glb`;

// What anyone holding the order's link may see: no email, no payment.
export const publicOrder = o => ({ id: o.id, job: o.job, name: o.name, mm: o.mm, status: o.status, price: o.price, atCost: atCost(o) || undefined, reason: o.reason || undefined, tracking: o.tracking || undefined, createdAt: o.created_at, updatedAt: o.updated_at });

// The owner's next steps from each state; nothing else is allowed.
export const NEXT = { paid: ['printing', 'refunded'], printing: ['shipped', 'refunded'], shipped: [] };

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
// Stripe's signature (https://docs.stripe.com/webhooks#verify-manually): "t=…,v1=…", HMAC-SHA256 of "t.body", at most 5 minutes old.
export async function stripeSigned(body, header, secret, now = Date.now()) {
  const p = (header || '').split(',').map(x => x.split('=')), t = p.find(([k]) => k === 't')?.[1], sigs = p.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !sigs.length || !secret || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), want = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`)));
  return sigs.some(s => { if (s.length !== want.length) return false; let d = 0; for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ want.charCodeAt(i); return d === 0; });
}

// Stripe's checkout page for an order: the address (US only), email and card are asked for there.
// What the buyer agreed to, kept on the payment itself: for a dispute, the card company sees the policy they saw (the terms page, and
// figurine.js's two ticks). Change POLICY's date when the refund terms change.
export const POLICY = 'refunds-2026-12-15', SUBMIT = 'Made to order, just for you: no returns or refunds for a change of mind once printing starts. Arrived broken? Report it within 7 days, with photos of it and its box, for a reprint.';
// A page lasts 21 to 22 hours, to the same second for everyone who asks within an hour: asked again with the same key, Stripe wants the very same form
// (a retry after a lost answer was refused until midnight).
export const checkoutEnds = (now = Date.now()) => (Math.floor(now / 3600000) + 22) * 3600;
export function checkoutForm(o, origin, ends = checkoutEnds()) {
  const f = new URLSearchParams(), cm = o.mm / 10;
  for (const [k, v] of Object.entries({ mode: 'payment', expires_at: ends, client_reference_id: o.id, 'metadata[order]': o.id, 'payment_intent_data[metadata][order]': o.id, 'payment_intent_data[metadata][policy]': POLICY, 'metadata[policy]': POLICY, 'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': o.price,
    'line_items[0][price_data][product_data][name]': `${cm} cm figurine: ${o.name}`, 'line_items[0][price_data][product_data][description]': atCost(o) ? 'Beta price: what the print, its shipping and the card fee cost. Shipping in the US included.' : 'Printed in full colour from your scan. Shipping in the US included.',
    'shipping_address_collection[allowed_countries][0]': 'US', 'custom_text[submit][message]': SUBMIT, success_url: `${origin}/#/order/${o.id}`, cancel_url: `${origin}/#/s/${o.job}/figurine` })) f.set(k, String(v));
  return f;
}
