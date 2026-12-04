// Makes a splat's 3D model off the page's thread: { url, viewUrl, format, name, scope ('subject' | 'scene') } in,
// { progress } along the way, then { blob } or { error }. The textured mesh is made once per scope and kept for the
// other formats.
//   shape: depth drawn from the filming cameras (or, for splats that kept none, a ring where the video was filmed)
//          fused into a solid (js/mesh.js tsdfMesh), the subject's box alone or the whole scene
//   texture: the splat drawn sharp from those cameras, each patch from the camera that sees it best (js/texture.js)
import { readSplats, tsdfMesh, placeMesh, toStl, to3mf, toAmf } from './mesh.js?v=7';
import { ringCams, textureMesh } from './texture.js?v=6';
import { toGlb, toObjZip, toUsdz } from './model-files.js?v=2';
import { isolationBox } from './isolate.js?v=4';
import { rig } from './rig.js?v=3';
import { completeArms } from './armfill.js?v=1';
import { toPartsGlb } from './figure.js?v=3';
import { makeModel, fitBody } from './bodyfit.js?v=1';
import { unfoldArms } from './unfold.js?v=1';
import { makeFace, refineFace } from './face.js?v=1';

const TEXTURED = { glb: toGlb, zip: toObjZip, usdz: toUsdz }, PRINTED = { stl: toStl, '3mf': to3mf, amf: toAmf };
let splat = null, made = new Map(); // url -> { s, view }; `${url} ${scope}` -> { mesh, tex, jpeg }

