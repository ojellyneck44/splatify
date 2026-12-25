// What's in a room's frames (js/seen.js), off the page's own thread: 2 to 4 s a frame on the processor, while the GPU measures their depth. In: a picture; out: whatsSeen's answer.
import { whatsSeen } from './seen.js?v=1';
onmessage = async ({ data: img }) => { try { const s = await whatsSeen(img, img.width, img.height); img.close(); postMessage(s, [s.of.buffer]); } catch (e) { postMessage({ error: e.message || String(e) }); } };
