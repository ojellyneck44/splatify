// Makes a splat's 3D model off the page's thread: { url, viewUrl, format, name, scope ('subject' | 'scene'), print? } in,
// { progress } along the way, then { blob } or { error }. The textured mesh is made once per scope and kept for the
// other formats.
//   shape: depth drawn from the filming cameras (or, for splats that kept none, a ring where the video was filmed)
//          fused into a solid (js/mesh.js tsdfMesh), the subject's box alone or the whole scene
//   texture: the splat drawn sharp from those cameras, each patch from the camera that sees it best (js/texture.js)
import { readSplats, tsdfSteps, placeMesh, toObj, toStl, to3mf, to3mfTextured, toAmf, zipSmall, clearNeck, taubin } from './mesh.js?v=44';
import { headOf } from './thumb.js?v=40';
import { prepareForPrint, printCheck, estimateUsd } from './print.js?v=11';
import { ringCams, textureMesh, drawSteps, pickFace, inSpots } from './texture.js?v=71';
import { toGlb, toObjZip, toUsdz } from './model-files.js?v=21';
import { modelBox } from './isolate.js?v=13';
import { roomViews, roomMesh, roomOutside, LEAN } from './room-mesh.js?v=100';
import { roomSpans } from './room.js?v=15';
import { paintHouse, readPhotos } from './housepaint.js?v=19';
import { slabs } from './houseedge.js?v=3';
import { readCloud } from './stereo.js?v=1';
import { cutRoomUp, piecesZip, fitTest, thingsOf, extraFiles } from './room-print.js?v=112';
import { rig } from './rig.js?v=4';
import { toPartsGlb, toRiggedGlb, skinArrays, posed, turn3, cutBridges } from './figure.js?v=9';
import { retarget, localTurns } from './retarget.js?v=3';
import { toSplatGlb } from './splat-glb.js?v=1';
import { makeModel, fitBody } from './bodyfit.js?v=1';
import { unfoldArms } from './unfold.js?v=1';
import { carve } from './relief.js?v=1';
import { faceLandmarks } from './landmarks.js?v=1';
import { fingersOnto } from './fingers.js?v=10';
import { finer, hairOnto, hairBase, lockJobs } from './hair.js?v=23';
import { hands } from './hands.js?v=26';
import { makeFace, refineFace } from './face.js?v=34';

