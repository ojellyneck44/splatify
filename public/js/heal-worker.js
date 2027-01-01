// js/heal.js off the page's own thread. In: { open: url } | { rays: [[eye, way, near]], wide (brush radius at a distance of 1), erase } | { undo } | { save }
import { openSplat } from './heal.js?v=10';
let H = null;
self.onmessage = async ({ data: m }) => {
  try {
    if (m.open) { const r = await fetch(m.open); if (!r.ok) throw new Error(`The splat couldn’t be read (${r.status})`); H = openSplat(await r.arrayBuffer()); return postMessage({ open: true }); }
    let r = null;
    if (m.undo) H.undo();
    if (m.rays) {
      const dabs = []; let wide = 0, eye = null;
      for (const [o, d, near] of m.rays) {
        const p = H.pick(o, d, near); if (!p) continue;
        if (!dabs.length) { wide = m.wide * Math.hypot(...p.map((v, i) => v - o[i])); eye = o; } // as wide as it looked where the stroke began
        else if (!dabs.some(q => Math.hypot(...p.map((v, i) => v - q[i])) < 3 * wide)) continue; // slipped off the edge, onto what's far behind
        dabs.push(p);
      }
      r = dabs.length ? H.stroke(dabs, wide, eye, m.erase) : { changed: 0, why: 'Nothing there to paint on.' };
    }
    postMessage({ blob: r && !r.changed ? null : H.save(), steps: H.steps, healed: H.healed, why: r && !r.changed ? r.why || 'Nothing there to change.' : null });
  } catch (e) { postMessage({ error: e.message }); }
};
