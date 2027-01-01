// Turns a video (or a set of photos) into JPEG frames on the phone, so only the frames travel, not a 300 MB video.
const MAX_SIDE = 1600, QUALITY = 0.88;
// max 240 since 2026-12-03 (was 150): a 59 s video with a 22 s walk-around kept 64 frames of the walk at 150 and 79
// at 240, and the face went from 27.85 to 29.26 dB on the Mac's held-out frames (more views of a face, sharper face).
export const LIMITS = { min: 20, max: 240, minSeconds: 6, maxSeconds: 180, roomSeconds: 480 }; // a house walked round twice, then across, runs to 4-5 minutes
// Rooms on computers: about 10 a second (2026-12-19). room_living.mov turns about one frame-width a second; placed by depth
// (js/roomsolve.js), 10 a second against 5 took the splat from 20.0 to 23.0 dB on frames it never trained on, and the
// camera's height from wandering 4.5 m to 1.6 m. 400 frames spaced by motion did no better than 5 a second (20.2 dB).
export const ROOM_FRAMES = 1200; // was 840: a 4.7-minute house walk got one frame per 0.35 s and 29% of them lost the one before (2026-12-19)

// About 2.5 frames a second, 30 to 150 in all: enough overlap for COLMAP, few enough to send fast on cellular.
export const frameCount = seconds => Math.max(30, Math.min(LIMITS.max, Math.round(seconds * 2.5)));

function toJpeg(src, w, h) {
  const s = Math.min(1, MAX_SIDE / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not read that frame.'))), 'image/jpeg', QUALITY));
}

export async function openVideo(file, room = false) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.src = URL.createObjectURL(file);
  await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error("This video can't be opened here. Try recording a new one.")); });
  // iOS Safari only decodes frames for seeking after the video has played once.
  try { await v.play(); v.pause(); } catch {}
  const d = v.duration;
  if (!isFinite(d) || d < LIMITS.minSeconds) throw new Error(`That video is ${Math.round(d || 0)} seconds. Film for at least 20 seconds, walking all the way around.`);
  if (room && d > LIMITS.roomSeconds) throw new Error('That video is over 8 minutes. Trim it, or film the rooms one at a time.');
  if (!room && d > LIMITS.maxSeconds) throw new Error('That video is over 3 minutes. Trim it to the part where you walk around the subject.');
  return { video: v, file, count: frameCount(d), duration: d, close: () => URL.revokeObjectURL(v.src) };
}

const seek = (v, t) => new Promise(res => {
  const done = () => { clearTimeout(timer); res(); };
  const timer = setTimeout(done, 4000); // a stuck seek shouldn't stall the whole send
  v.addEventListener('seeked', done, { once: true });
  v.currentTime = t;
});

export async function* videoFrames({ video, count, duration, file }) {
  const hlg = file && await isHlg(file);
  let look;
  if (hlg) { // metered on six frames spread through the video (hdr.js meterLook)
    const some = [];
    for (let i = 0; i < 6; i++) { await seek(video, (i + 0.5) * duration / 6); some.push(await toJpeg(video, video.videoWidth, video.videoHeight)); }
    look = await meterLook(some);
  }
  for (let i = 0; i < count; i++) {
    await seek(video, Math.min(duration - 0.05, (i + 0.5) * duration / count));
    const jpg = await toJpeg(video, video.videoWidth, video.videoHeight);
    yield hlg ? undoChromeHlg(jpg, QUALITY, look) : jpg;
  }
}