// A phone's browser is closed by its system when a page holds too much: a 8192 px texture and 2048 px photos took 2.6 GB on a computer's scan.
// Print files carry 4096 px at most anyway
const PHONE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
const TEXTURED = { glb: toGlb, zip: toObjZip, usdz: toUsdz }, PRINTED = { stl: toStl, '3mf': to3mf, amf: toAmf };
const lean = PHONE ? LEAN : {}, fewer = (all, n) => (all.length > n ? Array.from({ length: n }, (_, i) => all[Math.round(i * (all.length - 1) / (n - 1))]) : all); // a room's views
// a kept frame's own pixels
const picture = async jpeg => { const b = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' })), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close(); return { rgba: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }; };
let splat = null, made = new Map(), mapsCache = new Map(); // url -> { s, view }; `${url} ${scope}` -> { mesh, tex, jpeg }

// print: { sizeMm, hollow, thicken, stand } for a model made ready to print at that height (js/print.js): its own mesh,
// on a coarser grid (fewer triangles than a print can show), with the print check and a price estimate in the reply.
// pose page (js/pose-page.js): format 'pose' -> { pose: { ok, why, joints, skin, jpeg } }, the figure as one surface
// that bends at its joints; format 'posed' with pose { bone: [x, y, z] } and out ('glb', 'usdz', 'zip', '3mf', 'stl',
// 'rigged', or 'animated' with anim, the name of a clip in /anims) -> { blob }.
onmessage = async ({ data: { url, viewUrl, format, name, scope = 'subject', print = null, pose = null, out = 'glb', anim = null, fine = false, grass = false, seat = false, costume = false, relief = false } }) => {
  let crew = null; // helpers on the other cores (js/hands.js), gone again when the model is made: their memory with them
  try {
    if (format === 'fittest') { postMessage({ blob: await fitTest(print, `${name} fit test`) }); return; } // two small parts with a room's joints (js/room-print.js)
    if (splat?.url !== url) {
      const [buf, view] = await Promise.all([
        fetch(url).then(r => { if (!r.ok) throw new Error(`The splat couldn't be fetched (${r.status})`); return r.arrayBuffer(); }),
        fetch(viewUrl).then(r => (r.ok ? r.json() : {})).catch(() => ({})),
      ]);
      if (view.cloud && view.shape) try { const r = await fetch(new URL(view.cloud, new URL(viewUrl, location.href))); if (r.ok) view.shape.cloud = readCloud(await r.arrayBuffer()); } catch { /* made from the splat alone */ }
      splat = { url, s: readSplats(buf), view }; made = new Map(); mapsCache = new Map();
    }
    // a house's colours come from its own frames, kept with it; without them, from pictures of the splat (js/texture.js)
    if (splat.view.photos && splat.view.shape?.house && splat.paint === undefined) splat.paint = await fetch(new URL(splat.view.photos, new URL(viewUrl, location.href))).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => { const P = splat.photos = readPhotos(b, picture); return (mesh, o) => paintHouse(mesh, P, o); }).catch(() => null);
    fine = !!(fine || print?.fine); // High detail: for the app files as a field, for the print model in its settings
    grass = !!(grass || print?.grass); // Shoes in grass, the same way
    seat = !!(seat || print?.seat); // Sitting on something: js/seat.js
    costume = !!(costume || print?.costume); // Costume or mask: no human face fitted. Most animal heads are refused by the fit itself, but a big round one came out 5.1 mm from a face (6 is the limit; Nick's own is 5.3) and got one pressed into it (2026-12-22)
    relief = !!(relief || print?.relief); // Carve detail: js/relief.js
    if (print && !print.bed && !print.floorPlan && (format === 'glb' || format === 'usdz') && splat.view.room && splat.view.shape?.house) print = { ...print, look: true }; // files to look at: chairs and tables on legs, which a print has solid (js/house.js legged)
    let { s } = splat; const { view } = splat, key = print ? `${url} print ${JSON.stringify(print)}${fine ? ' fine' : ''}` : `${url} ${scope}${fine ? ' fine' : ''}${grass ? ' grass' : ''}${seat ? ' seat' : ''}${costume ? ' costume' : ''}${relief ? ' relief' : ''}`;
    const asRoom = !!(view.room && view.shape?.planes?.length >= 3 && (print || scope === 'scene')); // a room: js/room-mesh.js
    if (!asRoom && (print || format === 'pose' || format === 'posed')) scope = 'subject';
    if (format === 'splatglb') { // the splat itself as glTF (js/splat-glb.js): upright, its subject at the origin
      postMessage({ blob: new Blob([toSplatGlb(s, { up: view.up || [0, -1, 0], centre: view.box?.c || [0, 0, 0], name })], { type: 'model/gltf-binary' }) });
      return;
    }
    if (asRoom && print?.bed) { // in pieces for a printer: 'check' cuts them and sends the plan, '3mf' or 'stl' the files
      const cams = fewer(view.cams, view.shape.house ? 90 : 240), mapKey = `${url} scene`, report = (a, b) => p => postMessage({ progress: a + (b - a) * p });
      let maps = view.shape.house ? [] : mapsCache.get(mapKey); if (!maps) mapsCache.set(mapKey, maps = roomViews(s, cams, { ...lean, onProgress: report(0, 0.4) }));
      if (!made.has(key)) { ghost(s.pos, i => s.alpha[i] > 0.3, view.shape.ax[1], view.eye, null, 0.02); for (const k of made.keys()) if (k.includes('"bed"')) made.delete(k); made.set(key, await cutRoomUp(maps, view.shape, print, report(0.4, 1))); } // one cutting kept: each is hundreds of MB
      const M = made.get(key);
      if (format === 'check') postMessage({ pieces: M.pieces.map(({ name, check }) => ({ name, check })), map: M.map, things: M.things ??= thingsOf(M.whole, view.shape, print.mmPer) });
      else { splat.pics ??= {}; splat.pics.paint = splat.paint; postMessage({ blob: await piecesZip(M, { s, cams, up: view.up, ax: view.shape.ax, mmPer: print.mmPer, format, name, ceiling: print.ceiling, bed: print.bed, cache: splat.pics }, report(0, 1)) }); }
      return;
    }
    // a room's check and its STL need only the shape: painting it from the photos takes minutes, and waits for a colour file
    const shapeOnly = asRoom && print && !print.floorPlan && (format === 'check' || format === 'stl'), bare = made.get(key)?.tex === null ? made.get(key).mesh : null;
    if (!made.has(key) || (bare && !shapeOnly)) {
      if (asRoom) made.clear(); // keep only one room mesh in RAM so switching Floor Plan / Thicken never stalls the worker
      postMessage({ progress: 0.02 });
      const all = view.cams?.length >= 8 ? view.cams : view.target && view.eye ? ringCams(view) : null, cams = all && asRoom ? fewer(all, 240) : all; // rooms keep up to 900 cameras now (js/roomsolve.js): 240 views are plenty
      if (!cams) throw new Error('This splat has no cameras to make a model from');
      let box = null;
      if (scope === 'subject') {
        box = modelBox(view.box, cams, solidPoints(s));
        if (!box) throw new Error("The subject couldn't be found on its own: try the whole scene");
        if (s.n < 300000 && view.faces?.length >= 6) try { const head = headOf(view.faces); if (head) s = splat.clear ??= clearNeck(s, cams, head, box); } catch { /* made with the haze */ }
      }
      const mapKey = `${url} ${scope}`;
      const roomy = box?.top != null ? { ...box, top: box.top + 0.12 * (box.top - (box.floor ?? box.top - 2 * box.r)) } : box; // the box can end at the neck, as tsdfMesh knows
      if (!bare && !print?.seat) /* the seat is still on it: the drawing waits for the shape */ ghost(s.pos, i => s.alpha[i] > 0.3 && (!roomy || within(roomy, s.pos, i)), asRoom ? view.shape.ax[1] : box?.up || view.up, view.eye, null, 0.02);
      let mesh; if (!asRoom) crew = hands();
      // a person's close-ups and the faces in them, looked for from the start: they wait for nothing else
      const heads = !asRoom && scope === 'subject' && !costume && view.faces?.length >= 6 ? closeUps(url, view.faces) : null; heads?.catch(() => {});
      const lookAt = (img, first) => crew.all({ fn: 'marks', jobs: [{ w: img.w, h: img.h, rgba: img.rgba }] }, { first: first === true, within: 2 /* each loads the face finder */ }).then(o => o[0]).catch(() => faceLandmarks(img)), marks = heads?.then(L => L.map(lookAt)); marks?.catch(() => {});
      if (bare) mesh = bare; else if (asRoom) {
        let maps = mapsCache.get(mapKey); if (!maps && !view.shape.house) mapsCache.set(mapKey, maps = roomViews(s, cams, { ...lean, onProgress: p => postMessage({ progress: 0.02 + 0.2 * p }) })); // a house's shape came with the scan (js/house.js)
        // the size chosen is the longest side; walls and floor 2.5 mm thick on the print
        const spans = roomSpans(view.shape), high = spans[1], long = Math.max(...spans);
        if (print?.look && splat.photos && view.shape.house && !splat.tops) try { splat.tops = await slabs(splat.photos, view.shape); view.shape.house.things.forEach((t, i) => { t.top = splat.tops[i]; }); } catch { splat.tops = []; } // how thick each table's and worktop's top is, from the video's frames
        mesh = roomMesh(maps, view.shape, { res: Math.round(Math.min(360, Math.max(180, long / (0.025 * high / 2.5)))), /* ~2.5 cm cells (floor to ceiling taken as 2.5 m): a whole floor had 8 cm at 180 */ massing: print && !print.floorPlan ? { passes: 3, things: print.things, mm: print.mmPer, bed: print.plate, look: print.look && (splat.photos || true) /* sofas take their shape from them (js/housecarve.js) */ } : false, /* what stands in the room solid on the floor, for a one-colour print (room-mesh.js) */ floorPlan: !!print?.floorPlan, smooth: print?.floorPlan ? 0 : 4, even: print?.floorPlan ? 0 : 2.0, wall: print ? Math.min(0.12, 2.5 / print.sizeMm * long / high) : 0.03, post: g => prepareForPrint(g, [0, 1, 0], { sizeMm: (print?.sizeMm || 150) * high / long, thicken: !!print?.thicken, hollow: false, stand: false }), onProgress: p => postMessage({ progress: 0.22 + (shapeOnly ? 0.75 : 0.1) * p }) });
        const ground = view.shape.planes.find(p => p.axis === 1 && p.side < 0); if (ground) box = { c: [0, 0, 0], up: view.shape.ax[1], floor: ground.at }; // for its real height
      } else mesh = await crew.run(tsdfSteps(s, cams, { box, up: view.box?.up || view.up || [0, -1, 0], floorPlane: view.box?.plane ?? null, grass: grass || !!view.shoes?.length, soles: view.shoes?.length ? view.shoes : null, seat, cachedMaps: mapsCache.get(mapKey) || null, onMaps: m => { if (!PHONE) mapsCache.set(mapKey, m); }, res: fine ? 400 : 300, /* fine: the model page's High detail (2026-12-22): a third finer grid, about twice the triangles (Splat 24: 219,642 -> 399,162) */ smooth: 12,
        // a sparse splat (a phone's: ~100k splats against 600-900k from a computer) draws noisy depth, and its models came out gouged
        // all over (the owner, 2026-12-22): each view's depth cleaned harder (a 11x11 median, not 5x5) and the surface taken where the
        // splats are surer (0.85 opaque, not 0.7). Matthew's iPhone-route scan: the gouges gone, cloth reads as cloth
        ...(s.n < 300000 ? { clean: 5, opaque: 0.85 } : {}), ...(view.faces?.length ? { fine: { top: 0.2, passes: 5 } } : {}), /* a person's head and hood get 5 smoothing passes, the rest 12: 12 everywhere made the hair one blob and melted the hood into the back, 5 everywhere made a camo print bumpy (the user's figurine, 2026-12-19) */ ...(print ? { post: g => { const upV = view.box?.up || view.up || [0, -1, 0]; let headForward = null; if (print.headOnly && view.faces?.length) { const hc = headOf(view.faces)?.centre; if (hc) { const sF = [0, 0, 0]; for (const c of view.faces) { const R = c.R, t = c.t, C = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])); sF[0] += C[0] - hc[0]; sF[1] += C[1] - hc[1]; sF[2] += C[2] - hc[2]; } const fl = Math.hypot(...sF); if (fl > 1e-4) headForward = sF.map(v => v / fl); } } return prepareForPrint(g, upV, { ...print, keepTop: view.faces?.length ? 0.18 : 0, ...(headForward ? { headForward } : {}) }); } } : {}), onProgress: p => postMessage({ progress: 0.02 + 0.2 * p }) }), { first: true });
      if (!asRoom) ghost(mesh.positions, () => true, box?.up || view.up, view.eye, mesh.indices, 0.22);
      // a person's face: the face model (public/models/face) fitted to the head and its detail drawn on (js/face.js)
      let face = null; // its colour comes from one photo (view.faces, kept with the splat since 2026-12-05): the most face-on, the sharpest, and the face model is held to that same photo
      const photo = async f => { face = await facePhoto(url, view.faces, f); if (face?.candidates.length > 1) { const pk = pickFace(s, face.candidates, f); face = { ...face, cam: pk.cam, img: pk.img, candidates: [pk] }; } if (face) face.points = (await lookAt(face.img, true).catch(e => { postMessage({ progress: 0.3, debug: { landmarks: String(e) } }); return null; }))?.points; /* none (no face seen, or it couldn't load): face.js looks for the features itself */ return face; };
      let near = null, seenIn = 0; const nearby = async () => (near ??= heads ? await heads : await closeUps(url, view.faces));
      // the eyes, mouth and nose in the close-ups filmed from the front half, however high or low
      const views = async f => { const u = norm(view.up || [0, -1, 0]), flat = v => { const k = dot3(v, u); return norm(v.map((x, a) => x - k * u[a])); }, w = flat(f.forward), out = []; for (const [i, c] of (await nearby()).entries()) { const eye = [0, 1, 2].map(a => -(c.R[a] * c.t[0] + c.R[3 + a] * c.t[1] + c.R[6 + a] * c.t[2]) - f.centre[a]); if (dot3(flat(eye), w) < 0) continue; const l = await (marks ? (await marks)[i] : lookAt(c)); postMessage({ progress: 0.22 + 0.08 * ++seenIn / view.faces.length }); if (l) out.push({ cam: c, points: l.points }); } return out; };
      if (scope === 'subject' && !costume) try {
        const loadFace = async () => { const [fj, fb] = await Promise.all([fetch('/models/face/face.json?v=1').then(r => r.json()), fetch('/models/face/face.bin?v=1').then(r => r.arrayBuffer())]); return makeFace(fj, fb); };
        // a sparse splat (a phone's) draws the face shallow: its model was nearly flat in profile, and the face photo looked stretched and
        // blotchy from the side (the owner's Splat 24, 2026-12-22). There the scan is pulled 95% onto the fitted face (60% on computers)
        // so it has the fitted face's nose, brow and lips
        mesh = { ...(await refineFace(mesh, view.up || [0, -1, 0], loadFace, { ...(s.n < 300000 ? { snap: 0.95 } : {}), photo: view.faces?.length ? photo : null, views: view.faces?.length >= 6 ? views : null, sat: !!view.sat })).mesh, cell: mesh.cell, outward: mesh.outward, grassLine: mesh.grassLine, worn: mesh.worn, stood: mesh.stood, seat: mesh.seat, sole: mesh.sole };
      } catch { /* the face stays as scanned */ }
      // the face's colour from one photo (kept with the splat since 2026-12-05, view.faces): the most face-on, the sharpest
      if (mesh.face && mesh.faceW && view.faces?.length) try { face ??= await photo(mesh.face); if (face) face.weight = mesh.faceW; } catch { /* the splat's drawings */ } else face = null;
      // Head only: smooth out bumpy scalp, forehead, temple and back-of-head wobble while protecting facial features
      if (print?.headOnly && !asRoom) {
        const P = mesh.positions, nv = P.length / 3, u = norm(view.box?.up || view.up || [0, -1, 0]);
        let hMin = Infinity, hMax = -Infinity;
        for (let i = 0; i < nv; i++) { const h = P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2]; if (h < hMin) hMin = h; if (h > hMax) hMax = h; }
        const hSpan = Math.max(1e-5, hMax - hMin), wgt = new Float32Array(nv);
        if (mesh.face?.centre && mesh.face?.size) {
          const fc = mesh.face.centre, ff = norm(mesh.face.forward || [0, 0, 1]), fr = mesh.face.size;
          for (let i = 0; i < nv; i++) {
            const dx = P[3 * i] - fc[0], dy = P[3 * i + 1] - fc[1], dz = P[3 * i + 2] - fc[2];
            const dist = Math.hypot(dx, dy, dz) / fr, front = (dx * ff[0] + dy * ff[1] + dz * ff[2]) / fr;
            // Low weight over eyes/brow/nose/mouth (front + close to face centre), full smoothing on scalp/back/sides
            const protect = front > 0.05 && dist < 0.62 ? Math.max(0, Math.min(1, (0.62 - dist) / 0.28)) : 0;
            wgt[i] = 1 - 0.88 * protect;
          }
          taubin(mesh, 18, 0.5, -0.53, wgt);
        } else {
          for (let i = 0; i < nv; i++) {
            const t = (P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2] - hMin) / hSpan;
            wgt[i] = t > 0.55 ? 1.0 : 0.45;
          }
          taubin(mesh, 14, 0.5, -0.53, wgt);
        }
      }
      // the body photos (kept with the splat since 2026-12-05, view.bodies): their fine detail on the splat's colour, drawn
      // at the photos' own resolution into a larger texture (the letters on the user's track pants)
      // head free: a body photo with its head's pose (view.bodies hR/ht) is two views, the body with the frame's pose and
      // the head with its own (texture.js parts). Only with a face found (mesh.face): texture.js splits them by the face's
      // head, and without one both poses painted every photo twice, a little apart (a shoe, 2026-12-06)
      let photos = null, tcams = cams, size = print?.headOnly && !PHONE ? 1536 : 1024;
      if (scope === 'subject' && view.bodies?.length >= 4) try { photos = await bodyPhotos(url, view.bodies); tcams = view.bodies.flatMap(b => (b.hR && mesh.face ? [{ ...b, name: b.file, part: 'body' }, { ...b, R: b.hR, t: b.ht, name: b.file, part: 'head' }] : [{ ...b, name: b.file }])); size = Math.min(PHONE ? 1024 : 2048, Math.max(...view.bodies.map(b => Math.max(b.w, b.h)))); } catch { photos = null; tcams = cams; size = print?.headOnly && !PHONE ? 1536 : 1024; }
      // painted from pictures drawn meanwhile: the hair moves the head's surface by a few millimetres, not what the cameras see of it
      const paint = { up: view.up, size, photos, face, healed: view.healed || null, sat: !!view.sat }; let drawing = asRoom ? null : crew.run(drawSteps(s, mesh, tcams, paint)); drawing?.catch(() => {});
      // a person's hair: the close-ups' locks raised on it (js/hair.js)
      let done = 0.3; if (mesh.face && !costume && view.faces?.length >= 6) try { const up = view.up || [0, -1, 0], keep = (splat.hair ??= {}); keep.base ??= await crew.run(hairBase(s, cams, await nearby(), up, mesh.face), { first: true }); const locked = crew.all({ fn: 'locksIn', jobs: lockJobs(await nearby(), mesh.face, print?.sizeMm || 0) }, { first: true }).catch(() => null); crew.flood(); mesh = await hairOnto(mesh, s, cams, await nearby(), up, { keep, locked, healed: inSpots(view.healed), bodies: photos && view.bodies.flatMap(b => (photos.has(b.file) ? [{ ...b, ...photos.get(b.file) }] : [])), tall: print?.sizeMm || 0, onProgress: p => postMessage({ progress: done = 0.3 + 0.2 * p }), log: l => postMessage({ progress: done, debug: { hair: l } }) }); } catch (e) { postMessage({ progress: 0.32, debug: { hair: String(e) } }); /* the hair stays smooth */ }
      // fingers on hands that lie on something (js/fingers.js); only sitting: a beige camo hoodie on someone standing was taken for skin and gouged
      if (scope === 'subject' && mesh.seat && mesh.face && photos && !costume) try { mesh = fingersOnto(mesh, view.bodies.flatMap(b => (photos.has(b.file) ? [{ ...b, ...photos.get(b.file) }] : [])), { tall: print?.sizeMm || 0, log: l => postMessage({ progress: done, debug: { fingers: l } }) }); } catch (e) { postMessage({ progress: done, debug: { fingers: String(e) } }); }
      if (mesh.sole && mesh.face) mesh = finer(mesh, (...p) => mesh.sole(...p) != null, 2.2 * mesh.face.size / 200); // small triangles for its worn rubber: they take one colour each
      if (asRoom && print?.floorPlan) {
        // Architectural Floor Plan: skip slow camera projection and shade vertices by surface normal + height using a tiny 256×1 ramp
        // (readable crisp walls/floor even in unlit GLB viewers like macOS Preview, ~3× faster than camera texture baking)
        const p = mesh.positions, tri = mesh.indices, nv = p.length / 3, nx = new Float32Array(nv), ny = new Float32Array(nv), nz = new Float32Array(nv);
        for (let i = 0; i < tri.length; i += 3) {
          const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3;
          const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
          const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
          const fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
          for (const k of [tri[i], tri[i + 1], tri[i + 2]]) { nx[k] += fx; ny[k] += fy; nz[k] += fz; }
        }
        const up = view.shape.ax[1], rgt = view.shape.ax[0], fwd = view.shape.ax[2];
        const hVals = new Float32Array(nv); let hMin = Infinity, hMax = -Infinity;
        for (let i = 0; i < nv; i++) { const hv = p[3 * i] * up[0] + p[3 * i + 1] * up[1] + p[3 * i + 2] * up[2]; hVals[i] = hv; if (hv < hMin) hMin = hv; if (hv > hMax) hMax = hv; }
        const hSpan = Math.max(1e-5, hMax - hMin);
        const uv = new Float32Array(tri.length * 2), vShade = new Float32Array(nv), colors = new Uint8Array(nv * 3);
        const lx = 0.52 * rgt[0] + 0.72 * up[0] + 0.45 * fwd[0], ly = 0.52 * rgt[1] + 0.72 * up[1] + 0.45 * fwd[1], lz = 0.52 * rgt[2] + 0.72 * up[2] + 0.45 * fwd[2];
        for (let i = 0; i < nv; i++) {
          const l = Math.hypot(nx[i], ny[i], nz[i]) || 1, ux = nx[i] / l, uy = ny[i] / l, uz = nz[i] / l;
          const upDot = ux * up[0] + uy * up[1] + uz * up[2];
          const lit = 0.5 + 0.5 * (ux * lx + uy * ly + uz * lz);
          const ht = (hVals[i] - hMin) / hSpan;
          const shade = Math.max(0.05, Math.min(0.95, 0.22 + 0.48 * lit + 0.22 * ht + (upDot > 0.7 ? 0.12 : 0)));
          vShade[i] = shade;
          const g = Math.round(60 + 185 * shade);
          colors[3 * i] = g; colors[3 * i + 1] = g + 2; colors[3 * i + 2] = Math.min(255, g + 5);
        }
        for (let f = 0; f < tri.length; f += 3) { // each triangle lit by the way it faces itself: shared corners drew false shadows across walls
          const [a, b, c] = [0, 1, 2].map(j => 3 * tri[f + j]), e = [0, 1, 2].map(k => p[b + k] - p[a + k]), g = [0, 1, 2].map(k => p[c + k] - p[a + k]), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], l = (Math.hypot(...n) || 1) * (mesh.outward === false ? -1 : 1), top = (n[0] * up[0] + n[1] * up[1] + n[2] * up[2]) / l, lit = 0.5 + 0.5 * (n[0] * lx + n[1] * ly + n[2] * lz) / l;
          for (let j = 0; j < 3; j++) { uv[2 * (f + j)] = Math.max(0.05, Math.min(0.95, 0.22 + 0.48 * lit + 0.22 * (hVals[tri[f + j]] - hMin) / hSpan + (top > 0.7 ? 0.12 : 0))); uv[2 * (f + j) + 1] = 0.5; }
        }
        const c = new OffscreenCanvas(256, 16), g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, 256, 0);
        grad.addColorStop(0, '#3e4248'); grad.addColorStop(0.5, '#9ea5ad'); grad.addColorStop(1, '#f0f2f4');
        g.fillStyle = grad; g.fillRect(0, 0, 256, 16);
        const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.94 })).arrayBuffer());
        made.set(key, { mesh: { ...mesh, colors, outward: true }, tex: { uv, colors, outward: true, atlas: { w: 256, h: 16 } }, jpeg, box, photo: null });
        postMessage({ progress: 0.96 });
      } else if (shapeOnly) made.set(key, { mesh, tex: null, box, photo: null });
      else {
        let drawn = await drawing; drawing = null; crew?.end(); near = photos &&= paint.photos = !!photos; // the helpers' memory and the photos' back before the painting, the hungriest part
        const own = asRoom && splat.paint; if (asRoom && !own) { splat.pics ??= {}; splat.pics.pics ??= textureMesh(s, mesh, tcams, { up: view.up, size, picsOnly: true, onProgress: p => postMessage({ progress: 0.32 + 0.6 * p }) }); } // kept: another size of the room is quick
        let tex = own ? await own(mesh, { plain: roomOutside(mesh), onProgress: p => postMessage({ progress: 0.32 + 0.6 * p }) }) : textureMesh(s, mesh, tcams, { cell: view.shape?.house && asRoom ? 2.5 * mesh.cell : 0, /* its walls are planes, the splat's a few cm either side */ pics: asRoom ? splat.pics.pics : null, drawn, plain: asRoom ? roomOutside(mesh) : null, up: view.up, crisp: print && !asRoom ? print.sizeMm || 0 : 0, ...(print?.headOnly && !asRoom ? { sharpenViews: !face, smoothSkin: true } : {}), face, photos, size, atlasSize: photos && !PHONE ? 8192 : 4096, onProgress: p => postMessage({ progress: asRoom ? 0.32 + 0.6 * p : 0.5 + 0.42 * p }) });
        drawn = null; postMessage({ progress: 0.93, debug: { ...(face ? { faceMatch: face.matches, soft: face.soft } : {}), photos: tex.views?.filter(v => v.photo).map(v => +(v.matched ?? 0).toFixed(2)), stats: tex.stats } }); // for scripts/dev/e2e-model.mjs: how well each face photo agreed with the splat
        if (relief && !asRoom) ({ mesh, tex } = carve(mesh, tex));
        const c = new OffscreenCanvas(tex.atlas.w, tex.atlas.h);
        c.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(tex.atlas.rgba, tex.atlas.w, tex.atlas.h), 0, 0);
        const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
        tex.atlas = { w: tex.atlas.w, h: tex.atlas.h }; // only its JPEG is kept: as plain pixels an 8192 px one is 268 MB, for every size tried
        made.set(key, { mesh: { ...mesh, colors: tex.colors, outward: tex.outward }, tex, jpeg, box, photo: mesh.face && view.faces?.length ? !!face : null });
        postMessage({ progress: 0.96 });
      }
    }
    const { mesh, tex, jpeg, box, photo } = made.get(key), up = asRoom ? view.shape.ax[1] : view.box?.up || view.up || [0, -1, 0], along = asRoom ? view.shape.ax[0] : null;
    let blob;
    if (print) { // ready to print: Z up, millimetres, at the chosen height; the check and the estimate with every reply
      let heightMm = print.sizeMm; if (asRoom) { const at = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, along, zUp: true, heightMm: 1 }).positions, lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < at.length; i++) { lo[i % 3] = Math.min(lo[i % 3], at[i]); hi[i % 3] = Math.max(hi[i % 3], at[i]); } heightMm /= Math.max(...hi.map((v, k) => v - lo[k])); } // a room's size is its longest side
      const mmPer = asRoom ? print.mmPer : null; // a room's scale is exact: from a side measured in the real one
      const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, along, zUp: true, heightMm, mmPer }), check = { ...printCheck(placed), prep: mesh.print };
      if (!asRoom) { check.front = frontOf(mesh, view, box, up); check.facePhoto = photo; if (mesh.seat) check.seat = !!mesh.seat.took; } // facePhoto: false when its photo is kept but didn't load: the face is then the splat's own, softer
      check.estimateUsd = +estimateUsd(check.volume).toFixed(2); check.longestMm = +Math.max(...check.size).toFixed(1);
      // print files carry the texture at 4096 at most: Otto refused the 8192 one ("exceeds a processing resource limit";
      // its cap is 67,108,864 pixels a texture, 8192 squared exactly), and 4096 is still 20 px a mm on a 200 mm print
      const printJpeg = format === '3mf' || format === 'glb' || format === 'usdz' ? await jpegAtMost(tex, 4096, jpeg) : jpeg;
      if (format === '3mf') blob = await to3mfTextured(placed, tex.uv, printJpeg, name, zipSmall);
      else if (format === 'stl') blob = toStl(placed, name);
      else if (format === 'obj') blob = toObj(placed, name);
      else if (format === 'glb' || format === 'usdz') blob = await TEXTURED[format](placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, along, zUp: false, heightMm: heightMm / 1000, mmPer: mmPer && mmPer / 1000 }), tex.uv, printJpeg, name, asRoom);
      if (format === 'check' && !asRoom) check.pose = poseCheck(placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: 1000 }).positions);
      let things = null, zipped = false;
      if (asRoom && format === 'check') things = thingsOf(mesh, view.shape, mmPer);
      if (asRoom && blob) { // furniture as pieces of its own, and a ceiling: files of their own beside the room's
        const safe = name.replace(/[^\w .-]/g, '').trim() || 'room', more = await extraFiles(mesh, { s, cams: view.cams, up: view.up, ax: view.shape.ax, mmPer, format, safe, ceiling: print.ceiling, bed: print.plate, cache: Object.assign(splat.pics ??= {}, { paint: splat.paint }) });
        if (more.length) { blob = await zipSmall([[`${safe}.${format}`, new Uint8Array(await blob.arrayBuffer())], ...more]); zipped = true; }
      }
      postMessage({ blob, check, things, zipped });
      return;
    }
    if (format === 'pose' || format === 'posed') {
      const pk = `${url} pose`;
      if (!made.has(pk)) {
        const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: realHeight(mesh, view, box) }); // metres, as the figure
        const ck = poseCheck(placed.positions);
        let R = null, cb = null; if (ck.ok) { R = rig(placed.positions, tex.colors); if (!R.legs) legsWithHips(R); cb = cutBridges(placed.indices, tex.uv, R); }
        made.set(pk, ck.ok ? { ck, R, indices: cb.indices, uv: cb.uv, outward: tex.outward !== false } : { ck });
      }
      const F = made.get(pk);
      if (!F.R) { postMessage({ pose: { ok: false, why: F.ck.why } }); return; }
      const joints = F.R.joints.map(j => ({ name: j.name, parent: j.parent, pos: j.pos })), surf = { positions: F.R.positions, indices: F.indices, outward: F.outward };
      if (format === 'pose') { postMessage({ pose: { ok: true, joints, fixed: F.R.fixed, kept: F.ck.kept, skin: skinArrays(surf, F.uv, F.R, F.outward), jpeg } }); return; }
      if (out === 'rigged' || out === 'animated') {
        let turns = null, clip = null;
        if (out === 'animated') {
          if (!/^[a-z0-9-]{1,40}$/.test(anim || '')) throw new Error('no such animation');
          const c = await fetch(`/anims/${anim}.json`).then(r => { if (!r.ok) throw new Error('no such animation'); return r.json(); }), RT = retarget(joints, c), nj = joints.length;
          const L = new Float32Array(9 * nj * RT.frames); for (let f = 0; f < RT.frames; f++) L.set(localTurns(joints, RT.W.subarray(9 * nj * f, 9 * nj * (f + 1))), 9 * nj * f);
          clip = { title: c.title, fps: RT.fps, frames: RT.frames, L, T: RT.T };
        } else { turns = new Float32Array(9 * joints.length); joints.forEach((j, i) => turns.set(turn3((pose || {})[j.name] || [0, 0, 0]), 9 * i)); }
        postMessage({ blob: new Blob([toRiggedGlb(surf, F.uv, jpeg, F.R, name, { turns, anim: clip })], { type: 'model/gltf-binary' }) }); return;
      }
      const P = posed(F.R.positions, F.R, pose || {});
      if (TEXTURED[out]) blob = TEXTURED[out]({ ...surf, positions: P }, F.uv, jpeg, name);
      else {
        // for printing: Z up, 100 mm tall on the plate; the 3MF with the texture (at most 4096, as Otto takes it)
        const placed = placeMesh({ ...surf, positions: P, colors: tex.colors }, { up: [0, 1, 0], zUp: true, heightMm: 100 });
        blob = out === '3mf' ? to3mfTextured(placed, F.uv, await jpegAtMost(tex, 4096, jpeg), name) : toStl(placed, name);
      }
      postMessage({ blob }); return;
    }
    if (format === 'figure') { // a posable action figure: each body part its own closed piece turning at its joint (js/rig.js,
      // js/figure.js writes the pieces)
      if (scope !== 'subject') throw new Error('A posable figure is made from just the subject');
      const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: realHeight(mesh, view, box) });
      // Arms that aren't clearly free of the body (folded, or hanging against the side): the body model's arm instead,
      // hung at the side and coloured from the scan. Rebuilding them from their seen side (js/armfill.js) left Gabe's
      // elbow on his torso and stretched his arm into a slab when posed (2026-12-05).
      const R = rig(placed.positions, tex.colors), AF = { removed: new Uint8Array(R.positions.length / 3), pieces: [], joints: {}, done: [] };
      const stillFixed = ['L', 'R'].filter(L => R.fixed.includes(`shoulder_${L}`));
      if (stillFixed.length) try {
        postMessage({ progress: 0.97 });
        const [bj, bb] = await Promise.all([fetch('/models/body/body.json').then(r => r.json()), fetch('/models/body/body.bin').then(r => r.arrayBuffer())]);
        const BM = makeModel(bj, new Float32Array(bb));
        const fit = fitBody(BM, { positions: R.positions, indices: placed.indices, joints: Object.fromEntries(R.joints.map(jt => [jt.name, jt.pos])) }, { folded: stillFixed.every(L => R.armSpan[L] === 0), iters: 45 });
        const UF = unfoldArms(R.positions, tex.colors, BM, fit, stillFixed, R.H);
        for (let i = 0; i < UF.removed.length; i++) if (UF.removed[i]) AF.removed[i] = 1;
        AF.pieces.push(...UF.pieces); Object.assign(AF.joints, UF.joints);
      } catch { /* the arms stay with the torso */ }
      const RA = { ...R, joints: R.joints.map(jt => (AF.joints[jt.name] ? { ...jt, pos: AF.joints[jt.name] } : jt)) };
      blob = new Blob([toPartsGlb({ ...placed, positions: R.positions, outward: tex.outward !== false }, tex.uv, jpeg, RA, name, { removed: AF.removed, extras: AF.pieces }).glb], { type: 'model/gltf-binary' });
    } else if (TEXTURED[format]) { // y up, in metres where the floor and the filming height say how big it is, else 1 m tall
      const placed = placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, zUp: false, heightMm: realHeight(mesh, view, box) });
      blob = TEXTURED[format](placed, tex.uv, jpeg, name, asRoom);
    } else { // printing formats: Z up, 100 mm tall, on the plate, a colour on each vertex (from the texture)
      blob = PRINTED[format](placeMesh({ ...mesh, positions: mesh.positions.slice() }, { up, along, zUp: true, heightMm: 100 }), name);
    }
    postMessage({ blob });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  } finally { crew?.end(); }
};

