# splatify: rules for coding agents

Always-on rules for any agent working in this repo (Google Antigravity reads this file; so do others). The full
handoff, with in-progress work and how the last agent worked, is in @docs/HANDOFF.md. Read it before starting.

## What this is
splatify (https://splatify.net) turns a phone video walking around a person or object into a 3D Gaussian splat,
made **on the user's own device** in the browser (WebGPU), plus 3D models, printing and a pose/animation page.
Cloudflare Pages + Functions + R2 (bucket `splatlet`) + D1 (`splatify`). GitHub: ojellyneck44/splatify (public).

## Standing rules from the owner
- Commits, pushes and `npm run deploy` are pre-approved. Pick the order of work yourself; ask only for what needs the
  owner's hands (a real-iPhone check, a sign-in, a key).
- Never type, print or commit secrets/keys/passwords. Never accept terms or create accounts for the owner.
- No hosted GPU features, ever: all heavy work runs on users' own devices.
- Pipeline changes must help **every** scan, not just people: gate person-only steps, and test an object (sneaker) too.
- Quality bar is high and judged **by eye from all angles** (above and below too), faces first. Scores alone lie.
- Test through the real app (headless Chrome against the local dev server), not just unit tests.
- Call test subjects by name (see docs/HANDOFF.md). "You" in the owner's messages is the owner.
- Keep internal names `splatlet.*` (localStorage keys, R2 bucket, Pages project, Mac worker): renaming wipes users' data.
  User-facing text says splatify.
- Don't swap in template body parts (e.g. hands) on models; posed models bend as one skin, not rigid pieces.
- Commit only your own files. Other untracked files in the tree belong to other work; leave them.
- Repo is public: no personal data (emails, names of the owner's family) in committed files.

## Commands
- `npm test` — unit tests (node, no browser). Run before every commit.
- Dev server: `npx wrangler pages dev --port 8797` (scripts/dev/* assume 8797). **Restart it after every deploy**:
  deploys break the running dev server.
- `npm run deploy` — deploys to production (splatify.net).
- Browser cache: bump `?v=N` on an import whenever the imported file changes (app.js in public/index.html, then the
  import chain: app.js -> phone.js -> colmap.js, print-page.js -> mesh-worker.js, etc.).
- Commit message style: a plain-English headline of what changed for users, then why, with the evidence.