// Picks frames by sharpness and camera motion instead of evenly (Splat.js's picker, MIT, vendored): it scores every
// frame, then keeps the sharpest one each time the camera has moved about a tenth of the frame, so fast stretches
// get more frames and blurry ones are skipped. On the benchmark videos (test/BENCHMARK.md) the camera solve placed
// 99% / 64% / 57% of frames (steady / shaky / dark) against 21% / 18% / 0% for the even sampling above.
// Frames come out at the video's own size, so they're re-saved at MAX_SIDE like every other frame here.
//
// iPhones film HDR (HLG) by default. Safari's WebCodecs path draws those frames washed out to white (Splat 2 on
// 2026-11-30: white thumbnail, 6 of 73 frames placed), while a <video> element tone-maps them properly. So the picked
// frames are checked, and if they look blank the video is scanned again through a <video> element. If that fails
// too, the caller falls back to the even sampler above, which also reads through a <video> element.
const SPLATJS_VIDEO = '/vendor/splatjs-a84620c/io/video.js';
import { deblurPicks } from './deblur.js?v=3';
import { tonemapsHlg, isHlg, videoTransfer, madeByIos, undoChromeHlg, meterLook } from './hdr.js?v=7';

// Brightness of a frame, shrunk to 32x32: [mean, spread], 0-255. (Shrunk by drawImage: Safari has no
// createImageBitmap resize options, and an earlier version that used them called every iPhone frame blank.)
async function tone(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, 32, 32); bmp.close();
  const d = g.getImageData(0, 0, 32, 32).data; let s = 0, s2 = 0;
  for (let i = 0; i < d.length; i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; s += y; s2 += y * y; }
  const n = d.length / 4, mean = s / n;
  return [mean, Math.sqrt(Math.max(0, s2 / n - mean * mean))];
}
export const looksBlank = ([mean, spread]) => spread < 6 || mean > 232 || mean < 8;
// Blank when most of five frames spread through the take are. A frame that can't be measured doesn't count either way.
async function framesLookBlank(frames) {
  const probe = [0.1, 0.3, 0.5, 0.7, 0.9].map(f => frames[Math.floor(f * (frames.length - 1))]);
  const tones = (await Promise.all(probe.map(f => tone(f.source).catch(() => null)))).filter(Boolean);
  const bad = tones.filter(looksBlank).length;
  return { blank: tones.length >= 3 && bad * 2 > tones.length, tones: tones.map(t => t.map(Math.round).join('/')).join(' ') };
}