// The photo of the face (view.faces: crops of the head with their cameras) that looks at it most face-on; of those within
// about 15° of the best, the sharpest (most fine detail in its middle). { cam, img: { w, h, rgba } } or null.
// The close-ups as pixels at their cameras' size, at most 24 of them, evenly round.
async function closeUps(url, faces) {
  const some = faces.length > 24 ? Array.from({ length: 24 }, (_, i) => faces[Math.round(i * (faces.length - 1) / 23)]) : faces, out = [];
  for (const c of some) {
    const r = await fetch(url.replace(/splat\.\w+(\?.*)?$/, c.file)); if (!r.ok) continue;
    const bm = await createImageBitmap(await r.blob()), cv = new OffscreenCanvas(c.w, c.h), g = cv.getContext('2d'); g.drawImage(bm, 0, 0, c.w, c.h); bm.close();
    out.push({ ...c, rgba: g.getImageData(0, 0, c.w, c.h).data });
  }
  return out;
}

async function facePhoto(url, faces, { centre, forward }) {
  const on = faces.map(c => { const R = c.R, t = c.t, C = [0, 1, 2].map(a => -(R[a] * t[0] + R[3 + a] * t[1] + R[6 + a] * t[2])), d = norm(C.map((v, a) => v - centre[a])); return { c, d, cos: d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2] }; });
  const best = Math.max(...on.map(o => o.cos)); if (best < 0.7) return null; // nobody filmed the face from the front
  // the few most face-on photos (within 0.15 of the best): js/texture.js keeps the one most like the splat's own face, so a
  // photo caught mid-blink isn't the face (Gabe's eyes came out shut, 2026-12-05); sharpness breaks ties there
  const candidates = [];
  for (const o of on.filter(o => o.cos > best - 0.15).sort((p, q) => q.cos - p.cos).slice(0, 4)) {
    const r = await fetch(url.replace(/splat\.\w+(\?.*)?$/, o.c.file)); if (!r.ok) continue;
    const bm = await createImageBitmap(await r.blob()), cv = new OffscreenCanvas(bm.width, bm.height), g = cv.getContext('2d'); g.drawImage(bm, 0, 0); bm.close();
    const img = g.getImageData(0, 0, cv.width, cv.height), d = img.data, w = img.width, h = img.height; let e = 0;
    for (let y = h >> 2; y < (3 * h) >> 2; y++) for (let x = w >> 2; x < (3 * w) >> 2; x++) { const i = 4 * (y * w + x), l = d[i + 1], dx = l - d[i + 5], dy = l - d[i + 4 * w + 1]; e += dx * dx + dy * dy; }
    candidates.push({ cam: o.c, img: { w, h, rgba: d }, cos: o.cos, sharp: e / ((w * h) / 4) });
  }
  if (!candidates.length) return null;
  const first = candidates.reduce((p, q) => (q.cos > p.cos - 0.035 && q.sharp > p.sharp ? q : p));
  return { cam: first.cam, img: first.img, candidates };
}

