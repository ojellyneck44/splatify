# Turning on sign-in

Accounts are built and live, and the database (`splatify` in D1) is connected. Each sign-in option appears in the app
by itself once its keys are set; until then the account button stays hidden. About ten minutes, at a computer.

Each key is set with one command, which asks for the value (paste it there, never in chat or a file):

```
npx wrangler pages secret put NAME --project-name splatlet
```

Then run `npm run deploy` once so the new keys take effect.

## Google

1. https://console.cloud.google.com/apis/credentials → **Create credentials → OAuth client ID** (the Any Day Now
   project works, or make a new one). If asked, set up the consent screen: External, app name splatify.
2. Type **Web application**. Authorized redirect URIs, both:
   - `https://splatify.net/api/auth/google/callback`
   - `https://www.splatify.net/api/auth/google/callback`
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the page that opens.

## GitHub

1. https://github.com/settings/developers → **New OAuth App**.
2. Homepage `https://splatify.net`, callback URL `https://splatify.net/api/auth/github/callback`.
3. Copy the Client ID, then **Generate a new client secret**. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

## Email codes

1. https://resend.com/domains (the account Any Day Now uses) → **Add domain** → `splatify.net`.
2. Add the DNS records it lists in Cloudflare (splatify.net → DNS), then press Verify in Resend.
3. https://resend.com/api-keys → create a key with sending access, and set it as `RESEND_API_KEY`.
   Codes come from `splatify <hello@splatify.net>`; set `EMAIL_FROM` to change that.

## Checking

`https://splatify.net/api/auth/me` lists which options are on, e.g. `"google":true`.

Locally, `DEV_LOG_CODES=1` in `.dev.vars` turns on email sign-in with the code printed in the dev server's log.
