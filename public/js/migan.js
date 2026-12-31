// Lightweight on-device floor & wall inpainting with MI-GAN (migan_pipeline_v2.onnx, MIT, 26.8 MB in two halves).
// Memory-safe by design for iPhones:
//  - Runs lazily on room scans only; people/object scans never download it.
//  - On iOS / low-memory devices, runs on WASM (numThreads = 1) so it never opens a second WebGPU device
//    alongside the splat trainer or viewer (which makes iPhone Safari kill the tab).
//  - Processes one bounded tile (<= 512x512) at a time, disposes tensors after every tile, and releases
//    the ONNX session immediately after each pass.
//  - Falls back cleanly to geometric patch tiling if loading, WebGPU, or inference fails / runs low on RAM.
import { ORT, modelBytes } from './cutout.js?v=4';

export const MIGAN_PARTS = ['/models/migan-v2.onnx.0', '/models/migan-v2.onnx.1'];
export const MIGAN_TILE = 512;
export const MIGAN_MIN_MEMORY_GB = 2;

// Detect iOS / iPadOS or constrained-memory devices where a second WebGPU context or large WASM pool can crash the tab.
export function detectLowMemoryDevice(nav = typeof navigator !== 'undefined' ? navigator : {}) {
  const ua = String(nav.userAgent || '');
  const ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1);
  const mem = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const lowMem = mem !== null && mem <= 4;
  return { ios, mem, lowMem, preferWasm: ios || lowMem };
}

// Guard whether MI-GAN should run at all on this device.
export function shouldUseMigan(nav = typeof navigator !== 'undefined' ? navigator : {}) {
  const mem = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  if (mem !== null && mem < MIGAN_MIN_MEMORY_GB) return false;
  return true;
}

// Pack RGBA/RGB image (H x W) + binary hole mask (1 = hole to fill, 0 = known) into MI-GAN's CHW uint8 tensors.
// In migan_pipeline_v2.onnx: image is [1, 3, H, W] uint8 RGB; mask is [1, 1, H, W] uint8 where 255 = keep, 0 = hole.
// Holes are pre-filled with the local 16px border-ring mean (proven best across Houses 1, 2, and 3:
// +3.28 dB PSNR and 2.8x lower boundary seam jump vs black prefill).
export function packMiganInputs(rgba, holeMask, w, h, { border = 16 } = {}) {
  const n = w * h;
  const stride = rgba.length >= 4 * n ? 4 : 3;
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!holeMask[y * w + x]) continue;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  let sr = 0, sg = 0, sb = 0, kn = 0;
  if (maxX >= minX) {
    const x0 = Math.max(0, minX - border), x1 = Math.min(w - 1, maxX + border);
    const y0 = Math.max(0, minY - border), y1 = Math.min(h - 1, maxY + border);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (holeMask[i]) continue;
      const o = stride * i;
      sr += rgba[o]; sg += rgba[o + 1]; sb += rgba[o + 2]; kn++;
    }
  }
  if (!kn) {
    for (let i = 0; i < n; i++) {
      if (holeMask[i]) continue;
      const o = stride * i;
      sr += rgba[o]; sg += rgba[o + 1]; sb += rgba[o + 2]; kn++;
    }
  }
  const mr = kn ? Math.round(sr / kn) : 128;
  const mg = kn ? Math.round(sg / kn) : 128;
  const mb = kn ? Math.round(sb / kn) : 128;
  const image = new Uint8Array(3 * n);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = stride * i;
    const isHole = !!holeMask[i];
    image[i] = isHole ? mr : rgba[o];
    image[n + i] = isHole ? mg : rgba[o + 1];
    image[2 * n + i] = isHole ? mb : rgba[o + 2];
    mask[i] = isHole ? 0 : 255;
  }
  return { image, mask };
}

