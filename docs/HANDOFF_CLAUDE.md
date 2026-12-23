# Handoff: Google Antigravity → Claude Code (2026-12-12)

Latest `main` commit: `d67c5eb` (live at https://14a4c39c.splatlet.pages.dev). `npm test` passes all 24 suites. Local dev server (`npx wrangler pages dev --port 8797`) is running.

---

## 1. Summary of Recent Work (Since `d7c7276`)

| Commit | Change | Status / Outcome |
|---|---|---|
| `cab4905` | Auto-crop static black video borders (`findBlackBorders` in `public/js/frames.js`), refine all camera poses during training (`camOpt`). | Fixed VHS right-edge black bar; improved alignment. |
| `8f9a850` | Keep even crop dimensions (`& ~1`) at 0.96 JPEG quality, guard `walkSpan` re-solve on fragmented solves, cap `dropStrays` at >=75% kept. | Fixed `Splat 11` odd-width COLMAP split (471x640 -> 470x640). |
| `86e8a85` | Open-room scanning support end to end (`room` toggle, wide view, skip circle trim). | Shipped. |
| `8dceed0` / `8349f34` | Tried sparse-point `personUp` heuristic (`8dceed0`), then reverted it (`8349f34`) because sparse `recon.points` skewed `Splat 14` by ~11° (`up.z = -0.283`). | Reverted `personUp`. |
| `2a01b21` / `1b5c404` | Tried 2D vertical-edge vanishing point `verticalUp()` (`2a01b21`), then reverted it (`1b5c404`) because sloped driveway lines/stone walls skewed `Splat 7 (remake)` (`Gabnji7_3UL0Ye3D-mUFzQ`) by **7.97°** (`[-0.0376, -0.96438, -0.26182]` vs `sceneUp [-0.00614, -0.9916, -0.12919]`). | Reverted `verticalUp`; kept `sceneUp`. |
| `bc76b46` | Trusted barrel-distorted camcorder `k1` in `(-0.35, 0.10)` with `rms < 1.5 px`, plus auto-interlace detection/deinterlacing in `frames.js`. | Stopped VHS `k1 = -0.1765` from being overwritten with phone `+0.03`. |
| `e049e21` | Fixed desktop viewer fullscreen CSS (`#splat[data-state="ready"] > .stage:not(.full)` in `public/css/app.css`). | Verified `1280x800` full viewport in headless Chrome. |
| `2321ec0` | When 60-frame probe is sparse (`<75%` placed or `<2500` pts), measure `f`/`k1` on the full 150-frame solve instead; lowered `isInterlaced` comb threshold to `1.10`. | Fixed `Splat 15`/`16` dropping 38 frames (`112/150` -> `150/150` in `Splat 17`/`18`/`19`, `0.57 px` RMS). |
| `1bd13b7` / `d67c5eb` | Added `dropWisps()` (`1bd13b7`), which deleted 83% (`404,986` splats) of `Splat 18` (`5.0 MB`), hollowing the chest and melting the face; immediately removed `dropWisps()` from `phone.js` in `d67c5eb` (unused helper remains in `isolate.js` + `test/isolate.test.mjs`). | Reverted `dropWisps` call in `phone.js`. |

Also synced 9 missing past ready test runs into remote D1 `user_data` (`264` total splats in the owner's dashboard list).

---

## 2. Current State of Recent Runs (Same VHS Video vs iPhone Reference)

### Reference iPhone Scan (Working Well)
- **`Gabnji7_3UL0Ye3D-mUFzQ` ("Splat 7 (remake)")** — `192` frames, `540x960`, `f = 841.6`, `k1 = +0.0497` (`0.76 px` RMS), `150/150` placed, `38.7 MB`.
- Upright with `sceneUp`, crisp silhouette, minimal ghosting.

### VHS Camcorder Progression (Same 212-frame `480x640` -> `470x640` Video)
1. **`eD3rP0_1Qs6WS_6sjd3Odw` ("Splat 10")** — `22.1 MB`, `k1 = +0.03` (forced phone default), `150/150` placed, `camOpt = 0.000°`.
   - Severe dark smears in front, doubled legs, strong scanline combing on back/jeans.
2. **`6iUc44NgqPKNeCFGS73RvQ` ("Splat 14")** — `28.5 MB`, `k1 = +0.03` (forced phone default), `150/150` placed, broken `personUp` (`up.z = -0.283`).
   - Leaning ~16°, doubled legs, scanline combing.
3. **`cW_NvYCGhZOslFuHsD6JcA` ("Splat 15")** — `27.8 MB`, `k1 = -0.1765` (from 39/60 probe), `112/150` placed, no `dropWisps`.
   - Legs became solid and aligned, but 38 missing cameras left side-viewpoint gaps and silhouette fuzz.
4. **`NGwomAPZg-75EGTZxOGOYw` ("Splat 17")** — `12.6 MB`, full-solve `f = 1.170, k1 = -0.1716` (`0.57 px` RMS), `150/150` placed (`250/250` trained), `dropWisps` (`0.025/0.07`) dropped `274,492` splats.
   - Still had a floating grey/white chest-print ghost in front of the black shirt and silhouette fuzz.
5. **`PdmU9DWq5mlVmt4xR6Mo6w` ("Splat 18")** — `5.0 MB`, `150/150` placed, aggressive `dropWisps` (`0.10/0.22`) dropped `404,986` splats (83%).
   - Deleted real surface splats: hollowed chest and melted face.
6. **`45rY3knrd0GFyJJDhibPPg` ("Splat 19", latest on `d67c5eb`)** — `28.7 MB`, `150/150` placed (`0.57 px` RMS, `k1 = -0.1716`), `250/250` trained (`150` body + `100` head crops), `no dropWisps`.
   - **What works:** Body, legs, arms, face, hair, house, and grass are solid and aligned (no doubled legs, no hollowed chest).
   - **What is still bad:**
     1. **Silhouette fuzz / floating chest-front haze** visible from the 90° side views (`s19-1.png`, `s19-3.png`).
     2. **~6.7° scene tilt** visible on the house door/windows in `s19-1.png` and `s19-3.png`.

---

## 3. Root Causes Still Unsolved (Where to Look Next)

### A. Why VHS still produces a fuzzy silhouette halo & chest haze even at `150/150` (`0.57 px` RMS)
- **Fact:** On `Splat 15`/`17` (`splat.ply`), ~50% of all splats hit the `6:1` needle clamp (`blobRatio: 6`) and >50% have `alpha < 0.15` (`P50 = 0.051` on `Splat 15` vs `0.102` on iPhone `Splat 7`).
- **Why:**
  1. **Computer runs use `shDeg = 3` (48 SH coeffs/splat)** (`phone.js` line 258 only sets `shDeg: 1` when `PHONE` is true). On soft/noisy analog VHS with auto-gain/exposure shifts on a matte black shirt, `shDeg = 3` lets Brush hide view-inconsistent frame differences in semi-transparent floating shells in front of the shirt (bright from front, transparent from side). **Idea:** Test `shDeg: 1` (or `anisoReg` / `flatReg`) during training rather than post-hoc `dropWisps` deletion!
  2. **480i interlacing / analog horizontal sync jitter:** Even after lowering `isInterlaced()` to `1.10`, `deinterlaced` did not appear in `how` or was too soft after analog capture + `470x640` crop. Check actual pixel rows of the extracted VHS frames (`frames.js`) to see whether the horizontal comb spikes come from 480i fields (if `isInterlaced` is missing it) or from Brush's `shDeg = 3` / lack of `anisoReg`.
  3. **Post-hoc `dropWisps` is a dead end** on soft footage: Brush builds real surfaces out of `alpha = 0.08-0.20` splats, so deleting them post-training pokes holes in the chest and face (`Splat 18`). Any fix must happen **during training** (or in frame preprocessing).

### B. Why `Splat 14`–`Splat 19` lean ~6.7°
- **Fact:** In `Splat 14` (`6iUc44NgqPKNeCFGS73RvQ`), `sceneUp(v.cams)` is `[0.0768, -0.9927, -0.0928]` and the fitted grass floor normal is `[0.0823, -0.9915, -0.1005]` (`dot = 1.0000`). Visually, the house walls/windows are vertical at `[0.1503, -0.9720, -0.1804]` (~6.7° away).
- **Why:** The yard genuinely slopes ~6.7°, and the camcorder operator rolled the camera ~6.7° to match the yard's horizon while walking around (`RMS right.sceneUp = 5.58°` vs `RMS right.trueUp = 7.36°`).
- **What NOT to repeat:**
  - Do **not** estimate `up` from sparse `recon.points` (`8dceed0` skewed `Z` to `-0.283`, 16° off).
  - Do **not** blindly override `sceneUp` with 2D edge gradients (`2a01b21` skewed `Splat 7 (remake)` by `7.97°` because sloped driveway joints and stone walls biased the vanishing point).

---

## 4. Lessons Learned / Guardrails
1. **Judge every change from all 4+ angles (front, back, both 45°/90° sides, top) on BOTH VHS and iPhone (`Splat 7 (remake)`) + object (`sneaker`) before deploying.** Checking only 1 side angle hid the chest/face destruction in `Splat 17`/`18`.
2. **Watch `wrangler d1 execute --remote --file=...`:** Always pass `-y` (`--yes`), otherwise Wrangler hangs forever waiting for `(Y/n)`.
3. **Always bump `?v=N` along the full import chain** and run `npm test` (`versions.test.mjs` enforces matching query versions).

---

## 5. Scratch Images Available for Inspection
Located in `/Users/stevi/.gemini/antigravity/brain/c1def613-a75f-4c28-a4e2-aa2fa8b513f9/scratch/`:
- `s19-0.png`, `s19-1.png`, `s19-2.png`, `s19-3.png`: Latest `Splat 19` (`d67c5eb`) from 4 angles.
- `s15-0.png`..`s15-3.png`: `Splat 15` (`112/150`, no `dropWisps`) from 4 angles.
- `s10-0.png`..`s10-3.png`: `Splat 10` (`k1 = +0.03`, `camOpt = 0`) from 4 angles.
- `s7-after.png`, `s7-wisp-check.png`: `Splat 7 (remake)` iPhone reference.