// The body photos as Map(file -> { w, h, rgba }); throws if fewer than 4 load.
async function bodyPhotos(url, bodies) {
  const out = new Map();
  for (const b of bodies) {
    const r = await fetch(url.replace(/splat\.\w+(\?.*)?$/, b.file)).catch(() => null); if (!r?.ok) continue;
    const bm = await createImageBitmap(await r.blob()), cv = new OffscreenCanvas(bm.width, bm.height), g = cv.getContext('2d'); g.drawImage(bm, 0, 0); bm.close();
    const img = g.getImageData(0, 0, cv.width, cv.height); out.set(b.file, { w: img.width, h: img.height, rgba: img.data });
  }
  if (out.size < 4) throw new Error('too few body photos');
  return out;
}

// Can it be posed? One person standing, two legs apart, both arms free of the body (js/rig.js): { ok, why: [...] }.
// positions: y up, feet at 0.
// Since 2026-12-08 (the user: "for all human models, just omitting any limbs you can't find"): any one person standing
// can be posed; arms against the body (hands in pockets) and legs that don't stand apart stay with the body, and the
// page leaves them out. Only something that isn't a person, or a group, is refused.
function poseCheck(positions) {
  try {
    const R = rig(positions), why = [];
    if (R.legPieces > 2) why.push('it looks like more than one person');
    const arms = ['L', 'R'].filter(L => R.fixed.includes(`shoulder_${L}`)), kept = arms.length === 2 ? ['arms'] : arms.map(L => `${L === 'L' ? 'left' : 'right'} arm`); if (!R.legs) kept.push('legs');
    return { ok: !why.length, why, kept };
  } catch (e) { return { ok: false, why: [e.notPerson ? 'it doesn’t look like one person standing up' : e.message] }; }
}