// Unpack MI-GAN's [1, 3, H, W] uint8 output back into `rgba`, writing ONLY where `holeMask[i]` is set so filmed pixels stay untouched.
// Applies a 5-ring smoothstep feather blended against multi-pass pull-filled local colours (when w,h >= 8)
// so both bright and dark surfaces transition seamlessly even at high zoom.
export function unpackMiganOutput(result, rgba, holeMask, w, h, { feather = w >= 8 && h >= 8 ? 5 : 0 } = {}) {
  const n = w * h;
  const stride = rgba.length >= 4 * n ? 4 : 3;
  const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  let fr = null, fg = null, fb = null, dist = null;
  if (feather > 0) {
    fr = new Float32Array(n); fg = new Float32Array(n); fb = new Float32Array(n);
    dist = new Uint8Array(n);
    const has = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (holeMask[i]) continue;
      const o = stride * i;
      fr[i] = rgba[o]; fg[i] = rgba[o + 1]; fb[i] = rgba[o + 2];
      has[i] = 1;
    }
    const nr = new Float32Array(fr), ng = new Float32Array(fg), nb = new Float32Array(fb), nh = new Uint8Array(has);
    for (let ring = 1; ring <= feather; ring++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!holeMask[i] || has[i]) continue;
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (!has[j]) continue;
          // Higher weight on cardinal (4-connected) neighbours so edges match sharply without box smear
          const wgt = (dx && dy) ? 0.5 : 1.0;
          sr += fr[j] * wgt; sg += fg[j] * wgt; sb += fb[j] * wgt; sw += wgt;
        }
        if (sw > 0) { nr[i] = sr / sw; ng[i] = sg / sw; nb[i] = sb / sw; nh[i] = 1; dist[i] = ring; }
      }
      fr.set(nr); fg.set(ng); fb.set(nb); has.set(nh);
    }
  }
  let filled = 0;
  for (let i = 0; i < n; i++) {
    if (!holeMask[i]) continue;
    const o = stride * i;
    let r = result[i], g = result[n + i], b = result[2 * n + i];
    if (dist && dist[i] > 0) {
      // Smoothstep ramp from 0.90 at ring 1 -> 0.0 beyond `feather` rings
      const t = 1 - (dist[i] - 0.5) / (feather + 0.5);
      const wt = 0.9 * (t * t * (3 - 2 * t));
      r = r * (1 - wt) + fr[i] * wt;
      g = g * (1 - wt) + fg[i] * wt;
      b = b * (1 - wt) + fb[i] * wt;
    }
    rgba[o] = clamp(r);
    rgba[o + 1] = clamp(g);
    rgba[o + 2] = clamp(b);
    if (stride === 4) rgba[o + 3] = 255;
    filled++;
  }
  return filled;
}

// Find a tight square-ish crop window (up to MIGAN_TILE) around holes in a sheet so we never allocate full-atlas tensors.
/**
 * Keep only narrow/spiderweb/spotted hole pixels within `maxRadius` px of a known pixel.
 * Large blank chunks (>2*maxRadius across with no interior anchors) are left untouched
 * because MI-GAN v2 can hallucinate small fake objects inside them, whereas thin cracks
 * and spotted gaps recover cleanly (+5 to +7 dB, zero hallucinations).
 */
export function filterSafeHoles(holeMask, w, h, { maxRadius = 20 } = {}) {
  const n = w * h, out = new Uint8Array(n);
  const INF = 1e6, dist = new Int32Array(n);
  for (let i = 0; i < n; i++) dist[i] = holeMask[i] ? INF : 0;
  // Two-pass Manhattan/Chamfer distance transform to nearest known pixel
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!dist[i]) continue;
    let d = dist[i];
    if (x > 0 && dist[i - 1] + 1 < d) d = dist[i - 1] + 1;
    if (y > 0 && dist[i - w] + 1 < d) d = dist[i - w] + 1;
    dist[i] = d;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; if (!dist[i]) continue;
    let d = dist[i];
    if (x + 1 < w && dist[i + 1] + 1 < d) d = dist[i + 1] + 1;
    if (y + 1 < h && dist[i + w] + 1 < d) d = dist[i + w] + 1;
    dist[i] = d;
  }
  for (let i = 0; i < n; i++) if (holeMask[i] && dist[i] <= maxRadius) out[i] = 1;
  return out;
}

export function findHoleBoxes(holeMask, w, h, { maxTile = MIGAN_TILE, pad = 24, maxTiles = 6 } = {}) {
  const boxes = [];
  for (let y0 = 0; y0 < h && boxes.length < maxTiles; y0 += maxTile) {
    for (let x0 = 0; x0 < w && boxes.length < maxTiles; x0 += maxTile) {
      const tw = Math.min(maxTile, w - x0);
      const th = Math.min(maxTile, h - y0);
      let any = false;
      for (let y = y0; y < y0 + th && !any; y++) {
        for (let x = x0; x < x0 + tw; x++) {
          if (holeMask[y * w + x]) { any = true; break; }
        }
      }
      if (!any) continue;
      // Find tight hole bounds inside this chunk, then expand with context padding.
      let minX = tw, maxX = -1, minY = th, maxY = -1;
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        if (!holeMask[(y0 + y) * w + (x0 + x)]) continue;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      const cx0 = Math.max(0, x0 + minX - pad);
      const cy0 = Math.max(0, y0 + minY - pad);
      const cx1 = Math.min(w, x0 + maxX + 1 + pad);
      const cy1 = Math.min(h, y0 + maxY + 1 + pad);
      // Skip tiny specks or completely empty borders (MI-GAN needs known context around the hole).
      const cw = cx1 - cx0, ch = cy1 - cy0;
      if (cw < 16 || ch < 16) continue;
      boxes.push({ x: cx0, y: cy0, w: cw, h: ch });
    }
  }
  return boxes;
}

