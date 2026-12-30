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
is already in its dashboard, named `splatify order ...`), press "Mark as being printed", and later "Mark as shipped" with the tracking link. Paying
orders nothing there by itself. If it won't print well, refund it in Stripe, then "Cancel this order", "Mark as refunded".

## The beta code (2026-12-27)

`BETA_CODE`, a secret like the others: typed on the order page (site and app), it drops the total to exactly what Otto asks for the
print and to ship it, plus Stripe's fee (2.9% and 30 cents), with no margin. The address comes after the price, on Stripe's page, so shipping is Otto's cheapest to Boston, the
far side of the country from its shop. To end it:
`npx wrangler pages secret delete BETA_CODE --project-name splatlet`, then `npm run deploy`.

## How it's made (2026-12-15)

The buyer picks the same options as the 3D model page: Hollow (on), Thicken thin parts (off), Stand (off), kept in
`splatlet.figOpts`. The owner didn't want a stand under every figure. Each choice is a new model (2-3 minutes), shown before paying.

## Refunds (decided 2026-12-15)

Made to order, so no refunds or returns for a change of mind once printing starts; a full refund before then. Broken in transit
(in pieces, cracked through, a large part off): free reprint, a refund only if it can't be reprinted. A small part off (finger, hand,
chip): up to 25% back or a reprint at half price. Report within 7 days with photos from three sides, the box and the label; edited
or generated photos end the claim, and you may ask for a video or the figurine back. Lost: reprint if tracking stops 10 days or
nothing in 30; delivered per tracking is not replaced. The full text is the terms page (branch `legal`). Buyers tick "I've looked at
it all round" (figurine.js), Stripe's page shows the short version above Pay, and each payment carries `policy` in its metadata
(orders.js `POLICY`: change its date when the terms change), which is what a disputed charge gets answered with.

## Yours to decide before opening

- The price: Otto's + 60% + $25, rounded up to $...9, at least $49 ($34 from Otto is $79). `functions/_lib/orders.js` `customerPrice`, and `about` in `public/js/figurine.js`.
- "Printing takes about two weeks" (`LEAD` in figurine.js): Otto said 10 business days on 2026-12-14.
- Sales tax, terms and refunds, and a privacy notice: nothing here works out or collects tax.
- Ask Otto: plain packaging, what happens with a bad print, and whether reselling is fine.