// Legs that never stand apart in the scan can't be told left from right: they're bound to the hips (they move with the
// body) and left out of posing, rather than split down a guessed middle and torn apart when one moves
function legsWithHips(R) {
  const legs = new Set(['hip_L', 'knee_L', 'ankle_L', 'hip_R', 'knee_R', 'ankle_R'].map(n => R.joints.findIndex(j => j.name === n))), hips = R.joints.findIndex(j => j.name === 'hips');
  for (let i = 0; i < R.J.length; i++) if (legs.has(R.J[i])) R.J[i] = hips;
  for (let v = 0; v < R.region.length; v++) if (legs.has(R.region[v])) R.region[v] = hips;
  R.fixed = [...new Set([...R.fixed, 'hip_L', 'knee_L', 'ankle_L', 'hip_R', 'knee_R', 'ankle_R'])];
}

// Which way the subject faces on the placed model (mesh.js placeMesh), in degrees round from its +z: the face's own direction
// where one was found, else towards where the filming began.
function frontOf(mesh, view, box, up) {
  const k = view.cams?.[0], f = mesh.face?.forward || (k && box && [0, 1, 2].map(a => -(k.R[a] * k.t[0] + k.R[3 + a] * k.t[1] + k.R[6 + a] * k.t[2]) - box.c[a])); if (!f) return 0;
  const u = norm(up), a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], x = norm(cr(a, u)), y = cr(u, x), d = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  return Math.round(Math.atan2(d(f, x), -d(f, y)) * 180 / Math.PI);
}
const within = (b, P, i) => { const v = [0, 1, 2].map(a => P[3 * i + a] - b.c[a]), h = v[0] * b.up[0] + v[1] * b.up[1] + v[2] * b.up[2]; return h >= (b.floor ?? -Infinity) && h <= (b.top ?? Infinity) && Math.hypot(...v.map((x, a) => x - h * b.up[a])) <= b.r; };

