// Figurine orders from model to parcel (functions/api/orders), on a real SQLite standing in for D1, with Otto and Stripe answered here.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { DatabaseSync } from 'node:sqlite'; import { createHmac } from 'node:crypto';
import { onRequest } from '../functions/api/orders/[[route]].js'; import { customerPrice, costPrice, stripeSigned, isOpen } from '../functions/_lib/orders.js'; import { follow, syncOrder, syncOrders, printOrder } from '../functions/_lib/order-sync.js'; import { coverage } from '../public/js/coverage.js';
const sq = new DatabaseSync(':memory:'), D1 = { prepare: sql => { const mk = (a = []) => ({ bind: (...b) => mk(b), first: async () => sq.prepare(sql).get(...a) ?? null, all: async () => ({ results: sq.prepare(sql).all(...a) }), run: async () => ({ meta: { changes: sq.prepare(sql).run(...a).changes } }) }); return mk(); }, batch: async l => { for (const s of l) await s.run(); } };
const R2 = new Map(), BUCKET = { get: async k => (R2.has(k) ? { json: async () => JSON.parse(R2.get(k)), body: R2.get(k) } : null), put: async (k, v) => void R2.set(k, v), delete: async k => void R2.delete(k) };
const job = 'j'.repeat(22), room = 'p'.repeat(22), env = { DB: D1, BUCKET, OTTO_API_KEY: 'o', STRIPE_SECRET_KEY: 's', STRIPE_WEBHOOK_SECRET: 'whsec', RESEND_API_KEY: 'r', ORDERS_OPEN: '1', OWNER_EMAIL: 'Owner@example.com' };
R2.set(`jobs/${job}/job.json`, JSON.stringify({ id: job, name: 'Ada', status: 'ready' })); R2.set(`jobs/${room}/job.json`, JSON.stringify({ id: room, status: 'processing' }));
const asked = {}, mails = [], gone = [], expired = []; const tracked = [], sent = [], pays = [], asks = []; let cards = [{ id: 'pm_1' }], cardOk = true, shipTotal = 0; let printer = [], gaveBack = false, parcel = 'accepted', quotes = 0, shipDown = false, modelStatus = 'processing', sessions = 0, lastForm = null;
globalThis.fetch = async (u, init = {}) => { const R = b => new Response(JSON.stringify(b), { status: 200 }); u = String(u);
  if (u.includes('resend')) { mails.push(JSON.parse(init.body)); return R({}); }
  if (u.endsWith('/files')) return R({ id: 'f1', upload: { url: 'https://up.test/', fields: { a: 'b' } } }); if (u === 'https://up.test/') return R({}); if (u.endsWith('/models')) return R({ id: 'm1' });
  if (init.method === 'DELETE') { gone.push(u); return R({}); }
  if (u.includes('/models/m1')) return R({ status: modelStatus, status_reasons: [{ message: 'too thin' }] }); if (u.endsWith('/prices')) return R({ items: [{ unit_price: 3397 }] });
  if (init.method === 'POST' && /\/orders$/.test(u)) { sent.push(JSON.parse(init.body)); printer = [{ id: 'OM-1', status: 'awaiting_payment', payment: { amount: shipTotal } }]; return R(printer[0]); } if (/\/orders\/OM-1\/payments$/.test(u)) { pays.push(init.headers['idempotency-key']); if (!cardOk) return R({ payment: { status: 'failed' } }); printer = [{ id: 'OM-1', status: 'confirmed' }]; return R({ payment: { status: 'paid' } }); } if (u.endsWith('/payment-methods')) return R({ data: cards });
  if (u.includes('/orders?model_id=')) return R({ data: printer }); if (u.includes('/payment_intents/')) return R({ latest_charge: { refunded: gaveBack } }); if (u.includes('/api/track?')) { tracked.push(u); return R({ stage: parcel }); }
  if (u.endsWith('/quotes')) { quotes++; asks.push(JSON.parse(init.body)); if (shipTotal) return R({ id: 'q1', shipping_options: [{ id: 'fast', totals: { total: 9000 } }, { id: 'slow', totals: { total: shipTotal } }] }); return R({ shipping_options: shipDown ? [] : [{ totals: { shipping: 1210 } }, { totals: { shipping: 644 } }] }); }
  if (u.endsWith('/expire')) { expired.push(u); return R({}); }
  if (u.includes('/checkout/sessions/cs_')) return R(asked[u.split('/').pop()] || { payment_status: 'unpaid' });
  if (u.endsWith('/checkout/sessions')) { sessions++; lastForm = init.body; return R({ id: `cs_${sessions}`, url: `https://pay.test/${sessions}` }); } throw new Error(u); };
