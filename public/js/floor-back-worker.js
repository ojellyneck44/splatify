// js/floor-back.js off the page's own thread: a big room's file takes a second or two to read
import { readSplats } from './mesh.js?v=40';
import { backingPly, floorBacking } from './floor-back.js?v=15';
self.onmessage = async ({ data: { url, shape } }) => {
  try { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`); const b = floorBacking(readSplats(await r.arrayBuffer()), shape); self.postMessage(b && backingPly(b)); }
  catch (e) { console.warn('floor backing:', e.message); self.postMessage(null); }
};
