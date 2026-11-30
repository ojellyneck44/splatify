# Phone scanning benchmark

Three reference videos of a sneaker on a wood floor, filmed on an iPhone (1080×1920 portrait, HEVC, HDR/HLG, 30 fps):

| Set | File | Length | What it tests |
|---|---|---|---|
| `normal` | IMG_1176.mov | 15.2 s | a steady walk around the subject |
| `motion` | IMG_1177.mov | 15.2 s | fast, jerky camera: heavy motion blur |
| `dark` | IMG_1178.mov | 8.8 s | poor lighting |

The videos are not in git. Put them at `public/lab/_bench/{normal,motion,dark}.mov` (git-ignored, never deployed).

## Running it

```bash
npm run dev
# then open, one run per page load:
http://localhost:8788/lab/bench.html?set=normal&pick=sharp&solve=standard
```

The result is shown on the page and in `window.benchResult`. Options:

| Option | Values | Meaning |
|---|---|---|
| `set` | normal, motion, dark | which video |
| `pick` | ours, uniform, sharp | `ours` = `js/frames.js` (evenly spaced seeks, 2.5/s), `sharp` = Splat.js `extractSharpFrames` |
| `solve` | quick, standard | Splat.js camera-solve tier |
| `iters` | 3000 | training steps (comparisons use 3000 to keep runs short) |
| `frames` | 80 | frame cap (the phone limit) |
| `lean` | 1, 0 | the lab's iPhone memory settings, or Splat.js desktop defaults |
| `dist`, `exp`, `camopt`, `overlap`, `outlier`, `boost` | | experiments, see `public/lab/bench.js` |

`/lab/?bench=normal` runs a benchmark video through the real lab page instead.

What to read:
- **placed**: frames whose camera position was solved, out of frames picked. The main number: a frame that isn't placed adds nothing to the splat.
- **test PSNR**: how closely the splat matches every 8th placed frame, which it never trained on. Higher is better, but only comparable between runs with similar coverage: a run that placed 8 frames from one side scores high on an easy, narrow view.

## Results, 2026-11-29 (RTX 2060, Chrome, lab phone settings, 3000 steps)

| Set | Picker | Solve | Placed | Test PSNR | Pick + solve |
|---|---|---|---|---|---|
| normal | ours (even 2.5/s) | quick | 8 / 38 (21%) | 24.7 (1 frame) | 38 s |
| normal | ours (even 2.5/s) | standard | 8 / 38 (21%) | 24.2 (1 frame) | 39 s |
| normal | sharp | quick | 57 / 68 (84%) | 16.1 | 67 s |
| **normal** | **sharp** | **standard** | **67 / 68 (99%)** | **17.1** | 84 s |
| motion | ours (even 2.5/s) | quick | 7 / 38 (18%) | – | 24 s |
| **motion** | **sharp** | **standard** | **48 / 75 (64%)** | **16.5** | 64 s |
| dark | ours (even 2.5/s) | quick | 0 / 30: solve failed | – | – |
| **dark** | **sharp** | **standard** | **24 / 42 (57%)** | 25.4 * | 29 s |

\* Dark frames have little contrast, so their PSNR runs high and isn't comparable with the other sets.

Bold is what the lab page now uses.

### Why even sampling fails

The frames from `js/frames.js` are sharp and correct (checked by eye). The problem is spacing: 2.5 frames a second is too far apart for a quick walk around a small object, so neighbouring frames share too little view to be matched. `extractSharpFrames` decodes every frame, measures camera motion, and keeps the sharpest frame each time the camera has moved about 10% of the frame width. Fast stretches get more frames and blur dips are skipped. **The live app's picker has the same problem, so the Mac pipeline is probably getting badly spaced frames too.**

### Tried, no gain

| Experiment | Set | Result |
|---|---|---|
| denser windows (`overlap=0.95`, cap 120) | motion | 48 / 76, same |
| stricter blur rejection (`outlier=1`) | motion | 48 / 75, same |
| level stretch + gamma before solving (`boost=1`) | dark | 12 / 42, **worse** (noise amplified) |
| no lens-distortion estimate (`dist=0`) | normal | 17.05 dB, same |
| exposure compensation + pose refinement (`exp=1&camopt=1`) | normal | 16.9 dB, same |
| desktop settings instead of lean (`lean=0`) | normal | 17.0 dB, same |
| 7,000 steps / 20,000 steps | normal | 17.9 / 18.7 dB |

### Open problems

- **Splat quality is low** (17–19 dB on unseen frames, the floor comes out streaky) however the cameras are solved or how long it trains. Best guess: the glossy laminate floor and the shiny black shoe change with viewing angle, which Gaussian splats handle badly. Worth comparing against the Mac pipeline (COLMAP + Brush) on the same videos.
- **Motion blur**: about a third of the shaky video's frames are too smeared to place, whichever frames are picked. The likely fix is at capture time: live capture that warns when the camera moves too fast.
- **Low light**: half the dark video's frames don't place. Brightening didn't help. Possible next steps: denoising before feature detection, or warning at capture time when it's too dark.

## ball.mov: a subject that turns (2026-11-30)

A 33 s iPhone video (1080x1920, HLG) of a person holding a ball. In every frame they face the camera and the room
barely shifts: the subject turned with the camera instead of standing still while the camera walked around.

| Where | Picker | Frames | Placed |
|---|---|---|---|
| iPhone (app) | sharp, then halved | 80 | 3–15 |
| RTX 2060, `bench.html?set=ball&pick=sharp&solve=standard&frames=80&solveonly=1` | sharp | 80 | 4 |

Same result on the PC as on the phone, so it's the capture, not the phone. Frames match (frame 8: 47 raw matches) but
no single camera motion explains them (0 E-inliers): the background says the camera barely moved, the person says it
went round. The picker's motion score can't flag this ahead of time (the image moves as much as in normal.mov), so
the app explains it when the solve fails, and the filming tip says the subject stays still while you walk.
`solveonly=1` (cameras only, no GPU training) is the safe way to run this bench on the PC, which crashes on long
training runs.
