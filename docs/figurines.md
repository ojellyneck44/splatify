# Figurines by mail

Someone films a person, sees the figurine in 3D, picks a size and pays; you check the model, order the print from Otto, and it's
mailed to them. Built 2026-12-14 and **closed until you open it**. Until then nothing about it shows on the site, except to you.
See it at https://splatify.net/#/figurine.

## Opening the shop

Each secret is set with `npx wrangler pages secret put NAME --project-name splatlet`, which asks for the value. Never in chat or a file.

1. **Stripe**: make the account and finish its business details yourself (https://dashboard.stripe.com). `STRIPE_SECRET_KEY`: Developers, API keys.
2. **Stripe's webhook**: Developers, Webhooks, add `https://splatify.net/api/orders/stripe` for `checkout.session.completed` and
   `checkout.session.async_payment_succeeded`. Its signing secret is `STRIPE_WEBHOOK_SECRET`.
3. **Emails**: `RESEND_API_KEY` (docs/accounts.md). The page promises an email when it ships, so the shop stays shut without it.
4. `OWNER_EMAIL`: the email you sign in to splatify with. It opens https://splatify.net/#/orders for you alone.
5. `OTTO_API_KEY` is already set.
6. Try it whole with Stripe's test keys first. Then, with the live ones, `ORDERS_OPEN` = `1`, set `SHOP_OPEN = true` in
   `scripts/pages.mjs`, run `npm run pages`, commit, and `npm run deploy`.

## Each order

You get an email. At `#/orders`: download the model and look at it all round, take the address from Stripe, order the print in Otto (the model
is already in its dashboard, named `splatify order ...`), press "I've ordered the print", and "It has shipped" with the tracking link.
If it won't print well, refund it in Stripe, then press "I've refunded it".

## Yours to decide before opening

- The price: Otto's + 60% + $25, rounded up to $...9, at least $49 ($34 from Otto is $79). `functions/_lib/orders.js` `customerPrice`, and `about` in `public/js/figurine.js`.
- "Printing takes about two weeks" (`LEAD` in figurine.js): Otto said 10 business days on 2026-12-14.
- Sales tax, terms and refunds, and a privacy notice: nothing here works out or collects tax.
- Ask Otto: plain packaging, what happens with a bad print, and whether reselling is fine.
