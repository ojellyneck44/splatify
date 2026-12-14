// js/stereo.js off the page's thread: { files, cams, points, size } in (the frames the cameras are of; size: the room's, in the solve's
// units), { progress } and then { cloud: { pos, rgb, cell }, frames, secs } or { error } out.
import { stereo, agreed, fuse } from './stereo.js?v=1';
onmessage = async ({ data: { files, cams, points, size } }) => {
  try {
    const t = performance.now(), adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!adapter) throw new Error('no WebGPU here');
    const device = await adapter.requestDevice(), W = 480, H = Math.round(W * cams[0].h / cams[0].w), lost = new Promise((_, no) => { device.lost.then(i => no(new Error(`the GPU was lost (${i.message})`))); device.addEventListener('uncapturederror', e => no(new Error(e.error.message))); }); lost.catch(() => {});
    const by = new Map(files.map(f => [f.name, f])), some = cams.filter(c => by.has(c.name)).slice(0, 256), c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; // 256: the most layers a texture is sure to have
    const picture = async i => { const b = await createImageBitmap(by.get(some[i].name)); x.drawImage(b, 0, 0, W, H); b.close(); return x.getImageData(0, 0, W, H).data; }, gray = [];
    for (let i = 0; i < some.length; i++) { const d = await picture(i), g = new Uint8Array(W * H); for (let p = 0; p < g.length; p++) g[p] = 0.3 * d[4 * p] + 0.6 * d[4 * p + 1] + 0.1 * d[4 * p + 2]; gray.push(g); }
    const raw = await Promise.race([stereo(device, some, gray, W, H, points, { onProgress: p => postMessage({ progress: 0.8 * p }) }), lost]); device.destroy();
    const maps = agreed(raw, some, W, H, { step: 2 }); postMessage({ progress: 0.9 });
    const cloud = await fuse(maps, some, W, H, 0.004 * size, { colours: picture });
    postMessage({ cloud, frames: raw.filter(Boolean).length, secs: (performance.now() - t) / 1000 }, [cloud.pos.buffer, cloud.rgb.buffer]);
  } catch (e) { postMessage({ error: e.message || String(e) }); }
};
