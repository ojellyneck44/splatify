// js/floor-back.js off the page's own thread: a big room's file takes a second or two to read
import { readSplats } from './mesh.js?v=36';
import { backingPly, floorBacking } from './floor-back.js?v=11';
import { skyFill } from './sky-fill.js?v=3';
self.onmessage = async ({ data: { url, shape, sky } }) => {
  try { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`); const s = readSplats(await r.arrayBuffer()), b = sky ? skyFill(s, sky) : floorBacking(s, shape); self.postMessage(b && backingPly(b)); }
  catch (e) { console.warn('floor backing:', e.message); self.postMessage(null); }
};