// Returns the frames plus `how`: a short note on what was used, kept with the splat so a failure can be traced.
// The picker keeps a frame at least every 0.25 s whatever the cap (a 33 s iPhone video gave 147 frames with a cap of
// 80), so for a cap that matters the longest gap is stretched to fit the video: 33 s into 80 frames is one per 0.5 s.
export async function pickSharpFrames(file, onProgress, maxFrames = LIMITS.max, seconds = 0, room = false) {
  const { extractSharpFrames } = await import(SPLATJS_VIDEO);
  // rooms: at least 8 a second (ROOM_FRAMES) where that fits; a longer room video stretches the gap to fit the cap, or every pick
// is forced and the cap thins them blindly, every third frame whatever moved (a 4.7-minute walk, 2026-12-19)
const maxGapSec = room ? Math.max(0.12, seconds * 1.1 / maxFrames) : Math.max(0.25, seconds * 1.2 / maxFrames);
  let blur = '';
  // Second motion-blur pass (deblur.js): a blurry pick is swapped for a sharp frame within 0.4 s, or dropped if it's badly smeared.
  // For room videos already at or under maxFrames (e.g. pre-sampled ~4 fps walks), keep every frame so multi-pass room solves don't lose anchors.
  const review = ({ frames, picks }) => { const d = deblurPicks(frames, picks, { minFrames: LIMITS.min, ...(room && { floor: 0 }) }); blur = `, blur: ${Math.round(d.before * 100)}% of picks, ${d.swapped} swapped, ${d.dropped} dropped`; const keepAll = localStorage.getItem('splatlet.everyframe') === '1' || (room && frames.length <= maxFrames); return { picks: keepAll ? frames.map((_, i) => i) : d.picks }; };
  const opts = { maxFrames, minFrames: LIMITS.min, jpegQuality: 0.92, onProgress, maxGapSec, minGapSec: room ? 0.08 : Math.min(0.15, maxGapSec), review };
  let r = await extractSharpFrames(file, opts), how = `sharp ${r.engine}`;
  let check = r.frames.length ? await framesLookBlank(r.frames) : { blank: false };
  if (check.blank) {
    console.warn(`picked frames look blank (${r.engine}: ${check.tones}); scanning again through a <video> element`);
    how += ` looked blank (${check.tones}), then`;
    r = await extractSharpFrames(file, { ...opts, engine: 'element' });
    how += ` sharp ${r.engine}`;
    check = r.frames.length ? await framesLookBlank(r.frames) : { blank: false };
    if (check.blank) throw new Error(`${how} looked blank too (${check.tones})`);
  }
  const transfer = await videoTransfer(file), hlg = transfer === 'hlg'; // HDR (HLG) frames made into the SDR picture they show, on every browser (hdr.js)
  // iOS: a video picked from Photos is made SDR by iOS first (no HLG here); its colour is evened the same way (hdr.js sdrLookFrom)
  const iosSdr = !hlg && transfer !== 'pq' && localStorage.getItem('splatlet.iossdr') !== '0' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || await madeByIos(file));
  const look = hlg || iosSdr ? await meterLook(r.frames.filter((_, i) => i % Math.max(1, Math.floor(r.frames.length / 8)) === 0).map(f => f.source), hlg ? undefined : 'sdr') : null; // the video's exposure and warmth (hdr.js meterLook)
  if (hlg) how += `, HLG to SDR (light x${look.exp}, colour ${look.wb.join('/')}, shadows +${look.lift || 0})`; else if (iosSdr) how += `, iOS SDR evened (colour ${look.wb.join('/')}, blacks neutral)`; else if (transfer === 'pq') how += ', HDR10 (PQ) as the browser draws it';
  if (r.frames.length < LIMITS.min) throw new Error(`Only ${r.frames.length} sharp frames in that video. Film again, more slowly, walking all the way around.`);
  const { border, interlaced } = await detectVideoTraits(r.frames.filter((_, i) => i % Math.max(1, Math.floor(r.frames.length / 8)) === 0).map(f => f.source));
  const cropNote = (border ? `, cropped ${r.videoW}x${r.videoH} -> ${border.w}x${border.h}` : '') + (interlaced ? ', deinterlaced' : '');
  return {
    count: r.frames.length,
    how: `${how}, ${r.wanted > r.frames.length ? `${r.wanted - r.frames.length} picks lost by the decoder, ` : ''}${r.frames.length} of ${r.sampled} frames, ${r.videoW}x${r.videoH}${cropNote}${blur}`,
    frames: (async function* () {
      for (const f of r.frames) {
        // The picker's own JPEG goes as it is: saving it again at 1600 px placed 23 of 74 frames of a person video against
        // 53 for the originals (2026-11-30). Only frames bigger than 1080p (4K video) are made smaller to send, or if
        // a static black border (VHS / letterbox) or interlacing was found.
        if (hlg) f.source = await undoChromeHlg(f.source, 0.92, look); else if (iosSdr) f.source = await undoChromeHlg(f.source, 0.92, look, 'sdr');
        if (!border && !interlaced && Math.max(r.videoW, r.videoH) <= 1920) { yield f.source; f.source = null; continue; }
        const bmp = await createImageBitmap(f.source);
        try {
          if (border || interlaced) {
            const bx = border?.x || 0, by = border?.y || 0, bw = border?.w || bmp.width, bh = border?.h || bmp.height;
            const s = Math.min(1, MAX_SIDE / Math.max(bw, bh)), c = document.createElement('canvas');
            c.width = Math.round(bw * s) & ~1; c.height = Math.round(bh * s) & ~1;
            const g = c.getContext('2d', { willReadFrequently: interlaced });
            if (interlaced && c.height === bh) {
              // Deinterlace at native row spacing before scaling/cropping horizontally
              const tmp = document.createElement('canvas'); tmp.width = bw; tmp.height = bh;
              const tg = tmp.getContext('2d', { willReadFrequently: true });
              tg.drawImage(bmp, bx, by, bw, bh, 0, 0, bw, bh);
              const id = tg.getImageData(0, 0, bw, bh); deinterlace(id.data, bw, bh); tg.putImageData(id, 0, 0);
              g.drawImage(tmp, 0, 0, bw, bh, 0, 0, c.width, c.height);
            } else {
              g.drawImage(bmp, bx, by, bw, bh, 0, 0, c.width, c.height);
              if (interlaced) { const id = g.getImageData(0, 0, c.width, c.height); deinterlace(id.data, c.width, c.height); g.putImageData(id, 0, 0); }
            }
            yield await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not crop frame.'))), 'image/jpeg', 0.96));
          } else {
            yield await toJpeg(bmp, bmp.width, bmp.height);
          }
        } finally { bmp.close(); f.source = null; }
      }
    })(),
  };
}

