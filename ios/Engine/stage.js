// What a screen of the app shows in 3D, and the model maker behind it: the site's own viewer, model view and pose view, with its worker
// (js/mesh-worker.js) making the solid. Swift draws everything round it. The page goes when the screen does, and its memory with it.
const stage = document.getElementById('stage'), json = { 'content-type': 'application/json' };
let worker = null, reject = null, queue = Promise.resolve(), turn = 0, view = null, made = null, pose = null;
const ply = id => `/api/jobs/${id}/splat.ply?r=2`, viewJson = id => `/api/jobs/${id}/view.json`;

// One request at a time, as on the site's model page: the worker's answer belongs to the request in front
function run(id, name, msg) {
  const asked = turn, p = queue.then(() => new Promise((res, rej) => {
    if (asked !== turn) return rej(new Error('stopped'));
    reject = rej; worker ??= new Worker('/js/mesh-worker.js', { type: 'module' });
    worker.onerror = e => stop(e.message || 'this phone ran out of room for it');
    worker.onmessage = ({ data }) => { if (data.progress != null) { filling?.progress(data.progress); if (data.ghost) filling?.points(data.ghost); return say('making', { progress: data.progress }); } if (data.debug) return; reject = null; data.error ? (empty(), rej(new Error(data.error))) : (full(), res(data)); };
    if (!view) fill();
    worker.postMessage({ url: ply(id), viewUrl: viewJson(id), name, ...msg });
  }));
  queue = p.catch(() => {}); return p;
}
// While it's made, the model stands on the stage in grey and fills up with green from the feet (js/ghost.js); the words are Swift's
let filling = null, wanted = 0;
async function fill() { const n = ++wanted, { mountGhost } = await import('/js/ghost.js'); if (n === wanted && reject) filling = mountGhost(stage); }
// Made: it stands there all green until the real one is drawn over it (half a second of empty box before)
let drawn = () => {};
function full() { const f = filling; wanted++; filling = null; if (!f) return; f.progress(1); say('making', { progress: 1 }); drawn = () => f.end(); setTimeout(drawn, 3000); }
function empty() { wanted++; filling?.end(); filling = null; }
function stop(why = 'stopped') { empty(); worker?.terminate(); worker = null; turn++; queue = Promise.resolve(); const r = reject; reject = null; r?.(new Error(why)); }
const save = async (blob, file) => { const r = await fetch(`/local/exports/${encodeURIComponent(file)}`, { method: 'PUT', body: blob }); if (!r.ok) throw new Error('the file couldn’t be saved'); return file; };
// Swift's dictionaries come in any order, and the worker knows a model it already made by its options as text
const inOrder = x => (Array.isArray(x) ? x.map(inOrder) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, inOrder(x[k])])) : x);
const plain = x => JSON.parse(JSON.stringify(x ?? null));
const asked = (url, init) => fetch(url, init).then(r => r.json().then(b => ({ ok: r.ok, b })));