const call = async (route, { method = 'GET', body, headers = {}, q = '', e = env } = {}) => { const r = await onRequest({ request: new Request(`https://splatify.test/api/orders${route ? `/${route}` : ''}${q}`, { method, body, headers: { ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}), ...headers } }), env: e, params: { route: route ? route.split('/') : undefined } }); return { s: r.status, b: await r.json().catch(() => null) }; };
const glb = new Uint8Array(200); glb.set(new TextEncoder().encode('glTF')); const draft = (x = {}) => call('', { method: 'POST', body: glb, q: `?job=${x.job || job}&mm=${x.mm || 100}&longest=${x.longest || 112}`, headers: x.headers, e: x.e });
const hook = async (o, { secret = 'whsec', t = Math.floor(Date.now() / 1000), status = 'paid' } = {}) => { const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: { client_reference_id: o, payment_status: status, payment_intent: 'pi_1', amount_total: 7900, customer_details: { email: 'ada@example.com' } } } }); return call('stripe', { method: 'POST', body, headers: { 'stripe-signature': `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}` } }); };

test('the price: $34 from the printer is $79, and never under $49', () => { assert.equal(customerPrice(3397), 7900); assert.equal(customerPrice(500), 4900); assert.ok(customerPrice(9000) > 9000 * 1.3); });
test('the beta price leaves what the print and shipping cost once Stripe has taken its fee', () => { for (let c = 1500; c < 20000; c += 7) { const p = costPrice({ otto_price: c, ship: 644 }), left = p - Math.round(p * 0.029 + 30) - c - 644; assert.ok(left >= 0 && left <= 1, `${c}: ${left}`); } });
test('closed unless everything is set', async () => { for (const k of ['OTTO_API_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'RESEND_API_KEY', 'ORDERS_OPEN']) { assert.equal(isOpen({ ...env, [k]: '' }), false); } assert.equal((await draft({ e: { ...env, ORDERS_OPEN: '' } })).s, 503); assert.deepEqual((await call('config')).b, { open: true, owner: false }); });
test('only a finished scan, a size on offer, what the printer can make, and from here', async () => {
  assert.equal((await draft({ job: room })).s, 404); for (const mm of [49, 74.5, 201]) assert.equal((await draft({ mm, longest: 200 })).s, 400); assert.equal((await draft({ longest: 230 })).s, 400); assert.equal((await draft({ longest: 40 })).s, 400); assert.equal((await draft({ headers: { origin: 'https://evil.test' } })).s, 403);
});
test('from model to parcel', async () => {
  const id = (await draft()).b.id; assert.equal((await call(id)).b.status, 'pricing'); assert.equal((await call(`${id}/checkout`, { method: 'POST', body: '{"agreed":true}' })).s, 409);
  modelStatus = 'ready'; const o = (await call(id)).b; assert.equal(o.status, 'quoted'); assert.equal(o.price, 7900);
  assert.equal((await call(`${id}/checkout`, { method: 'POST', body: '{}' })).s, 400);
  const pay = await call(`${id}/checkout`, { method: 'POST', body: '{"agreed":true,"price":1}' }); assert.equal(pay.b.url, 'https://pay.test/1'); assert.equal(lastForm.get('line_items[0][price_data][unit_amount]'), '7900'); assert.equal(lastForm.get('shipping_address_collection[allowed_countries][0]'), 'US');
  assert.equal((await call(`${id}/checkout`, { method: 'POST', body: '{"agreed":true}' })).b.url, 'https://pay.test/1'); assert.equal(sessions, 1);
  // a forged, a stale and an unpaid word from "Stripe" change nothing
  assert.equal((await hook(id, { secret: 'wrong' })).s, 400); assert.equal((await hook(id, { t: 1 })).s, 400); await hook(id, { status: 'unpaid' }); assert.equal((await call(id)).b.status, 'quoted');
  await hook(id); await hook(id); assert.deepEqual(mails.map(m => m.to[0]), ['ada@example.com', 'Owner@example.com']); const paid = (await call(id)).b; assert.equal(paid.status, 'paid'); assert.ok(!JSON.stringify(paid).includes('ada@example.com') && !JSON.stringify(paid).includes('pi_1'));
  assert.equal((await call(`${id}/checkout`, { method: 'POST', body: '{"agreed":true}' })).s, 409);
  // nobody but the owner lists orders, has the model, or moves one on
  assert.equal((await call('')).s, 404); assert.equal((await call(`${id}/model`)).s, 404);
  const { createHash } = await import('node:crypto'), as = { cookie: '__Host-splatify_session=tok' }; const now = Date.now(); sq.prepare('INSERT INTO users (id, email, created_at, seen_at) VALUES (?, ?, ?, ?)').run('u1', 'owner@example.com', now, now); sq.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(createHash('sha256').update('tok').digest('hex'), 'u1', now + 1e9);
  const list = (await call('', { headers: as })).b.orders; assert.equal(list.length, 1);
  // from there it follows the printer's own order for the model: one email when it ships, tracked on Any Day Now until it's there
  const row = () => sq.prepare('SELECT * FROM orders WHERE id = ?').get(id), go = (all = true) => syncOrder(env, D1, row(), { origin: 'https://s.test', all }), n = mails.length;
  await go(); assert.equal(row().status, 'paid'); printer = [{ status: 'awaiting_payment' }]; await go(); assert.equal(row().status, 'paid'); printer = [{ status: 'confirmed' }]; await go(); assert.equal(row().status, 'confirmed');
  printer = [{ status: 'on_hold', hold: { message: 'too thin' } }]; await go(); assert.equal(row().status, 'confirmed'); assert.equal((await call('', { headers: as })).b.orders[0].hold, 'too thin'); assert.ok(!JSON.stringify((await call(id)).b).includes('too thin'));
  printer = [{ status: 'in_production', hold: null }]; await go(); assert.equal(row().status, 'printing'); assert.equal(row().hold, null); assert.equal(mails.length, n);
  printer = [{ status: 'shipped', shipment: { tracking_number: '9400 1000', tracking_url: 'https://usps.test' } }]; await go(); await go(); assert.equal(row().status, 'shipped'); assert.equal((await call(id)).b.tracking, 'https://anydaynow.net/?ref=splatify#94001000'); assert.equal(mails.length, n + 1); assert.equal(mails.at(-1).to[0], 'ada@example.com'); assert.match(mails.at(-1).text, /anydaynow/); assert.match(tracked[0], /number=94001000/);
  parcel = 'delivered'; await go(); assert.equal(row().status, 'delivered'); printer = []; await go(); assert.equal(row().status, 'delivered'); assert.equal(mails.length, n + 1);
});
test('paid, but Stripe never said so: the order page asks, and it counts once', async () => {
  modelStatus = 'ready'; const id = (await draft()).b.id; await call(id); await call(`${id}/checkout`, { method: 'POST', body: '{"agreed":true}' }); const cs = `cs_${sessions}`, n = mails.length, s = { payment_status: 'paid', client_reference_id: 'another', payment_intent: 'pi_2', amount_total: 7900, customer_details: { email: 'ada@example.com' } };
  assert.equal((await call(id)).b.status, 'quoted'); asked[cs] = s; assert.equal((await call(id)).b.status, 'quoted', 'another order’s payment');
  asked[cs] = { ...s, client_reference_id: id }; assert.equal((await call(id)).b.status, 'paid'); await call(id); await hook(id); assert.equal(mails.length, n + 2);
});
test('the beta code: exactly the printer’s price and its cheapest shipping, the dearer payment page closed first, and no code without the setting', async () => {
  modelStatus = 'ready'; const id = (await draft()).b.id, use = (code, e = { ...env, BETA_CODE: 'SOMECODE' }) => call(`${id}/code`, { method: 'POST', body: JSON.stringify({ code }), e }), pay = () => call(`${id}/checkout`, { method: 'POST', body: '{"agreed":true}' });
  assert.equal((await call(id)).b.price, 7900); await pay(); assert.equal(lastForm.get('line_items[0][price_data][unit_amount]'), '7900');
  assert.equal((await use('WRONG')).s, 400); assert.equal((await use('', { ...env, BETA_CODE: '' })).s, 400); assert.equal((await use('SOMECODE', env)).s, 400); assert.equal((await call(id)).b.price, 7900);
  const o = (await use(' some code ')).b; assert.equal(o.price, 4193); assert.equal(o.atCost, true); assert.equal(expired.length, 1); assert.match(expired[0], new RegExp(`cs_${sessions}/expire`));
  await pay(); assert.equal(lastForm.get('line_items[0][price_data][unit_amount]'), '4193'); assert.match(lastForm.get('line_items[0][price_data][product_data][description]'), /Shipping in the US included/);
  await hook(id); assert.equal((await call(id)).b.status, 'paid'); assert.equal((await use('SOMECODE')).s, 409); assert.ok(R2.has(`orders/${id}/model.glb`)); assert.match(mails.at(-1).text, /\$33\.97 for the print and \$6\.44 for shipping/);
});
test('one tap orders the print once, to the buyer, at the cheapest rate, and never for more than was paid', async () => {
  printer = []; modelStatus = 'ready'; const id = (await draft()).b.id; await call(id); await call(`${id}/checkout`, { method: 'POST', body: '{"agreed":true}' }); asked[`cs_${sessions}`] = { payment_status: 'paid', client_reference_id: id, collected_information: { shipping_details: { name: 'Ada', address: { line1: '1 Main St', line2: null, city: 'Reno', state: 'NV', postal_code: '89501-1234', country: 'US' } } } }; await hook(id);
  const row = () => sq.prepare('SELECT * FROM orders WHERE id = ?').get(id), tap = () => printOrder(env, D1, row(), { origin: 'https://s.test' }); assert.equal((await call(`${id}/print`, { method: 'POST', body: '{}' })).s, 404, 'the owner only');
  shipTotal = 7901; assert.match((await tap()).error, /more than/); assert.equal(sent.length, 0); shipTotal = 4041; cards = []; assert.match((await tap()).error, /no card/); cards = [{ id: 'pm_1' }]; assert.equal(sent.length, 0);
  gaveBack = true; assert.equal((await tap()).order.status, 'refunded'); gaveBack = false; assert.equal(sent.length, 0, 'refunded: never printed'); sq.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(id);
  cardOk = false; assert.match((await tap()).error, /refused/); assert.equal(row().status, 'paid'); assert.deepEqual(sent, [{ quote_id: 'q1', shipping_option_id: 'slow', external_id: id }]); assert.deepEqual(asks.at(-1).shipping_address, { name: 'Ada', line1: '1 Main St', city: 'Reno', state: 'NV', postal_code: '89501', country: 'US' });
  const held = printer; printer = [{ ...held[0], payment: { amount: 4041, status: 'processing' } }]; assert.match((await tap()).error, /before you tap again/); assert.equal(pays.length, 1); printer = held;
  cardOk = true; assert.equal((await tap()).order.status, 'confirmed'); assert.equal(sent.length, 1, 'the same order paid, not a second'); assert.equal(pays.length, 2); assert.match((await tap()).error, /already/); await syncOrder(env, D1, row(), { origin: '' });
  sq.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(id); assert.equal((await tap()).order.status, 'confirmed'); assert.equal(sent.length, 1); assert.equal(pays.length, 2, 'ordered by hand meanwhile'); printer = []; shipTotal = 0; sq.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").run(id);
});
test('cancelled at the printer waits for another order; given back in Stripe is refunded; a script for a tracking link is dropped', async () => {
  assert.deepEqual(follow({ status: 'printing' }, [{ status: 'cancelled' }]), { status: 'paid', tracking: null, hold: null }); assert.equal(follow({ status: 'printing' }, [{ status: 'shipped', shipment: { tracking_number: null, tracking_url: 'javascript:alert(1)' } }]).tracking, null);
  modelStatus = 'ready'; const id = (await draft()).b.id; await call(id); await hook(id); gaveBack = true; await syncOrders(env, 'https://s.test'); gaveBack = false; assert.equal((await call(id)).b.status, 'refunded');
});
test('no shipping price: the full price still stands, and the code waits for one rather than leave it out', async () => {
  modelStatus = 'ready'; shipDown = true; const id = (await draft()).b.id, use = () => call(`${id}/code`, { method: 'POST', body: '{"code":"SOMECODE"}', e: { ...env, BETA_CODE: 'SOMECODE' } }), o = (await call(id)).b; assert.equal(o.price, 7900); assert.equal(o.atCost, undefined);
  assert.equal((await use()).s, 502); assert.equal((await call(id)).b.price, 7900); shipDown = false; assert.equal((await use()).b.price, 4193); const n = quotes; assert.equal((await use()).b.price, 4193); assert.equal(quotes, n);
});
test('a model the printer refuses says why; one never paid for is cleared away after two days', async () => {
  modelStatus = 'failed'; const id = (await draft()).b.id, o = (await call(id)).b; assert.equal(o.status, 'failed'); assert.match(o.reason, /too thin/);
  sq.prepare('UPDATE orders SET updated_at = 1 WHERE id = ?').run(id); await draft(); assert.equal((await call(id)).s, 404); assert.ok(!R2.has(`orders/${id}/model.glb`)); assert.equal(gone.length, 1);
});
test('how well it was filmed: three laps all round, and one half-way round at eye level', () => {
  const cam = (deg, h) => { const a = deg * Math.PI / 180, C = [2.5 * Math.cos(a), h, 2.5 * Math.sin(a)]; return { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: C.map(v => -v) }; }, box = { c: [0, 0, 0], up: [0, 1, 0], floor: 0, top: 1.8 };
  const all = coverage({ box, cams: [0, 2.8].flatMap(h => Array.from({ length: 36 }, (_, i) => cam(10 * i + 1, h))) }), half = coverage({ box, cams: Array.from({ length: 18 }, (_, i) => cam(10 * i + 1, 1.6)) }); assert.equal(all.sides, 12); assert.ok(all.top > 20); assert.ok(half.sides <= 7 && half.top < 5); assert.equal(coverage({}), null);
});

test('asked again within the hour, Stripe gets the very same form, and the page lasts 21 to 22 hours', async () => {
  const { checkoutForm, checkoutEnds } = await import('../functions/_lib/orders.js'), hour = 3600000, t = 490000 * hour, o = { id: 'x', job: 'y', name: 'Mug', mm: 75, price: 7900 }, form = now => String(checkoutForm(o, 'https://s.test', checkoutEnds(now)));
  assert.equal(form(t), form(t + hour - 1)); assert.notEqual(form(t), form(t + hour));
  for (const now of [t, t + hour - 1]) { const left = checkoutEnds(now) - now / 1000; assert.ok(left > 21 * 3600 && left <= 22 * 3600); }
});
