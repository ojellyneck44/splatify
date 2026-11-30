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

Presets (all in `mac/pipeline.mjs`):

- **v1**: what Mac splats used until 2026-11-30. 7,000 steps at 1280 px, no clean-up. Brush grows gaussians until step
  15,000, so growth was cut off halfway.
- **v2**: 20,000 steps at 1600 px, grows more eagerly, then cleans up.
- **v2fast** (live): 15,000 steps at 1280 px, grows more eagerly, then cleans up.

Clean-up drops gaussians under 2% opacity and faint needles, and thickens the remaining needles to at most 20:1.
A needle is long in one direction only (longest axis ÷ middle axis); flat discs are how floors and walls are drawn and
are left alone.

Measured on a real capture (a fuzzy sneaker on a wood floor, 32 s iPhone HDR video, 120 frames, M5, plugged in;
PSNR on every 8th frame, held back from training):

| preset | PSNR | gaussians | file | time |
|---|---|---|---|---|
| v1 | 31.1 dB | 25,800 | 389 KB | 4.9 min |
| v2 | 33.0 dB | 168,000 | ~2 MB | 28.8 min |
| v2fast | 33.2 dB | 106,000 | 1.5 MB | 14.4 min |

v2 and v2fast show individual fur strands and the floor's grain; v1 is soft. Splats look best from where frames were
taken, so the viewer starts at a real frame's position.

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
