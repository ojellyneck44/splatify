// Cut-outs on the CPU in a worker of their own (phones): stopped before training starts, so its memory comes back.
import { loadCutout, cutout } from './cutout.js?v=3';
onmessage = async ({ data: { rgb, tw, th } }) => {
  try { const alpha = await cutout(await loadCutout({ cpu: true }), rgb, tw, th); postMessage({ alpha }, [alpha.buffer]); } catch (e) { postMessage({ error: e.message || String(e) }); }
};