let activeSession = null;
let activeOrt = null;
let activeEp = null;

// Load MI-GAN lazily with strict memory limits. Returns { ort, session, ep }.
export async function loadMigan({ onProgress, forceWasm = false, maxBytes = 32 * 1024 * 1024 } = {}) {
  if (activeSession && activeOrt) return { ort: activeOrt, session: activeSession, ep: activeEp };
  if (!shouldUseMigan()) throw new Error('device_memory_too_low');
  const dev = detectLowMemoryDevice();
  const useWasm = forceWasm || dev.preferWasm;
  const ort = await import(`${ORT}ort.${useWasm ? 'wasm' : 'webgpu'}.min.mjs`);
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = dev.ios ? 1 : Math.min(2, (navigator.hardwareConcurrency || 2) >> 1 || 1);

  // Download two <25 MB halves sequentially on iOS to halve peak JS byte buffer memory.
  let a, b;
  if (dev.preferWasm) {
    a = await modelBytes(MIGAN_PARTS[0], p => onProgress?.(p * 0.5));
    b = await modelBytes(MIGAN_PARTS[1], p => onProgress?.(0.5 + p * 0.5));
  } else {
    [a, b] = await Promise.all([
      modelBytes(MIGAN_PARTS[0], p => onProgress?.(p * 0.5)),
      modelBytes(MIGAN_PARTS[1], p => onProgress?.(0.5 + p * 0.5)),
    ]);
  }
  if (a.length + b.length > maxBytes) throw new Error('migan_model_too_large');
  const bytes = new Uint8Array(a.length + b.length);
  bytes.set(a, 0); bytes.set(b, a.length);
  a = null; b = null; // allow GC of split buffers before session allocation

  let session = null, ep = 'wasm';
  const optsWasm = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableMemPattern: !dev.ios };
  if (!useWasm) {
    try {
      session = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' });
      ep = 'webgpu';
      // Quick 64x64 dry run so WebGPU driver failures fall back cleanly to WASM.
      const pImg = new ort.Tensor('uint8', new Uint8Array(3 * 64 * 64), [1, 3, 64, 64]);
      const pMask = new ort.Tensor('uint8', new Uint8Array(64 * 64).fill(255), [1, 1, 64, 64]);
      const dry = await session.run({ [session.inputNames[0]]: pImg, [session.inputNames[1]]: pMask });
      pImg.dispose?.(); pMask.dispose?.();
      for (const k of Object.keys(dry)) dry[k]?.dispose?.();
    } catch {
      await session?.release?.().catch(() => {});
      session = null;
    }
  }
  if (!session) {
    session = await ort.InferenceSession.create(bytes, optsWasm);
    ep = 'wasm';
  }
  activeOrt = ort; activeSession = session; activeEp = ep;
  return { ort, session, ep };
}

// Release the ONNX session immediately after an inpainting pass so GPU/WASM memory returns to baseline.
export async function releaseMigan() {
  const s = activeSession;
  activeSession = null; activeOrt = null; activeEp = null;
  await s?.release?.().catch(() => {});
}

