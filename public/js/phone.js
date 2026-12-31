// Makes a splat on this phone instead of the Mac: Splat.js (MIT, vendored) solves where each frame was taken and trains
// the splat on WebGPU, in this tab. The result is packed into a compressed .ply and uploaded, so the splat page, the
// share link and the list work exactly as they do for splats made on the Mac.
// Settings are the lab's (public/lab/lab.js), measured on an iPhone and on the benchmark videos (test/BENCHMARK.md).
const SPLATJS = '/vendor/splatjs-a84620c/index.js?v=1';
import { hold } from './wake.js?v=5';
import { walkSpan } from './walk.js?v=6';
const ASIOS = globalThis.localStorage?.getItem('splatlet.asios') === '1'; // tests: Safari on a Mac takes the iPhone path (same WebKit WebGPU)
export const PHONE = ASIOS || /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// Splat versions, matching the Mac's presets (mac/pipeline.mjs) by name. On an iPhone they differ in training steps and
// training size; the splat ceiling and degree-1 colour stay, since iOS closes the tab for memory before the GPU runs out.
// localStorage 'splatlet.iters' shortens any of them, for testing.
// Since 2026-12-01 they differ in training size only. A phone places 45-55 frames on a walk, and with good cameras more
// steps or more splats only fit those frames tighter: on the pink shoe stamp scored 28.4 dB, chisel's old 15,000 steps
// 27.1, 7,000 steps at 960 px 28.2 (graded at 960, so more detail), 10,000 at 960 28.3. (Was chisel 15,000 / 720 and
// forge 20,000 / 960.) Forge at 1200 px was tried on an iPhone the same day: iOS closed the tab for memory while the
// frames were loading, twice, before the cameras were placed. So forge is chisel on a phone for now; on the Mac it
// still trains longer and without a splat cap (mac/pipeline.mjs).
// Forge removed 2026-12-05: on a phone it was chisel (1200 px ran out of memory), and on a computer it scored the same as
// chisel on frames held out of training (Gabe outside: 23.94 against 24.00 dB) in 2.5 more minutes with the same
// splats; flat splats, tried as a reason to keep it for 3D models, didn't make models smoother. Splats sent as forge
// (an older page, the Mac route) are made as chisel here (versionHere).
export const versionHere = v => (v === 'forge' ? 'chisel' : v);
export const VERSIONS = {
  stamp: { iters: 7000, dim: 720 },
  chisel: { iters: 7000, dim: 960 },
};
export const dimOf = v => v.dim;
export const DEFAULT_VERSION = 'stamp';

// The same versions on a computer (a device opened with a splat's link, or splatify opened on a computer): no phone
// memory limit, so full colour and larger training sizes. On a computer size is what pays (pink shoe, the Mac's walk
// frames, Chrome on an M5, 2026-12-01): 7,000 steps at 960 px 28.0 dB, at 1280 30.3, 12,000 at 1280 30.0 (more steps
// overfit here too), 10,000 at 1600 30.5 (graded at 1600). Aimed at the Mac's three versions (Brush, mac/pipeline.mjs).
// Chisel takes 12,000 steps like the Mac's since 2026-12-03: a person's video through the whole app route, scored on
// the frames the Mac held out, 27.97 dB at 7,000 and 29.43 at 12,000 (face 26.83 -> 27.35; TTTW chisel 28.16).
export const COMPUTER = {
  stamp: { iters: 7000, dim: 960, maxSplats: 600000 },
  chisel: { iters: 20000, dim: 1280, maxSplats: 900000 },
};
// Training steps a second at each size, measured in Chrome on an Apple M5 (same runs): a gaming PC is faster, an older
// laptop slower. Fetching the frames and placing the cameras take about six minutes (COLMAP in the browser, twice:
// js/colmap.js; a person's 59 s video, chisel, was ready in 8.0 minutes on an M5, 2026-12-02).
// 1280: 28 since the face settings (more splats, 2026-12-03): chisel through the real app took 17.5-18 min for Nick and
// Gabe, 28 for Thomas (more frames to place).
const COMPUTER_SPEED = { 960: 62, 1280: 28, 1600: 20 }; // 1600: 29 before, scaled as 1280 was (not yet measured)
export function computerMinutes(version) {
  const v = COMPUTER[versionHere(version)] || COMPUTER[DEFAULT_VERSION];
  return Math.max(1, Math.round((360 + v.iters / (COMPUTER_SPEED[v.dim] || 40) + 20) / 60));
}

// Minutes a version takes on this phone: placing the cameras plus training plus packing. Starts from the one iPhone
// timing measured (stamp: about 10 minutes, about 3 of them placing cameras), then uses this phone's own times from its
// earlier splats. Training speed scales with the training size's pixel count.
export function phoneMinutes(version) {
  const v = VERSIONS[versionHere(version)] || VERSIONS[DEFAULT_VERSION];
  const solve = +localStorage.getItem('splatlet.solveSec') || 180;
  const base = +localStorage.getItem('splatlet.speed.720') || 16.7;
  const dim = dimOf(v), ips = +localStorage.getItem(`splatlet.speed.${dim}`) || base * (720 / dim) ** 2;
  return Math.max(1, Math.round((solve + v.iters / ips + 30) / 60));
}
const learn = (key, value) => { const old = +localStorage.getItem(key); localStorage.setItem(key, String(old ? old * 0.5 + value * 0.5 : value)); };
// A computer reads every frame sent (at most 240): COLMAP measures the lens on COLMAP_PROBE of them spread over the
// video, then places at most COLMAP_MAX of the walk around (its mapping in the browser grows fast with the count: 57
// frames 85 s, 120 frames 284 s on an M5). Thinning to 120 first left a person's 22 s walk 34 frames, and COLMAP placed
// 17 (2026-12-02); the Mac's walk was 57 of 150. COLMAP_MAX 150 since 2026-12-03 (was 80): with 240 frames picked the
// walk had 79, and a cap of 80 would have cut the extra views of the face that lifted it 1.4 dB.
export const COLMAP_PROBE = 60, COLMAP_MAX = 150, ROOM_COLMAP_MAX = 1250; // a room has walls, ceiling and floor to cover, not one subject
// Phones find COLMAP's features at half size with 2 workers: Safari doesn't say how much memory it has, so colmap-wasm
// took 8 GB and ran 5 workers on full 1600 px frames, a few hundred MB each, and the iPhone killed the tab (2026-12-03).
const IOS = ASIOS || /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iOS Safari: CPU matching and one camera solve (colmap.js)
export const PHONE_SIFT = { workers: 2, maxImageSize: 800, maxKeypoints: 2500, ...(IOS ? { window: 8, scout: 500, across: 4 } : {}) }; // iOS matches on the CPU (colmap.js): scout keeps it to a few minutes // maxKeypoints: the largest 2500 a frame (colmap.js): the owner's iPhone lost the tab in matching and mapping with all of them (2026-12-21)
// the robust loss's threshold (see the trainer options); localStorage splatlet.robust overrides it for tests (0 = off)
// the trainer's pull toward round splats (Splat.js anisoReg); localStorage splatlet.aniso overrides it for tests
const ANISO = () => { const v = globalThis.localStorage?.getItem('splatlet.aniso'); return v != null && Number.isFinite(Number(v)) ? Number(v) : null; };
// the trainer's pull toward flat splats lying on surfaces (Splat.js flatReg, splatify 2026-12-05); localStorage splatlet.flat for tests
const FLAT = () => { const v = globalThis.localStorage?.getItem('splatlet.flat'); return v != null && Number.isFinite(Number(v)) ? Number(v) : null; };
// the head agreement cull (Splat.js session headCull, splatify 2026-12-06); localStorage splatlet.ghost = its dB margin for tests
// "head free" (splatify 2026-12-06): the head learnt from its crops alone, each crop's pose free to follow a head that
// turned (Splat.js camOptOnly 'crop' + trainer headMask). People turn their heads to follow the phone, and the splat drew
// both heads, one faded (Gabe's ghost profile); with it his, Nick's and the user's faces came out single. On wherever
// head crops are made (computers); localStorage splatlet.headfree = 0 turns it off for tests.
// Phones too since 2026-12-22, with a close-up from every frame, not 8. With 8 (one every 45°) the head had nothing to hold it
// in between: no face, or a fin on the forehead and a hole at the ear (the owner's Splats 20-22, 26; the same in Chrome).
// Learnt from the whole frames instead, a turning head came out as two. His hoodie video on the phone route, how well the
// splat's face agrees with his photo: 0.76 with 8, 0.67 with every close-up but the head not followed, 0.97 followed.
const HEADFREE = () => globalThis.localStorage?.getItem('splatlet.headfree') !== '0';
const HEAD_MIN = 24; // fewer close-ups than this can't hold a head up on their own: the whole frames keep it
// Head close-ups a phone trains on: every frame's; splatlet.crops = a number, for tests
const PHONE_CROPS = () => +globalThis.localStorage?.getItem('splatlet.crops') || true;
const GHOST = () => { const v = globalThis.localStorage?.getItem('splatlet.ghost'); return v != null && Number.isFinite(Number(v)) ? Number(v) : null; };
// Whether a subject moved enough between laps to learn it from one (js/moved.js movement). Off until measured on real videos.
const MOVED = () => false;
// any trainer option for a test run: localStorage splatlet.trainer = JSON, e.g. {"shDeg":1}
const TRAINER = () => { try { return JSON.parse(globalThis.localStorage?.getItem('splatlet.trainer')) || {}; } catch { return {}; } };
// and any session option (refineEvery, initTarget...): localStorage splatlet.session = JSON
const SESSION = () => { try { return JSON.parse(globalThis.localStorage?.getItem('splatlet.session')) || {}; } catch { return {}; } };
// One frame from each of n even runs of neighbours: the sharpest (head.js sharpness over the whole frame); neighbours see much the same,
// so the sharpest is the least shaken, not the busiest.
async function sharpestOf(files, n) {
  const { sharpness } = await import('./head.js?v=25'), b = await createImageBitmap(files[0]), w = { x0: 0, y0: 0, w: b.width, h: b.height }; b.close();
  const keep = [];
  for (let k = 0; k < n; k++) { const lo = Math.floor(k * files.length / n), hi = Math.max(lo + 1, Math.floor((k + 1) * files.length / n)); let best = lo, bs = -1; for (let i = lo; i < hi; i++) { const v = await sharpness(files[i], w).catch(() => 0); if (v > bs) { bs = v; best = i; } } keep.push(best); }
  return keep;
}
// Metric depth (js/depth.js) for each file that has a camera, with k: its scale to the scene's units, from the points matched in it (`v`; it
// went by every point in front of the camera until 2026-12-25, most of them in the rooms behind the wall: a frame 2 m from a wall came out 1.4x
// too deep, the most then allowed, and taught that wall to be see-through). The set's median where a frame has under 20. Map(name -> { d, w, h, k }).
async function sceneDepths(files, cams, points, onProgress = () => {}) {
  const { loadDepth, estimateMetric } = await import('./depth.js?v=3'), model = await loadDepth('metric'), byName = new Map(cams.map(k => [k.name, k])), out = new Map(), seen = new Map(); for (const p of points) for (const n of p.v || []) { if (!seen.has(n)) seen.set(n, []); seen.get(n).push(p.X); }
  let i = 0;
  for (const f of files) {
    const c = byName.get(f.name); if (!c) continue;
    const b = await createImageBitmap(f), r = await estimateMetric(model, b), W = b.width, H = b.height; b.close();
    const R = c.R, t = c.t, fx = c.fx, fy = c.fy ?? fx, cx = c.cx ?? W / 2, cy = c.cy ?? H / 2, rat = [];
    for (const X of seen.get(f.name) || []) { const z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2]; if (z <= 0) continue; const u = fx * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0]) / z + cx, v = fy * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1]) / z + cy; if (u < 0 || v < 0 || u >= W || v >= H) continue; const d = r.d[Math.floor(v * r.h / H) * r.w + Math.floor(u * r.w / W)]; if (d > 0) rat.push(z / d); }
    rat.sort((a, b) => a - b); out.set(f.name, { d: r.d, w: r.w, h: r.h, k: rat.length >= 20 ? rat[rat.length >> 1] : 0 });
    if (++i % 20 === 0) onProgress(i, files.length);
  }
  const ks = [...out.values()].map(x => x.k).filter(Boolean).sort((a, b) => a - b), G = ks.length ? ks[ks.length >> 1] : 1; out.scales = `${ks.length} scaled, ${[0.1, 0.9].map(q => (ks[Math.floor(q * ks.length)] / G || 0).toFixed(2)).join(' to ')} of the middle one`;
  for (const x of out.values()) x.k = x.k ? G * Math.min(2.5, Math.max(0.4, x.k / G)) : G;
  return out;
}
// The house's plan and furniture from the frames' depth (js/house.js), kept in view.json for its 3D model; and that depth, which trains the splat, put on its walls and floor.
async function houseOf(c, info, log, see, files, again = false) {
  const has = c.cams.filter(k => c.depths.has(k.name)), seen = new Map(has.map(k => [k.name, []])); for (const p of c.points) for (const n of p.v || []) seen.get(n)?.push(p.X);
  const maps = has.map(k => { const { d, w, h, k: scale } = c.depths.get(k.name), W = k.width ?? k.w, H = k.height ?? k.h, fx = k.fx * w / W, fy = (k.fy ?? k.fx) * h / H; return { R: [...k.R], t: [...k.t], w, h, fx, fy, cx: (k.cx ?? W / 2) * w / W, cy: (k.cy ?? H / 2) * h / H, depth: Float32Array.from(d, v => v * scale), seen: seen.get(k.name), see: see?.get(k.name) }; });
  if (!maps.every(m => m.fx > 0 && m.cx > 0)) throw new Error('a camera without its size');
  if (localStorage.getItem('splatlet.roomdump') === '1') { const head = new TextEncoder().encode(JSON.stringify({ shape: info.shape, maps: maps.map(({ depth, see, ...m }) => ({ ...m, see: see && { ...see, of: [...see.of] } })) })), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Uint32Array.of(head.length), head, new Uint8Array((4 - head.length % 4) % 4), ...maps.map(m => m.depth)])); a.download = 'house.bin'; a.click(); } // for trying js/house.js in Node
  const w = new Worker(new URL('./house-worker.js?v=60', import.meta.url), { type: 'module' });
  try {
    const o = await new Promise((ok, no) => { w.onmessage = e => ok(e.data); w.onerror = e => no(new Error(e.message || 'the worker failed')); w.postMessage({ maps, shape: info.shape, files: again || localStorage.getItem('splatlet.fit') === '0' ? null : has.map(k => files.find(f => f.name === k.name)) }, maps.map(m => m.depth.buffer)); }); for (const l of o.log) if (!/^round/.test(l)) log(`house: ${l}`);
    if (o.moved) { // js/housefit.js: a pass stood somewhere else. Its frames and points go there, and the plan is drawn again
      const { carry } = await import('./housefit.js?v=3'), was = has.map(k => ({ R: [...k.R], t: [...k.t] })), at = new Map(has.map((k, i) => [k.name, i])), num = n => +/\d+/.exec(n), near = n => at.get(n) ?? has.reduce((b, k, i) => (Math.abs(num(k.name) - num(n)) < Math.abs(num(has[b].name) - num(n)) ? i : b), 0) /* a depth point's frame needn't be one that trains */, off = o.moved.map((q, i) => q.t.some((v, j) => Math.abs(v - was[i].t[j]) > 1e-9)); for (const p of [...c.points, ...(c.seeds || [])]) { const ids = p.v ? p.v.map(n => at.get(n)).filter(i => i != null) : p.of ? [near(p.of)] : []; if (ids.some(i => off[i])) p.X = carry(p.X, ids, was, o.moved); }
      has.forEach((k, i) => { if (off[i]) { k.R = o.moved[i].R; k.t = o.moved[i].t; } }); w.terminate(); return await houseOf(c, info, log, see, files, true); }
    if (o.shape) { info.shape = o.shape; info.air = o.air; has.forEach((k, i) => { const x = c.depths.get(k.name); x.d = o.depths[i].map(v => v / x.k); }); if (o.bad?.length && localStorage.getItem('splatlet.misplaced') !== '0') { info.bad = o.bad.map(i => has[i].name); /* js/misplaced.js */
      const { leftover } = await import('./misplaced.js?v=5'), M = maps.map((m, i) => ({ ...m, depth: o.depths[i] })), left = leftover(M.filter((_, i) => !o.bad.includes(i)), M.filter((_, i) => o.bad.includes(i)), o.shape), was = c.points.length + (c.seeds?.length || 0); c.points = c.points.filter(p => !left(p.X)); c.seeds &&= c.seeds.filter(p => !left(p.X)); log(`house: ${was - c.points.length - (c.seeds?.length || 0)} of ${was} starting points behind its walls only those frames show: dropped`); }
    if (localStorage.getItem('splatlet.misplaced') !== '0') { const { adrift } = await import('./misplaced.js?v=5'), L = adrift(maps.map(m => m.seen.length)); if (L.length) { info.adrift = L.map(i => has[i].name); log(`house: ${L.length} of ${maps.length} frames placed on under 40 points: they teach nothing`); } }
    const L = await keepPhotos().catch(e => log(`house: its frames not kept: ${e.message}`)); if (L) await modelViews(L).catch(e => log(`house: ${e.message}`)); }
    // up to 240 of the frames, small, for its 3D model's colours (js/housepaint.js)
    async function keepPhotos() {
      const { packPhotos, PHOTOS } = await import('./housepaint.js?v=18'), use = maps.map((_, i) => i).filter(i => !info.bad?.includes(has[i].name)), n = Math.min(PHOTOS, use.length), L = [];
      for (let k = 0; k < n; k++) { const i = use[Math.round(k * (use.length - 1) / Math.max(1, n - 1))], m = maps[i], f = files.find(f => f.name === has[i].name); if (!f) continue; const b = await createImageBitmap(f), s = Math.min(1, 1280 / Math.max(b.width, b.height)), g = new OffscreenCanvas(Math.round(b.width * s), Math.round(b.height * s)); const q = g.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(b, 0, 0, g.width, g.height); b.close();
        L.push({ i, R: m.R, t: m.t, fx: m.fx / m.w, fy: m.fy / m.h, cx: m.cx / m.w, cy: m.cy / m.h, depth: o.depths[i], dw: m.w, dh: m.h, jpeg: new Uint8Array(await (await g.convertToBlob({ type: 'image/jpeg', quality: 0.75 })).arrayBuffer()) }); }
      info.photos = packPhotos(L, info.shape.house.u); log(`house: ${L.length} frames kept for its 3D model, ${(info.photos.length / 1e6).toFixed(1)} MB`); return L;
    }
    // its stairs put right with those photos, and views drawn from its model for the splat to learn from (js/scaffold-worker.js)
    async function modelViews(L) {
      const out = new Set([...(o.bad || []), ...(info.adrift || []).map(n => has.findIndex(k => k.name === n))]), on = maps.map((_, i) => i).filter(i => !out.has(i)), w = new Worker(new URL('./scaffold-worker.js?v=11', import.meta.url), { type: 'module' });
      try {
        const r = await new Promise((ok, no) => { w.onmessage = e => ok(e.data); w.onerror = e => no(new Error(e.message || 'the worker failed')); w.postMessage({ photos: info.photos, maps: on.map(i => ({ ...maps[i], see: undefined, depth: o.depths[i] })), shape: info.shape, air: info.air, n: localStorage.getItem('splatlet.model') === '0' ? 0 : MODEL_VIEWS }); }); for (const l of r.log) log(`house: ${l}`);
        info.shape = r.shape; info.air = r.air; const D = new Map(r.moved.map((d, j) => [on[j], d]).filter(e => e[1])); if (D.size) { const { shifted } = await import('./houseknee.js?v=2'), { packPhotos } = await import('./housepaint.js?v=18'), names = new Map([...D].map(([i, d]) => [has[i].name, d])); for (const [i, d] of D) has[i].t = shifted(has[i], d); for (const q of L) if (D.has(q.i)) q.t = shifted(q, D.get(q.i)); info.photos = packPhotos(L, info.shape.house.u);
          for (const p of [...c.points, ...(c.seeds || [])]) { const v = p.v || (p.of ? [p.of] : []), d = v.length && v.every(n => names.has(n)) && names.get(v[0]); if (d) p.X = p.X.map((v, j) => v + d[j]); } }
        c.model = r.views.map((v, i) => ({ name: `m${String(i).padStart(3, '0')}-model.jpg`, jpeg: v.jpeg, cam: { R: v.R, t: v.t, fx: v.f, fy: v.f, cx: v.w / 2, cy: v.h / 2, w: v.w, h: v.h, width: v.w, height: v.h }, depth: { d: v.depth, w: v.dw, h: v.dh, k: 1 } }));
      } finally { w.terminate(); }
    }
  } finally { w.terminate(); }
}
const MODEL_VIEWS = 120, modelFiles = L => (L || []).map(m => new File([m.jpeg], m.name, { type: 'image/jpeg' })), isModel = n => /-model\.jpg$/.test(n || '');
// Depth maps for keeping: 16 bits each, -1 (teaches nothing) as the last of them, to a tenth of a millimetre or so. Map(name -> { d, w, h, k }) and back.
export const packDepths = m => [...m].map(([name, { d, w, h, k }]) => { let hi = 0; for (const v of d) if (v > hi && v < Infinity) hi = v; const s = hi / 65534 || 1; return { name, w, h, k, s, d: Uint16Array.from(d, v => (v < 0 ? 65535 : Math.min(65534, Math.max(0, Math.round(v / s)) || 0))) }; });
export const unpackDepths = L => new Map(L.map(({ name, w, h, k, s, d }) => [name, { w, h, k, d: Float32Array.from(d, v => (v === 65535 ? -1 : v * s)) }]));
const DEPTHW = () => { const v = globalThis.localStorage?.getItem('splatlet.depthw'); return v != null && Number.isFinite(Number(v)) ? Number(v) : 0.2; };
const ROBUST = () => { const v = Number(globalThis.localStorage?.getItem('splatlet.robust')); return Number.isFinite(v) && globalThis.localStorage?.getItem('splatlet.robust') != null ? v : 3; };
// Frames a phone places the cameras from, by try (a computer too, after a crash: 2nd and 3rd): all 212 of Splat 5's (three laps) ran an iPhone out of memory three
// times over (2026-12-09), where 189 had worked. Each try after a crash uses fewer, still spread over the whole walk.
export const PHONE_SOLVE_MAX = [160, 110, 80];
export const ROOM_SOLVE_MAX = [ROOM_COLMAP_MAX, 900, 600]; // the same for a house on a computer
export const PHONE_COLMAP_MAX = 70; // frames of the walk a phone trains on after COLMAP places them (under PHONE_MAX_FRAMES, for memory)
export const PHONE_MAX_FRAMES = 80; // iOS kills the tab for memory above about this many frames (lab runs, 2026-11-29)
export const PHONE_FALLBACK_MAX = 50; // after colmap-wasm fails on a phone, 80x1080p frames in Splat.js OOM'd at "Reading frames 80 of 80" (Splat 6, 2026-12-10)

