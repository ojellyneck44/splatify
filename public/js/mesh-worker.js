// Makes a splat's mesh off the page's thread (js/mesh.js): { url, viewUrl, format, name } in, { progress } along the
// way, then { blob } or { error }. The mesh is made once and kept for the other formats.
import { readSplats, splatMesh, tsdfMesh, placeMesh, toObj, toStl, to3mf, toAmf } from './mesh.js?v=2';

const WRITE = { obj: toObj, stl: toStl, '3mf': to3mf, amf: toAmf };
let made = null; // { url, mesh, view }

onmessage = async ({ data: { url, viewUrl, format, name } }) => {
  try {
    if (made?.url !== url) {
      const [buf, view] = await Promise.all([
        fetch(url).then(r => { if (!r.ok) throw new Error(`The splat couldn't be fetched (${r.status})`); return r.arrayBuffer(); }),
        fetch(viewUrl).then(r => (r.ok ? r.json() : {})).catch(() => ({})),
      ]);
      postMessage({ progress: 0.05 });
      // with the filming cameras: depth fused from each view (clean, floaters carved away); without (splats made before
      // 2026-12-03): the splats' own density
      const splats = readSplats(buf), onProgress = p => postMessage({ progress: 0.05 + 0.9 * p });
      const mesh = view.cams?.length >= 8 ? tsdfMesh(splats, view.cams, { box: view.box || null, onProgress }) : splatMesh(splats, { box: view.box || null, onProgress });
      made = { url, mesh, view };
    }
    // printing formats: Z up, 100 mm tall, on the plate; .obj: Y up, 1 unit tall (3D apps scale it to taste)
    const zUp = format !== 'obj', placed = placeMesh({ ...made.mesh, positions: made.mesh.positions.slice() }, { up: made.view.up || [0, -1, 0], zUp, heightMm: zUp ? 100 : 1 });
    postMessage({ blob: WRITE[format](placed, name) });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};