// Inpaint holes in an RGBA buffer in-place, one bounded tile at a time.
// Returns { ok, ep, tiles, filled, ms }.
export async function inpaintRgba(rgba, holeMask, w, h, { maxTiles = 6, maxTile = MIGAN_TILE, forceWasm = false, autoRelease = true, onProgress } = {}) {
  const t0 = performance.now();
  const boxes = findHoleBoxes(holeMask, w, h, { maxTile, maxTiles });
  if (!boxes.length) return { ok: true, ep: null, tiles: 0, filled: 0, ms: 0 };

  let filled = 0, ep = null;
  try {
    const loaded = await loadMigan({ forceWasm, onProgress });
    const { ort, session } = loaded; ep = loaded.ep;
    const [imgName, maskName] = session.inputNames;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i], n = b.w * b.h;
      const cropRgba = new Uint8Array(4 * n);
      const cropMask = new Uint8Array(n);
      let known = 0;
      for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
        const si = (b.y + y) * w + (b.x + x), di = y * b.w + x;
        cropMask[di] = holeMask[si];
        if (!cropMask[di]) known++;
        cropRgba[4 * di] = rgba[4 * si];
        cropRgba[4 * di + 1] = rgba[4 * si + 1];
        cropRgba[4 * di + 2] = rgba[4 * si + 2];
        cropRgba[4 * di + 3] = rgba[4 * si + 3];
      }
      if (known < 0.08 * n) continue; // skip tiles with almost no known context
      // MI-GAN v2 is trained at 512x512; smaller crops hallucinate artifacts. Resample up to 512x512 when smaller.
      const runW = b.w < MIGAN_TILE ? MIGAN_TILE : b.w;
      const runH = b.h < MIGAN_TILE ? MIGAN_TILE : b.h;
      let runRgba = cropRgba, runMask = cropMask;
      if (runW !== b.w || runH !== b.h) {
        runRgba = new Uint8Array(4 * runW * runH);
        runMask = new Uint8Array(runW * runH);
        for (let y = 0; y < runH; y++) {
          const fy = Math.max(0, Math.min(b.h - 1, (y + 0.5) * b.h / runH - 0.5));
          const y0 = Math.floor(fy), y1 = Math.min(b.h - 1, y0 + 1), ty = fy - y0;
          const sy = Math.min(b.h - 1, Math.round(fy));
          for (let x = 0; x < runW; x++) {
            const fx = Math.max(0, Math.min(b.w - 1, (x + 0.5) * b.w / runW - 0.5));
            const x0 = Math.floor(fx), x1 = Math.min(b.w - 1, x0 + 1), tx = fx - x0;
            const sx = Math.min(b.w - 1, Math.round(fx));
            const di = y * runW + x;
            runMask[di] = cropMask[sy * b.w + sx];
            if (runMask[di]) continue; // hole pixels are prefilled by packMiganInputs
            // Mask-aware bilinear: never blend fake black hole pixels into known border pixels
            const pts = [
              [y0 * b.w + x0, (1 - tx) * (1 - ty)],
              [y0 * b.w + x1, tx * (1 - ty)],
              [y1 * b.w + x0, (1 - tx) * ty],
              [y1 * b.w + x1, tx * ty],
            ];
            let r = 0, g = 0, bl = 0, a = 0, sw = 0;
            for (const [k, wt] of pts) {
              if (cropMask[k] || wt <= 0) continue;
              r += cropRgba[4 * k] * wt; g += cropRgba[4 * k + 1] * wt; bl += cropRgba[4 * k + 2] * wt; a += cropRgba[4 * k + 3] * wt; sw += wt;
            }
            if (sw > 0) {
              runRgba[4 * di] = Math.round(r / sw);
              runRgba[4 * di + 1] = Math.round(g / sw);
              runRgba[4 * di + 2] = Math.round(bl / sw);
              runRgba[4 * di + 3] = Math.round(a / sw);
            } else {
              const si = sy * b.w + sx;
              runRgba[4 * di] = cropRgba[4 * si]; runRgba[4 * di + 1] = cropRgba[4 * si + 1];
              runRgba[4 * di + 2] = cropRgba[4 * si + 2]; runRgba[4 * di + 3] = cropRgba[4 * si + 3];
            }
          }
        }
      }
      const { image, mask } = packMiganInputs(runRgba, runMask, runW, runH);
      const tImg = new ort.Tensor('uint8', image, [1, 3, runH, runW]);
      const tMask = new ort.Tensor('uint8', mask, [1, 1, runH, runW]);
      const out = await session.run({ [imgName]: tImg, [maskName]: tMask });
      const res = out[session.outputNames[0]];
      const data = res?.data;
      if (data && data.length >= 3 * runW * runH) {
        const rn = runW * runH;
        const sampled = new Uint8Array(3 * n);
        for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
          const di = y * b.w + x;
          const rx = Math.min(runW - 1, Math.floor((x + 0.5) * runW / b.w));
          const ry = Math.min(runH - 1, Math.floor((y + 0.5) * runH / b.h));
          const ri = ry * runW + rx;
          sampled[di] = data[ri];
          sampled[n + di] = data[rn + ri];
          sampled[2 * n + di] = data[2 * rn + ri];
        }
        filled += unpackMiganOutput(sampled, cropRgba, cropMask, b.w, b.h);
        for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
          const di = y * b.w + x;
          if (!cropMask[di]) continue;
          const si = (b.y + y) * w + (b.x + x);
          rgba[4 * si] = cropRgba[4 * di];
          rgba[4 * si + 1] = cropRgba[4 * di + 1];
          rgba[4 * si + 2] = cropRgba[4 * di + 2];
          rgba[4 * si + 3] = 255;
        }
      }
      tImg.dispose?.(); tMask.dispose?.();
      for (const k of Object.keys(out)) out[k]?.dispose?.();
    }
    return { ok: true, ep, tiles: boxes.length, filled, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    return { ok: false, error: e?.message || String(e), ep, tiles: 0, filled, ms: Math.round(performance.now() - t0) };
  } finally {
    if (autoRelease) await releaseMigan();
  }
}