let can = null;
// An app's own browser (Instagram, Facebook, TikTok, Snapchat…): little memory and no say over the GPU. A first-time
// user's splat stopped dead inside Instagram's and sat there 30 minutes (2026-12-08), so splats aren't made in one:
// it sends them on (another device, the render queue) and says to open splatify in Safari or Chrome.
const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Snapchat|TikTok|musical_ly|Bytedance|LinkedInApp|Pinterest|Line\/|Twitter|GSA\//i.exec(navigator.userAgent);
export const inAppBrowser = IN_APP && PHONE ? ({ instagram: 'Instagram', fban: 'Facebook', fbav: 'Facebook', fb_iab: 'Facebook', fbios: 'Facebook', snapchat: 'Snapchat', tiktok: 'TikTok', musical_ly: 'TikTok', bytedance: 'TikTok', linkedinapp: 'LinkedIn', pinterest: 'Pinterest', 'line/': 'LINE', twitter: 'X', 'gsa/': 'Google' })[IN_APP[0].toLowerCase()] || 'this app' : null;
// Whether this browser can make splats itself: it needs WebGPU with a real adapter, outside an app's own browser.
export function canTrainHere() {
  return can ??= (async () => {
    if (inAppBrowser || !navigator.gpu || localStorage.getItem('splatlet.mac') === '1') return false; // 'splatlet.mac' forces the Mac, for testing
    try { return !!(await navigator.gpu.requestAdapter()); } catch { return false; }
  })();
}

export class Friendly extends Error {}

// A run in progress, kept on the phone (IndexedDB) so closing splatify costs minutes, not the run: the solved cameras
// (no second solve) and the trained splats every CHECKPOINT_STEPS. Before 2026-11-30 a closed app meant a whole new run. Keyed by job id; `tag` throws away a run made with other settings.
const CHECKPOINT_STEPS = 1500;
const idb = (mode, f) => new Promise((res, rej) => {
  const o = indexedDB.open('splattle', 1); // the app's old name (before splatify), kept: the old domain reads it to see if a run is unfinished (index.html)
  o.onupgradeneeded = () => o.result.createObjectStore('runs');
  o.onerror = () => rej(o.error);
  o.onsuccess = () => {
    const d = o.result, t = d.transaction('runs', mode), q = f(t.objectStore('runs'));
    t.oncomplete = () => { d.close(); res(q.result); };
    t.onerror = t.onabort = () => { d.close(); rej(t.error); };
  };
});
export const runs = {
  get: id => idb('readonly', s => s.get(id)).catch(() => null),
  put: (id, v) => idb('readwrite', s => s.put(v, id)).catch(e => console.warn('could not keep the run', e)),
  delete: id => idb('readwrite', s => s.delete(IDBKeyRange.bound(id, `${id}/\uffff`))).catch(() => {}), // and what goes with it, under `${id}/…`
  // the ones nobody will carry on: each can be hundreds of MB. statusOf(id): the splat's status, 'gone', or null when it can't be told
  prune: async statusOf => { for (const id of await idb('readonly', s => s.getAllKeys()).catch(() => [])) if (!id.includes('/') && /^(gone|ready|failed)$/.test(await statusOf(id).catch(() => null))) await runs.delete(id); },
};

// Where an iPhone video's camera solve starts. A video has no focal length in it, and Splat.js's search picked 1.20x the
// frame's long side on the pink shoe where COLMAP measured 0.885 (and 0.894 on a person): the scene came out squashed
// in depth, a haze of spikes from every new angle (2026-12-01; on the Mac's frames 18.2 -> 28.4 dB, COLMAP's cameras 28.7).
// The iPhone's 1x camera films at about 0.89. Splat.js falls back to its search if under 60% of frames line up (another
// lens). Photos keep the focal from their EXIF.
export const VIDEO_FOCAL = 0.89;
export const focalFor = (session, kind) => kind === 'video' ? { focalPrior: VIDEO_FOCAL * Math.max(session.frames[0].fw, session.frames[0].fh) } : {};

// The frames as a COLMAP run trained on them: straightened for its lens, then its head crops.
// `names`: what the solve called them. Fetched back they're numbered afresh, which gave cameras and close-ups the wrong frames (2026-12-22).
async function prepared(files, { lens, windows = [], names }) {
  files = files.map((f, i) => new File([f], names[i], { type: f.type, lastModified: f.lastModified }));
  const { straighten } = await import('./colmap.js?v=112'), { cutWindows } = await import('./head.js?v=25');
  let straight = files;
  if (lens && Math.abs(lens.k1) >= 0.005) { straight = []; for (const f of files) straight.push(await straighten(f, lens)); }
  return windows.length ? straight.concat(await cutWindows(straight, windows)) : straight;
}

const evenly = (n, k) => (n <= k ? [...Array(n).keys()] : Array.from({ length: k }, (_, i) => Math.round(i * (n - 1) / (k - 1))));

