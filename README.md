# splatify

Live at **[splatify.net](https://splatify.net)** (also [splatlet.pages.dev](https://splatlet.pages.dev)).

splatify was called splattle until 2026-12-05. splattle.com sends visitors here, carrying their saved splats across
(js/move.js); its API still answers, for phones mid-run.

Turn a short phone video into a 3D Gaussian splat you can spin around, and a 3D model you can print. The training runs
**on your own device**, in the browser (WebGPU): an iPhone or a computer, not a cloud service. Free, no app. How it works,
in plain words: [splatify.net/on-device](https://splatify.net/on-device).

**On the phone first.** A phone (or computer) whose browser has WebGPU makes the splat itself: [Splat.js](https://github.com/arrival-space/splat.js) (MIT, vendored in `public/vendor/splatjs-a84620c/`) picks the sharpest frames, solves where each was taken, and trains the splat in the tab (`public/js/phone.js`). The result is packed into a compressed `.ply` (`public/js/ply-compress.js`, about 4 MB) and uploaded, so share links and the viewer work the same. Keep the page open with the screen on: about 10 minutes on an iPhone. If the tab is closed partway, the job is picked up again the next time splatify is open on that phone (up to 3 tries). Splats waiting in line are picked up the same way.

**You choose the version.** The New splat sheet lists the splat versions with how long each takes on an iPhone:
**stamp** (about 10 min) and **chisel** (about 16 min). Forge was removed on 2026-12-05: on a phone it was chisel, and on a
computer it scored the same as chisel in 2.5 more minutes (the Mac route still has it, and a job sent as forge is made as chisel). The
times start from the one measured iPhone run (stamp: about 10 minutes, 3 of them placing cameras) and then use each
phone's own camera and training speeds (`phoneMinutes` in `public/js/phone.js`). On the phone the versions differ in
training steps and size (`VERSIONS`); the job keeps its version (`method`), so if the Mac makes it, it trains the Mac
preset of the same name. Browsers without WebGPU send it to the Mac; the picker shows no Mac times.

**On a computer: COLMAP in the browser.** A computer (a splat's link opened in Chrome or Edge, or splatify opened on
one) places the cameras with COLMAP 4.2.1 itself, compiled to WebAssembly ([colmap-wasm](https://github.com/obraia/colmap-wasm),
BSD-3, vendored in `public/vendor/colmap-wasm-0.1.0/`), as the Mac does, then trains with Splat.js (`public/js/colmap.js`).
Splat.js's own solve placed 20 to 40 of the 57 frames of a walk around a person (the back missing); COLMAP places them all.
Two passes, because a phone's lens bends the frame about 2% at the corners and colmap-wasm only knows a pinhole lens:
60 frames spread over the video are solved, Splat.js's bundle adjustment measures the lens from that solve, the walk
around is kept (`public/js/walk.js`), and up to 80 of its frames are straightened for the lens and solved again. On the
Mac's own walk frames of a person, scored on the 8 frames the Mac held out: stamp 25.6 dB against the Mac's 25.4, forge
27.1 against 26.9, chisel 26.5 against 28.2. Phones keep Splat.js (COLMAP's memory and minutes don't fit a phone tab).
`localStorage 'splatlet.solver' = 'splatjs'` makes a computer use Splat.js too.

**Faces.** Every frame that shows a person's whole head adds a crop of it at the resolution it was filmed
(`public/js/head.js`), trained as one more camera: the head is found from the scan itself (the top of the subject). On
held-out frames of a person the face region went from 21.6 to 23.5 dB on a computer (chisel) and 20.5 to 22.6 on the
phone engine (stamp), the whole frame no worse. Computers only for now (on a phone the crops need memory a phone tab
may not have; not yet tried on an iPhone). The camera screen asks for space above a person's head: in front-on
frames the head was often cut off, which left a white haze above it.

**3D models.** A splat's page offers it as a solid mesh: OBJ (with colour), STL, 3MF (with colour) and AMF (with
colour), made in the browser (`public/js/mesh.js`, in a worker). The splat is drawn as depth from each camera that
filmed it and the depth maps are fused (TSDF): every view votes for where the surface is and for the space in front of it
being empty, so floaters and haze are carved away, and only the subject's box (saved with the splat) is meshed. Printing
formats come out 100 mm tall on the plate, the OBJ 1 unit tall. Splats made before the cameras were saved with them fall
back to the splats' own density, which is rougher.

**Filming in the app.** Where the browser can film (getUserMedia and MediaRecorder: Safari on iPhone does), New splat
opens splatify's own camera (`public/js/capture.js`, checks in `capture-analysis.js`): live advice (too dark, too fast,
too close to focus, blurry), a ring showing how far around you've walked, then use the video or save a copy. It films at
60 fps whatever the Camera app is set to, and in ordinary (SDR) colour. Elsewhere it's the phone's own camera.

**Heat.** Training keeps the GPU fully busy for 10 to 40 minutes, so the phone warms up and iOS slows it down. While a
phone makes a splat, Splat.js runs its phone pacing (at most 2 batches of about 120 ms queued, `fenceRing`/`gpuChunkMs`)
so the rest of the phone stays responsive, and the page drops its blur effects (`.making` in `app.css`). The splat
page suggests taking it off the charger and out of its case: charging adds heat, and a cooler phone trains faster.

**Shared splats** can be saved to your list ("Save to your splats"); saved ones can be removed from the list but never deleted, and only splats you made show Delete.

**The Mac as a fallback.** Browsers without WebGPU send frames to the queue, and **one Mac** running the worker in `mac/` makes those. If that Mac is asleep, they wait in line and start when it wakes, or when a phone that can make them opens splatify.

Phone-side scanning is benchmarked on three reference videos: see `test/BENCHMARK.md`. The phone test page is `/lab/`.

## How it works

```
iPhone (Safari)                       Cloudflare Pages + R2                     The Mac (launchd agent)
───────────────                       ─────────────────────                     ───────────────────────
record / pick a video
cut ~2.5 frames a second (1600 px) ─► PUT /api/jobs/:id/frames/:n ──► R2
POST /api/jobs/:id/submit          ─► queue/<time>-<id> marker
                                      POST /api/worker/heartbeat  ◄── every 15 s: power, battery, heat
                                      (hands over the oldest job) ──► download frames
                                                                     COLMAP: SIFT → sequential matcher → global mapper (GLOMAP)
                                                                     Brush: 7,000 steps on Metal
                                                                     splat-transform: .ply → .sog (~1 MB)
poll GET /api/jobs/:id            ◄── progress, ETA            ◄── POST /api/worker/jobs/:id
view .sog in PlayCanvas            ◄── splat.sog + view.json   ◄── PUT …/splat.sog (frames deleted)
```

All of these are open source:

| Step | Tool | Licence |
|---|---|---|
| Camera poses | [COLMAP](https://colmap.github.io) 4.x, `global_mapper` (GLOMAP) | BSD |
| Training | [Brush](https://github.com/ArthurBrussee/brush) 0.3 | Apache-2.0 |
| Compression | [splat-transform](https://github.com/playcanvas/splat-transform) (`.sog`) | MIT |
| Viewer | [PlayCanvas engine](https://github.com/playcanvas/engine) | MIT |
| Camera poses on a computer | [colmap-wasm](https://github.com/obraia/colmap-wasm) 0.1.0 (COLMAP 4.2.1) | BSD-3 |
| Training in the browser | [Splat.js](https://github.com/arrival-space/splat.js) | MIT |
| Object cut-outs | [U²-Net-p](https://github.com/xuebinqin/U-2-Net) via [onnxruntime-web](https://onnxruntime.ai) | Apache-2.0, MIT |
| Motion | GSAP 3.15 + Flip, Animate.css 4.1 (from Any Day Now) | GSAP standard licence, MIT |
| Type | Geist, Geist Mono (Vercel; one family since 2026-11-30) | OFL |

## Looking after the Mac

- **Priority.** COLMAP, Brush and splat-transform run under `taskpolicy -c utility` on half the cores, and the agent runs at `Nice 10` with low-priority I/O, so whatever you're doing on the Mac comes first.
- **Restarts.** It's a launchd agent with `RunAtLoad` and `KeepAlive`, so it starts at login and comes back if it crashes. A job interrupted by a restart starts again from the frames still in R2. With FileVault on, the Mac has to be logged in once after a restart.
- **Lid closed and battery** (`mac/policy.mjs`). After a one-time `sudo mac/lid-closed.sh`, the worker decides when the Mac may stay awake with the lid shut:
  - **Plugged in:** always awake. If it's overheating, it stays awake but takes no new jobs.
  - **On battery:** awake and working only while the battery is at **50% or more**, it isn't overheating, and it was used in the last **3 hours** (a closed lid counts as not in use). After that it goes to sleep (`pmset sleepnow`), and queued splats wait until it's opened or plugged in.
  - It does this by switching `pmset disablesleep` on and off. Remove it with `sudo mac/lid-closed.sh --remove`.
  - Don't pack it in a bag with a splat running: the 3-hour cap limits how long it stays warm, but airflow in a bag is poor.
- **Speed.** On an M5, a 48-frame test scene takes about 10 s for cameras and about 15 min to train with forge. The worker learns its own speed and uses it for the ETA it shows.

## Setup

```bash
npm install
npx wrangler r2 bucket create splatlet
npx wrangler pages project create splatlet --production-branch main
npx wrangler pages deploy
openssl rand -hex 32 | npx wrangler pages secret put WORKER_TOKEN
mac/install.sh https://splatlet.pages.dev <the same token>
sudo mac/lid-closed.sh   # optional
```

Log: `~/Library/Logs/Splatlet/worker.log`. Stop it with `mac/uninstall.sh`.

## Improving splat quality: test mode and retrain

Frames are normally deleted once a splat is made, so a capture can't be trained again. **Test mode** keeps them:

- `npx wrangler pages secret put DEV_TOKEN` sets a token (the Mac keeps a copy as `devToken` in its config.json).
- Open `https://splatify.net/#dev=<token>` once on a phone; splats it makes from then on keep their frames, and the
  splat page says "frames kept for testing". `#dev=off` turns it off.
- `node mac/retrain.mjs <jobId>` trains that capture with each preset in `mac/pipeline.mjs` (default `stamp,forge`), holds back
  every 8th frame, and writes a table: PSNR on those unseen frames (higher is better), gaussian count, needle and haze
  shares, file size and time. `--presets stamp,chisel,e4` tries others; `--publish forge` replaces the job's splat with that
  preset trained on every frame. `--images <dir>` runs it on a local folder of frames instead.

Presets live in `mac/pipeline.mjs` (Mac) and `VERSIONS` in `public/js/phone.js` (iPhone).

### Efficiency research and results (2026-11-30)

What the recent fast-training work does, and what we could use:

| Idea | Papers | Here |
|---|---|---|
| Budgeted growth: cap the gaussian count, grow early, refine late | [Taming 3DGS, DashGaussian](https://openaccess.thecvf.com/content/CVPR2025/papers/Chen_DashGaussian_Optimizing_3D_Gaussian_Splatting_in_200_Seconds_CVPR_2025_paper.pdf), [FastGS](https://arxiv.org/pdf/2511.04283), [Group Training](https://openaccess.thecvf.com/content/ICCV2025/papers/Wang_Faster_and_Better_3D_Splatting_via_Group_Training_ICCV_2025_paper.pdf) | Brush `--max-splats`, `--growth-stop-iter`, `--growth-select-fraction` |
| Coarse-to-fine resolution | DashGaussian | no Brush switch; training at 960 px gets part of the win |
| Degree-1 colour (12 numbers per gaussian, not 48) | [Mobile-GS](https://arxiv.org/pdf/2603.11531) | Brush `--sh-degree`; Splat.js `shDeg` (phones already use 1) |
| Contribution pruning, floaters | Mobile-GS, compression surveys | our clean-up pass |

Mac (Brush), the sneaker capture, PSNR on held-back frames at full size:

| setting | PSNR | time | gaussians | file |
|---|---|---|---|---|
| old v1 (7k steps, 1280 px) | 31.1 dB | 4.9 min | 25,800 | 389 KB |
| **v1 now** (6k, 960 px, budgeted growth) | **32.4 dB** | **2.9 min** | 56,000 | 779 KB |
| same, degree-1 colour | 31.6 dB | 2.9 min | 55,000 | 721 KB |
| old v2fast (15k, 1280 px) | 33.2 dB | 14.4 min | 106,000 | 1.5 MB |
| **v2fast now** (12k, 960 px, budgeted growth) | **33.1 dB** | **6.9 min** | 113,000 | 1.6 MB |
| old v2 (20k, 1600 px) | 33.0 dB | 28.8 min | 168,000 | ~2 MB |
| **v2 now** (15k, 960 px) | **33.3 dB** | **8.3 min** | 110,000 | 1.6 MB |
| 8k / 10k steps at 1280 px, degree 1 | 32.1 / 32.4 dB | 6.3 / 8.5 min | | |

Phone (Splat.js in the lab bench on this Mac's GPU, lab scoring, which isn't comparable with the Mac's):

| setting | PSNR | training |
|---|---|---|
| 4,000 steps | 15.1 dB | 48 s |
| **7,000 steps (v1)** | **16.1 dB** | 88 s |
| 7,000, full colour, 120k cap | 15.7 dB | 93 s |
| 7,000, camera refinement and exposure correction | 15.7 dB | 89 s |
| 15,000 steps (v2fast) | 16.0 dB | 214 s |

On the phone 7,000 steps is the sweet spot: more steps fit the training frames better (26.9 vs 24.6 dB) but not
unseen views. Its ceiling comes from camera placement: a few held-back frames score 8-10 dB whatever the training.

### Motion blur (2026-11-30)

Splat.js picks the sharpest frame each time the camera has moved ~10% of the frame, and drops a frame only when it's
under 70% as sharp as its neighbours. So mildly smeared frames pass, and in a sustained fast move every frame is blurry
and the sharpest of a window is still blurry. `public/js/deblur.js` adds a second pass through Splat.js's `review`
hook (it sees every scored frame, ~30 a second): a pick must be at least 85% as sharp as the frames within 0.5 s and
at least 40% as sharp as the video's typical sharp frame; a failing pick is swapped for the sharpest passing frame
within 0.4 s, and dropped only if there's none. The picker already scores every frame, so this costs nothing extra.
Each splat's "frames" note records the share of blurry picks and how many were swapped and dropped.

Sneaker, lab bench (7,000 steps; held-back frames differ between runs, so PSNR is only a rough guide here):

| picking | frames | placed | blurry picks | PSNR |
|---|---|---|---|---|
| Splat.js alone | 80 | 63 (79%) | 22% by the strict test | 16.1 dB |
| strict (85% local, 55% floor, 0.25 s): 3 swapped, 15 dropped | 65 | 60 (92%) | 0 | 14.6 dB |
| strict, 95 candidates: 3 swapped, 18 dropped | 77 | 56 (73%) | 0 | 14.8 dB |
| **gentle, shipped (85%, 40% floor, 0.4 s): 5 swapped, 3 dropped** | **77** | **60 (78%)** | **0** | **18.1 dB** |

Strict filtering left coverage gaps in fast stretches; the gentle setting keeps coverage. The bench measures pick blur
on every run (`R.blur`) and applies the filter with `?deblur=1`.

### 60 fps (2026-11-30)

Two things could make 60 fps video better. More frames to choose from: the sneaker at 30 fps against the same video
thinned to 15 fps (the same doubling), sharp picker plus the blur filter, standard solve, twice each with identical
results: 71 of 78 frames placed at 30 fps, 72 of 77 at 15 fps, 10% and 7% blurry picks before the filter. So more
candidates alone didn't help. Shorter exposures: at 30 fps a frame can be exposed for up to 1/30 s, at 60 fps only
1/60 s. In daylight the phone already uses much shorter exposures, so nothing changes; indoors it uses the whole frame
time, and a moving camera smears each frame half as far at 60 fps (some extra noise in dim light). Not yet measured on
a real 60 fps capture. The in-app camera asks for 60 fps; a website can't change the Camera app's own setting, so the
New splat sheet tells people where it is.

### Closing the app mid-run, and frames sent as they are (2026-11-30)

A forge splat of a person (59 s video, 74 frames) came out as a smear after the app was closed once near the end. Two
causes. Coming back after iOS took the GPU crashed: on a phone Splat.js frees the frames' pixels once training starts,
and `recover()` rebuilt from those freed frames. Then a full new run started on the next visit, with a fresh camera solve
that placed only 30 of 74 frames. That low count wasn't bad luck. The app saved each picked frame again at 1600 px before
sending it, and that second JPEG pass placed 23 of 74 frames of this video every time, against 53 for the picker's own
JPEGs, the same frames (34 at full size, so it's the second lossy pass, not the size; colour was unchanged). Now:

- Frames up to 1080p are sent exactly as the picker saved them (`frames.js`).
- The solved cameras and a checkpoint of the training every 1,500 steps (and on leaving the app) are kept on the phone
  in IndexedDB (`phone.js`, `runs`). A lost GPU or a closed tab carries on from the last checkpoint without re-solving.
  Tested: a reload at step ~2,600 carried on from 1,613; a lost GPU at step 4,319 carried on from the checkpoint near 3,100.
- A run where fewer than half the frames line up stops with advice instead of training a smear (was 30%).

### The walk around, and the Mac by default (2026-11-30)

The same person video scored about 12 dB on the Mac and 14.5 on a phone however long it trained. The video was one
walk around the subject, then close-ups of hair and face, then more passes; frames from such different distances don't
make one scene. Its first walk alone, trimmed by hand, scored 18.5. Now `public/js/walk.js` finds the walk after a first
camera solve: the longest run of consecutive cameras at a steady distance from the subject (0.8 to 1.6 times the
median). When that's under three quarters of the placed cameras, the walk's frames are solved again on their own and
trained. Training only on the walk's cameras with the first solve's poses wasn't enough (15.5 dB); solving again was:

| clip (phone settings, 7,000 steps) | whole video | trimmed to the walk |
|---|---|---|
| person, 59 s | 14.5 dB | 20.4 dB (54 frames kept, 38 placed) |
| sneaker, 32 s | 15.7 dB | 18.7 dB (60 frames kept, 56 placed) |

The second solve needs the walk's frames dense, so phones now send 150 frames like everyone else (from 80 kept in a
30-frame stretch, 10 placed). On the Mac `solveWalk` (`mac/pipeline.mjs`) does the same with COLMAP: on the person
video it kept frames 1 to 28 of 74, and all 28 were placed. On a phone a first solve that places few frames can pick
the wrong stretch, so the trimmed solve is kept only if it places a larger share than the whole video did.

On the Mac, trained on 150 frames of the person video trimmed to its first walk (frames 1 to 57, the first 22 s):
stamp 28.9 dB in 4.1 min, chisel 29.2 in 9.0, forge 29.3 in 12.3 (training only; about 12 dB untrimmed).

The guided camera's ring shows coverage since 2026-12-01: 24 stretches of 15 degrees around the subject, grey until
filmed, green when that stretch held steady, sharp footage, amber when it was mostly too fast, blurry, too close or dark.
After a full circle with amber left it says to walk back over the amber part, and the review names weak stretches as
clock positions seen from above, 12 where recording started (`Judge.coverage` and `Judge.gaps` in
`public/js/capture-analysis.js`). Until then the ring never appeared at all: it's an SVG, and SVG elements have no
`.hidden` property, so `ring.hidden = false` did nothing. Locally `?fakecam=sneaker&fakeyaw=12` films a benchmark video
and fakes a 12 degrees-a-second walk, so the ring can be checked on a computer.

Phone splats were a haze of spikes from every angle but the ones filmed, because the phone's camera solve got the focal
length wrong. A video carries no focal length, and Splat.js's search picked 1.20x the frame's long side on the pink shoe,
where COLMAP measured 0.885 (0.894 on the person): the scene was squashed in depth while every frame still lined up.
Given COLMAP's cameras, Splat.js with the phone settings scored 28.7 dB and made a readable shoe; with its own it scored
18.2. Since 2026-12-01 a video's solve starts at 0.89 (the iPhone's 1x camera; `focalFor` in `public/js/phone.js`), and
Splat.js still searches if under 60% of frames line up. On the Mac's shoe frames its own cameras then score 28.4. On
frames read from the HDR video in Chromium the shoe goes 19.0 -> 21.6 and the person places 54 of 54 (was 38) at the
same score; how Safari on an iPhone reads those frames is still to be measured. The lab bench has `focal=`, `aspect=0`,
`images=<folder>` and `known=1` (COLMAP's cameras) for these comparisons.

Forge on the Mac trains 12,000 steps since 2026-12-01 (it was 15,000, with growth to 10,000). Trimmed walks are short
(about 55 frames), and the extra steps overfit them: on the pink shoe (53 frames) old forge scored 32.5 dB, under
chisel's 33.5, losing almost 3 dB on 2 of its 7 test frames. With 12,000 steps and growth stopping at 8,000 it scored
33.3 on the shoe and 29.0 on the person (old forge 29.3), about 3 min faster. The old one is `forge_2026_11_30` for
`retrain.mjs`. On these walks chisel is as good as forge; forge should pull ahead on longer, denser walks. The phone's
versions were retuned the same day: with the focal fix (above) all three train 7,000 steps, and differ in training size
(stamp 720 px, chisel and forge 960). Longer training scored lower on the phone too (pink shoe, Mac frames: stamp 28.4,
old chisel at 15,000 steps 27.1, 7,000 at 960 px 28.2, graded at 960; starting from 150k splats 27.0). Forge at 1200 px
was tried on an iPhone the same day and ran out of memory twice while loading the frames, so on a phone forge is chisel.

**Where a splat is made (since 2026-12-01).** The New splat sheet asks: **This phone** or **Another device**. This
phone trains in the phone's browser (keep it open with the screen on; it gets warm; less detail). Another device sends
the frames, then gives a link (`#/make/<id>/<token>`, the token only in the hash, which browsers don't send to servers)
to open on a computer with Chrome or Edge, or another phone; only that link can claim the job while it waits
(`prefer: 'link'`, `canClaim` in `functions/_lib/jobs.js`), and the sending phone can still choose "Make it on this
phone instead". Times follow the choice: the phone's own speed (`phoneMinutes`), or a recent computer's
(`computerMinutes`, measured in Chrome on an M5). A browser without WebGPU only gets Another device. The owner's Mac is
not part of it for users: jobs never join its line unless test mode asks for it (`prefer: 'mac'` with the dev token).
A splat already being made can still move with "Make it on another device" on its page; the first device stops at its
next progress report (409).

On a computer the versions train at larger sizes (`COMPUTER` in `public/js/phone.js`): stamp 7,000 steps at 960 px,
chisel 7,000 at 1280, forge 10,000 at 1600. On the pink shoe (the Mac's walk frames, Splat.js in Chrome) they scored
28.0, 30.3 and 30.5 dB at their own sizes, in about 3, 4 and 7 minutes; 12,000 steps at 1280 scored 30.0, so more
steps overfit there too. Tested end to end with headless Chrome as two devices (an iPhone user agent on localhost
sending with Another device, a computer on 127.0.0.1 opening the link): stamp made and shown on the phone in 3.2 min.

**Computers make their own; photo sets go to a computer.** On a computer the sheet doesn't offer Another device: it
makes splats on its own GPU, and a browser without WebGPU is told to open splatify in Chrome or Edge. Photo sets (20 to
160 photos) picked on a phone always go to another device: the phone sends them and gives the link, and a phone that
opens such a link is refused. Dozens of full photos need more memory than a phone browser gets.

**Isolate the object** (a switch in New splat, kept with the job so a device that takes it over by link does the
same) keeps only the thing that was walked around: no floor, walls or things nearby. It works from the camera solve
alone, on any device, with no download (`public/js/isolate.js`): the object's middle is where the cameras look
(`lookTarget` in walk.js), up is the phones' own up, the floor is the densest thin layer of sparse points below the
middle (measured away from the object, so its bottom doesn't thicken it), and the object is the points on the floor
that stay in the middle 40% of the frame's width in at least 60% of the views (from each camera's own focal length:
a portrait iPhone video is only about 35 degrees wide). Splats outside that footprint and height are dropped before
packing. On the pink shoe (computer settings) it keeps 27k of 70k splats: the shoe alone, a faint halo where it met the
floor. A blob-growing version joined everything through stray points just above the floor; a fixed 15-degree cone let
everything in on portrait video. Splat.js can also train on per-frame subject masks (frames `{source, mask}`, a hull
carved from them), which would isolate more cleanly; that needs a segmentation model in the browser (BiRefNet MIT,
SAM 2 Apache, U2-Net-p Apache; not RMBG-1.4, non-commercial).

**Viewer controls** (`public/js/viewer-controls.js`, shared by the app and the scans page). Desktop: drag to orbit,
right-drag or Shift-drag to pan, scroll to zoom, W A S D / arrows to move through the scene, Q E down and up,
double-click to reset. Touch: one finger orbits, two fingers pinch to zoom and drag to pan, double-tap resets. A bar
on the view has auto-orbit play/pause and its speed, Clear view and reset (all remembered). Clear view hides splats
nearer the camera than a share of the distance to what it's turned around (default 0.35), so floaters in front of the
subject stop covering it. PlayCanvas clamps a splat in front of the near plane instead of dropping it, so the camera's
nearClip alone does nothing; one added line in its `gsplatCenterVS` shader piece (GLSL and WGSL) drops them.

### Tier names

The version names are ours: **stamp**, **chisel** and **forge** (lowercase, case sensitive; called v1, v2fast and v2
until 2026-11-30, and jobs made then are read as the new names by `versionOf` in `functions/_lib/jobs.js`), defined in
`public/js/phone.js` (`VERSIONS`, iPhone) and `mac/pipeline.mjs` (`PRESETS`, Mac). Neither Brush nor Splat.js names
splat-quality levels; the only named tiers upstream are Splat.js's camera-solve tiers **quick**, **standard** and
**precise** (`SOLVE_TIERS`; we use standard). Older and experimental Mac presets (named before the rename): `v1_2026_11_29`,
`v2fast_2026_11_30a`, `v2_2026_11_30a`, `e4`.

## Local development

```bash
echo "WORKER_TOKEN=local-dev-token" > .dev.vars
npm run dev                         # http://localhost:8788, R2 simulated locally
SPLATLET_API=http://localhost:8788 SPLATLET_TOKEN=local-dev-token npm run worker
npm test
node test/make-scene.mjs /tmp/scene 48   # synthetic orbit frames for testing the pipeline without a phone
```

## Limits

- One Mac, one job at a time. Each Mac splat takes about 15 minutes, so a queue of 10 is a few hours. Phones with WebGPU make their own.
- Anyone with the site can send a job, and anyone with a splat's link can see it. There are no accounts. The API caps jobs at 160 frames of 6 MB and at 12 waiting jobs.
- Your list of splats lives in the phone's browser storage. Clearing Safari data loses the list, though shared links still work.
- Splats are never deleted automatically. Frames are deleted as soon as a splat is made or fails.
- Shiny, see-through and moving things come out blurry. That's a limit of Gaussian splatting, not of the app.
