// The walls and furniture of a scanned house (js/house.js), off the page's own thread: it takes some 10 s. In: { maps, shape, files: the frames, to line its passes up by }; out: { shape, depths, air, log }, or { moved: [{ R, t }], log }: a pass stood in the wrong place, and the plan is to be drawn again with the frames there.
import { houseShape, ontoPlanes } from './house.js?v=60';
import { bend } from './housebend.js?v=1';
import { misplaced, outside } from './misplaced.js?v=5';
import { aligned } from './housefit.js?v=3';
import { rounded } from './houseround.js?v=2';
import { inRooms } from './houseknee.js?v=2';
import { houseAir, floorField, ceilingField, floorAt, shownBehind } from './houseair.js?v=3';
const grey = async f => { const b = await createImageBitmap(f), w = 270, h = Math.round(270 * b.height / b.width), c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, w, h); b.close(); const p = g.getImageData(0, 0, w, h).data, o = new Uint8Array(w * h); for (let i = 0; i < o.length; i++) o[i] = 0.3 * p[4 * i] + 0.59 * p[4 * i + 1] + 0.11 * p[4 * i + 2]; return { grey: o, w, h }; };
onmessage = ({ data: { maps, shape, files } }) => {
  const log = []; try {
    // a copy for the plan, whole: at half size the first floor's living room lost its corner, its kitchen the fridge and half the island
    const small = maps.map(m => ({ ...m, depth: m.depth.slice() }));
    let plan = null, scales = null; const S = houseShape(small, shape, { log: s => log.push(s), tell: (p, k) => { plan = p; scales = k; } }); if (!S) return postMessage({ shape: null, log });
    maps.forEach((m, n) => { for (let i = 0; i < m.depth.length; i++) m.depth[i] *= scales[n]; }); log.push(`${bend(maps, { smooth: 0.1, hold: 0.02 })} of ${maps.length} frames' depth bent onto their points`);
    // the plan is drawn from all of them (without the misplaced ones house 1's got stray chairs), but nothing after it is: not the empty air, the model's colours or the training
    const all = maps, beyond = outside(maps, S); if (beyond.length) log.push(`${beyond.length} frames stand behind a wall where no other pass went: left out`); let bad = [...new Set([...misplaced(maps, S.house.u), ...beyond])].sort((a, b) => a - b); if (bad.length > 0.4 * maps.length) bad = []; if (bad.length) { log.push(`${bad.length} of ${all.length} frames show things where the others look straight through: left out`); maps = all.filter((_, i) => !bad.includes(i)); }
    const pts = maps.flatMap(m => m.seen || []), low = floorField(pts, S), high = ceilingField(maps, S), span = ({ y }) => { const L = [...y].sort((a, b) => a - b); return [0.05, 0.95].map(q => Math.round(100 * L[Math.floor(q * L.length)] / S.house.u)).join(' to '); }; log.push(`its floor lies ${span(low)} cm over the plan's, its ceiling ${span(high)}`);
    let put = 0; for (const m of maps) put += ontoPlanes(m, S, plan, floorAt(low), floorAt(high)) / maps.length; log.push(`${Math.round(100 * put)}% of the depth put on its walls, floor and ceiling`);
    const air = { ...houseAir(maps, S, pts), floor: low, shown: shownBehind(maps, S) }; log.push(`${Math.round(100 * air.share)}% of it kept clear as empty air`);
    const done = () => { const depths = all.map(m => m.depth); postMessage({ shape: rounded(all, S, l => log.push(l)), depths, air, bad, log }, depths.map(d => d.buffer)); }; if (!files) return done();
    const G = new Map(); aligned(S, all, inRooms, async i => { if (!G.has(i)) G.set(i, await grey(files[i])); return G.get(i); }, { log: s => log.push(s) }).then(moved => (moved ? postMessage({ moved, log }) : done()), e => { log.push(`passes not lined up: ${e.message}`); done(); });
  } catch (e) { postMessage({ shape: null, log: [...log, e.stack || e.message] }); }
};
