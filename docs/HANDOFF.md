# Handoff: from Claude Code to Google Antigravity (2026-12-10)

This continues work done with Claude Code (Anthropic's coding agent) over roughly two weeks. You, the Antigravity
agent, can't see Claude's memory, transcripts or scratch files. Everything you need from them is written here or
in AGENTS.md. Read both before starting.

## 1. What you can and can't rely on

What Antigravity can do here (check your own settings):
- Edit files and run terminal commands in this repo, if the terminal policy allows it: tests, the dev server,
  `wrangler`, `git`, `gh`.
- Drive a browser (Antigravity's browser agent and Chrome extension) to load http://localhost:8797, click through
  the app and take screenshots. Use it to **look** at splats: that's how quality is judged here.
- Keep rules (this repo's AGENTS.md, which is always on) and workflows (`.agents/workflows/*.md`, run as slash
  commands). Make a workflow if you repeat something like "re-run a video".

What carried over from Claude's setup, and what didn't:
- **Didn't carry over:**
  - Claude's memory, which is summarised in section 5.
  - Claude's scratchpad in /private/tmp, which may already be wiped. The useful helpers were copied to
    `scripts/dev/` (section 3).
  - The claude.ai "artifact" pages that held old comparison galleries. Antigravity can't update them; finished
    test splats now go to the owner's splatify account instead (section 3).
  - The owner's own Chrome profile, where Claude had the owner's sign-ins (for example Mixamo). Antigravity's
    browser is separate: if a site needs the owner's sign-in, ask them to sign in there.
- **Needs the owner's hands:**
  - Anything on a real iPhone. The headless "phone" route is a Mac pretending to be an iPhone, so it can't catch
    iPhone memory kills.
  - Anything that needs keys or sign-ins.
- **Never:** type secrets, accept terms, or create accounts for the owner.

## 2. How the code is laid out
- `public/`: the whole front end, as plain ES modules with no build step.
  - `public/index.html` and `public/js/app.js` are the shell, routes and pages.
  - `public/js/phone.js` makes a splat on this device: frames, camera solve, training, upload. "phone" is an internal
    name for any browser that makes splats, including desktops. Use `PHONE` (the real-phone check) in phone.js to
    tell real phones apart.
  - `public/js/colmap.js` places the cameras with colmap-wasm: a 60-frame probe pass to measure the lens and find the
    walk, then the full pass.
  - `public/js/walk.js` finds the walk-around stretch.
  - `head.js` makes head crops for training, people only.
  - `mesh-worker.js`, `mesh.js`, `texture.js` and `face.js` make the 3D model. `print.js` and `print-page.js` handle
    printing and Otto pricing.
  - `rig.js`, `figure.js`, `retarget.js` and `pose-page.js` make the Pose page: skinning, 8 Mixamo clips baked into
    `public/anims/*.json`, and rigged GLB export.
  - `videos.js` keeps the original video with the account, so a splat can be remade.
- `functions/api/[[path]].js`: the API (jobs, claims, progress, uploads, queue, videos, `/api/worker/recent`).
  `functions/_lib/` holds jobs (PUBLIC fields), auth and limits.
- `mac/`: an optional worker on the owner's Mac (`npm run worker`).
- `public/lab/`: the bench and lab pages. `public/lab/_bench/` (gitignored) holds the test videos.
- `test/*.test.mjs`: unit tests, all run by `npm test`.

## 3. The dev loop the previous agent used
1. **Start the dev server** in the background: `npx wrangler pages dev --port 8797`. Its local R2 and D1 live in
   `.wrangler/state`.
2. **Run a video through the real app** in headless Chrome (about 15–25 min on a computer route):
   `node scripts/dev/apptest.mjs computer /abs/path/video.mov chisel "Name"`
   - Run it from a scratch folder: it writes `apptest-<jobid>.log` there.
   - Routes: `phone`, `link`, `computer`.
   - Kill stray test Chrome first: `pkill -f remote-debugging-port=9345`. A leftover Chrome once kept test
     localStorage and failed a run falsely.
3. **Read the log** for the decisions. The useful lines:
   - `colmap: placed N of M`
   - `walk around: …`
   - `lens: …`
   - `known cameras: …`
4. **Check camera coverage**: `node scripts/dev/cov.mjs <jobid>`. It reads view.json from splatify.net; change the
   host to http://localhost:8797 for local jobs.
   - A good scan covers 12 of 12 slices of 30° around the subject.
5. **Look by eye** at `http://localhost:8797/#/s/<jobid>`: turn it round, look from above and below, and check the face.
6. **Put the finished run in the owner's account** (every test run, even bad ones):
   `ACCT_EMAIL=<owner's email> python3 scripts/dev/acct_add.py <jobid>`
   - It copies the local job to live R2 and adds it to the account list in D1. It must print `"account": "added"`.
   - Ask the owner for the email: it is deliberately not in the repo.
7. **Commit, deploy and push**: `npm test`, then `git commit`, then `npm run deploy`, then `git push`. Then restart
   the dev server.

Other helpers:
- **Live runs:** `node scripts/dev/recent.mjs [hours]` lists jobs made on the live site. It uses the Mac worker's
  key from `~/Library/Application Support/Splatlet/config.json`; never print that key.
- **A job's log:** `https://splatify.net/api/jobs/<id>/log.txt`. Since 698f793 the log is kept for finished runs
  too; before that, only for failed ones.
- **A kept video:** read the job's record with
  `npx wrangler r2 object get splatlet/jobs/<id>/job.json --remote --file job.json`. It gives `owner` (uid) and
  `video` (vid). Then get `splatlet/videos/<uid>/<vid>.json`; its `key` is the video file to fetch the same way.
- **Model export check:** `node scripts/dev/e2e-model.mjs <jobid> glb` (headless; drives the model page).

## 4. In progress and open
Work passes back and forth between Claude Code and Antigravity. Keep this table current: whoever stops updates it.
Last updated 2026-12-14 by Claude Code.

| Item | State |
|---|---|
| **In progress:** fuzzy outline and haze on the VHS camcorder video | **Cause found:** the subject moved between laps. Trained on the first lap alone, the belly bump, ghost arm and haze are gone; `shDeg: 1` also cuts speckle and halves the file, not shipped (needs an iPhone and sneaker check). `js/moved.js` learns the subject from its best lap (`splatlet.onelap = 1`), off by default: its measure of movement is not usable for switching it on, it scored the sneaker, which can't move, at 2%. Trainer options for a test run: `TRAINER='{"shDeg":1}'` with apptest.mjs. |
| VHS deinterlacing (bc76b46, 2321ec0) | Not needed on that video: ffmpeg's idet finds it progressive, rows and columns. |
| Isolation cut off shoes, hands and collar | **Fixed** (looseBox, boxPoints, withWhole). Good by eye on the user, the sneaker and Thomas indoors. |
| Floor missing from some angles | **Shipped** (`js/floor.js`, on by default, `splatlet.ground = 0` for tests). Splat 7's black gaps gone at low and middle heights, small dark smudges remain; the sneaker is no worse. |
| Blue funnel over a head (Matthew, the VHS video) | **Fixed** (`js/air.js`, `splatlet.air = 0` for tests): nothing may grow over the subject, from its own outline up (cut-outs of 24 frames). A fixed gap over the head left a stub; cutting it off afterwards left rags. Adds a cut-out pass to every scan of a person or thing. |
| Rooms: walls planted in training, and a printable model | **Shipped.** `js/room.js` finds the walls, floor and ceiling from the solve's points and plants them (`splatlet.ground = 0` turns it off). Three made-up rooms, views never filmed: 23.75 -> 29.9 dB, 20.4 -> 29.6, and curved furniture 24.0 (that figure is partly the ruler's, see roommodel.mjs `settle`). `js/room-mesh.js` makes the model: 90% of what the cameras saw within 21-25 mm. Still rough: plain faces of furniture, thin arcs. **No real room filmed yet.** |
| Figurines by mail (docs/figurines.md) | **Built, closed until the owner sets the keys.** `js/figurine.js` (intro, order, status, the owner's list), `js/model-view.js`, `functions/api/orders`, `functions/_lib/orders.js`, test/orders.test.mjs. Tried whole with stand-ins for Otto, Stripe and Resend, never the real ones, nor on an iPhone. The owner has a 100 mm print of themself on order to judge faces. |
| Newcomer's tour | **Shipped.** `js/guide.js`, before the first scan and from the home page. The Home Screen sheet now waits for a first scan. |
| Faces on figurines | **Checked 2026-12-14:** same as the GLB export, head-on face photo and all. "Thicken thin parts" cracked the nose and brow, so heads are left out of it (print.js `keepTop`). A face photo that fails to load now stops an order. Testing a copied scan? Copy its face-*.jpg and body-*.jpg too. |
| Found by search | `npm run pages` (`scripts/pages.mjs`, guides in `scripts/guides.mjs`) writes the guides, /guides, /about, 404, sitemap.xml, llms.txt, `_routes.json` and `functions/_lib/pages.js`. Change a page's words: set its `changed` date. Set `SHOP_OPEN` when the shop opens. Other apps' prices on /best-gaussian-splatting-apps were read from their own pages on 2026-12-14: recheck every few months. Shared scans and frames are noindex. Sitemap in Google Search Console (2026-12-14). Still useful: Bing Webmaster Tools, a photo of a real print, posting (Reddit, short videos). |
| Visit counts | **Shipped 2026-12-14.** `npm run visits [days]`. Daily totals only, in the D1 `visits` table (functions/api/visit.js, js/visit.js). Put `?ref=reddit` (tiktok, instagram, youtube...) on links posted; a new name must be added to `REFS`. Opening splatify.net/?ref=me once stops that browser being counted. |
| One address | www.splatify.net and splatlet.pages.dev lead to splatify.net: guides and share links by `functions/_middleware.js`, the app's own page by `js/move.js`, which carries the browser's saved splats over. Their API still answers. |
| Scans on other sites | `/embed/<id>` (functions/embed, embed.html, js/embed.js); the code is copied from a splat's own page. The example on /embed-3d-scan is a copy kept for it (`DEMO` in pages.mjs), in no account: don't delete it. |
| Who can delete a splat | **Fixed 2026-12-14:** anyone with its link could. Now its delete key (`splatlet.d.<id>`, on the device that made it), its account, an account in the D1 `keepers` table (older splats were recorded there), or OWNER_EMAIL: jobs.js `mayDelete`. Splats made signed out before this, on a device never signed in, can only be deleted by the owner. |
| Privacy, terms, contact | Drafts on branch `legal` (https://legal.splatlet.pages.dev), waiting for the owner's legal name, state and OK. Before it goes live: merge main into it, and add the visit counts (daily totals, no cookies) to the privacy page. |
| Runs lost or saved empty | **Shipped 2026-12-14.** An empty scan was saved as finished (Splat 11: the solve came back in two pieces, what was kept was 600x too small, training went to NaN): `oneScale` in colmap.js, and phone.js refuses an empty result. Checked whole: rc.images' t and rc.points' xyz times 0.0018 in solveOnce gave 0 splats before, 73,953 after. Also: a slow upload was taken for a stuck run (send.js; not tried on a really slow connection), one failed answer while getting frames back ended a splat for good, saved runs were never cleared from the browser, logs now say when each line was written. |
| Placing the cameras, faster | **Shipped 2026-12-14**, computers only (phones are `lean` and work as before). A video's solves share their features and matches (`keeper` in colmap.js), and pairs of frames with nothing in common are dropped before COLMAP checks them (`js/prune.js`, `prune-worker.js`). Cameras done: sneaker 7:09 -> 1:20, whole scan 18 -> 14.2 min (same Mac, same speed; the commit's 15:10 -> 2:34 was while features ran about 3x slower, why is not known), Thomas (person.mov) 31:38 -> 3:47; Thomas's whole scan 47.5 -> 19.6 min, same 101 cameras, same look side by side. Gabe outdoors 26 min, 150 of 150 cameras. A layout explaining under 94% of its matches is solved again and the better one kept: one early run of Thomas came out 19 degrees off, none of the 36 after it. `splatlet.share = 0` is the old way, for tests. |
| Motion, spacing and accessibility audit | **Fixed 2026-12-15** (report: the owner's artifact "splatify audit: motion, spacing, usability, accessibility"). motion.js: sheets slide up on phones with their contents from the first frame, the backdrop fades (app.css `.closing`), presses scale evenly with no spring, `fold` animates `<details>`, opening a splat is a quick fade, and a splat the list already knows (with `format`) is drawn before the server answers. Full screen holds the card's place (`.stage-hold`). Re-filmed with the audit's harness: sheet open 0.62 -> 0.33 s, opening a splat settles at 0.3 s with no dark frame, folds and select mode no longer jump. Spacing: Sign in pill 18/16 px, help bubble a rounded box, size buttons centred (numbers only on phones). Not checked on a real iPhone. |
| Slow taps on phones (leaving full screen, closing the account sheet) | **Fifth try shipped 2026-12-15, needs the owner's iPhone.** `?diag` on the owner's iPhone: the page's own code 0 ms, 3D drawing 0 ms, yet one frame of 0.7-1.8 s as full screen ends: Safari repainting what comes back into view. The splat page's glow is now blurred once in app.js (a 24 px drawing, stretched) instead of a live 60 px CSS blur, and on phones the frosted glass over a splat is a plain fill (app.css, as `.making` already did). If still slow, bisect with `?diag`. Before: the fourth try The owner's screen recording showed it: the button reacted at once, then the full-size view froze 0.8 s and jumped. iPhone Safari doesn't repaint a clip-path over a WebGL canvas that isn't being drawn, and the viewer stopped drawing when still: viewer.js now draws while `stage.style.clipPath` is set. The iOS Simulator reproduces this one (record with `xcrun simctl io <udid> recordVideo`). `?diag` shows tap and frame timings on a phone. Before that, the second try (the first still lagged on the owner's iPhone, and lost the animation). The real cause: full screen is about twice the pixels of the card, and a phone's GPU fell behind. viewer.js now draws at fewer pixels while the view moves and frames are slow (`moving`), sharp again once it stops; the iOS Simulator can't show this (it uses the Mac's GPU). The animation is back as a clip of the full-size view (motion.js `fullScreen`), one new canvas instead of one a frame. Earlier: On a made-up slow phone (600 ms a frame: `FRAME=600 node scripts/dev/slowphone.mjs JOB`) 8.5 s -> 0.6 s and 8 s -> 0.25 s. Full screen is no longer animated (its canvas was made anew each frame), sheets go by the clock (GSAP `lagSmoothing(0)`), and viewer.js draws only while something changes and never behind a sheet: if a view ever looks stale, look at `idle` there. Taps just after leaving full screen are ignored (`leftFull` in app.js). |
| Splats kept by the browser | **Shipped 2026-12-14.** Files in /api/jobs/ID/ now carry an ETag, so a splat seen before isn't downloaded again (20-50 MB each time). If how splat.ply is served changes (ply-rot.js), raise the `-2` in the tag. |
| Memory while placing cameras | **Shipped 2026-12-14** (`WORKERS` in colmap.js): five feature workers of ~800 MB each took the page to 3.8-4.7 GB; three peak at 2.7-2.8 GB, with the same cameras and points, 11-16 s slower. Two would be 2.0-2.1 GB, but training needs about 2.4 GB anyway. Not tried on a computer with little memory. |
| After touching app.js | Send one video through scripts/dev/apptest.mjs until it prints `job <id>`: a shadowed name broke every scan for 11 minutes on 2026-12-14, with all unit tests passing. |
| **Open:** isolating an object can cut its end off | The boot's toe in "shoe iso2" is cut flat. |
| Isolated scans' 3D models lost their lower half | **Fixed 2026-12-14** (isolate.js `modelBox`): with no floor in the splat, a T-shirt's hem was taken for it. Every isolated scan was affected, 16-61% cut off. |
| Rooms: the model's accuracy | **Shipped 2026-12-14.** Three made-up rooms, typical / 9 in 10 visible places, before -> after: 4.9 / 23 -> 3.2 / 9.2 mm, 10.1 / 21 -> 3.1 / 10.5, curved 12.4 / 26 -> 3.0 / 7.4. `js/stereo.js` measures the surfaces by matching patches between frames (WebGPU, in `js/stereo-worker.js`, about a minute, computers only), since a splat of a plain sofa is 5-10 cm out. The points put the walls right (`onWalls`), seed the splat, and are kept as `points.bin` for the model (`room-mesh.js` `measured`, `spread`). `splatlet.stereo = 0` turns it off for tests, `model` keeps it out of the splat. Tools: scripts/dev/stereotest.mjs; roommodel.mjs `CLOUD=`. Splats made before have no points.bin: their models are as before until remade. Open: haze in front of plain walls in the splat itself (10% of its opacity, unchanged); phones; the same for people and objects. |
| Rooms: real scale, and pieces that lock without glue | **Shipped, not test-printed.** js/room-page.js (one measured side, a scale, filament or resin, the printer), js/room-pieces.js (where to cut), js/room-joints.js (tabs under the floor, hooks in the walls; every piece drops straight in, in the order of its number). Checked by calculation: test/room-joints.test.mjs, scripts/dev/piecesim.mjs. Clearances (FITS) are from common practice and need a real print: the page has a fit test. |
| Subject moving between laps | `js/moved.js`: see the VHS row. |
| Exposure of bright HDR videos | Shipped in 83a3f89 (hdr.js `BRIGHT`). |
| **Open:** VHS splats lean about 6.7° | The yard slopes and the camera was rolled to match. Two fixes were tried and reverted: up from sparse points (8dceed0) and from vertical edges (2a01b21), which tilted good iPhone scans. |
| Leftover code | `dropWisps`/`wispKeep` in isolate.js and its test are unused since d67c5eb. |
| Needs an object check | Training and pose changes since 919b19a (needle and blob limits, robust loss, `camOpt`, border crop, lens rules) have no recorded `sneaker.mov` run. |
| Needs a real iPhone | 8827e6d (fallback capped at 50 frames), d7c7276 (resume a stalled run, 8 head crops on phones). |
| Walk trimmed from a weak first camera pass (Splat 5's remake came out rough) | **Fixed** in 975e3bb. If the 60-frame probe places under half, the whole video is used. Re-run on the Mac placed 164/212 frames, 12/12 slices. Open: *why* the probe places so few on videos with a very close arm-up lap and head turning. |
| Splat 5 (Thomas, indoors) failed 3× "placing cameras" on the owner's desktop | **Likely cause found 2026-12-12, fixed in f6dfd66:** that step is silent for 5-8 minutes, 90 s of silence counted as a closed tab, and any other signed-in device claimed the splat. Now the maker reports every 30 s and other devices only take over when asked. Not proven for that run: it left no log. The earlier guess (Opera GX's RAM limiter) has no evidence. Retries after a crash still use fewer frames (c77df25, 1f3fb06). |
| Pose page for any one-person scan | Shipped (28a3e48). Arms held against the body, or legs that can't be split, stay fixed and are hidden from the list. Checked on the owner's Splat 4 (hands in pockets). Untested: an iPhone, and a scan where only the legs are fixed. |
| Hank's face blurry in the splat | The cause is head movement while filming. A `headTurn` metric is recorded in view.json but unvalidated on a moving subject and not shown to users. |
| Glare | A robust loss showed no visible difference on glare. It has been on since 919b19a, for ghosting. |
| Seated people | Get no head crops: head.js only crops when the subject is at least 1.5× as tall as wide. Untested. |
| Slow camera solve | Mostly fixed, see "Placing the cameras, faster". The global positioner itself is still slow on feature-rich videos (Gabe: 109 s); Hank's, about 85 min before, has not been run again. The "placing cameras" ETA wording is weak. |
| Untracked files in the tree | `public/lab/brush.*`, `public/models/depth-anything-*`, `public/vendor/brush-js/` and `person-video-results.jpg` belong to other work. Don't commit or delete them. |

## 5. What the owner has taught the previous agent (summary of its memory)
- **Who decides:** the owner wants minimal back-and-forth and plain explanations. Pick, do, report.
- **Quality bar:** a splat made in the browser on a computer should match the Mac's "trimmed to the walk" run (TTTW).
  - Faces matter most.
  - Score on the same held-out frames, but always look in the real viewer too. A display bug once smeared every
    splat while the scores looked fine.
- **Test subjects:** call them by name. Test on more than one of them, and on `sneaker.mov` (an object).
  - Thomas: `person.mov`, `thomas-in.mov`.
  - Gabe: `gabe*.mov`.
  - Nick: `nick*.mov`.
  - The owner: `thomas-out.mov`, despite the name.
  - Hank.
- **Three laps:** the filming guide asks for three laps: eye level, high with the arm up, and low. All three are kept
  since 017f142. Don't judge changes only on eye-level frames.
- **Accounts:** email, Google and GitHub sign-in. The render queue and kept videos are account-only on purpose.
- **Printing:** Otto (ottomfg.com) prices models through the API. Print textures must stay at or under 4096 px
  (Otto refused 8192), and well under 6M triangles. Every price request makes a model in the owner's Otto dashboard.
- **Not wanted:** hosted GPUs, template hands, rigid segmented posing, and generative fill of unseen parts (it would
  need a server GPU).
- **Rename:** the app was splattle until 2026-12-05. The old domain still redirects and hands saved data over
  (`public/js/move.js`).