// Detect static black borders (e.g. VHS overscan bars, pillarbox/letterbox) present across all sampled frames.
// Pure helper exported for tests: given an array of { w, h, data } RGBA frames, returns { x, y, w, h } or null.
export function findBlackBorders(samples) {
  if (!samples?.length) return null;
  const { w, h } = samples[0], maxX = Math.floor(w * 0.14), maxY = Math.floor(h * 0.14);
  const darkCol = x => samples.every(({ data }) => {
    let sum = 0, mx = 0;
    for (let y = 0; y < h; y += 2) { const i = (y * w + x) * 4, v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; sum += v; if (v > mx) mx = v; }
    return (sum / Math.ceil(h / 2)) < 20 && mx < 48;
  });
  const darkRow = y => samples.every(({ data }) => {
    let sum = 0, mx = 0;
    for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4, v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; sum += v; if (v > mx) mx = v; }
    return (sum / Math.ceil(w / 2)) < 20 && mx < 48;
  });
  let l = 0, r = 0, t = 0, b = 0;
  while (l < maxX && darkCol(l)) l++;
  while (r < maxX && darkCol(w - 1 - r)) r++;
  while (t < maxY && darkRow(t)) t++;
  while (b < maxY && darkRow(h - 1 - b)) b++;
  if (l < 2 && r < 2 && t < 2 && b < 2) return null;
  const cw = (w - l - r) & ~1, ch = (h - t - b) & ~1;
  if (cw < 0.72 * w || ch < 0.72 * h) return null;
  return { x: l, y: t, w: cw, h: ch };
}

// Detect 480i/1080i interlaced combing across sampled frames (returns true only when alternating scanlines comb).
export function isInterlaced(samples) {
  if (!samples?.length) return false;
  let combed = 0;
  for (const { w, h, data } of samples) {
    if (h < 16 || w < 16) continue;
    let sumComb = 0, sumStep2 = 0, active = 0, total = 0;
    const lum = (x, y) => { const i = (y * w + x) * 4; return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; };
    for (let y = 1; y < h - 1; y += 2) {
      for (let x = 2; x < w - 2; x += 2) {
        total++;
        const a = lum(x, y - 1), b = lum(x, y), c = lum(x, y + 1);
        const comb = Math.abs(2 * b - a - c);
        if (comb <= 12) continue;
        active++; sumComb += comb; sumStep2 += Math.abs(c - a);
      }
    }
    if (active >= 0.005 * total && sumComb / (sumStep2 + 1) > 1.10) combed++;
  }
  return combed * 2 >= samples.length;
}

// Blend odd scanlines with their even-field neighbors to remove interlaced comb teeth.
export function deinterlace(data, w, h) {
  const row = w * 4;
  for (let y = 1; y < h - 1; y += 2) {
    const p = (y - 1) * row, o = y * row, n = (y + 1) * row;
    for (let i = 0; i < row; i++) data[o + i] = (data[p + i] + data[n + i] + 1) >> 1;
  }
  if (h >= 2 && h % 2 === 0) {
    const p = (h - 2) * row, o = (h - 1) * row;
    for (let i = 0; i < row; i++) data[o + i] = data[p + i];
  }
}

async function detectVideoTraits(blobs) {
  try {
    const samples = [];
    for (const blob of blobs) {
      const bmp = await createImageBitmap(blob), c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close();
      samples.push({ w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data });
    }
    return { border: findBlackBorders(samples), interlaced: isInterlaced(samples) };
  } catch { return { border: null, interlaced: false }; }
}
