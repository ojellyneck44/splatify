# Handoff: from Claude Code to Google Antigravity (2026-12-10, brought up to date 2026-12-16)

This continues work done with Claude Code (Anthropic's coding agent) over roughly two weeks. You, the Antigravity
agent, can't see Claude's memory, transcripts or scratch files. Everything you need from them is written here or
in AGENTS.md. Read both before starting.

## 0. Since the last handoff (2026-12-14 to 2026-12-16)
Everything below is live on splatify.net and pushed to main, unless it says otherwise. Section 4 has the details of each.

**Scanning**
- **The visit counter broke every new scan for 11 minutes** on 2026-12-14 (a shadowed name in app.js; all unit tests passed).
  Fixed in d6554dc. Since then: after touching app.js, send one video through apptest.mjs until it prints `job <id>`.
- **Runs lost or saved empty** (5aa927a): `oneScale` in colmap.js puts a solve that came back in two pieces back to size, phone.js
  refuses an empty result, uploads retry with progress (send.js), and the server refuses a splat.ply under 4 KB.
- **Placing the cameras is 5-8x faster on computers** (81c84d5): solves share features and matches, and pairs with nothing in
  common are dropped first (`js/prune.js`, `prune-worker.js`). Sneaker: cameras 7:09 -> 1:20, whole scan 18 -> 14 min; Thomas
  47.5 -> 19.6 min. `splatlet.share = 0` is the old way, for comparisons. Phones are unchanged (`lean`).
- **Peak memory 4.7 -> 2.7 GB** (ad20a75): three feature workers instead of five (`WORKERS` in colmap.js).

**The viewer and the app on phones**
- **Leaving full screen was slow on the owner's iPhone.** Five tries; the fifth worked (decf84e), confirmed by the owner. What it
  took: draw the 3D view only while something changes (viewer.js `idle`), drop to fewer pixels while moving if frames are slow
  (`moving`), keep drawing while full screen's edges animate (iPhone Safari won't repaint a clip-path over an idle canvas), act on
  the finger lifting (`pointerup`), and on phones no live blur over a splat (the page's glow is pre-blurred in app.js; the frosted
  bars are a plain fill). What found it: `?diag` (js/diag.js), a readout of tap and frame timings shown only with `?diag` in the
  address, and the owner's screen recordings. The iOS Simulator reproduces Safari bugs but not GPU slowness.
- **A frame-by-frame audit of every animation, spacing, usability and accessibility** (report: the owner's artifact "splatify
  audit: motion, spacing, usability, accessibility"), all fixed in b78398b. Tools now in `scripts/dev/motion/` (film every
  interaction with its timings, contact sheets, a jump/timing trace).
- **A splat seen before isn't downloaded again** (ETag on /api/jobs files); left pages no longer keep a 3D view running; the
  model page and pose page recover from a crashed worker and never ask Otto for a price after you've left.