// What the page shows while it waits (js/ghost.js): up to 9,000 points of what is being made, as [x, up, z, light] with its height 1 and x
// to the right of the eye it opens from. First the splat's own, then the solid's, lit by the way each faces.
function ghost(P, keep, up, eye, T, at) {
  const u = norm(up || [0, -1, 0]), ids = []; let N = null;
  if (T) { N = new Float32Array(P.length); for (let f = 0; f < T.length; f += 3) { const a = 3 * T[f], b = 3 * T[f + 1], c = 3 * T[f + 2], p = [0, 1, 2].map(k => P[b + k] - P[a + k]), q = [0, 1, 2].map(k => P[c + k] - P[a + k]), n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v + k] += n[k]; } }
  for (let i = 0; i < P.length / 3; i++) if (keep(i)) ids.push(i);
  if (ids.length < 200) return;
  const mid = [0, 1, 2].map(a => { const l = Float32Array.from(ids, i => P[3 * i + a]).sort(); return l[l.length >> 1]; }), e = (eye || [1, 0, 0]).map((v, a) => v - mid[a]), k = dot3(e, u), z = norm(e.map((v, a) => v - k * u[a])), x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]];
  const step = ids.length / Math.min(9000, ids.length), out = new Float32Array(4 * Math.floor(ids.length / step)), H = [];
  for (let j = 0; 4 * j < out.length; j++) {
    const i = ids[Math.floor(j * step)], v = [0, 1, 2].map(a => P[3 * i + a] - mid[a]), n = N && norm([N[3 * i], N[3 * i + 1], N[3 * i + 2]]);
    out[4 * j] = dot3(v, x); out[4 * j + 1] = dot3(v, u); out[4 * j + 2] = dot3(v, z); out[4 * j + 3] = n ? 0.45 + 0.35 * Math.abs(dot3(n, z)) + 0.2 * Math.abs(dot3(n, u)) : 0.6; H.push(out[4 * j + 1]);
  }
  H.sort((a, b) => a - b); const lo = H[Math.floor(0.005 * H.length)], hi = H[Math.floor(0.995 * H.length)], g = 1 / Math.max(1e-6, hi - lo);
  for (let j = 0; j < out.length; j += 4) { out[j] *= g; out[j + 1] = (out[j + 1] - lo) * g; out[j + 2] *= g; }
  postMessage({ progress: at, ghost: out }, [out.buffer]);
}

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
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The texture as a JPEG no larger than max pixels a side (the atlas is square; UVs are 0..1, so the mesh is unchanged).
async function jpegAtMost(tex, max, jpeg) {
  if (tex.atlas.w <= max) return jpeg;
  const big = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
  const k = max / tex.atlas.w, c = new OffscreenCanvas(max, Math.round(tex.atlas.h * k)), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, c.width, c.height); big.close();
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
}