const engine = window.engine = {
  // The splat, with the site's own controls (turning by itself, speed, clear view, a film of it, reset)
  async splat({ id, name, ext }) {
    const { mountViewer } = await import('/js/viewer.js');
    view = await mountViewer(stage, { sogUrl: `/api/jobs/${id}/splat.${ext}?r=2`, filename: `splat.${ext}`, name, say: text => say('toast', { text }), viewUrl: viewJson(id), onReady: () => say('shown'), onError: () => say('unshown') });
  },
  // Touch up (js/heal-brush.js), over the splat shown: done when its tools are closed. key: this phone's delete key, for one made signed out
  touch: ({ id, name, ext, key }) => new Promise(done => {
    const send = async (path, method, body) => { const r = await fetch(`/api/jobs/${id}/${path}`, { method, body, headers: key ? { 'x-delete-key': key } : {} }).catch(() => { throw new Error('That didn’t reach splatify. Try again.'); }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Something went wrong (${r.status}).`); };
    let fresh = false;
    view.touchUp({ save: async (blob, spots) => { await send('healed.json', 'PUT', JSON.stringify(spots)); await send('touched.ply', 'PUT', blob); fresh = true; say('toast', { text: 'Saved. The 3D model and figurine use it too.' }); },
      restore: async () => { await send('touched.ply', 'DELETE'); fresh = true; say('toast', { text: 'Back to how it was made' }); },
      onEnd: async () => { if (fresh) { view.destroy(); view = null; await engine.splat({ id, name, ext }); } done(true); } });
  }),
  coverage: async ({ id }) => { const { coverage } = await import('/js/coverage.js'), v = await fetch(viewJson(id)).then(r => (r.ok ? r.json() : null)), c = coverage(v); return { room: !!v?.room, sat: !!v?.sat, top: c?.top ?? null, sides: c?.sides ?? null }; },
  // print: the model page's choices; keep: held on to for its price and an order; file: written for sharing
  async model({ id, name, msg, keep, file }) { const r = await run(id, name, inOrder(msg)); if (keep) made = r.blob; if (r.zipped) file = file?.replace(/\.(\w+)$/, ' $1.zip'); if (file) await save(r.blob, file);
    if (r.map) await save(r.map, 'room-pieces.png'); // a room: its numbered pieces from above
    return { check: plain(r.check), file: file || null, pieces: plain(r.pieces), things: plain(r.things?.list) }; },
  // Printing someone in proportion to someone else (js/to-scale.js)
  async toScale(q) { const { toScale, scaleNote, LOCAL } = await import('/js/to-scale.js'), k = { ...q, as: q.as || LOCAL.as }, r = toScale(k); return { mm: r.mm ?? null, why: r.why ?? null, note: scaleNote(k, r), as: k.as, eg: LOCAL.eg }; },
  // A room's real size and its size in print, from one measured side (js/room-page.js); null: its walls weren't found
  // things: what the model found standing in it, for a scan without a house's shape; plan: the picture to tap (js/room-plan.js)
  async room({ id, side, text, unit, scale, things }) {
    const { sidesOf, sizesOf, guessHeight, readLength } = await import('/js/room-page.js'), v = await fetch(viewJson(id)).then(r => (r.ok ? r.json() : null)); if (!v?.shape) return null;
    const { roomSpans } = await import('/js/room.js'), { planOf } = await import('/js/room-plan.js'), metres = text ? readLength(text, unit) : null, s = sizesOf(v.shape, { side: metres ? side : 0, metres: metres ?? guessHeight(v), scale });
    return plain({ ...s, high: roomSpans(v.shape)[1], sides: sidesOf(v.shape).map(([id, name]) => ({ id, name })), bad: !!text && !metres, plan: planOf(v.shape, things) });
  },
  stop: () => stop(),
  async show({ front, tilt }) { const { mountModel } = await import('/js/model-view.js'); view?.destroy(); view = null; view = await mountModel(stage, made, front || 0, tilt); drawn(); say('shown'); },
  hide() { view?.destroy(); view = null; },
  // The figurines page's three people turning (js/hero-trio.js); nothing with reduced motion on: the picture stays
  async trio() { const { mountHeroTrio } = await import('/js/hero-trio.js'), end = await mountHeroTrio(stage); view = { destroy: end }; if (stage.querySelector('.ready')) say('shown'); },
  look: ({ where }) => view?.look(where),
  // The model just looked at, sent for its exact price: the one sent is the one printed (js/figurine.js price)
  async quote({ id, mm, longest }) {
    let r = await asked(`/api/orders?job=${id}&mm=${mm}&longest=${longest}`, { method: 'POST', headers: { 'content-type': 'model/gltf-binary' }, body: made });
    if (!r.ok) throw new Error(r.b.error || 'Something went wrong. Try again.');
    const oid = r.b.id; for (let k = 0; k < 100; k++) { r = await asked(`/api/orders/${oid}`); if (r.b.status !== 'pricing') return r.b; await new Promise(res => setTimeout(res, 4000)); }
    throw new Error('The price is taking longer than it should. Go back and try again.');
  },
  async pose({ id, name }) {
    const { pose: F } = await run(id, name, { format: 'pose' }); if (!F?.ok) return { ok: false, why: F?.why || [] };
    const { mountPose } = await import('/js/pose-page.js'); pose = F; view = await mountPose(stage, F, b => say('picked', { bone: b })); say('shown');
    return { ok: true, joints: F.joints.map(j => j.name), fixed: [...(F.fixed || [])], kept: F.kept || [] };
  },
  setPose({ pose: p, pick }) { view.play(null); view.setPose(p); view.highlight(pick); },
  async play({ clip }) { const { retarget } = await import('/js/retarget.js'), c = await fetch(`/anims/${clip}.json`).then(r => r.json()); view.play(retarget(pose.joints, c)); view.highlight(null); },
};
say('ready');
