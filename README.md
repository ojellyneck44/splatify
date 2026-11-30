# splattle

Live at **[splattle.com](https://splattle.com)** (also [splatlet.pages.dev](https://splatlet.pages.dev)).

Turn a short phone video into a 3D Gaussian splat you can spin around, from the browser on an iPhone.

**On the phone first.** A phone (or computer) whose browser has WebGPU makes the splat itself: [Splat.js](https://github.com/arrival-space/splat.js) (MIT, vendored in `public/vendor/splatjs-a84620c/`) picks the sharpest frames, solves where each was taken, and trains the splat in the tab (`public/js/phone.js`). The result is packed into a compressed `.ply` (`public/js/ply-compress.js`, about 4 MB) and uploaded, so share links and the viewer work the same. Keep the page open with the screen on: about 10 minutes on an iPhone. If the tab is closed partway, the job is picked up again the next time splattle is open on that phone (up to 3 tries). Splats waiting in line are picked up the same way.

**You choose the version.** The New splat sheet lists the splat versions with how long each takes on an iPhone:
**v1** (quick, about 10 min), **v2fast** (detailed, about 18 min) and **v2** (most detailed, about 39 min). The
times start from the one measured iPhone run (v1: about 10 minutes, 3 of them placing cameras) and then use each
phone's own camera and training speeds (`phoneMinutes` in `public/js/phone.js`). On the phone the versions differ in
training steps and size (`VERSIONS`); the job keeps its version (`method`), so if the Mac makes it, it trains the Mac
preset of the same name. Browsers without WebGPU send it to the Mac; the picker shows no Mac times.

**Shared splats** can be saved to your list ("Save to your splats"); saved ones can be removed from the list but never deleted, and only splats you made show Delete.

**The Mac as a fallback.** Browsers without WebGPU send frames to the queue, and **one Mac** running the worker in `mac/` makes those. If that Mac is asleep, they wait in line and start when it wakes, or when a phone that can make them opens splattle.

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
| Motion | GSAP 3.15 + Flip, Animate.css 4.1 (from Any Day Now) | GSAP standard licence, MIT |
| Type | Bricolage Grotesque, Hanken Grotesk, JetBrains Mono (from Taglet) | OFL |

## Looking after the Mac

- **Priority.** COLMAP, Brush and splat-transform run under `taskpolicy -c utility` on half the cores, and the agent runs at `Nice 10` with low-priority I/O, so whatever you're doing on the Mac comes first.
- **Restarts.** It's a launchd agent with `RunAtLoad` and `KeepAlive`, so it starts at login and comes back if it crashes. A job interrupted by a restart starts again from the frames still in R2. With FileVault on, the Mac has to be logged in once after a restart.
- **Lid closed and battery** (`mac/policy.mjs`). After a one-time `sudo mac/lid-closed.sh`, the worker decides when the Mac may stay awake with the lid shut:
  - **Plugged in:** always awake. If it's overheating, it stays awake but takes no new jobs.
  - **On battery:** awake and working only while the battery is at **50% or more**, it isn't overheating, and it was used in the last **3 hours** (a closed lid counts as not in use). After that it goes to sleep (`pmset sleepnow`), and queued splats wait until it's opened or plugged in.
  - It does this by switching `pmset disablesleep` on and off. Remove it with `sudo mac/lid-closed.sh --remove`.
  - Don't pack it in a bag with a splat running: the 3-hour cap limits how long it stays warm, but airflow in a bag is poor.
- **Speed.** On an M5, a 48-frame test scene takes about 10 s for cameras and about 15 min to train with v2. The worker learns its own speed and uses it for the ETA it shows.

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
- Open `https://splattle.com/#dev=<token>` once on a phone; splats it makes from then on keep their frames, and the
  splat page says "frames kept for testing". `#dev=off` turns it off.
- `node mac/retrain.mjs <jobId>` trains that capture with each preset in `mac/pipeline.mjs` (default `v1,v2`), holds back
  every 8th frame, and writes a table: PSNR on those unseen frames (higher is better), gaussian count, needle and haze
  shares, file size and time. `--presets v2,v2reg,v3` tries others; `--publish v2` replaces the job's splat with that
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

### Tier names

The version names are ours: **v1**, **v2fast** and **v2** (shown as Quick, Detailed and Most detailed), defined in
`public/js/phone.js` (`VERSIONS`, iPhone) and `mac/pipeline.mjs` (`PRESETS`, Mac). Neither Brush nor Splat.js names
splat-quality levels; the only named tiers upstream are Splat.js's camera-solve tiers **quick**, **standard** and
**precise** (`SOLVE_TIERS`; we use standard). Older and experimental Mac presets: `v1_2026_11_29`,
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
