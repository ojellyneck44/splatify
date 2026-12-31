// A house's last look before its splat trains, off the page's own thread (2026-12-29). With the kept photos to hand: the slanted wall beside its stairs, stairs put where they belong (houseknee.js), rooms nobody filmed
// (houseclosed.js), and views drawn from its painted model for the splat to learn from (scaffold.js).
// In: { photos: packPhotos' bytes, maps: [{ R, t, w, h, fx, fy, cx, cy, depth, seen }] (the frames that lie right), shape, air, n }; out: { shape, air, moved: [[x, y, z] or null, a map each], views: [{ R, t, f, w, h, jpeg, depth, dw, dh }], log }
import { readPhotos } from './housepaint.js?v=18';
import { kneed, shifted } from './houseknee.js?v=2';
import { closedRooms, closets, noStubs } from './houseclosed.js?v=3';
import { houseAir, floorField, shownBehind } from './houseair.js?v=3';
import { scaffold } from './scaffold.js?v=11';
const picture = async jpeg => { const b = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' })), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close(); return { rgba: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }; };
const half = async jpeg => { const b = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' })), w = Math.round(b.width * 480 / Math.max(b.width, b.height)), h = Math.round(b.height * 480 / Math.max(b.width, b.height)), c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, w, h); b.close(); return { rgba: g.getImageData(0, 0, w, h).data, w, h }; };
onmessage = async ({ data: { photos, maps, shape, air, n } }) => {
  const log = [], say = s => log.push(s); let moved = maps.map(() => null), views = []; const buf = photos.buffer.slice(photos.byteOffset, photos.byteOffset + photos.length), V = readPhotos(buf, picture);
  try {
    const k = await kneed(shape, readPhotos(buf, half), { maps, log: say }); if (k.shape !== shape) { shape = k.shape; moved = k.moved.length ? k.moved : moved; for (const v of V) { const i = maps.findIndex(m => m.R.every((r, j) => Math.abs(r - v.R[j]) < 1e-5) && m.t.every((r, j) => Math.abs(r - v.t[j]) < 1e-4)); if (moved[i]) v.t = shifted(v, moved[i]); }
      maps = maps.map((m, i) => (moved[i] ? { ...m, t: shifted(m, moved[i]), seen: (m.seen || []).map(p => p.map((q, j) => q + moved[i][j])) } : m)); const pts = maps.flatMap(m => m.seen || []); air = { ...houseAir(maps, shape, pts), floor: floorField(pts, shape), shown: shownBehind(maps, shape) }; }
    shape = { ...shape, house: closedRooms(closets(noStubs(shape.house), maps, { ax: shape.ax, floor: shape.planes.find(p => p.axis === 1 && p.side < 0).at, log: say }), { log: say }) };
  } catch (e) { say(`stairs and closed rooms: ${e.message}`); }
  try {
    const m0 = maps[0], f = m0.fx / m0.w * 540, dw = m0.w, dh = m0.h, h = Math.round(540 * m0.h / m0.w / 2) * 2; if (n > 0) for (const v of await scaffold(shape, V, { cams: maps, air, n, w: 540, h, f, log: say })) {
      const c = new OffscreenCanvas(v.w, v.h), g = c.getContext('2d'), I = g.createImageData(v.w, v.h); for (let i = 0; i < v.w * v.h; i++) { I.data.set(v.rgb.subarray(3 * i, 3 * i + 3), 4 * i); I.data[4 * i + 3] = 255; } g.putImageData(I, 0, 0);
      const depth = new Float32Array(dw * dh); for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) depth[y * dw + x] = v.depth[Math.floor((y + 0.5) * v.h / dh) * v.w + Math.floor((x + 0.5) * v.w / dw)]; // a corner of the picture, not a blend: -1 beside a wall would come out as a place in the air
      views.push({ R: v.R, t: v.t, f: v.f, w: v.w, h: v.h, dw, dh, depth, jpeg: await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer() }); }
  } catch (e) { say(`views of its model: ${e.message}`); views = []; }
  postMessage({ shape, air, moved, views, log });
};
