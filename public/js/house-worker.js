// The walls and furniture of a scanned house (js/house.js), off the page's own thread: it takes some 10 s. In: { maps, shape }; out: { shape, depths, air, log }.
import { houseShape, ontoPlanes } from './house.js?v=10';
import { bend } from './housebend.js?v=1';
import { houseAir } from './houseair.js?v=1';
onmessage = ({ data: { maps, shape } }) => {
  const log = []; try {
    // a copy for the plan, whole: at half size the first floor's living room lost its corner, its kitchen the fridge and half the island
    const small = maps.map(m => ({ ...m, depth: m.depth.slice() }));
    let plan = null, scales = null; const S = houseShape(small, shape, { log: s => log.push(s), tell: (p, k) => { plan = p; scales = k; } }); if (!S) return postMessage({ shape: null, log });
    maps.forEach((m, n) => { for (let i = 0; i < m.depth.length; i++) m.depth[i] *= scales[n]; }); log.push(`${bend(maps, { smooth: 0.1, hold: 0.02 })} of ${maps.length} frames' depth bent onto their points`);
    let put = 0; for (const m of maps) put += ontoPlanes(m, S, plan) / maps.length; log.push(`${Math.round(100 * put)}% of the depth put on its walls, floor and ceiling`);
    const air = houseAir(maps, S, maps.flatMap(m => m.seen || [])); log.push(`${Math.round(100 * air.share)}% of it kept clear as empty air`);
    const depths = maps.map(m => m.depth); postMessage({ shape: S, depths, air, log }, depths.map(d => d.buffer));
  } catch (e) { postMessage({ shape: null, log: [...log, e.stack || e.message] }); }
};
