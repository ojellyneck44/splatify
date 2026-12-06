# Printing: Otto's own prices

The Model export page (open a splat, then **3D model and printing**) makes a model ready to print and shows a price.
Until splatify has an Otto API key it shows an estimate (about $15 a print plus $0.97 a cm³, from Otto's published
examples). With the key it shows Otto's real price for that exact file and size.

1. Sign in at https://ottomfg.com and create or pick a **business** (API keys are only for businesses).
2. As the business's administrator: Developers → API keys (https://ottomfg.com/account?view=api-keys). Create a key
   with the scopes `files:write`, `models:write` and `models:read`, 365 days. Copy it (it's shown once).
3. In a terminal in this project, paste it when asked:

   ```
   npx wrangler pages secret put OTTO_API_KEY --project-name splatlet
   ```

4. `npm run deploy`.

The key stays on the server (functions/api/print/price.js); the browser never sees it. Each splat and setting is sent
to Otto once (its model id is kept in R2 next to the splat), and Otto takes a little while to read a new model, so the
first price for a model can take a minute or two to appear.

Otto's API is a preview (v1, https://ottomfg.com/docs): if a price stops appearing, check its docs for changes.