// Trains one job. `frames` are the JPEG blobs just sent (null for a job picked up later: they're fetched back).
// onState gets { stage, progress, eta, detail, live } as it goes; `live` is the element showing the splat as it trains.
export function makeSplat({ id, token, count, frames = null, version = DEFAULT_VERSION, kind = 'video', isolate = false, room = false, tries = 1, onState = () => {} }) {
  const V = (PHONE ? VERSIONS : COMPUTER)[versionHere(version)] || (PHONE ? VERSIONS : COMPUTER)[DEFAULT_VERSION];
  // rooms on a computer train three times as long: a whole first floor scored 23.19 dB on held-out frames at 20,000 steps, 24.41 at
  // 40,000, 25.18 at 60,000 and 25.22 at 80,000 (2026-12-21): 60,000 is where more stops paying.
  // Houses 1 and 2, whose frames are placed less well, score 2 to 4 of 100 more at 20,000, but by eye house 1's walls, ceilings and sink are cleaner at 60,000 (2026-12-28)
  const ITERS = +localStorage.getItem('splatlet.iters') || (room && !PHONE ? 3 * V.iters : V.iters), DIM = IOS ? Math.min(tries > 1 ? 800 : 960, V.dim) : V.dim; // iOS: chisel's 960 px, 77 frames, is one 160 MB block on the GPU plus a page copy and a staging copy at once; the owner's iPhone lost the tab right there (2026-12-21). Since 2026-12-22 the frames go up in 8 MB pieces (no staging copy of them all) and a first try trains at 960 px: phone models came out soft (2,300 splats 2.5 cm across on the person) and the input is the limit. A retry after a lost tab goes back to 800
  const estimate = phoneMinutes(version) * 60;
  let tSolve = 0, lastIps = 0, from = null; // from: first step and time this session trained, for the phone's real speed
  const ctrl = { id, state: { stage: 'cameras', progress: 0, detail: 'Starting' }, live: null, stopped: false };
  let session = null, wake = null, lastSent = 0, sending = null, quiet = false; // quiet: tell this page, not the server
  ctrl.debugSession = () => session; // for testing GPU loss from the console
  let onEnd = () => {}, onLost = () => {}, onIter = () => {}, loopDead = false; // loopDead: Splat.js's training loop threw and stopped (it only logs it)
  // Splat.js's own log (which frames failed to line up, and why), kept to upload with a failure.
  const logLines = [`device: ${navigator.userAgent}`, `job: ${count} frames${frames ? ' (just sent)' : ' (fetched back)'}`];
  const t0 = Date.now(), keepLog = m => { const s = Math.round((Date.now() - t0) / 1000); logLines.push(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${String(m).slice(0, 400)}`); // when, to see where the minutes go
    if (logLines.length > 600) logLines.splice(2, logLines.length - 600);
    // phones: the log goes up within a second of each line. iOS closes a tab that runs out of memory and its reload resumes the run, so
    // lines not yet sent were lost; the owner's iPhone lost five runs that way (2026-12-21)
    if (PHONE && !logSoon) logSoon = setTimeout(() => { logSoon = 0; api('log.txt', { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: logLines.join('\n').slice(-60000) }).catch(() => {}); }, 1000); };
  let logSoon = 0;
  ctrl.log = logLines; // readable while it runs (tests, the console)
  // The splat was deleted, or the server gave it to someone else. With the GPU gone, finish() would wait on a readback
  // that never comes, so the run is just ended.
  ctrl.stop = () => { ctrl.stopped = true; if (session?.deviceLost) onEnd(); else session?.finish(); };
  const check = () => { if (ctrl.stopped) throw Object.assign(new Error('Stopped'), { name: 'AbortError' }); };
  const api = (path, opts = {}) => fetch(`/api/jobs/${id}/${path}`, { ...opts, headers: { ...opts.headers, 'x-phone-token': token } });

  // Progress to the server every 8 s (it's also how the server knows this phone is still at it).
  let lastWords = '';
  function set(s, force = false) {
    if (PHONE && s.detail) { const w = `${s.stage || ctrl.state.stage}: ${String(s.detail).replace(/[\d,.]+/g, '#').replace(/ · .*/, '')}`; if (w !== lastWords && !/^cameras/.test(w)) { lastWords = w; keepLog(`step: ${s.detail}`); } }
    if ((s.progress != null && s.progress !== ctrl.state.progress) || (s.detail != null && s.detail !== ctrl.state.detail) || (s.stage && s.stage !== ctrl.state.stage)) stillFor = 0;
    Object.assign(ctrl.state, s);
    onState(ctrl.state, ctrl);
    const now = Date.now();
    if (!quiet && (force || now - lastSent > 8000) && !sending) {
      lastSent = now;
      const { stage, progress, eta, detail } = ctrl.state;
      sending = api('progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stage, progress, eta, detail }) })
        .then(r => { if (r.status === 409 || r.status === 404) { ctrl.movedAway = r.status === 409; ctrl.stop(); } }) // 409: another device took it over (handoff link)
        .catch(() => {}).finally(() => { sending = null; });
    }
  }
  // A sign of life every 30 s, however quiet the step: COLMAP's mapping said nothing for 5 minutes and more, the server
  // took 90 s of that for a closed tab, and any other device signed in to the account took the splat over, ending it
  // here partway (Thomas's indoor video lost its 3 tries, 2026-12-09). It also says how long the step has taken so far,
  // and sends the log as it grows, so a run that's stuck can be looked into while it is.
  let base = '', baseAt = 0, logSent = 0, logAt = 0;
  const pulse = setInterval(() => {
    if (ctrl.stopped || !/cameras|training/.test(ctrl.state.stage)) return; // not while the splat is sent: a late word could land after it and undo its "ready"
    const d = ctrl.state.detail || '', m = Math.floor((Date.now() - baseAt) / 60e3);
    if (d.startsWith(base) && /a few minutes/.test(base)) { if (m) { ctrl.state.detail = `${base} · ${m} min so far`; onState(ctrl.state, ctrl); } } else { base = d; baseAt = Date.now(); }
    set({}, true);
    if (logLines.length !== logSent && Date.now() - logAt > 60e3) { logSent = logLines.length; logAt = Date.now(); api('log.txt', { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: logLines.join('\n').slice(-60000) }).catch(() => {}); }
  }, 30e3);
  const keepAwake = () => { wake ??= hold(); }; // the screen stays on while making it (js/wake.js; it asks again after the page was hidden)
  const onVis = () => { keepAwake(); if (document.visibilityState === 'visible') set({}, true); };
  const onLeave = e => { e.preventDefault(); e.returnValue = ''; };

  let stillFor = 0; // ms on screen without any progress (the watchdog below)
  const run = (async () => {
    document.addEventListener('visibilitychange', onVis); addEventListener('beforeunload', onLeave);
    document.documentElement.classList.add('making'); // turns off the page's blur effects, which share the GPU (app.css)
    keepAwake();
    try {
      // Frames by their number in the job, from the ones just sent or fetched back from the server.
      async function getFiles(indices) {
        let blobs;
        if (frames) blobs = indices.map(i => frames[i]);
        else {
          blobs = new Array(indices.length); let got = 0, next = 0;
          set({ detail: `Getting the frames back 0 of ${indices.length}` }, true);
          await Promise.all(Array.from({ length: 4 }, async () => {
            while (next < indices.length) {
              const k = next++;
              for (let a = 1; ; a++) { // only a 404 means they're gone: one failed answer out of 200 used to end the splat for good
                const r = await fetch(`/api/jobs/${id}/frames/${indices[k]}`).catch(() => null), b = r?.ok ? await r.blob().catch(() => null) : null;
                if (b) { blobs[k] = b; break; }
                if (r?.status === 404) throw new Friendly('The frames for this splat are gone. Delete it and send the video again.');
                if (a >= 5) throw new Error('The connection dropped while getting the frames back.'); // tried again next time
                await new Promise(res => setTimeout(res, 800 * a)); check();
              }
              set({ progress: 0.03 * ++got / indices.length, detail: `Getting the frames back ${got} of ${indices.length}` });
            }
          }));
        }
        return blobs.map((b, i) => new File([b], `${String(i).padStart(4, '0')}.jpg`, { type: 'image/jpeg', lastModified: i }));
      }

      const { createSession, solveTierOpts, undistortFrames } = await import(SPLATJS);
      // not DIM: a retry on an iPhone trains at 800 px instead of 960, and that threw away the cameras and splats kept from the first try (Splat 30, 2026-12-22)
      const tag = `${ITERS}/${V.dim}/${count}`;
      let kept = await runs.get(id);
      if (kept?.tag !== tag || !kept.pick || (kept.colmap && !kept.colmap.names)) kept = null; // no names: kept before 2026-12-22
      // Which frames: all of them on a computer, an even 80 on a phone (or the ones a run carried on from used).
      let pick = kept?.pick || evenly(count, PHONE ? PHONE_MAX_FRAMES : count);
      let files = await getFiles(pick);
      // Computers solve with COLMAP (js/colmap.js): the frames are straightened for the lens it measured, and full-
      // resolution head crops join them (js/head.js). A run carried on rebuilds the same frames from what was kept.
      let colmapInfo = kept?.colmap || null, headForTrain = kept?.head || null, trainDim = DIM, closeUps = 0;
      // before training on solved cameras: how many head close-ups there are, and on an iPhone the size that fits its memory with them
      const sizeFor = async cams => { if (colmapInfo) colmapInfo.sizes = cams.map(({ name, w, h }) => ({ name, w, h })); /* for a run carried on: its cameras have no names */ closeUps = cams.filter(c => /-head\.\w+$/.test(c.name)).length; if (IOS) { const { fitSize } = await import('./head.js?v=25'); trainDim = fitSize(cams, DIM, 37.5e6); } };
      // The subject's box (js/isolate.js isolationBox) from the solve's own points: the planted ground (js/floor.js) outnumbered them
      // five to one on the owner's iPhone (19,106 planted, 3,985 solved), the box's middle landed on the pavement behind him, and his
      // 3D model came out a disc of ground priced at $135 (Splat 23, 2026-12-22)
      const subjectPoints = () => colmapInfo?.real || recon.points.map(p => p.X);
      if (colmapInfo) files = await prepared(files, colmapInfo);
      if (colmapInfo && room) files.push(...modelFiles(await runs.get(`${id}/model`))); // a house: the views of its model it trained on
      // Leaving the app (a text, a call) takes the GPU from the tab on iOS. Nothing is lost that can't be rebuilt: the
      // frames and the solved cameras live on the CPU. So training pauses while the app is in the background, and
      // when the GPU has gone it's rebuilt from the solved cameras and the last checkpoint (reload() and plant() below;
      // Splat.js's recover() can't be used on a phone, it rebuilds from frames whose pixels lowMem has already freed).
      // Only a GPU lost again and again, with the page open, ends the run.
      const visible = () => new Promise(res => {
        if (document.visibilityState === 'visible') return res();
        const f = () => { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', f); res(); } };
        document.addEventListener('visibilitychange', f);
      });
      const away = () => set({ detail: 'Paused while splatify is in the background. Come back to carry on.' }, true);

      function newSession() {
        // Phones: iOS kills the tab for memory long before the GPU is the limit, so lowMem frees each stage's buffers,
        // fewer SIFT workers, a smaller training size, a splat ceiling and degree-1 colour. 'standard' solve placed
        // 67/68 frames on the normal benchmark video against 57/68 for 'quick'.
        const ses = createSession({
          maxIters: ITERS,
          ...(GHOST() != null ? { headCull: { db: GHOST() } } : {}),
          ...(HEADFREE() ? { markCrops: true } : {}),
          // Computers seed as Splat.js would (8 per solve point, 60,000 or more) and grow every 1,000 steps (its default
          // 2,500 grows three times in a 12,000-step run): the splat underfit its own training frames and faces came out
          // soft though the video's are sharp. Thomas, the Mac's held-out frames, same cameras: face 27.12 -> 28.76 dB,
          // whole 30.26 -> 31.63 with this, a ceiling of 8x the seed and 20,000 steps (2026-12-03).
          ...(PHONE ? { initTarget: 65000 /* a whole number of splats a point: at 60,000 a solve with 17,776 points got 3 each and ended 18,000 short of one with 16,207, at 4 (2026-12-23) */, ...(room ? {} : { refineEvery: 1000 }) } : { refineEvery: 1200 }),
          ...(room ? { lossCams: cam => { const n = session.frames[cam.imgIdx]?.name; return !colmapInfo?.bad?.includes(n) && !colmapInfo?.adrift?.includes(n); } } : {}), // frames in the wrong place teach nothing (js/misplaced.js)
          ...SESSION(),
          // Phones: at most 2 batches of about 120 ms queued on the GPU (Splat.js's phone pacing; its defaults are for
          // desktops and queue up to 4 x 400 ms, which leaves the whole phone stuttering behind the training).
          ...(PHONE ? { lowMem: true, fenceRing: 2, gpuChunkMs: 120 } : {}), ...(IOS ? { itersPerFrame: 4, fenceRing: 1 } : {}), // iOS: 4 steps a batch, one batch waiting. Safari's late fences let the batch grow before the GPU's pace was known; the owner's iPhone queued 188 steps in 4 s, then 'GPUCommandEncoder.finish: Unable to finish' and training stopped for good (2026-12-21)
          // refineK2 false: one lens term, as COLMAP's SIMPLE_RADIAL. With two, Nick's video came out k1 0.088, k2 -0.129 (an
          // iPhone's lens is about 0.03) and the splat smeared everywhere even though 76 of 80 frames were placed (2026-12-03)
          sfm: { ...solveTierOpts('standard'), refineK2: false, ...(PHONE ? { workers: 3, uiYield: true } : {}) },
          frames: { trainMaxDim: trainDim },
          // robustLoss: RobustNeRF's tile vote (Splat.js): a 16x16 patch of a frame whose error is over ROBUST times the
          // average is left out of that step: sun glare on a head in the frames filmed toward the sun, an arm or a face
          // that moved (a smile in a few frames) came out baked in as glows and tints (the user, 2026-12-04)
          // expComp: each frame's brightness learnt alongside the splat (Splat.js's exposure compensation, made to work
          // without moving the cameras): iPhones re-expose as you walk from the sky side to the fence side. Frames held out
          // of training: Gabe outside 23.07 -> 23.24 dB (worst 19.87 -> 20.71), Nick 25.7 -> 25.8 (worst 19.22 -> 22.43), 2026-12-05.
          trainer: { ...(room && !PHONE ? { shPull: 0.02 /* a room is looked at from where nobody filmed: colour that shifts with the angle turned a beige wall purple there. Brightness still may (2026-12-25) */ } : {}),
            // nothing in a house over 30 cm across (one sigma): some 300 blobs a house, up to 3 m, hung through its rooms as a haze over 28 to 48% of what one sees a step off the walk; 2% without them,
            // and as like the video as before. 12 cm: no clearer, and less like it (2026-12-27). Read when training starts, once the house is measured
            get maxSize() { const u = room && colmapInfo?.shape?.house?.u; return u ? 0.3 * u : undefined; }, ...(PHONE ? { maxSplats: room ? 250000 : 150000 /* it ends near 115,000 */, focusSplit: 0.7, shDeg: 1 /* no smaller tile-entry budget than Splat.js's 12M: at 6M the owner's iPhone dropped the same strip of tiles every step, and the head and sky above chest height never trained (2026-12-21) */ } : { maxSplats: room ? 2 * V.maxSplats : V.maxSplats, /* rooms: a whole house, twice each version's own budget (stamp 1.2M, chisel 1.8M) */ capMult: 8 /* rooms too at degree 3 (was 1): glass, tiles and a fridge reflect; first-floor bench 22.69-22.88 -> 23.19 dB held out, file 22 -> 56 MB (2026-12-20) */ }), excludeBlurry: kind === 'video' && !room, // a plain ceiling or wall is no blur
            needleReg: room ? 0.025 : 0.015, needleRatio: 3.5, blobRatio: 6, ...(ROBUST() ? { robustLoss: ROBUST(), robustWarmup: 2000 } : room ? { robustLoss: 3.0, robustWarmup: 2000 } : {}), ...(ANISO() != null ? { anisoReg: ANISO() } : {}), ...(FLAT() != null ? { flatReg: FLAT() } : {}), expComp: true, camOpt: true, ...(HEADFREE() && headForTrain && closeUps >= HEAD_MIN ? { headMask: headForTrain, ...(PHONE ? { camOptOnly: 'crop', ...(headForTrain.tracked ? { camLr: 1, cropHead: 1.15 } : { camLr: 30 }) } : headForTrain.tracked ? { cropHead: 1.15 } : {}) } : {}), testNames: SESSION().evalFrames, ...TRAINER() }, // phones: only the close-ups move, and fast enough to follow a head in 7,000 steps (at the default they moved 0.1°, at 30x a median 0.4°, up to 1°). A head already followed (js/headtrack.js) needs only small moves, and its close-ups teach only the head: with the shoulders in them too, a turned head's close-ups smeared the hood (2026-12-23)
        });
        ses.on('log', m => { keepLog(m); if (/^frame loop:/.test(m)) { loopDead = true; onLost(); } }); // a dead loop is carried on like a lost GPU, not left on 'Training'
        // phones: the trainer's own step count every 10 s (no GPU readback, which hung on the owner's iPhone with the screen stuck on
        // 'Training', 2026-12-21) and any GPU error, into the log
        if (PHONE) { let hooked = null, seen = -1; const beat = setInterval(() => { const t = ses.trainer; if (ctrl.stopped) return clearInterval(beat); if (!t) return; if (t.iter > 0 && localStorage.getItem('splatlet.losegpu') === '1') { localStorage.removeItem('splatlet.losegpu'); ses._deviceLost({ message: 'test: splatlet.losegpu' }); } /* tests only: the restart after a lost GPU */ if (hooked !== t.device && t.device?.addEventListener) { hooked = t.device; t.device.addEventListener('uncapturederror', e => keepLog(`gpu error: ${e.error?.message || e.error}`)); } if (t.iter !== seen) { seen = t.iter; keepLog(`trainer at step ${t.iter}, ${t.n} splats`); } else keepLog(`trainer still at step ${t.iter}`); }, 10e3); }
        ses.on('event', e => { if (e.kind === 'train-complete') onEnd(); if (e.kind === 'device-lost') onLost(); });
        // Splat.js stages → the app's stages and an overall progress (cameras 3–25%, training 25–90%, packing 90–100%).
        const span = { decode: [0.03, 0.05, 'Reading frames'], features: [0.05, 0.12, 'Finding features'], matching: [0.12, 0.18, 'Matching frames'],
          focal: [0.18, 0.2, 'Placing cameras'], pass: [0.2, 0.24, 'Placing cameras'], register: [0.2, 0.24, 'Placing cameras'], solved: [0.24, 0.25, 'Cameras placed'], seed: [0.25, 0.25, 'Placing splats'] };
        ses.on('stage', e => {
          const sp = span[e.stage]; if (!sp) return;
          const p = sp[0] + (sp[1] - sp[0]) * (e.total ? e.done / e.total : 0);
          set({ stage: 'cameras', progress: p, eta: Math.round(estimate * (1 - p)), detail: sp[2] + (e.total > 1 ? ` ${e.done} of ${e.total}` : '') });
        });
        from = null; // a new session (after a lost GPU) starts its own count
        ses.on('metrics', m => {
          from ??= { iter: m.iter, t: performance.now() };
          // Splat.js's own itersPerSec counts every step since step 0 in its first reading after seedFrom, so a resumed forge run once
          // saved about 74 it/s at 960 px and showed forge as 8 minutes. The phone measures steps over time itself.
          if (m.iter - from.iter >= 1000) lastIps = (m.iter - from.iter) / ((performance.now() - from.t) / 1000);
          onIter(m.iter);
          const ips = lastIps || m.itersPerSec, left = ips ? (ITERS - m.iter) / ips : null;
          set({ stage: 'training', progress: 0.25 + 0.65 * Math.min(1, m.iter / ITERS), eta: left == null ? undefined : Math.round(left + 20), detail: `Step ${m.iter.toLocaleString()} of ${ITERS.toLocaleString()} · ${m.splats.toLocaleString()} splats` });
        });
        return ses;
      }

      // A fresh session on cameras already solved, for a run carried on after a closed tab or a lost GPU. The frames are
      // decoded again: on a phone (lowMem) Splat.js drops their pixels once training starts, so the old ones are gone.
      let recon = kept?.recon || null;
      // rooms: each frame's depth trains beside its colours. Kept with the run: read again after a lost GPU or a closed tab, the frames had none and the rest trained without
      let depths = null;
      const withDepth = () => { if (!depths) return; let m = 0; for (const fr of session.frames) if ((fr.depth = depths.get(fr.name))) m++; const k = [...depths.values()].map(d => d.k).sort((a, b) => a - b)[depths.size >> 1]; session.opts.trainer = { ...session.opts.trainer, depthW: DEPTHW(), depthRange: [0.1 * k, 30 * k] }; keepLog(`room: depth trains in ${m} frames`); };
      if (room && kept) { const p = await runs.get(`${id}/depth`); if (p) depths = unpackDepths(p); }
      const sameTint = async () => { if (colmapInfo?.tint) (await import('./tint.js?v=2')).evened(session.frames, colmapInfo.tint); }; // frames read again are evened as they were
      async function reload() {
        session = newSession();
        await session.load(files); check(); await sameTint(); withDepth();
        session.useReconstruction(recon);
        undistortFrames(session.frames, session.recon);
        if (PHONE) for (const f of session.frames) f.gray = null; // solve-only, as lowMem frees after a solve
      }
      if (recon) { set({ stage: 'cameras', progress: 0.2, detail: 'Carrying on where it stopped' }, true); if (colmapInfo) await sizeFor(colmapInfo.sizes); await reload(); }

      // Camera solve. If the GPU goes while it runs, solve again once the app is back (3 tries).
      async function solve() {
        for (let attempt = 1; ; attempt++) {
          session = newSession();
          let r = null;
          try { check(); await session.load(files); check(); r = await session.solve({ ...focalFor(session, kind), ...(room ? { pairMinInliersAdj: 15 } : {}) }); }
          catch (e) { if (e.name === 'AbortError' || !session.deviceLost) throw e; }
          check();
          if (r) return r;
          if (attempt >= 3) throw new Friendly('Your phone kept taking the graphics chip back while placing the cameras. Keep splatify open until it finishes, and close other apps first.');
          try { session.dispose(); } catch {}
          away(); await visible();
        }
      }
      tSolve = performance.now();
      // Phones too since 2026-12-03 (Splat.js's own solve, the phone's before, misjudged the lens on Nick and the zoom on
      // Thomas: 28 of 80 frames lined up): COLMAP over every picked frame, so the walk is found in the whole video, then
      // training on at most PHONE_COLMAP_MAX frames of it; Splat.js stays the fallback.
      // Phones are off it again (2026-12-03): on an iPhone it ran out of memory placing the cameras and Safari killed the
      // tab, several times over. Back on since 2026-12-04: with features found at half size by 2 workers (PHONE_SIFT) an
      // iPhone placed all 42 of Gabe's frames in his yard without a crash, where Splat.js's solve smeared Nick. Head crops
      // stay off on phones: on the same solve of Gabe's yard, 7,000 steps shared with 42 crops left the face no sharper
      // (a little softer) than without them. localStorage splatlet.solver = 'splatjs' (#solver=splatjs) goes back to Splat.js.
      if (kept?.cams && !recon) {
        await sizeFor(kept.cams);
        session = newSession();
        await session.load(files); check(); await sameTint(); withDepth();
        recon = session.useKnownCameras(kept.cams, { points: kept.points });
      }
      if (!recon && localStorage.getItem('splatlet.solver') !== 'splatjs') {
        // a try after a crash goes easy on memory on any device: Splat 5 was a desktop PC (Opera GX) dying three times (2026-12-09)
        // a house walk needs its frames close together: on a person's 110 it was a wreck, and most second tries come from a closed tab
        const big = room && !PHONE, cap = (big ? ROOM_SOLVE_MAX : PHONE_SOLVE_MAX)[Math.min(tries, 3) - 1], lean = PHONE || tries > (big ? 2 : 1);
        const thin = !PHONE && tries > 1 ? evenly(pick.length, cap) : null;
        const all = PHONE ? evenly(count, cap) : thin ? thin.map(i => pick[i]) : pick, allFiles = PHONE ? await getFiles(all) : thin ? thin.map(i => files[i]) : files;
        try {
          const { appCameras } = await import('./colmap.js?v=112');
          let lastStage = '';
          // the stage's words go out the moment it changes: COLMAP's mapping says nothing for minutes
          // phones: each new step goes into the log and the log is sent at once. iOS closes a tab that runs out of memory and its reload
          // resumes the run, so the last word before the crash is lost; the owner's iPhone lost three runs that way (2026-12-21)
          const progress = (p, words, st) => { const at = 0.03 + 0.21 * p; if (PHONE && (st !== lastStage || /Straightened|straight enough/.test(words || ''))) { keepLog(`step: ${words}`); } set({ stage: 'cameras', progress: at, eta: Math.round(estimate * (1 - at)), detail: words }, st !== lastStage); lastStage = st; };
          // the mapping's own log says which part it's in; each line is a sign of life too
          const PART = [[/geometric verification in/, 'finding the path'], [/Solving the global positioner/, 'putting every frame in its place'], [/iterative bundle adjustment ===/, 'fine-tuning']];
          const log = m => { keepLog(m); stillFor = 0; const w = PART.find(([r]) => r.test(m))?.[1]; if (w && lastStage === 'mapping') set({ detail: `Placing cameras: ${w} (a few minutes)` }, true); };
          const c = await appCameras(allFiles, { kind: kind === 'photos' ? 'photos' : 'video', room, probe: COLMAP_PROBE, eyeFirst: PHONE && !room, onePass: IOS && !room, max: PHONE ? PHONE_COLMAP_MAX : Math.min(room ? ROOM_COLMAP_MAX : COLMAP_MAX, cap), crops: room ? false : (PHONE ? PHONE_CROPS() : true), follow: !(IOS && tries > 1) /* not again after a lost tab */ && HEADFREE() && localStorage.getItem('splatlet.headtrack') !== '0' ? HEAD_MIN : 0, depth: !PHONE, sift: !lean ? {} : IOS && tries > 1 ? { ...PHONE_SIFT, maxKeypoints: 1500, scout: 0 } /* after a lost tab: the lighter matching every iPhone ran until 2026-12-23 */ : PHONE_SIFT, share: !lean && localStorage.getItem('splatlet.share') !== '0', /* 0: each solve from scratch, for tests */ log, onProgress: progress });
          if (c.cams) {
            pick = c.sel.map(i => all[i]);
            colmapInfo = { lens: c.lens, windows: c.windows, names: c.sel.map(i => allFiles[i].name), real: c.points.map(p => p.X) }; // real: the solve's own points, before any ground is planted (subjectPoints)
            headForTrain = c.head ? { C: c.head.C, r: c.head.r, up: c.head.up, tracked: c.head.tracked } : null;
            files = c.files;
            // a subject that moved between laps is learnt from its best lap alone (js/moved.js); splatlet.onelap = 1 or 0 decides for tests
            const one = localStorage.getItem('splatlet.onelap');
            if (!room && kind === 'video' && (one != null ? one === '1' : MOVED(c.moved))) try {
              const { bestLap } = await import('./moved.js?v=1'), { isolationBox } = await import('./isolate.js?v=13');
              const order = new Map(files.map((f, i) => [f.name, i])), whole = c.cams.filter(k => !/-head\.\w+$/.test(k.name)).sort((a, b) => order.get(a.name) - order.get(b.name)), box = isolationBox(whole, c.points.map(p => p.X)), lap = box && bestLap(whole, box);
              if (lap) { colmapInfo.lap = whole.slice(lap.from, lap.to + 1).map(k => k.name); keepLog(`moved: the subject learnt from frames ${lap.from}-${lap.to} of ${whole.length} (its best lap), the rest from all of them`); } else keepLog('moved: no whole lap to learn it from, so all of them');
            } catch (e) { keepLog(`moved: ${e.message}`); }
            if (!isolate && localStorage.getItem('splatlet.ground') !== '0') try { // bare ground planted (js/floor.js); splatlet.ground = 0 turns it off for tests
              if (room) {
                const { plantRoom, measureRoom, walled } = await import('./room.js?v=15'), how = localStorage.getItem('splatlet.stereo'); // 0: not measured, model: for the 3D model alone; for tests
                const cloud = PHONE || how === '0' ? null : await measureRoom(files, c.cams, c.points, keepLog, p => set({ stage: 'cameras', progress: 0.24 + 0.01 * p, detail: `Measuring the room ${Math.round(100 * p)}%` })); check();
                const o = await plantRoom(files, c.cams, c.points, keepLog, cloud); c.points = c.points.concat(o.add); colmapInfo.shape = o.shape && c.plan ? { ...o.shape, plan: c.plan } : o.shape; colmapInfo.walls = o.walls; // plan: the floor plan from depth (js/roomsolve.js)
                if (cloud && o.shape) { const { writeCloud } = await import('./stereo.js?v=1'); colmapInfo.cloud = writeCloud(cloud); }
                if (cloud && how !== 'model') { // the splat starts from them too, but for the bare walls: those are planted above, and what's measured on them is rough and left smudges
                  const W = o.walls && walled(...o.walls, c.cams), at = i => cloud.pos.subarray(3 * i, 3 * i + 3), on = []; for (let i = 0; i < cloud.pos.length / 3; i++) if (!W || !(W.near(...at(i)) || W.behind(...at(i)))) on.push(i);
                  const every = Math.max(1, Math.ceil(on.length / 150000)); for (let k = 0; k < on.length; k += every) c.points.push({ X: [...at(on[k])], rgb: [...cloud.rgb.subarray(3 * on[k], 3 * on[k] + 3)].map(v => v / 255) });
                }
              }
              else { const { plantGround, smallViews } = await import('./floor.js?v=5'), views = await smallViews(files, c.cams), real = c.points; c.points = real.concat(await plantGround(views, c.cams, real, keepLog)); if (localStorage.getItem('splatlet.backdrop') !== '0') { const { backdrop } = await import('./backdrop.js?v=1'); colmapInfo.behind = backdrop(c.cams, real.map(p => p.X), views); /* kept with the run: a reload starts from it too */ } }
            } catch (e) { keepLog(`ground not planted: ${e.message}`); }
            // rooms train on at most the pixels 582 frames at 960 px come to: chisel's 1280 px over all of them lost the GPU at the start of
            // training, twice (room_living.mov, 2026-12-19). The cameras were placed with all of them; training takes the sharpest of each run of
            // neighbours: a phone held in two hands while walking shakes, and about a quarter of the frames were soft (house 2, 2026-12-19).
            if (room && !PHONE) { const placedNames = new Set(c.cams.map(k => k.name)); files = files.filter(f => placedNames.has(f.name)); } // only frames with cameras (COLMAP may place an even share of them)
            if (room && !PHONE) { const cap = Math.floor(582 * 960 * 960 / (DIM * DIM)); if (files.length > cap) { const keep = await sharpestOf(files, cap), names = new Set(keep.map(i => files[i].name)); files = keep.map(i => files[i]); c.cams = c.cams.filter(k => names.has(k.name)); keepLog(`room: training on ${files.length} of the placed frames (${DIM} px)`); } }
            // a run carried on reads these frames again, so its list is thinned like them: it had all of the walk's, each with another's camera
            if (room && !PHONE) { const left = new Set(files.map(f => f.name)), i = colmapInfo.names.map((n, i) => (left.has(n) ? i : -1)).filter(i => i >= 0); pick = i.map(k => pick[k]); colmapInfo.names = i.map(k => colmapInfo.names[k]); }
            await sizeFor(c.cams);
            await runs.put(id, { tag, pick, colmap: colmapInfo, cams: c.cams, points: c.points, head: headForTrain }).catch(() => {});
            session = newSession();
            await session.load(files); check();
            if (room && localStorage.getItem('splatlet.tint') !== '0') try { const { tintsOf, evened } = await import('./tint.js?v=2'), T = tintsOf(session.frames, c.cams, c.points); if (T) { evened(session.frames, T.by); colmapInfo.tint = T.by; } keepLog(T ? `colours: each frame evened to the others, the same place ${Math.round(100 * (Math.exp(T.was) - 1))}% apart before, ${Math.round(100 * (Math.exp(T.now) - 1))}% after` : 'colours: left as filmed'); } catch (e) { keepLog(`colours: ${e.message}`); }
            // rooms: each frame's depth (js/roomsolve.js) trains alongside its colours, so what floats in front of a wall seen from
            // the filming places stops smearing across views from anywhere else (trainer depthW; splatlet.depthw to test, 0 = off)
            // a room COLMAP placed has no depth from the room solve: each training frame's is measured now and scaled to the scene against
            // the points seen in it. On the owner's first floor it kept plain floors crisp off the filming path (the kitchen tiles), 2026-12-20
            // A room the depth solver placed too: it keeps its own at half size and unscaled, and house 1's sofa came out of that as three armchairs, its alcove not at all.
            const see = room && !PHONE && localStorage.getItem('splatlet.house') !== '0' ? import('./seen.js?v=1').then(m => m.seeFrames(files.filter(f => c.cams.some(k => k.name === f.name)), { log: s => keepLog(`house: ${s}`) })).catch(e => { keepLog(`house: ${e.message}`); }) : null; // on the processor, while the GPU measures depth
            if (room && !PHONE && DEPTHW() > 0) try { c.depths = await sceneDepths(files, c.cams, c.points, (i, n) => set({ stage: 'cameras', progress: 0.25, detail: `Measuring depth ${i} of ${n}` })); keepLog(`room: depth measured for ${c.depths.size} frames, ${c.depths.scales}`); } catch (e) { keepLog(`room depth: ${e.message}`); }
            if (room && c.depths?.size && colmapInfo?.shape && localStorage.getItem('splatlet.house') !== '0') { set({ detail: 'Finding the walls and furniture' }); try { await houseOf(c, colmapInfo, keepLog, await see, files); } catch (e) { keepLog(`house: ${e.message}`); } check(); await runs.put(id, { tag, pick, colmap: colmapInfo, cams: c.cams, points: c.points, head: headForTrain }).catch(() => {}); }
            // a house: views of its 3D model train beside the video's frames, and take the room of those in the wrong place, which teach nothing
            if (c.model?.length) { const out = new Set([...(colmapInfo.bad || []), ...(colmapInfo.adrift || [])]), names = colmapInfo.names; files = files.filter(f => !out.has(f.name)); c.cams = c.cams.filter(k => !out.has(k.name)); pick = pick.filter((_, i) => !out.has(names[i])); colmapInfo.names = names.filter(n => !out.has(n));
              files.push(...modelFiles(c.model)); for (const m of c.model) { c.cams.push({ name: m.name, ...m.cam }); c.depths.set(m.name, m.depth); } for (const n of out) c.depths.delete(n); keepLog(`house: trains on ${files.length - c.model.length} frames and ${c.model.length} views of its model`);
              await runs.put(`${id}/model`, c.model.map(({ name, jpeg }) => ({ name, jpeg }))); await sizeFor(c.cams); await runs.put(id, { tag, pick, colmap: colmapInfo, cams: c.cams, points: c.points, head: headForTrain }).catch(() => {}); try { session.dispose(); } catch {} session = newSession(); await session.load(files); check(); await sameTint(); }
            if (c.depths?.size && DEPTHW() > 0) { depths = c.depths; withDepth(); await runs.put(`${id}/depth`, packDepths(depths)); }
            recon = session.useKnownCameras(c.cams, { points: c.seeds?.length ? c.points.concat(c.seeds) : c.points }); // rooms: seeds from depth too (js/roomsolve.js)
          } else { keepLog(`COLMAP placed ${c.placed} of ${c.of}: placing them with Splat.js instead`); }
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          keepLog(`COLMAP failed (${e.message}): placing the cameras with Splat.js instead`); window.__colmapFailed = e.stack || e.message; // for the dev harness (scripts/dev)
          colmapInfo = null; files = await getFiles(pick);
        }
      }
      if (!recon) {
        if (PHONE && pick.length > PHONE_FALLBACK_MAX) {
          pick = evenly(count, PHONE_FALLBACK_MAX);
          files = await getFiles(pick);
        }
        recon = await solve();
        // A walk around the subject plus close-ups: solved again on the walk's frames alone (js/walk.js).
        const span = walkSpan(recon.cams, { points: recon.points.map(p => p.X), frames: pick.length });
        if (span) {
          const from = pick[span[0]], to = pick[span[1]], first = { pick, files, recon };
          keepLog(`walk around: frames ${from}-${to} of ${count}; placing the cameras again on those alone`);
          pick = evenly(to - from + 1, PHONE ? PHONE_FALLBACK_MAX : to - from + 1).map(i => from + i);
          files = await getFiles(pick);
          try { session.dispose(); } catch {}
          set({ stage: 'cameras', progress: 0.05, detail: `Using the walk around you, frames ${from + 1} to ${to + 1}` }, true);
          recon = await solve();
          // A walk found from a sparse first solve can be the wrong stretch, which places few of its frames: then the
          // whole video. Not merely for a smaller share: Nick's walk placed 40 of 50, the whole video 70 of 80, and the
          // whole video's close-ups trained a smear (2026-12-04).
          if (recon.cams.length < files.length * 0.5 && recon.cams.length / files.length < first.recon.cams.length / first.files.length) {
            keepLog(`the walk placed ${recon.cams.length} of ${files.length}, the whole video ${first.recon.cams.length} of ${first.files.length}: using the whole video`);
            try { session.dispose(); } catch {}
            ({ pick, files, recon } = first);
            await reload();
          }
        }
      }
      const placed = recon?.cams?.length ?? 0;
      // Below half, the splat is a smear from the views that did line up (30 of 74 on a person, 2026-11-30).
      if (placed < Math.max(12, files.length * (room ? 0.35 : 0.5)))
        throw new Friendly(`Only ${placed} of ${files.length} frames lined up, too few for a clean splat. The subject has to stay completely still while you walk all the way around it, slowly, at the same distance. If it moved or turned, or you went in close and back out, the frames don't line up. For a person: they stand still and you do the walking.`);
      set({ detail: `${placed} of ${files.length} frames placed` }, true);
      const solved = kept?.recon || { ...recon }; // seed() swaps recon.points for a filtered copy; this keeps the solve's
      if (!kept) await runs.put(id, { tag, pick, recon: solved, colmap: colmapInfo, head: headForTrain });

      // Splats from the last checkpoint if there is one, otherwise seeded fresh from the solve. Only the step is held
      // here; the splats themselves (tens of MB) stay in IndexedDB until a rebuild needs them.
      let ckptIter = kept?.state ? kept.iter : 0;
      // Isolate the object: the model's cut-outs mask every frame before seeding (js/cutout.js, then
      // js/isolate.js maskFrames), so training spends its splats on the object and treats the rest as empty. Everywhere,
      // the crop after training removes what's left outside the object's box.
      let isoBox, cutDone = false, air = null, lastAir = null, rimHead = null, roundHead = null, veil = null;
      // the cameras of whole frames (head crops are cameras too, with their principal point moved off the frame's middle)
      const frameCams = () => recon.cams.filter(c => { const n = session?.frames?.[c.imgIdx]?.name || ''; return !/-head\.jpg$/.test(n) && !isModel(n); });
      const isHead = c => /-head\.\w+$/.test(session?.frames?.[c.imgIdx]?.name || '');
      const plant = async () => {
        const solved = subjectPoints();
        // head close-ups marked here as well as in the vendored session (markCrops): on the owner's iPhone they reached the trainer unmarked (Splat 27, 2026-12-22)
        if (HEADFREE()) for (const c of session.recon?.cams || []) if (/-head\.\w+$/.test(session.frames?.[c.imgIdx]?.name || '')) c.crop = true;
        if (isolate) {
          const { isolationBox, looseBox, maskFrames, boxAlphas } = await import('./isolate.js?v=13');
          isoBox ??= isolationBox(frameCams(), subjectPoints());
          let cutouts = null;
          // Each frame also has the object cut out (js/cutout.js, U2-Net-p, 4.6 MB): what's behind it inside the box goes too.
          // Phones as well since the model got small (BiRefNet-lite was 115 MB); if it fails, the box's outline stays.
          if (isoBox) {
            try {
              const { cutoutFrames } = await import('./cutout.js?v=4');
              set({ stage: 'cameras', detail: 'Getting the cut-out model ready' }, true);
              ({ cutouts } = await cutoutFrames(session.frames, recon.cams, boxAlphas(session.frames, recon.cams, looseBox(isoBox)), {
                onDownload: f => set({ detail: `Downloading the cut-out model (once): ${Math.round(f * 100)}%` }),
                onProgress: (d, n) => set({ detail: `Cutting the object out of each frame: ${d} of ${n}` }),
              }));
            } catch (e) { keepLog(`cut-outs failed (${e.message}): using the box's outline`); }
          }
          // Only with real cut-outs: training on the box's outline alone was worse than cropping afterwards (the trainer
          // still sees the room behind the object inside the outline and fakes it with haze; pink shoe, 2026-12-02).
          if (isoBox && cutouts) cutDone = true, keepLog(`isolate: masked ${maskFrames(session.frames, recon.cams, isoBox, { cutouts })} frames with cut-outs`);
        }
        if (colmapInfo?.lap) try {
          const { isolationBox, boxAlphas } = await import('./isolate.js?v=13'), { leaveOut } = await import('./moved.js?v=1'), box = isolationBox(frameCams(), subjectPoints()), lap = new Set(colmapInfo.lap), base = n => n.replace(/-head(?=\.\w+$)/, '');
          if (box) keepLog(`moved: the subject left out of ${leaveOut(session.frames, recon.cams, boxAlphas(session.frames, recon.cams, box), n => lap.has(n) || lap.has(base(n)), headForTrain)} frames`);
        } catch (e) { keepLog(`moved: ${e.message}`); }
        // the subject's outline in some frames, for the air over it; before seeding, which lets go of the frames' pictures
        const outlines = [];
        // not on iOS: BiRefNet on its own GPU device beside the trainer's failed on the owner's iPhone, and the tab was lost as training began (2026-12-21)
        // phones: on the CPU, in a worker that's gone before training, and only for a head (close-ups and their whole frames). Not after a lost tab
        const asOutline = (c, alpha) => { const im = session.frames[c.imgIdx]; if (im && alpha) outlines.push({ crop: isHead(c), i: c.imgIdx, R: c.R, t: c.t, f: c.f, fy: c.fy, cx: c.cx, cy: c.cy, fw: im.fw, fh: im.fh, tw: im.tw, th: im.th, alpha }); };
        const heads = recon.cams.filter(isHead);
        if ((PHONE || headForTrain?.tracked) && !isolate && !room && tries < 3 && heads.length >= 12 && localStorage.getItem('splatlet.air') !== '0') try {
          const { cutoutsApart, withWhole } = await import('./cutout.js?v=4'), t0 = Date.now(), name = c => (session.frames[c.imgIdx]?.name || '').replace(/-head(?=\.\w+$)/, ''), whole = new Map(frameCams().map(c => [name(c), c]));
          const some = heads.filter((_, i) => Math.floor(i * 16 / heads.length) !== Math.floor((i - 1) * 16 / heads.length)), both = some.flatMap(c => whole.has(name(c)) ? [whole.get(name(c)), c] : []);
          set({ detail: 'Finding the outline' }, true); const { cutouts, why } = await cutoutsApart(session.frames, both, { onProgress: (d, n) => set({ detail: `Finding the outline: ${d} of ${n}` }) });
          for (const c of some) { const w = whole.get(name(c)), a = cutouts[c.imgIdx], b = w && cutouts[w.imgIdx]; if (a && b) { asOutline(w, b); asOutline(c, withWhole(a, session.frames[c.imgIdx], c, session.frames[w.imgIdx], w, b)); } }
          keepLog(`outlines: ${outlines.length} in ${((Date.now() - t0) / 1000).toFixed(0)} s${why ? `, then ${why}` : ''}`);
        } catch (e) { keepLog(`air: no outlines (${e.message})`); }
        else if (!isolate && !room && !IOS && localStorage.getItem('splatlet.air') !== '0') try {
          const { cutoutFrames } = await import('./cutout.js?v=4'), fc = frameCams(), want = PHONE ? 12 : 24, some = fc.filter((_, i) => i % Math.max(1, Math.ceil(fc.length / want)) === 0);
          set({ detail: 'Finding the subject’s outline' }, true); const { cutouts } = await cutoutFrames(session.frames, some, null, {});
          for (const c of some) asOutline(c, cutouts[c.imgIdx]);
        } catch (e) { keepLog(`air: no outlines (${e.message})`); }
        const k = ckptIter ? await runs.get(id) : null;
        if (k?.state) { k.recon.cams.forEach((c, i) => Object.assign(session.recon.cams[i], { R: c.R, t: c.t })); await session.seedFrom(k.state, { iter: k.iter }); keepLog(`carried on from step ${k.iter}`); }
        else if (cutDone) { const { looseBox, boxPoints } = await import('./isolate.js?v=13'); await session.seed({ hullOpts: { margin: 0.05, include: boxPoints(looseBox(isoBox)), dilatePx: 3 } }); } // dilatePx: fingers a few cut-outs miss stay
        else await session.seed(colmapInfo?.behind ? { appendGaussians: colmapInfo.behind } : {});
        // nothing grows in the empty air over the subject (js/air.js); splatlet.air = 0 turns it off for tests
        if (!isolate && !room && localStorage.getItem('splatlet.air') !== '0') try {
          const { emptyAir, headAir, walkVeil } = await import('./air.js?v=9'), over = emptyAir(frameCams(), solved, { outlines: outlines.filter(o => !o.crop) });
          let round = null; roundHead = rimHead = veil = null;
          if (outlines.some(o => o.crop)) {
            const { isolationBox } = await import('./isolate.js?v=13'), { headOf } = await import('./thumb.js?v=39'), up = isolationBox(frameCams(), solved)?.up;
            for (const o of outlines) if (o.crop) { const m = session.trainer?.camMeta.find(m => m.imgIdx === o.i); if (m) Object.defineProperties(o, { R: { get: () => m.R }, t: { get: () => m.t } }); }
            if (up) { const head = headOf(outlines.filter(o => o.crop).map(o => ({ ...o, w: o.fw, h: o.fh }))), followed = !!headForTrain?.tracked; round = headAir(outlines, head, up, solved, { followed }); rimHead = followed ? headAir(outlines, head, up, solved, { followed, rim: true }) : null; } if (round) keepLog(`air: kept clear round the head (${outlines.length} outlines)`);
          }
          roundHead = round; veil = walkVeil(frameCams(), solved); const e = Math.exp; air = over || round || veil ? (x, y, z, m, P, b) => !!(over?.(x, y, z) || round?.(x, y, z) || (P && veil?.(x, y, z, [e(P[b + 3]), e(P[b + 4]), e(P[b + 5])], [P[b + 6], P[b + 7], P[b + 8], P[b + 9]], 1 / (1 + e(-P[b + 13]))))) : null; if (air && session.trainer) { session.trainer.hullKill = air; keepLog(`air: kept clear over the subject (${outlines.length} outlines)`); }
        } catch (e) { keepLog(`air: ${e.message}`); }
        // a phone's splats spent on the subject (trainer focus): its hair and hood were a dozen big blobs (the owner's Splat 28). 4 with 70% of the splits
        // (focusSplit) and growing every 1000 steps: twice the splats on the person, three times on the head. Stronger (8, 90%, every 700)
        // fed the pale haze beside a head too, and Gabe got a fin at his neck; with the air round the head kept clear it was no surer (better once, worse once). splatlet.focus = weight for tests, 0 off
        // On computers for people too (2026-12-26): stamp, held out, head likeness 0.818 -> 0.837 (Hank), 0.849 -> 0.868 (Gabe outdoors: curls, 27.3 -> 28.2 dB); whole frames 0 to 0.3 dB less, not seen by eye.
        const FOCUS = +(localStorage.getItem('splatlet.focus') ?? (PHONE || headForTrain ? 4 : 0));
        if (FOCUS > 1 && !room && session.trainer) try {
          const { isolationBox, looseBox } = await import('./isolate.js?v=13'), b0 = isoBox || isolationBox(frameCams(), subjectPoints());
          if (b0) { const b = looseBox(b0), lo = b.floor ?? -b.r, u = b.up; session.trainer.opts.focus = (x, y, z) => { const v = [x - b.c[0], y - b.c[1], z - b.c[2]], h = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]; return h >= lo && h <= b.top + 0.05 * (b.top - lo) && Math.hypot(v[0] - u[0] * h, v[1] - u[1] * h, v[2] - u[2] * h) <= b.r; }; session.trainer.opts.focusWeight = FOCUS; keepLog(`focus: the subject's splats count ${FOCUS}x when growing`);
            // and of those a share for the head: its splats are the small ones, so long hair and a wide hoodie took them all and the face stayed soft
            // (the owner's mother, 2026-12-24: 768 -> 1256 on the face, held-out head 19.78 -> 20.44 dB, the rest the same). splatlet.headsplit = share for tests, 0 off
            const share = +(localStorage.getItem('splatlet.headsplit') ?? 0.35), H = headForTrain; if (H && share) { Object.assign(session.trainer.opts, { focusHead: (x, y, z) => Math.hypot(x - H.C[0], y - H.C[1], z - H.C[2]) < H.r, focusHeadSplit: share, focusHeadWeight: 6, focusHeadMin: 0.008 * H.r, ...TRAINER() }); keepLog(`focus: ${share} of the splits to the head first (radius ${H.r.toFixed(3)})`); } }
        } catch (e) { keepLog(`focus: ${e.message}`); }
        // nor behind a room's bare walls or in carved free air between cameras and confirmed surfaces (js/room.js)
        if (room && session.trainer) try {
          const { walled, roomFreeAir } = await import('./room.js?v=15');
          const behind = colmapInfo?.walls ? walled(...colmapInfo.walls, frameCams()).behind : null;
          if (colmapInfo?.air && localStorage.getItem('splatlet.air') !== '0') { const { inAir } = await import('./houseair.js?v=3'); air = inAir(colmapInfo.air, colmapInfo.shape); lastAir = inAir(colmapInfo.air, colmapInfo.shape, { last: true }); } // a house measured from its frames' depth: nothing hangs in its rooms or under its floor
          else if (localStorage.getItem('splatlet.air') !== '1') air = null; // opt-in (splatlet.air = 1) until checked on a real room: from 12-18 to now nothing was cleared in rooms
          else { air = roomFreeAir(frameCams(), recon.points, { behind }); if (air.cleared != null) keepLog(`room: ${air.cleared} of ${air.of} blocks of air kept clear`); } // recon.points, not plant()'s solved (only their places): solved.points threw, and nothing was cleared from 2026-12-18 to 12-20
          session.trainer.hullKill = air;
        } catch (e) { keepLog(`walls: ${e.message}`); }
      };
      await plant(); check();
      { const hs = session.trainer?.headStats; keepLog(`head free: ${HEADFREE() && headForTrain && closeUps >= HEAD_MIN ? 'on' : 'off'} (${closeUps} close-ups, ${session.trainer?.camMeta.filter(m => m.crop).length ?? '?'} marked${/markCrops/.test(String(session._setupTrainer)) ? '' : ', an old session.js'}, ${trainDim} px)${hs ? `, ${hs.maskPx} px of whole frames left to the crops; first crops: ${hs.crops.slice(0, 4).join(', ')}` : ''}${session.trainer ? `; crop cameras: ${session.trainer.camMeta.filter(m => m.crop).slice(0, 2).map(m => `f ${m.f?.toFixed(0)} c ${m.cx?.toFixed(0)},${m.cy?.toFixed(0)}`).join(' / ')}` : ''}`); }
      // Balance training steps evenly around the 360° orbit so sparse back-walk angles get as much background detail
      // as dense front-walk angles, and cap head crops at ~25% of steps so they don't starve the background.
      try {
        const metas = session?.trainer?.camMeta;
        if (metas?.length >= 8 && !room) { // a house has no middle to be filmed round: held out, house 1 scored 75.1 of 100 with these and 75.5 without, its worst tenth 39.5 and 42.2 (2026-12-28)
          const isCrop = m => /-head\.\w+$/.test(session.frames?.[m.imgIdx]?.name || '');
          const body = metas.map((m, i) => ({ m, i })).filter(x => !isCrop(x.m));
          const crops = metas.map((m, i) => ({ m, i })).filter(x => isCrop(x.m));
          const pos = m => [0, 1, 2].map(a => -(m.R[a] * m.t[0] + m.R[3 + a] * m.t[1] + m.R[6 + a] * m.t[2]));
          const Cs = body.map(x => pos(x.m));
          const ctr = [0, 1, 2].map(a => Cs.reduce((s, c) => s + c[a], 0) / (Cs.length || 1));
          const bins = new Array(12).fill(0), binOf = body.map((_, k) => {
            const b = Math.floor(((Math.atan2(Cs[k][0] - ctr[0], Cs[k][2] - ctr[2]) + Math.PI) / (2 * Math.PI)) * 12) % 12;
            bins[b]++; return b;
          });
          const active = bins.filter(Boolean).length || 1, avg = body.length / active;
          const w = new Float32Array(metas.length);
          let bodyTot = 0;
          body.forEach((x, k) => { const wt = Math.min(3, avg / Math.max(1, bins[binOf[k]])); w[x.i] = wt; bodyTot += wt; });
          if (crops.length) { const cw = (0.3 * bodyTot) / crops.length; crops.forEach(x => { w[x.i] = cw; }); }
          session.trainer.opts.camWeights = w;
        }
      } catch {}
      // Every CHECKPOINT_STEPS, and on leaving the app: the trainer's exact state, for plant() after a closed tab or lost GPU.
      let saving = false;
      const checkpoint = async () => {
        const ses = session;
        if (saving || !ses.trainer || ses.deviceLost) return;
        saving = true;
        try {
          const iter = ses.trainer.iter, state = await ses.exportRawState();
          if (ses !== session || ses.deviceLost || iter <= ckptIter) return;
          const moved = ses.trainer.camMeta, cams = solved.cams.map((c, i) => (moved[i] ? { ...c, R: Array.from(moved[i].R), t: Array.from(moved[i].t) } : c)); // where training has them by now
          await runs.put(id, { tag, pick, recon: { ...solved, cams }, colmap: colmapInfo, head: headForTrain, iter, state });
          ckptIter = iter;
        } catch {} finally { saving = false; } // a readback the lost GPU never finishes: the last checkpoint stands
      };
      onIter = it => { if (it - ckptIter >= CHECKPOINT_STEPS) checkpoint(); };

      // Show it training: a canvas the splat page can hold, with the same orbit as the lab.
      const { mountOrbit, cameraView } = await import('/lab/orbit.js?v=3');
      let metas = session.trainer.camMeta;
      const live = document.createElement('div'); live.className = 'live';
      const attach = () => {
        const canvas = document.createElement('canvas'); canvas.width = metas[0].w; canvas.height = metas[0].h;
        live.replaceChildren(canvas); session.view.attach(canvas);
      };
      attach();
      const orbit = mountOrbit(live, { setCamera: c => session.view.setCamera(c) }, metas, { w: metas[0].w, h: metas[0].h }); // follows a rebuilt session
      ctrl.live = live;

      // Train, pausing in the background and rebuilding after a lost GPU.
      await new Promise((resolve, reject) => {
        let rebuilds = 0, busy = false, over = false;
        const end = f => { over = true; document.removeEventListener('visibilitychange', onVisible); f(); };
        onEnd = () => end(resolve);
        async function carryOn() {
          if (over || busy || ctrl.stopped || document.visibilityState !== 'visible') return;
          if (!session.deviceLost && !loopDead) { if (!session.training) session.start(); return; }
          loopDead = false;
          if (++rebuilds > 3) return end(() => reject(new Friendly('Your phone kept taking the graphics chip back, usually from running low on memory. Close other apps and try again.')));
          busy = true;
          try {
            set({ stage: 'training', detail: ckptIter ? `Carrying on from step ${ckptIter.toLocaleString()}` : 'Starting training again' }, true);
            try { session.dispose(); } catch {}
            await reload(); check(); await plant(); check();
            metas = session.trainer.camMeta;
            attach(); orbit.place();
            session.start();
          } catch (e) { end(() => reject(e)); } finally { busy = false; }
        }
        function onVisible() { if (document.visibilityState === 'hidden') { if (session.training) { session.pause(); checkpoint(); away(); } } else carryOn(); }
        onLost = () => { if (document.visibilityState === 'hidden') away(); carryOn(); };
        document.addEventListener('visibilitychange', onVisible);
        set({ stage: 'training', progress: 0.25, detail: 'Training' }, true);
        if (document.visibilityState === 'hidden') away(); else session.start();
      });
      check();

      set({ stage: 'packing', progress: 0.9, eta: 15, detail: 'Packing it to view on a phone' }, true);
      const fc0 = frameCams();
      const view = cameraView(fc0.length >= 4 ? fc0 : metas);
      if (room) { view.room = true; if (colmapInfo?.shape) { view.shape = colmapInfo.shape; if (colmapInfo.shape.ax?.[1]) view.up = colmapInfo.shape.ax[1]; } if (colmapInfo?.cloud) view.cloud = 'points.bin'; if (colmapInfo?.photos) view.photos = 'photos.bin'; } // its walls and best points, for its 3D model (js/room.js)
      // The subject's box goes with the view, so a mesh (js/mesh.js) can be made of the subject alone later
      try {
        const { isolationBox } = await import('./isolate.js?v=13'), box = isoBox || isolationBox(fc0, subjectPoints());
        if (box) view.box = { c: box.c, up: box.up, floor: box.floor, r: box.r, top: box.top };
      } catch (e) { keepLog(`subject box not saved: ${e.message}`); }
      try { // and the filming cameras (whole frames, at most 60), so a mesh can be fused from depth drawn from each of them
        const off = new Set([...colmapInfo?.bad || [], ...colmapInfo?.adrift || []]), fc = frameCams(), every = Math.max(1, Math.ceil(fc.length / (room ? 1250 : 60))), r5 = v => Math.round(Number(v) * 1e5) / 1e5;
        view.cams = fc.filter((_, i) => i % every === 0).map(c => {
          const fr = session.frames?.[c.imgIdx], w = c.w ?? fr?.fw, h = c.h ?? fr?.fh;
          return { R: Array.from(c.R, v => r5(v)), t: Array.from(c.t, v => r5(v)), f: r5(c.f), fy: r5(c.fy ?? c.f), cx: r5(c.cx ?? w / 2), cy: r5(c.cy ?? h / 2), w, h, ...(off.has(fr?.name) ? { off: 1 } : {}) };
        }).filter(c => c.w && c.h && Number.isFinite(c.f));
      } catch (e) { view.camsError = e.message; keepLog(`cameras not saved with the view: ${e.message}`); }
      // A few photos of the head from all round it (up to 24, one in each 15° of the walk), cut at the frame's
      // full resolution with their cameras: the frames are deleted after training, and a 3D model's face is textured from
      // the clearest one (js/texture.js): one clear source, not a blend of the splat's soft drawings (2026-12-05).
      const faces = [];
      // head free: each frame's head-crop pose as training left it (the head where it was in that frame). The face photo
      // is drawn with it, and each body photo carries it for the head (texture.js), so a head that turned while filming
      // doesn't come out as photos of it a little apart: a split face, a smeared profile, a dark patch on the neck (Gabe)
      const headPose = new Map();
      if (HEADFREE()) for (const m of session?.trainer?.camMeta || []) { const nm = session.frames?.[m.imgIdx]?.name || ''; if (/-head\.\w+$/.test(nm)) headPose.set(nm.replace(/-head(\.\w+)$/, '$1'), { R: Array.from(m.R), t: Array.from(m.t) }); }
      try {
        const { headSphere, headWindows, windowCamera, cutWindows, sharpness } = await import('./head.js?v=25'), r5 = v => Math.round(Number(v) * 1e5) / 1e5;
        const fc = frameCams().map(c => { const fr = session.frames?.[c.imgIdx], w = c.w ?? fr?.fw, h = c.h ?? fr?.fh; return { name: fr?.name, R: Array.from(c.R), t: Array.from(c.t), f: c.f, fx: c.f, fy: c.fy ?? c.f, cx: c.cx ?? w / 2, cy: c.cy ?? h / 2, w, h }; })
          .filter(c => c.name && c.w && files.some(f => f.name === c.name));
        const head = fc.length >= 8 ? headSphere(fc, subjectPoints()) ?? (session.frames?.some(f => /-head\.\w+$/.test(f?.name || '')) ? headSphere(fc, subjectPoints(), true) : null) : null; // close-ups without a standing person: one sitting (head.js seated)
        // how far the head turned against the body while filming: each head crop's pose as training left it against its
        // frame's (degrees). A head that kept moving comes out soft however it's trained (the user's friend Hank looked
        // around and up through a minute of filming, 2026-12-08); saved with the view so the page can say why
        if (headPose.size >= 6) {
          const turns = fc.filter(c => headPose.has(c.name)).map(c => { const A = headPose.get(c.name).R, B = c.R; let tr = 0; for (let i = 0; i < 9; i++) tr += A[i] * B[i]; return Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) * 180 / Math.PI; }).sort((x, y) => x - y);
          if (turns.length >= 6) { view.headTurn = { median: +turns[turns.length >> 1].toFixed(1), p90: +turns[Math.floor(0.9 * (turns.length - 1))].toFixed(1), n: turns.length }; keepLog(`head turned against the body: median ${view.headTurn.median}°, 90% under ${view.headTurn.p90}° (${turns.length} crops)`); }
        }
        if (head?.sat) view.sat = true; // the model's face is looked for as on someone sitting (js/face.js)
        if (head) {
          // the frames as files may be larger than the cameras' pixels: windows are cut in the file's own pixels
          const bm = await createImageBitmap(files.find(f => f.name === fc[0].name)), sc = bm.width / fc[0].w; bm.close();
          const big = fc.map(c => ({ ...c, f: c.f * sc, fx: c.fx * sc, fy: c.fy * sc, cx: c.cx * sc, cy: c.cy * sc, w: Math.round(c.w * sc), h: Math.round(c.h * sc) }));
          const wins = headWindows(big, head), bins = new Map(), u = head.up, a0 = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
          const ax = (v => { const l = Math.hypot(...v); return v.map(x => x / l); })([u[1] * a0[2] - u[2] * a0[1], u[2] * a0[0] - u[0] * a0[2], u[0] * a0[1] - u[1] * a0[0]]), ay = [u[1] * ax[2] - u[2] * ax[1], u[2] * ax[0] - u[0] * ax[2], u[0] * ax[1] - u[1] * ax[0]];
          // the camera's direction from the head, round the up axis, in 15° bins: with 30° the nearest to straight on was
          // 20° off on both sides of the user's face, though the video had head-on frames (2026-12-05)
          for (const w of wins) {
            const k = big[w.i], C = [0, 1, 2].map(j => -(k.R[j] * k.t[0] + k.R[3 + j] * k.t[1] + k.R[6 + j] * k.t[2])), d = C.map((v, j) => v - head.C[j]);
            const bin = Math.floor(((Math.atan2(d[0] * ay[0] + d[1] * ay[1] + d[2] * ay[2], d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) + Math.PI) / (2 * Math.PI)) * 24) % 24;
            if (!bins.has(bin)) bins.set(bin, []); bins.get(bin).push(w);
          }
          // in each, the sharpest of the windows nearly as big as the biggest (the head nearly as close): the biggest alone
          // was often a frame smeared by the walk, and a model's face is only as sharp as its one photo (2026-12-05)
          const picks = [];
          for (const ws of bins.values()) {
            const top = Math.max(...ws.map(w => w.w)); let best = null, bs = -1;
            for (const w of ws.filter(w => w.w >= 0.85 * top)) { const sh = await sharpness(files.find(f => f.name === big[w.i].name), w); if (sh > bs) { bs = sh; best = w; } }
            picks.push(best);
          }
          const chosen = picks.map((w, n) => ({ ...w, frame: big[w.i].name, name: `face-${n}.jpg` }));
          const cut = await cutWindows(files, chosen);
          chosen.forEach((w, n) => { const c = windowCamera(big[w.i], w, w.name), hp = headPose.get(w.frame); faces.push({ file: cut[n], cam: { file: w.name, R: (hp?.R || c.R).map(r5), t: (hp?.t || c.t).map(r5), ...(hp ? { headFree: true } : {}), f: r5(c.fx), fy: r5(c.fy), cx: r5(c.cx), cy: r5(c.cy), w: c.w, h: c.h } }); });
          view.faces = faces.map(x => x.cam);
        }
      } catch (e) { keepLog(`face photos not kept: ${e.message}`); }
      // And photos of the whole body (up to 16, the sharpest in each 22.5° round it), cut at the frame's resolution with
      // their cameras: a 3D model's fine detail (a print, the letters on trousers) comes from them, on the splat's colour
      // (js/texture.js). The splat alone is too soft to read lettering (the user's track pants, 2026-12-05).
      try {
        const { bodyWindows, windowCamera, cutWindows, sharpness } = await import('./head.js?v=25'), r5 = v => Math.round(Number(v) * 1e5) / 1e5;
        const fc = frameCams().map(c => { const fr = session.frames?.[c.imgIdx], w = c.w ?? fr?.fw, h = c.h ?? fr?.fh; return { name: fr?.name, R: Array.from(c.R), t: Array.from(c.t), f: c.f, fx: c.f, fy: c.fy ?? c.f, cx: c.cx ?? w / 2, cy: c.cy ?? h / 2, w, h }; })
          .filter(c => c.name && c.w && files.some(f => f.name === c.name));
        if (view.box && fc.length >= 8) {
          const bm = await createImageBitmap(files.find(f => f.name === fc[0].name)), sc = bm.width / fc[0].w; bm.close();
          const big = fc.map(c => ({ ...c, f: c.f * sc, fx: c.fx * sc, fy: c.fy * sc, cx: c.cx * sc, cy: c.cy * sc, w: Math.round(c.w * sc), h: Math.round(c.h * sc) }));
          const byBin = new Map();
          for (const w of bodyWindows(big, view.box)) { const b = Math.floor(((w.az + Math.PI) / (2 * Math.PI)) * 16) % 16; if (!byBin.has(b)) byBin.set(b, []); byBin.get(b).push(w); }
          const chosen = [];
          for (const ws of byBin.values()) { // the sharpest frame in each direction: a blurred frame can't add detail
            let best = null, bs = -1;
            for (const w of ws) { const s = await sharpness(files.find(f => f.name === big[w.i].name), w); if (s > bs) { bs = s; best = w; } }
            chosen.push({ ...best, frame: big[best.i].name, name: `body-${chosen.length}.jpg` });
          }
          const cut = await cutWindows(files, chosen), bodies = [];
          chosen.forEach((w, n) => { const c = windowCamera(big[w.i], w, w.name), hp = headPose.get(w.frame); bodies.push({ file: cut[n], cam: { file: w.name, R: c.R.map(r5), t: c.t.map(r5), ...(hp ? { hR: hp.R.map(r5), ht: hp.t.map(r5) } : {}), f: r5(c.fx), fy: r5(c.fy), cx: r5(c.cx), cy: r5(c.cy), w: c.w, h: c.h } }); });
          view.bodies = bodies.map(x => x.cam); faces.push(...bodies); // uploaded with the head photos, before view.json
          keepLog(`kept ${bodies.length} body photos`);
        }
      } catch (e) { keepLog(`body photos not kept: ${e.message}`); }
      const { compressPlyBlob } = await import('./ply-compress.js?v=4');
      if (session.testCams?.length) { // tests (SESSION evalFrames): held-out pictures scored as placed, and after their own camera is fitted to the splat
        const t = session.trainer, crops = session.testCams.filter(i => t.camMeta[i].crop);
        const { sameSize, drawing, photo } = await import('./ruler.js?v=1');
        const score = async (what, cams, steps) => {
          const L = []; for (const i of cams) {
            const m = t.camMeta[i], F = session.frames[m.imgIdx], was = await t.evalCamPsnr(i), fit = await t.evalCamPsnrRefined(i, steps);
            L.push({ n: F.name.slice(0, 4), was, fit, same: sameSize(await drawing(t, m), await photo(t, m), m.w, m.h, m.crop ? 224 : 640) });
          }
          if (!L.length) return; const S = L.map(x => x.same).filter(Boolean), of = k => (S.reduce((a, x) => a + x[k], 0) / S.length).toFixed(4); if (S.length) keepLog(`held out ${what} at the same size: ${S.length}, ${of('db')} dB, ssim ${of('ssim')}`); const avg = f => (L.reduce((a, x) => a + x[f], 0) / L.length).toFixed(3); keepLog(`held out ${what}: ${L.length}, as placed ${avg('was')} dB, fitted ${avg('fit')} dB`);
          for (let i = 0; i < L.length; i += 12) keepLog(`held out each ${what}: ${L.slice(i, i + 12).map(x => `${x.n}/${x.was.toFixed(2)}/${x.fit.toFixed(2)}`).join(' ')}`);
        };
        await score('frame', session.testCams.filter(i => !t.camMeta[i].crop), 100); await score('head and wall', crops, 200);
        // again on the person's own pixels: a close-up's camera that follows the head sees the wall behind it shifted, which says nothing about the face
        for (const i of crops) session.frames[t.camMeta[i].imgIdx].rgb ??= await photo(t, t.camMeta[i]); // phones have let go of it
        const { cutoutsApart } = await import('./cutout.js?v=4'), { cutouts, why } = await cutoutsApart(session.frames, crops.map(i => t.camMeta[i]), { most: 300000 }); if (why) keepLog(`held out: outlines stopped (${why})`);
        const cut = crops.filter(i => cutouts[t.camMeta[i].imgIdx]);
        for (const i of cut) {
          const m = t.camMeta[i], rgb = await photo(t, m), a = cutouts[m.imgIdx], r = Math.max(m.w, m.h) / 2.8, px = new Uint32Array(m.w * m.h);
          for (let p = 0; p < px.length; p++) if (rgb[p * 3] >= 0 && a[p] > 128 && (p % m.w + 0.5 - m.w / 2) ** 2 + (Math.floor(p / m.w) + 0.5 - m.h + 1.7 * r) ** 2 < (1.05 * r) ** 2) px[p] = (255 << 24 | Math.round(rgb[p * 3 + 2] * 255) << 16 | Math.round(rgb[p * 3 + 1] * 255) << 8 | Math.round(rgb[p * 3] * 255)) >>> 0;
          t.device.queue.writeBuffer(t.bufTarget, m.offset * 4, px);
        }
        await score('head', cut, 200);
      }
      let raw = await session.exportPlyBlob();
      if (isolate) { // only the filmed object: no floor, walls or things around it (js/isolate.js)
        const { isolationBox, looseBox, isolatePly } = await import('./isolate.js?v=13'), box = isoBox || isolationBox(frameCams(), subjectPoints());
        if (box) { const o = await isolatePly(raw, cutDone ? looseBox(box) : box); raw = o.blob; keepLog(`isolated the object: kept ${o.kept} of ${o.of} splats`); }
        else keepLog('isolation: too little to find the object by, so the whole scene is kept');
      }
      // stray splats far out in empty space dropped (isolate.js strayKeep): the walk's middle and radius from the cameras
      if (!room) try {
        const { dropStrays } = await import('./isolate.js?v=13'), C = frameCams().map(c => [0, 1, 2].map(i => -(c.R[i] * c.t[0] + c.R[3 + i] * c.t[1] + c.R[6 + i] * c.t[2])));
        if (C.length >= 4) {
          const m = [0, 1, 2].map(a => C.reduce((x, c) => x + c[a], 0) / C.length), R = Math.max(...C.map(c => Math.hypot(c[0] - m[0], c[1] - m[1], c[2] - m[2])));
          const o = await dropStrays(raw, m, R, { out: colmapInfo?.behind?.far }); if (o.kept < o.of && o.kept >= 0.75 * o.of) { raw = o.blob; keepLog(`dropped ${o.of - o.kept} stray splats far from the scene`); }
        }
      } catch (e) { keepLog(`strays not dropped: ${e.message}`); }
      else try { // room: drop spiky needles, lens-hugging floaters, and far strays
        const { filterPly } = await import('./isolate.js?v=13'), C = frameCams().map(c => [0, 1, 2].map(i => -(c.R[i] * c.t[0] + c.R[3 + i] * c.t[1] + c.R[6 + i] * c.t[2])));
        if (C.length >= 4) {
          const m = [0, 1, 2].map(a => C.reduce((x, c) => x + c[a], 0) / C.length), R = Math.max(0.5, ...C.map(c => Math.hypot(c[0] - m[0], c[1] - m[1], c[2] - m[2])));
          // how far the room reaches: its solve points (98th percentile from the walk's middle). Filmed in a loop round the middle, the
          // walk is a metre across and 2x its radius cut off the far walls, the blinds and the kitchen beyond (2026-12-19)
          const pd = (recon?.points || []).map(q => Math.hypot(q.X[0] - m[0], q.X[1] - m[1], q.X[2] - m[2])).sort((a, b) => a - b), D = pd.length > 100 ? pd[Math.floor(0.98 * pd.length)] : 0, ref = Math.max(R, D / 2);
          const maxR2 = Math.max(2.0 * R, 1.2 * D) ** 2, metre = colmapInfo?.shape?.house?.u, camR2 = Math.min(0.05 * R, metre ? 0.08 * metre : Infinity) ** 2 /* a house: 8 cm. 5% of a long walk was 39 cm, and wherever the phone had passed close to a wall it cut a hole in it, after training, with nothing left to close it: the front door in house 2, the wall behind its beanbag (2026-12-27) */, needleS = Math.log(0.015 * ref);
          const o = await filterPly(raw, (d, n, st, x, names) => {
            const s0 = names.indexOf('scale_0'), keep = new Uint8Array(n);
            for (let i = 0; i < n; i++) {
              const p = i * st, px = d[p + x], py = d[p + x + 1], pz = d[p + x + 2];
              if ((px - m[0]) ** 2 + (py - m[1]) ** 2 + (pz - m[2]) ** 2 > maxR2) continue;
              if (s0 >= 0) {
                const [, mid, ms] = [d[p + s0], d[p + s0 + 1], d[p + s0 + 2]].sort((a, b) => a - b);
                // nothing is dropped for being big: big is what a plain wall or floor is made of. From 2026-12-18 to 24 those went, and rooms were full of holes
                if (ms > needleS && ms - mid > 2.4) continue; // spikes: 11x longer than they are wide (not thick: a disc on a wall is thin)
              }
              let nearCam = false;
              for (let k = 0; k < C.length; k++) { const c = C[k]; if ((px - c[0]) ** 2 + (py - c[1]) ** 2 + (pz - c[2]) ** 2 < camR2) { nearCam = true; break; } }
              if (!nearCam) keep[i] = 1;
            }
            return keep;
          });
          if (o.kept < o.of && o.kept >= 50000) { raw = o.blob; keepLog(`room cleanup: kept ${o.kept} of ${o.of} (dropped ${o.of - o.kept} floaters and needles)`); }
          else keepLog(`room cleanup skipped: kept ${o.kept} of ${o.of}`);
        }
      } catch (e) { keepLog(`room cleanup: ${e.message}`); }
      let trimmed = 0; if (air) try { // what drifted over the subject after the last clear-out
        const { filterPly } = await import('./isolate.js?v=13'), { trimTips } = await import('./air.js?v=9'), o = await filterPly(raw, (d, n, st, x, names) => { if (roundHead) { trimmed = trimTips(d, n, st, names, roundHead); keepLog(`air: ${trimmed} splats reaching out from the head trimmed`); } const keep = new Uint8Array(n); for (let i = 0; i < n; i++) keep[i] = (lastAir || air)(d[i * st + x], d[i * st + x + 1], d[i * st + x + 2]) ? 0 : 1; if (rimHead) { let m = 0; for (let i = 0; i < n; i++) if (keep[i] && rimHead(d[i * st + x], d[i * st + x + 1], d[i * st + x + 2])) { keep[i] = 0; m++; } keepLog(`air: ${m} splats of a pale rim round the hair dropped`); } if (veil) { let v = 0; const [sc, ro, op] = ['scale_0', 'rot_0', 'opacity'].map(k => names.indexOf(k)), e = Math.exp; for (let i = 0, b = 0; i < n; i++, b += st) if (keep[i] && veil(d[b + x], d[b + x + 1], d[b + x + 2], [e(d[b + sc]), e(d[b + sc + 1]), e(d[b + sc + 2])], [d[b + ro], d[b + ro + 1], d[b + ro + 2], d[b + ro + 3]], 1 / (1 + e(-d[b + op])))) { keep[i] = 0; v++; } keepLog(`air: ${v} veils of background dropped`); } return keep; });
        if (trimmed) raw = o.blob; if (o.kept < o.of) { raw = o.blob; keepLog(`air: ${o.of - o.kept} splats ${room ? 'in empty air' : 'over the subject'} dropped`); }
      } catch (e) { keepLog(`air: ${e.message}`); }
      if (room && localStorage.getItem('splatlet.palette') !== '0') try { // no splat in a colour the video never shows (js/palette.js); phones have let go of the frames by now
        const { palette, plainPalette, onlyFilmed } = await import('./palette.js?v=2'), real = session.frames.filter(f => !isModel(f.name)), P = palette(real), u = colmapInfo?.shape?.house?.u, big = u ? { P: plainPalette(real.map(f => ({ rgb: f.rgb, w: f.tw }))), over: 0.02 * u } : null; if (P) { const { filterPly } = await import('./isolate.js?v=13'); let c = 0; const o = await filterPly(raw, (d, n, st, x, names) => { c = onlyFilmed(d, n, st, names, P, big); return new Uint8Array(n).fill(1); }); raw = o.blob; keepLog(`colours: ${c} of ${o.of} splats in one the video never shows brought to the nearest it does`); }
      } catch (e) { keepLog(`colours: ${e.message}`); }
      if (!room && faces.some(x => x.cam.file.startsWith('face-')) && localStorage.getItem('splatlet.skintone') !== '0') try { // cold light on a person: warmed until their skin is skin (js/skintone.js)
        const { castIn, warmSplats, warmJpeg } = await import('./skintone.js?v=3'), cast = await castIn(faces.filter(x => x.cam.file.startsWith('face-')).map(x => x.file));
        if (cast) { const { filterPly } = await import('./isolate.js?v=13'), photos = []; for (const x of faces) photos.push(await warmJpeg(x.file, cast)); raw = (await filterPly(raw, (d, n, st, x, names) => { warmSplats(d, n, st, names, cast); return new Uint8Array(n).fill(1); })).blob; faces.forEach((x, i) => { x.file = photos[i]; }); keepLog(`skin: ${cast.was} times as blue as green, warmed by ${cast.gain.map(v => v.toFixed(2)).join(' ')}`); }
      } catch (e) { keepLog(`skin: ${e.message}`); }
      const ply = await compressPlyBlob(raw);
      // Training can run away to numbers that aren't numbers, and the packing leaves those splats out: an empty scan was once saved as finished
      if (ply.n < 500 || ply.n < 0.5 * ply.of) { keepLog(`only ${ply.n} of ${ply.of} splats have sound numbers`); throw new Friendly('This one came out empty: the cameras were placed wrong, so there was nothing to build on. Try the same video again, or film it again, slower and all the way round.'); }
      const MB = n => (n / 1048576).toFixed(1); set({ progress: 0.94, detail: `Uploading ${MB(ply.size)} MB` }, true);
      const { sendSure } = await import('./send.js?v=1'), put = (path, body, type, onProgress) => sendSure(`/api/jobs/${id}/${path}`, body, { type, headers: { 'x-phone-token': token }, onProgress },
        { done: async () => path === 'splat.ply' && (await fetch(`/api/jobs/${id}`).then(r => r.json())).status === 'ready' });
      // How far the splat itself has got: it keeps the watchdog from taking a slow upload for a stuck one, and the server from taking this
      // device for gone. The server isn't told near the end: a late word could land after the file and undo its "ready".
      const up0 = performance.now(), sent = (n, of) => { const left = (performance.now() - up0) / 1000 * (of - n) / Math.max(1, n); quiet = left < 15; set({ progress: 0.94 + 0.05 * n / of, eta: Math.ceil(left), detail: `Uploading ${MB(n)} of ${MB(of)} MB` }); };
      for (const x of faces) await put(x.cam.file, x.file, 'image/jpeg').catch(e => keepLog(`photo ${x.cam.file} not kept: ${e.message}`));
      try { // its picture for the lists, drawn from the splat itself (js/thumb.js)
        const { drawThumb } = await import('./thumb.js?v=39'), { readSplats } = await import('./mesh.js?v=44'), T = drawThumb(readSplats(await ply.arrayBuffer()), view);
        if (T) { const c = new OffscreenCanvas(T.w, T.h); c.getContext('2d').putImageData(new ImageData(T.rgba, T.w, T.h), 0, 0); await put('pic.jpg', await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }), 'image/jpeg'); }
      } catch (e) { keepLog(`picture not made: ${e.message}`); }
      if (view.cloud) await put(view.cloud, colmapInfo.cloud, 'application/octet-stream').catch(e => { delete view.cloud; keepLog(`measured surfaces not kept: ${e.message}`); });
      if (view.photos) await put(view.photos, colmapInfo.photos, 'application/octet-stream').catch(e => { delete view.photos; keepLog(`frames for its 3D model not kept: ${e.message}`); });
      await put('view.json', JSON.stringify(view), 'application/json');
      await put('log.txt', logLines.join('\n').slice(-60000), 'text/plain').catch(() => {}); // kept with good runs too, for working out a rough one (Splat 5's remake, 2026-12-10)
      if (PHONE && lastIps && !localStorage.getItem('splatlet.iters')) learn(`splatlet.speed.${DIM}`, lastIps); // this phone's training speed at this size
      await sending; quiet = true; await put('splat.ply', ply, 'application/octet-stream', sent);
      set({ stage: 'ready', progress: 1, eta: 0, detail: 'Ready' });
      runs.delete(id);
    } catch (e) {
      // A clear reason (bad video, lost GPU) fails the job; anything else leaves it to be picked up again next time.
      // A run that can't go on (a bad video, a deleted splat) is thrown away; anything else is kept to carry on next time.
      if (e instanceof Friendly || ctrl.stopped) runs.delete(id);
      if (e instanceof Friendly && !ctrl.stopped) {
        ctrl.state.error = e.message;
        await api('progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'failed', error: e.message, log: logLines.join('\n') }) }).catch(() => {});
      }
      throw e;
    } finally {
      document.removeEventListener('visibilitychange', onVis); removeEventListener('beforeunload', onLeave);
      wake?.(); wake = null;
      document.documentElement.classList.remove('making');
      try { session?.dispose(); } catch {}
    }
  })();
  // The watchdog: a run that shows no progress for 10 minutes while on screen has hung (a GPU or a worker that never
  // answers: a first-time user's sat at "Matching frames 1263 of 2260" for 30 minutes inside Instagram's browser,
  // 2026-12-08). It's failed with its log, so it says so and can be tried again, instead of hanging there. Off screen
  // doesn't count: the phone pauses then. 10 minutes: one COLMAP step can be silent for several on a phone.
  const STALL = +localStorage.getItem('splatlet.stall') || 10 * 60e3; // splatlet.stall: a shorter limit, for testing
  const TICK = Math.min(15e3, STALL / 4);
  ctrl.promise = new Promise((resolve, reject) => {
    let last = Date.now();
    const tick = setInterval(async () => {
      const past = Math.min(Date.now() - last, 120e3); last = Date.now(); // the clock, not the count: a hidden tab's timers run slow; capped, so a laptop's sleep isn't a stall
      if (ctrl.stopped || (PHONE && document.visibilityState !== 'visible')) return; // a computer works on in a hidden tab, so there it counts
      // COLMAP's mapping says nothing while it runs ("placing cameras (a few minutes)"): with all three laps a
      // computer took 5 minutes there on the user's friend Hank (2026-12-08), and a phone takes longer, so 3x the limit
      if ((stillFor += past) < STALL * (/a few minutes/.test(ctrl.state.detail || '') ? 3 : 1)) return;
      clearInterval(tick); clearInterval(pulse);
      const at = ctrl.state.detail || ctrl.state.stage, mins = Math.round(stillFor / 6e3) / 10;
      keepLog(`watchdog: no progress for ${mins} minutes on screen, at "${at}"`);
      const e = new Friendly(`This ${PHONE ? 'phone' : 'computer'} stopped making progress (stuck at “${at}” for ${Math.round(mins)} minutes), probably out of memory${inAppBrowser ? ` in ${inAppBrowser}'s built-in browser` : ''}. Try again${PHONE ? ' in Safari or Chrome, or make it on a computer instead (Another device or Render queue)' : ''}.`);
      ctrl.stopped = true; ctrl.state.error = e.message; runs.delete(id);
      await api('progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'failed', error: e.message, log: logLines.join('\n') }) }).catch(() => {});
      document.removeEventListener('visibilitychange', onVis); removeEventListener('beforeunload', onLeave);
      wake?.(); wake = null; document.documentElement.classList.remove('making');
      try { session?.dispose(); } catch {}
      reject(e);
    }, TICK);
    const over = () => { clearInterval(tick); clearInterval(pulse); };
    run.then(v => { over(); resolve(v); }, e => { over(); reject(e); });
  });
  return ctrl;
}