**Figurines and payments**
- **Stripe is set up in test mode** and a whole test order was run on 2026-12-15: paid $99 with the test card, the webhook marked
  it paid, it showed on #/orders, then it was refunded in Stripe and marked refunded. Set as secrets: `STRIPE_SECRET_KEY` (test),
  `STRIPE_WEBHOOK_SECRET` (test endpoint "splatify figurine orders" -> https://splatify.net/api/orders/stripe), `OWNER_EMAIL`.
  **`ORDERS_OPEN` was deleted again**, so the shop is closed to visitors. Going live: live secret key, a live-mode webhook (its
  own signing secret), `ORDERS_OPEN = 1`, `SHOP_OPEN = true` in scripts/pages.mjs, `npm run pages`, deploy.
- **Refund policy decided by the owner** (1023d85, docs/figurines.md "Refunds"): no refunds or returns for a change of mind once
  printing starts; transit damage gets a reprint (a refund only if it can't be reprinted); small breaks up to 25% back; claims
  within 7 days with photos (edited or generated ones end the claim). Shown before Pay with a second tick, repeated on Stripe's
  page, and recorded on each payment (`POLICY` in functions/_lib/orders.js). The full text is in the terms draft.
- **Prices:** every size shows a guess with a 15% margin so checkout comes in at or under it (Medium "about $99", $99 at checkout).
- **Figurine options** (95a41f1): Hollow on, Thicken thin parts off, Stand off by default; the buyer can change each, as on the
  3D model page. The owner doesn't want a stand under every figure.

**Waiting on the owner:** legal name and state for the terms/privacy/contact drafts (branch `legal`, now with the refund policy,
preview https://legal.splatlet.pages.dev); live Stripe keys; whether the order emails arrived in the test (not confirmed); that
splatify.net shows "Verified" in Resend.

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
6. **Put the finished run in the owner's account** (every test run, even bad ones; since 2026-12-19 apptest.mjs and benchrun.mjs do it themselves when a run finishes, `NOACCT=1` to skip, if the email is in `~/.splatlet-acct` or `ACCT_EMAIL`):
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
- **Animations, frame by frame:** `node scripts/dev/motion/film.mjs OUTDIR 390 844 1` films 18 interactions at iPhone size with
  each frame's time and a trace of the moving elements; `sheet.py` makes contact sheets, `trace.py` finds one-frame jumps.
- **A slow phone:** `FRAME=600 node scripts/dev/slowphone.mjs JOB [HOST]` (full screen in and out, sheets, quick double taps).
- **On a real phone:** open `splatify.net/?diag`: tap and frame timings, the version it runs, and taps Safari ignored.
- **Same-Mac timings:** the Mac's speed varies a lot (After Effects renders, battery): compare old and new on the same run, e.g.
  `splatlet.share = 0` for the old camera placing.

## 4. In progress and open
Work passes back and forth between Claude Code and Antigravity. Keep this table current: whoever stops updates it.
Last updated 2026-12-19 by Claude Code (overnight room work).

| Item | State |
|---|---|
| **Rooms: cameras placed by depth (2026-12-19)** | **Why 40 iterations didn't help:** room_living.mov is 83 s of fast walking through five spaces, mostly standing and turning, with blank walls. COLMAP/GLOMAP needs parallax and texture; it split the video into 16-21 pieces before solving (57 of 239 placed first), and every change since tuned how the pieces were merged. Native COLMAP (pycolmap, incremental) splits it the same way. **New:** `js/roomsolve.js` places every frame: Depth Anything V2 Metric Indoor Small (metres, `public/models/da2-metric-indoor-small-q4.onnx.0/.1`, Apache-2.0, 4-bit weights) lifts each frame's matches to 3D, P3P places the next frame (turning in place: rotation from bearings), places seen twice (GPU matcher, screened then full) close loops in a pose graph, points are triangulated along tracks, and depth gives training seeds on blank walls and the ceiling. Rooms: ~10 frames a second (`ROOM_FRAMES` 840, picker gaps 0.08-0.12 s), contrast-evened SIFT input (`boostForSift`, 1.7x features), at most 5000 features a frame, match window 6. Off: `splatlet.roomsolve = 0`. **Measured** (bench, held-out frames, same 833 frames): COLMAP's best piece 25.7 dB on its 100 frames vs 28.5 for the depth solve on the same frames; whole house 23.1 dB (23.6 with depth seeds), every frame placed, camera height span 1.0 m. Tools: `scripts/dev/roomsolvetest.mjs` (the solver in Node in 30 s), `benchrun.mjs` (bench headless), `roomshots.mjs` (camera, left, right, back, up, wide), `videomotion.py`. Keyframe bundle adjustment was tried: no gain, removed. **In the real app** (apptest, chisel, 2026-12-19, job 0pCziePh-oLXwOAORCMpCw): 582 of 582 placed (COLMAP: 111-127), 105 by turning alone, 4 loops, all six room planes found with points for the first time, floor plan saved, 41 min; trains on 327 of them (chisel's 1280 px over all 582 lost the GPU twice: `room: training on N`). **Honest comparison** with Antigravity's v42 (roomshots, SHIFT 0.02): v42 is crisper where it worked (living room, island) but has half the house; the new one has all of it, the kitchen is still a mess and it's softer. **Then** (job 81S-KsLq-CvsEjafdPrjvQ): every 2nd frame screened for loops (8 found, was 4) and rooms train twice each version's splats (stamp 1.2M, chisel 1.8M, 18.6 MB): the living room now holds together from every shifted view. **Then (2026-12-19, job ABzBEywXDz0NdxoriDaZVQ):** depth trains alongside colour in rooms (Splat.js `depthW`, 0.2; `splatlet.depthw`, 0 = off): each frame's depth (roomsolve's own maps, scaled per frame against the points triangulated in it) rides in the target's alpha byte as a log code, the render kernel sums T·a·z, and the gradient reaches opacity and each splat's depth (gradP slot 14, added to the position in the chain pass). Shifted views hold together (no big blobs; door, wall and couch keep their shape) but the walls have more fine dark speckle; the kitchen is still a mess. The bench can't judge this: its room_* cameras came from the Python prototype, whose scale disagrees with the JS depth model by 15-40% in a third of the frames. Loop screening now picks each frame's 1500 largest keypoints (9 loops, was 8: the bottleneck is verification, not screening). A room opens at the camera that looks level and furthest across open floor in the plan, and auto-orbit sways ±26° round a point just ahead instead of circling (viewer-controls.js `roomStart`): it now opens on the living room. **House 2 (2026-12-19, the owner's second house filmed by the guide: twice round the open plan, level then low, one line across, 4:41, HLG):** it was refused (over 3 minutes); rooms now take 6 (`LIMITS.roomSeconds`). Long room videos were forced to a frame every 0.12 s and then thinned blindly; the gap now stretches, and `ROOM_FRAMES` is 1200 (server `maxFrames` 1250). Walking twice round found 228-397 places seen twice, many wrong (alike doors and walls): the pose graph stopped at 266,000; loops still off by over 3x the median after solving are dropped and the graph re-solved from the chain (147 of 397 dropped, cost 1,198). Still: 20% of frames placed by turning alone, and off-camera views poor away from the living room (jobs qdBtDE7y, F4Gx_zGR). COLMAP's mapper on the same video (`splatlet.roomsolve = 0`): global mapping failed, 25 pieces, then 40+ minutes merging; stopped. Shake: 45% of frames are under half the sharpness of their sharpest neighbour within a second; rooms now train on the sharpest frame of each run of neighbours (`sharpestOf`, phone.js), and the guide asks for both hands, elbows in, and 60 fps indoors. **Fast room tests (2026-12-19):** `apptest.mjs DUMP=dir` saves the room solve's inputs once (keypoints, matches with the places seen twice, depth, frames.bin); `scripts/dev/roomreplay.mjs DIR` replays the solve in Node in about a minute (`SOLVER=path` for a copy being changed) and scores the cameras (depth agreement 3 and 10 frames apart, reprojection), and `SUBSET=200` writes a bench set of the first 200 frames to train in ~5 min. House 2's dump is in public/lab/_bench/house2_dump. Depth agreement alone misleads: depth links in the pose graph improved it and scored 2.4 dB worse. **Tried on it, house 2's first 200 frames with depth in training (23.1-23.3 dB; noise about 0.2 dB):** depth in training is worth +1.5 dB (21.8 without); depth weight 0.5 the same as 0.2; focal 0.92 or 0.80 of the long side worse (21.8, 21.7: the measured 0.85 is right); accepting looser depth fits (35%) 22.3; trusting depth-placed frames more in the pose graph 22.6; refining each camera on its points twice (reprojection 1.00 -> 0.57 px) 23.4, no better by eye: not kept. **Shipped from it:** frames the features can't place are placed by lining up their depth maps (point-to-plane ICP) instead of only turning; looking back 6 frames, accepting 20 inliers / 20%; no per-frame depth scale in training (it made depth agree worse). House 2, first 200 frames, held out: 19.1 -> 21.8 dB, worst frame 5.8 -> 14.1. Old video: turned alone 97 -> 22, depth agreement 6.7/11.2% -> 5.9/9.3%. **Then (2026-12-20): filmed as a loop round the middle, rooms are placed by COLMAP.** The owner's one-minute living-room loop (round the coffee table, facing across, chest then knee height): COLMAP placed 405 of 405 and the splat holds from views well off the filming path, the best room yet; the same video placed by the depth solver broke into fragments. Room mode now lets COLMAP's mapper try first and keeps its cameras at 90% placed (colmap.js), the depth solver only for long walks it breaks up. Room clean-up now reaches as far as the room's own points (it cut everything beyond 2x the loop's radius: far walls, blinds, kitchen). Keys move about a metre a second in rooms (`roomMetre`, floor to ceiling taken as 2.5 m). The guide says one room per video, a loop round the middle. **First floor (2026-12-20, IMG_1649, 4:18 at 60 fps, a loop per area joined by walking):** COLMAP on all 1,082 frames ran 15+ min and the tab died (stuck on "Reading frames 0"); now it gets an even spread of at most 600 (551 of 571 placed). The splat is one connected floor and very recognisable, but the owner saw the tree room twice (a smaller tilted copy in the kitchen) and a second front door behind a hole: in filming order the camera path jumped 21-23x the median step into short pieces and back. `dropStrayPieces` (colmap.js) now drops short pieces bounded by jumps (both ends: under 15%; start or end: under 6%): 62 of 327 on that scan. A COLMAP room (no floor plan) opens at the camera with the most others within a metre; Play in rooms turns in place smoothly from the current view (no sway, no snap). Rooms: no sky or wall cut in the viewer (they blacked out the ceiling as the eye rose), far clip 100 m. **First-floor bench (2026-12-20):** a room COLMAP places is saved as a bench set with `splatlet.roomdump` (apptest `DUMP=dir`; `scripts/dev/unpackframes.py`), in public/lab/_bench/floor1 (445 cameras). Same 56 held-out frames: 327 frames x 1280 px 22.56 dB, 389 x 1180 22.35 (more frames at a lower size doesn't help); the bench stops at 474k splats (the app grows every 1,200 steps via the session's `refineEvery`, which the bench doesn't expose); depth in training 22.38 held out but visibly crisper plain floors off the cameras, so COLMAP rooms now measure depth for their training frames (`sceneDepths`, phone.js). **Bench with the app's growth (2026-12-20, `sess={"refineEvery":1200}`, the app's trainer settings, floor1_A):** no depth 23.16 dB held out, depth 0.05 23.01, depth 0.2 22.80; 2.4M splats (growRate 0.25) 23.07, no better than 1.26M: a whole floor isn't short of splats. Off the cameras (roomshots `CAMS=public/lab/_bench/floor1_A/cameras.json`), depth 0.2 has the crispest floors and counters and fewer blobs looking up, so the app keeps 0.2. Running two big benches at once ran the Mac out of memory: one at a time. **Floaters and areas (2026-12-20, bench floor1, roomshots `CAMS=` + `PLY=` to render an edited splat):** the black blobs seen looking down or backing off are the floor right under the walk: seen by ~50 cameras but only from 1.3-7 m (the phone never points at the filmer's feet), so training leaves dark splats there that read fine from afar. Not near the path (0.5% of splats within 30 cm), not view-dependent colour (zeroing SH leaves them), not seen by too few cameras. Tried and rejected, each judged by eye: free-space carving with each frame's metric depth (cuts the real kitchen island, leaves the blobs), cutting splats near the path seen only from far (holes in the fridge, blob stays). Training each area alone (k-means of camera positions into 3, cameras within 1 m of a border shared, each area the full budget, joined by nearest camera): 21.0 vs 22.7 dB on the same 56 held-out frames, and by eye blue-stained floors, black ceilings and rubble: each area loses what the others' cameras saw of it. bench.js now reports `testPer` (each held-out frame's score) to compare runs on a subset. **Next:** (1) the whole floor is softer off-camera than one room: the same training budget (327 frames, 1.8M splats) is spread over five areas; try more frames at a lower size, or train each loop alone and combine; (2) the kitchen (fastest turning, most clutter); (3) depth maps disagreeing frame to frame is **not** what limits the speckle (2026-12-20, first floor): after the per-frame scale they disagree by 9.4% 6 video frames apart and 23% 20 apart; a smooth scale over each picture (4x4 bilinear grid of log z/d, robust, fitted to the points) took that to 7.8% and 15%, and a straight-line fit to 17% far, but trained on the bench (app settings, depth 0.2) it scored 22.81 dB held out (22.69-22.88 before) and eight rows of off-camera views were indistinguishable side by side: not shipped. Masking pixels neighbours disagree on can't work on this video: it turns so fast that frames 0.2 s apart share almost nothing. The mess is where few cameras saw a place (kitchen, the back of the pillar), i.e. filming; (4) `room.js` up and the plan's up differ by 8°; (2b) **The kitchen (2026-12-20, first-floor bench, held-out frames by part of the walk):** the worst held-out frames aren't the kitchen walk (18-30 dB) but the first 45 s, the glass coffee table at knee height (14-17 dB: it reflects the ceiling lights). Kitchen surfaces are shiny too (fridge, tiles). Rooms train with view-dependent colour of degree 1 (`shDeg: 1`, phone.js, since 7b6066d). Degree 3: 23.19 dB held out vs 22.69-22.88 (kitchen 23.35 -> 23.87, glass 16.56 -> 16.86, every part better), the fridge a little cleaner by eye, otherwise much the same off-camera, but the file 22.3 -> 55.6 MB. Degree 2: 22.89, 36.3 MB, mixed. **Shipped 2026-12-20 at the owner's word:** rooms train at degree 3 (phone.js, the `shDeg: 1` override gone; phones stay at 1). Whole first floor through the app (job ONT98QNN8A7tcVEjV8g6kg): 551 of 571 placed as before, training 18 min at 1.8M splats with no GPU loss, splat.ply 75 MB (31 MB at degree 1); GLB and model exports read only the base colour, so they're unchanged. Not tried: opening a 75 MB room on an iPhone. **Tried and reverted:** picking frames by how fast the view moves (feature flow between frames) instead of evenly in time, for COLMAP's 600 and for training: the kitchen turns 13-14° between kept frames against ~4° in slow stretches, but with picks up to 3 apart in slow stretches COLMAP's mapper placed 351 of 600 (551 of 571 evenly), so the run fell to the depth solver (job MoWZY8Xn4VKvZgpJEI11rA); and training's gap cap forced 381 frames past its 327 memory cap. The source frames are only 0.24 s apart anyway, so there's little to add in the kitchen. (5) HDR colours in rooms are fine (2026-12-20): next to Apple's own picture of the first floor (AVAssetImageGenerator, 7 times), the training frames are a little darker in the shadows, ~20% more saturated and warmer, not washed; and the splat at a filming camera keeps the training frame's colours (mean and contrast within a few levels). Not changed: hdr.js's look was tuned on the owner's notes for people. Phones keep COLMAP's mapper for rooms (`depth: !PHONE`): 70 frames can't place a house, and the depth model on an iPhone is untried. **Never edit public/ while apptest runs**: the browser loads modules late and two runs died on half-written files. |
| Rooms: floor plan from depth (2026-12-19) | The Floor plan print came out a rectangle: walls nobody saw fell back to the six planes' box, and the slab covered the box. Now `js/roomsolve.js floorPlan` makes the plan from the frames' own depth (a splat's depth sees through its plain walls, so a plan carved from it leaked out): up from the floor in each depth map, free space at waist to head height (rays under 5 m), flood-filled from where the filming walked, doorway tongues under 30 cm cut, then `straighten` (outline traced, Douglas-Peucker 12 cm, edges within 20° snapped to the grid, which lies along the walls). Saved as `view.shape.plan`; `room-mesh.js` floorPlan prints walls as a band round it and the slab only under it (older scans: carved from the splat's depth, the box widened to every filming place). Tool: `scripts/dev/floorplan.mjs JOB OUT.png`. |
| Rooms: walls two ways (2026-12-19) | A second pose-graph pass holds each frame's heading to the house's two wall directions (each frame's walls measured from its depth: level across, vertical down; exact angle by a 4x-angle mean; frames up to 40° off taken). In Node on the prototype's data 53 of 57 measured frames, cost 2641 -> 194, and the plan's rooms came out as rectangles; in the app only 23-26 frames get measured. The splat scores the same with or without it (bench 22.89 vs 23.06 dB held out), so it's kept for the plan. Test: `test/roomsolve.test.mjs` (a box room must not move). |
| Rooms: how they're viewed (2026-12-19) | A room opens at a filming camera (standing furthest back, looking across the walk's middle) and turns round a point a third of the room ahead (viewer-controls.js `roomStart`), not orbiting from outside through the unfilmed backs of walls. No "not filmed from above" warning for rooms (it's about a person's head). |
| iOS: splat creation (2026-12-19) | The Texture2D error is fixed (bf2f057): picking a video from Photos now runs through to a saved splat in the Simulator. **The splat is unusable** (8,712 blurry blobs for the sneaker): `NativeTrainer` is a simplified stand-in (72 frames at 224 px, 240 steps, every splat against every pixel), not the web trainer. Decision for the owner: port the web trainer to Metal, or run the web pipeline (which already works in iPhone Safari) inside the app. ARKit filming not checked (the Simulator has no camera). Simulator build: `xtool dev build --triple arm64-apple-ios17.0-simulator`, then re-sign a copy with `codesign -f -s -` (the Sign in with Apple entitlement stops it launching). |
| Owner's 12-18 notes (web) | Checked 2026-12-19: all done in b98483a except the name field, which sat above "New splat" (moved under it, 5a4a477). Hero trio at 15 cm: necks whole, no stands, out of sync. |
| Repos reviewed (2026-12-19) | **charbaby** (directed-games): Python + Blender + CUDA, fits a template body to photos, diffusion models (Marigold): breaks no-hosted-GPU, no-template-parts and no-generative-fill. Not a fit. **splat-repair** (NicolasDrum, Apache-2.0): Electron + Python. Its "Fast Fill" (thin-plate surface fit under a painted area, copies whole donor splats rotated to the surface) and "Clean up" (k-NN isolation + connected components) are plain geometry and could be ported to JS as an editing brush. Deep Fill is LaMa on CUDA: out. It polishes holes and floaters; it doesn't fix rooms, whose problem is missing cameras. |
| **In progress:** fuzzy outline and haze on the VHS camcorder video | **Cause found:** the subject moved between laps. Trained on the first lap alone, the belly bump, ghost arm and haze are gone; `shDeg: 1` also cuts speckle and halves the file, not shipped (needs an iPhone and sneaker check). `js/moved.js` learns the subject from its best lap (`splatlet.onelap = 1`), off by default: its measure of movement is not usable for switching it on, it scored the sneaker, which can't move, at 2%. Trainer options for a test run: `TRAINER='{"shDeg":1}'` with apptest.mjs. |
| VHS deinterlacing (bc76b46, 2321ec0) | Not needed on that video: ffmpeg's idet finds it progressive, rows and columns. |
| Isolation cut off shoes, hands and collar | **Fixed** (looseBox, boxPoints, withWhole). Good by eye on the user, the sneaker and Thomas indoors. |
| Floor missing from some angles | **Shipped** (`js/floor.js`, on by default, `splatlet.ground = 0` for tests). Splat 7's black gaps gone at low and middle heights, small dark smudges remain; the sneaker is no worse. |
| Blue funnel over a head (Matthew, the VHS video) | **Fixed** (`js/air.js`, `splatlet.air = 0` for tests): nothing may grow over the subject, from its own outline up (cut-outs of 24 frames). A fixed gap over the head left a stub; cutting it off afterwards left rags. Adds a cut-out pass to every scan of a person or thing. |
| Rooms: walls planted in training, and a printable model | **Shipped.** `js/room.js` finds the walls, floor and ceiling from the solve's points and plants them (`splatlet.ground = 0` turns it off). Three made-up rooms, views never filmed: 23.75 -> 29.9 dB, 20.4 -> 29.6, and curved furniture 24.0 (that figure is partly the ruler's, see roommodel.mjs `settle`). `js/room-mesh.js` makes the model: 90% of what the cameras saw within 21-25 mm. Still rough: plain faces of furniture, thin arcs. **No real room filmed yet.** |
| Figurines by mail (docs/figurines.md) | **Built and tested whole in Stripe test mode (2026-12-15); closed to visitors.** `js/figurine.js` (intro, order, status, the owner's list), `js/model-view.js`, `functions/api/orders`, `functions/_lib/orders.js`, test/orders.test.mjs. Test keys and the test webhook are set; `ORDERS_OPEN` is not. Options (hollow on, thicken and stand off), price guesses on every size, and the refund policy: section 0. Open: Stripe's page shows only "10 cm figurine: name", not the options; the figurine model takes about 2.5 min on a Mac, longer on a phone; the order emails weren't confirmed by the owner. Never tried on an iPhone. |
| Newcomer's tour | **Shipped.** `js/guide.js`, before the first scan and from the home page. The Home Screen sheet now waits for a first scan. |
| Faces on figurines | **Checked 2026-12-14:** same as the GLB export, head-on face photo and all. "Thicken thin parts" cracked the nose and brow, so heads are left out of it (print.js `keepTop`). A face photo that fails to load now stops an order. Testing a copied scan? Copy its face-*.jpg and body-*.jpg too. |
| Found by search | `npm run pages` (`scripts/pages.mjs`, guides in `scripts/guides.mjs`) writes the guides, /guides, /about, 404, sitemap.xml, llms.txt, `_routes.json` and `functions/_lib/pages.js`. Change a page's words: set its `changed` date. Set `SHOP_OPEN` when the shop opens. Other apps' prices on /best-gaussian-splatting-apps were read from their own pages on 2026-12-14: recheck every few months. Shared scans and frames are noindex. Sitemap in Google Search Console (2026-12-14). Still useful: Bing Webmaster Tools, a photo of a real print, posting (Reddit, short videos). |
| Visit counts | **Shipped 2026-12-14.** `npm run visits [days]`. Daily totals only, in the D1 `visits` table (functions/api/visit.js, js/visit.js). Put `?ref=reddit` (tiktok, instagram, youtube...) on links posted; a new name must be added to `REFS`. Opening splatify.net/?ref=me once stops that browser being counted. |
| One address | www.splatify.net and splatlet.pages.dev lead to splatify.net: guides and share links by `functions/_middleware.js`, the app's own page by `js/move.js`, which carries the browser's saved splats over. Their API still answers. |
| Scans on other sites | `/embed/<id>` (functions/embed, embed.html, js/embed.js); the code is copied from a splat's own page. The example on /embed-3d-scan is a copy kept for it (`DEMO` in pages.mjs), in no account: don't delete it. |
| Who can delete a splat | **Fixed 2026-12-14:** anyone with its link could. Now its delete key (`splatlet.d.<id>`, on the device that made it), its account, an account in the D1 `keepers` table (older splats were recorded there), or OWNER_EMAIL: jobs.js `mayDelete`. Splats made signed out before this, on a device never signed in, can only be deleted by the owner. |
| Privacy, terms, contact | Drafts on branch `legal` (https://legal.splatlet.pages.dev; build them there with `npm run pages`, preview with `npx wrangler pages deploy public --project-name splatlet --branch legal`). Terms now carry the owner's refund policy (2026-12-15). Waiting for the owner's legal name and state. Before it goes live: merge main into it. |
| Runs lost or saved empty | **Shipped 2026-12-14.** An empty scan was saved as finished (Splat 11: the solve came back in two pieces, what was kept was 600x too small, training went to NaN): `oneScale` in colmap.js, and phone.js refuses an empty result. Checked whole: rc.images' t and rc.points' xyz times 0.0018 in solveOnce gave 0 splats before, 73,953 after. Also: a slow upload was taken for a stuck run (send.js; not tried on a really slow connection), one failed answer while getting frames back ended a splat for good, saved runs were never cleared from the browser, logs now say when each line was written. |
| Placing the cameras, faster | **Shipped 2026-12-14**, computers only (phones are `lean` and work as before). A video's solves share their features and matches (`keeper` in colmap.js), and pairs of frames with nothing in common are dropped before COLMAP checks them (`js/prune.js`, `prune-worker.js`). Cameras done: sneaker 7:09 -> 1:20, whole scan 18 -> 14.2 min (same Mac, same speed; the commit's 15:10 -> 2:34 was while features ran about 3x slower, why is not known), Thomas (person.mov) 31:38 -> 3:47; Thomas's whole scan 47.5 -> 19.6 min, same 101 cameras, same look side by side. Gabe outdoors 26 min, 150 of 150 cameras. A layout explaining under 94% of its matches is solved again and the better one kept: one early run of Thomas came out 19 degrees off, none of the 36 after it. `splatlet.share = 0` is the old way, for tests. |
| Motion, spacing and accessibility audit | **Fixed 2026-12-15** (report: the owner's artifact "splatify audit: motion, spacing, usability, accessibility"). motion.js: sheets slide up on phones with their contents from the first frame, the backdrop fades (app.css `.closing`), presses scale evenly with no spring, `fold` animates `<details>`, opening a splat is a quick fade, and a splat the list already knows (with `format`) is drawn before the server answers. Full screen holds the card's place (`.stage-hold`). Re-filmed with the audit's harness: sheet open 0.62 -> 0.33 s, opening a splat settles at 0.3 s with no dark frame, folds and select mode no longer jump. Spacing: Sign in pill 18/16 px, help bubble a rounded box, size buttons centred (numbers only on phones). Not checked on a real iPhone. |
| Slow taps on phones (leaving full screen, closing the account sheet) | **Fixed 2026-12-15, confirmed on the owner's iPhone** (decf84e). See section 0. If it comes back: `splatify.net/?diag` on the phone, and a screen recording. `FRAME=600 node scripts/dev/slowphone.mjs JOB` simulates slow frames, but the real cause was Safari repainting live blurs, which only a real iPhone shows. |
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
| **Open:** going live with payments | Live Stripe secret key, a live-mode webhook to https://splatify.net/api/orders/stripe for `checkout.session.completed` and `checkout.session.async_payment_succeeded` (its own signing secret), `ORDERS_OPEN = 1`, `SHOP_OPEN = true` in scripts/pages.mjs, `npm run pages`, deploy. The owner types secrets; never ask for them in chat. Sales tax: nothing collects it. |
| Untracked files in the tree | `docs/HANDOFF_CLAUDE.md`, `public/lab/brush.*`, `public/models/depth-anything-*`, `public/vendor/brush-js/` and `person-video-results.jpg` belong to other work. Don't commit or delete them. |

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
- **Browser:** when the owner says Chrome, use their Chrome (the Claude in Chrome extension), where they're signed in to Stripe
  and splatify. Never type card numbers, even Stripe's test card, or secrets: hand those steps to the owner.
- **Motion matters:** they notice lag and wonky animations on their iPhone. Fix the cause, keep the animation, check on their phone.
- **Figurines:** just the figure by default (no stand); buyers get every option the GLB export has. No refunds for a change of
  mind; make the policy hard to game.
- **Rename:** the app was splattle until 2026-12-05. The old domain still redirects and hands saved data over
  (`public/js/move.js`).