onmessage = async ({ data: { url, viewUrl, format, name, scope = 'subject' } }) => {
  try {
    if (splat?.url !== url) {
      const [buf, view] = await Promise.all([
        fetch(url).then(r => { if (!r.ok) throw new Error(`The splat couldn't be fetched (${r.status})`); return r.arrayBuffer(); }),
        fetch(viewUrl).then(r => (r.ok ? r.json() : {})).catch(() => ({})),
      ]);
      splat = { url, s: readSplats(buf), view }; made = new Map();
    }
    const { s, view } = splat, key = `${url} ${scope}`;
    if (!made.has(key)) {
      postMessage({ progress: 0.02 });
      const cams = view.cams?.length >= 8 ? view.cams : view.target && view.eye ? ringCams(view) : null;
      if (!cams) throw new Error('This splat has no cameras to make a model from');
      let box = null;
      if (scope === 'subject') {
        // The box saved with the splat comes from the camera solve's points; once its floor came out at Gabe's waist (a
        // layer of points there) and the model lost his legs (2026-12-03). The splat's own box finds the real floor, so
        // the lower of the two floors is kept.
        const own = isolationBox(cams, solidPoints(s)), b = view.box;
        box = b && own ? { ...b, floor: b.floor == null || own.floor == null ? null : Math.min(b.floor, own.floor + own.c.reduce((a, v, i) => a + (v - b.c[i]) * b.up[i], 0)), plane: own.plane == null ? null : own.plane + own.c.reduce((a, v, i) => a + (v - b.c[i]) * b.up[i], 0) } : b || own;
        if (!box) throw new Error("The subject couldn't be found on its own: try the whole scene");
      }
      let mesh = tsdfMesh(s, cams, { box, onProgress: p => postMessage({ progress: 0.02 + 0.3 * p }) });
      // a person's face: the face model (public/models/face) fitted to the head and its detail drawn on (js/face.js)
      if (scope === 'subject') try {
        const loadFace = async () => { const [fj, fb] = await Promise.all([fetch('/models/face/face.json?v=1').then(r => r.json()), fetch('/models/face/face.bin?v=1').then(r => r.arrayBuffer())]); return makeFace(fj, fb); };
        mesh = { ...(await refineFace(mesh, view.up || [0, -1, 0], loadFace)).mesh, cell: mesh.cell, outward: mesh.outward };
      } catch { /* the face stays as scanned */ }
      const tex = textureMesh(s, mesh, cams, { up: view.up, onProgress: p => postMessage({ progress: 0.32 + 0.6 * p }) });
      const c = new OffscreenCanvas(tex.atlas.w, tex.atlas.h);
      c.getContext('2d').putImageData(new ImageData(tex.atlas.rgba, tex.atlas.w, tex.atlas.h), 0, 0);
      const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
      made.set(key, { mesh: { ...mesh, colors: tex.colors, outward: tex.outward }, tex, jpeg, box });
      postMessage({ progress: 0.96 });
    }
    const { mesh, tex, jpeg, box } = made.get(key), up = view.up || [0, -1, 0];
    let blob;
    if (format === 'figure') { // a posable action figure: each body part its own closed piece turning at its joint (js/rig.js,
      // js/armfill.js rebuilds arms that touched the body, js/figure.js writes the pieces)
      if (scope !== 'subject') throw new Error('A posable figure is made from just the subject');
      const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: realHeight(mesh, view, box) });
      const R = rig(placed.positions, tex.colors), AF = completeArms(R.positions, tex.colors, R);
      // arms folded across the body: the body model (public/models/body) fitted with its arms folded, then unfolded
      const stillFixed = ['L', 'R'].filter(L => R.fixed.includes(`shoulder_${L}`) && !AF.done.includes(L));
      if (stillFixed.length) try {
        postMessage({ progress: 0.97 });
        const [bj, bb] = await Promise.all([fetch('/models/body/body.json').then(r => r.json()), fetch('/models/body/body.bin').then(r => r.arrayBuffer())]);
        const BM = makeModel(bj, new Float32Array(bb));
        const fit = fitBody(BM, { positions: R.positions, indices: placed.indices, joints: Object.fromEntries(R.joints.map(jt => [jt.name, jt.pos])) }, { folded: stillFixed.length === 2, iters: 45 });
        const UF = unfoldArms(R.positions, tex.colors, BM, fit, stillFixed, R.H);
        for (let i = 0; i < UF.removed.length; i++) if (UF.removed[i]) AF.removed[i] = 1;
        AF.pieces.push(...UF.pieces); Object.assign(AF.joints, UF.joints);
      } catch { /* the arms stay with the torso */ }
      const RA = { ...R, joints: R.joints.map(jt => (AF.joints[jt.name] ? { ...jt, pos: AF.joints[jt.name] } : jt)) };
      blob = new Blob([toPartsGlb({ ...placed, positions: R.positions, outward: tex.outward !== false }, tex.uv, jpeg, RA, name, { removed: AF.removed, extras: AF.pieces }).glb], { type: 'model/gltf-binary' });
    } else if (TEXTURED[format]) { // y up, in metres where the floor and the filming height say how big it is, else 1 m tall
      const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: realHeight(mesh, view, box) });
      blob = TEXTURED[format](placed, tex.uv, jpeg, name);
    } else { // printing formats: Z up, 100 mm tall, on the plate, a colour on each vertex (from the texture)
      blob = PRINTED[format](placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: true, heightMm: 100 }), name);
    }
    postMessage({ blob });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};

function solidPoints(s) {
  const pts = []; for (let i = 0; i < s.n; i++) if (s.alpha[i] > 0.3) pts.push([s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]]);
  return pts;
}

// The model's height in metres: a phone is held about 1.4 m above the floor while filming, so the filming height over
// the box's floor sets the scale (a shoe comes out shoe-sized in AR). Without a floor: 1 m.
function realHeight(mesh, view, box) {
  const up = norm(view.up || [0, -1, 0]), p = mesh.positions; let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.length; i += 3) { const h = p[i] * up[0] + p[i + 1] * up[1] + p[i + 2] * up[2]; if (h < lo) lo = h; if (h > hi) hi = h; }
  if (!box || box.floor == null || !view.eye) return 1;
  const bu = norm(box.up), eyeOverFloor = [0, 1, 2].reduce((a, k) => a + (view.eye[k] - box.c[k]) * bu[k], 0) - box.floor;
  const m = eyeOverFloor > 0 ? 1.4 / eyeOverFloor : 0;
  return m > 0 ? Math.min(5, Math.max(0.05, (hi - lo) * m)) : 1;
}
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
