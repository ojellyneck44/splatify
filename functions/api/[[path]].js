// splatify API. Phones create jobs and upload frames. A phone with WebGPU then claims the job and makes the splat
// itself; otherwise it waits in the queue for the Mac worker, which claims jobs and posts results.
// Everything lives in one R2 bucket:
//   jobs/<id>/job.json, jobs/<id>/frames/0000.jpg…, jobs/<id>/thumb.jpg, jobs/<id>/view.json,
//   jobs/<id>/splat.sog (made on the Mac) or jobs/<id>/splat.ply (compressed PLY, made on a phone)
//   queue/<time>-<id>   (an empty marker per waiting job; oldest first)
//   mac.json            (the worker's last heartbeat)
//   samples/<id>.json, samples/<id>.<ext>  (whole test videos sent from a phone in sample mode, for the developer)
import { syncOrders } from '../_lib/order-sync.js';
import { newId, frameKey, queueKey, validateCreate, publicJob, cleanProgress, isJpeg, versionOf, macState, canClaim, mayDelete, macMayTake, LIMITS, PAUSED, ABANDONED_MS, PHONE_TRIES, SPLAT_BYTES, PHONE_STALE_MS } from '../_lib/jobs.js';
import { repackOldRotations, OLD_COMMENT } from '../../public/js/ply-rot.js';
import { authDb, currentUser, isOwner, rateOk, sameOrigin } from '../_lib/auth.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const err = (status, message) => json({ error: message }, status);
const cacheFor = file => (['view.json', 'log.txt', 'splat.ply'].includes(file) ? 'no-cache' : 'public, max-age=86400'); // no-cache: kept, but asked about each time

const etags = new WeakMap(); // the version of the record each job was read from, for putJob's `unchanged`
const getJob = async (B, id) => { const o = await B.get(`jobs/${id}/job.json`); const j = o ? await o.json() : null; if (j?.method) j.method = versionOf(j.method); if (j && o.etag) etags.set(j, o.etag); return j; };
// live/<id>: a small index of the jobs waiting or being made, for the live count (/api/status `live`). It changes only
// when a job's status does (job.liveAs remembers what the index holds), so progress posts cost no extra writes.
const upKey = j => `up/${String(j.createdAt).padStart(15, '0')}-${j.id}`;
const LIVE = new Set(['queued', 'processing']);
// unchanged: written only if nobody else has written it since it was read; null when they have.
const putJob = async (B, job, unchanged = false) => {
  const live = LIVE.has(job.status) ? job.status : null;
  if ((job.liveAs ?? null) !== live) { job.liveAs = live; await (live ? B.put(`live/${job.id}`, '') : B.delete(`live/${job.id}`)); }
  return B.put(`jobs/${job.id}/job.json`, JSON.stringify({ ...job, updatedAt: Date.now() }), unchanged && etags.has(job) ? { onlyIf: { etagMatches: etags.get(job) } } : undefined);
};
// How many splats are being made right now and how many wait for their device, across everyone. A phone that went
// quiet (closed tab) past PHONE_STALE_MS isn't counted as making one; a job that's gone or finished leaves the index.
async function liveCount(B) {
  const now = Date.now(), counts = { making: 0, waiting: 0 };
  for (const key of await listAll(B, 'live/')) {
    const o = await B.get(`jobs/${key.slice(5)}/job.json`), j = o ? await o.json() : null;
    if (!j || !LIVE.has(j.status)) { await B.delete(key); continue; }
    if (j.status === 'queued') counts.waiting++;
    else if (j.worker !== 'phone' || now - (j.updatedAt || 0) < PHONE_STALE_MS) counts.making++;
  }
  return counts;
}
const getMac = async B => { const o = await B.get('mac.json'); return macState(o ? await o.json() : null, Date.now()); };

async function listAll(B, prefix) {
  const keys = []; let cursor;
  do { const r = await B.list({ prefix, cursor }); keys.push(...r.objects.map(o => o.key)); cursor = r.truncated ? r.cursor : null; } while (cursor);
  return keys;
}
const PHOTO = /^(pic|face-(\d|1\d|2[0-3])|body-(\d|1[0-5]))\.jpg$/; // a job's kept photos (see the PUT below); pic: the splat's own picture for the lists (js/thumb.js)
// Frames are only needed to train, so they're deleted once a splat is made or fails, unless the job was
// created in test mode (keepFrames), so the same capture can be trained again with other settings (mac/retrain.mjs).
const dropFrames = (B, job) => (job.keepFrames ? null : deletePrefix(B, `jobs/${job.id}/frames/`));
async function deletePrefix(B, prefix) {
  const keys = await listAll(B, prefix);
  for (let i = 0; i < keys.length; i += 1000) await B.delete(keys.slice(i, i + 1000));
}

// Scans never fully sent (a closed tab) kept their frames for good. up/<time>-<id> marks each until it's sent; every new scan clears a few old ones.
async function clearAbandoned(B) {
  for (const { key } of (await B.list({ prefix: 'up/', limit: 3 })).objects) {
    const [, t, id] = key.match(/^up\/(\d+)-(.+)$/) || []; if (!id || Date.now() - t < ABANDONED_MS) return; // oldest first
    if ((await getJob(B, id))?.status === 'uploading') await deletePrefix(B, `jobs/${id}/`);
    await B.delete(key);
  }
}
let status = null; // the live counts read every running job: kept 10 s, for everyone

export async function onRequest({ request, env, params, waitUntil }) {
  const B = env.BUCKET, m = request.method, p = params.path || [];
  try {
    if (p[0] === 'worker') return await worker(request, env, p.slice(1));
    if (p[0] === 'samples') return await samples(request, env, p.slice(1));

    if (p[0] === 'status' && m === 'GET') {
      if (waitUntil) waitUntil(syncOrders(env, new URL(request.url).origin).catch(() => {}));
      if (!status || Date.now() - status.at > 10_000) status = { at: Date.now(), body: { mac: await getMac(B), queue: (await listAll(B, 'queue/')).length, live: await liveCount(B) } };
      return json(status.body);
    }
    // The iPhone app asks at launch: older than min, it shows only "Update splatify" (npx wrangler pages secret put APP_MIN, APP_URL)
    if (p[0] === 'app' && m === 'GET') return json({ min: env.APP_MIN || '0', url: env.APP_URL || 'https://splatify.net' });
    if (p[0] === 'pause') { // the owner's switch: no new scans, kept videos or price requests until it's turned back
      if (!isOwner(env, await currentUser(env, request).catch(() => null))) return err(404, 'Not found');
      if (m === 'PUT') { if (!sameOrigin(request)) return err(403, 'forbidden'); const { on } = await request.json().catch(() => ({})); await (on ? B.put(PAUSED, '') : B.delete(PAUSED)); return json({ paused: !!on }); }
      return json({ paused: !!(await B.head(PAUSED)) });
    }

    // The render queue (2026-12-07): videos sent from one device under your account, made later on another (a computer
    // with a bigger GPU) signed in to the same account. rq/<user>/<job> marks each; GET lists yours with the token that
    // lets a device claim it, and drops the ones that are done or gone.
    if (p[0] === 'queue' && m === 'GET') {
      const u = await currentUser(env, request);
      if (!u) return err(401, 'Sign in to see your render queue.');
      const out = [];
      for (const key of await listAll(B, `rq/${u.id}/`)) {
        const j = await getJob(B, key.split('/').pop());
        if (!j || j.owner !== u.id || j.status === 'ready' || j.status === 'failed') { await B.delete(key); continue; }
        out.push({ ...publicJob(j), ...(j.status === 'queued' ? { token: j.linkToken } : {}) });
      }
      return json({ jobs: out.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)) });
    }

    if (p[0] === 'videos') return await videos(request, env, p.slice(1));

    if (p[0] !== 'jobs') return err(404, 'Not found');
    const [, id, sub, n] = p;

    if (!id && m === 'POST') {
      const body = await request.json().catch(() => null), bad = validateCreate(body);
      if (bad) return err(400, bad);
      if (await B.head(PAUSED)) return err(503, 'splatify is taking a break from new scans. Your splats are all still here. Try again later.');
      if ((await listAll(B, 'queue/')).length >= LIMITS.queue) return err(429, 'The line is full right now. Try again in a little while.');
      const u = await currentUser(env, request).catch(() => null);
      if (env.DB && !isOwner(env, u)) {
        const db = await authDb(env);
        if (!(await rateOk(db, `scan-ip:${request.headers.get('cf-connecting-ip') || 'unknown'}`, LIMITS.scansIp, 3600000))) return err(429, 'That’s a lot of scans in an hour. Wait a little, then try again.');
        if (!(await rateOk(db, 'scan-all', LIMITS.scansAll, 86400000))) return err(429, 'splatify has made as many scans as it can today. Try again tomorrow.');
      }
      let owner = u?.id, vmeta = null; // a signed-in maker owns the splat (its saved video, its render queue)
      if (body.video) { // a remake from a video kept with your account
        if (!u) return err(401, 'Sign in to remake from a saved video.');
        vmeta = await videoMeta(B, u.id, body.video);
        if (!vmeta || vmeta.status !== 'kept') return err(404, 'That video is no longer kept with your account.');
      }
      if (body.queue) {
        if (!u) return err(401, 'Sign in to use the render queue.');
        if ((await listAll(B, `rq/${u.id}/`)).length >= LIMITS.renderQueue) return err(429, `Your render queue is full (${LIMITS.renderQueue}). Make some of them first.`);
      }
      const job = { id: newId(), deleteKey: newId(), ...(owner ? { owner } : {}), ...(body.queue ? { renderQueue: true } : {}), ...(vmeta ? { video: vmeta.id } : {}), name: body.name.trim() || 'Untitled', kind: body.kind, frames: body.frames, pick: typeof body.pick === 'string' ? body.pick.slice(0, 300) : undefined, keepFrames: !!env.DEV_TOKEN && body.dev === env.DEV_TOKEN || undefined, prefer: body.prefer, method: body.method && versionOf(body.method), isolate: body.isolate === true || undefined, room: body.room === true || undefined, status: 'uploading', stage: 'upload', progress: 0, createdAt: Date.now() };
      await putJob(B, job); await B.put(upKey(job), '');
      const swept = clearAbandoned(B).catch(() => {}); if (waitUntil) waitUntil(swept); else await swept;
      if (vmeta) await B.put(videoMetaKey(u.id, vmeta.id), JSON.stringify({ ...vmeta, jobs: [...(vmeta.jobs || []), job.id] }));
      return json({ ...publicJob(job), deleteKey: job.deleteKey }, 201); // told once, to the device making it
    }

    if (!/^[A-Za-z0-9_-]{22}$/.test(id || '')) return err(404, 'Not found');
    const job = await getJob(B, id);
    if (!job) return err(404, 'This splat was deleted or never existed.');

    if (!sub && m === 'GET') {
      const queue = job.status === 'queued' ? await listAll(B, 'queue/') : [];
      const pos = queue.findIndex(k => k.endsWith(id));
      return json({ ...publicJob(job), ahead: pos < 0 ? 0 : pos, mac: await getMac(B) });
    }

    const key = request.headers.get('x-delete-key');
    if (sub === 'keeper' && m === 'PUT') { // a splat made before signing in: its key lets the account delete it from any device
      const u = await currentUser(env, request); if (!u) return err(401, 'Sign in first.');
      if (!mayDelete(job, { uid: u.id, key })) return err(403, 'Not your splat.');
      await (await authDb(env)).prepare('INSERT OR IGNORE INTO keepers (job, user_id) VALUES (?, ?)').bind(id, u.id).run(); return json({ ok: true });
    }
    // Touched up by whoever made it (js/heal-brush.js): PUT healed.json (the spots), then touched.ply. The splat as it was made is kept as
    // splat-0.ply; DELETE touched.ply puts it back.
    if ((sub === 'touched.ply' && (m === 'PUT' || m === 'DELETE')) || (sub === 'healed.json' && m === 'PUT')) {
      const u = await currentUser(env, request).catch(() => null), db = u && await authDb(env), keeper = !!(db && await db.prepare('SELECT 1 FROM keepers WHERE job = ? AND user_id = ?').bind(id, u.id).first());
      if (!mayDelete(job, { uid: u?.id, key, keeper, owner: isOwner(env, u) })) return err(403, 'Only the device or the account that made this splat can touch it up.');
      if (job.status !== 'ready' || job.format !== 'ply') return err(409, 'This splat can’t be touched up.');
      const at = f => `jobs/${id}/${f}`, len = Number(request.headers.get('content-length') || 0), bin = { httpMetadata: { contentType: 'application/octet-stream' } };
      if (sub === 'healed.json') {
        const spots = len && len < 1e6 ? await request.json().catch(() => null) : null; if (!Array.isArray(spots) || spots.length > 10000 || !spots.every(q => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite))) return err(400, 'Those touch-ups can’t be read.');
        await B.put(at('healed.json'), JSON.stringify(spots)); return json({ ok: true });
      }
      const first = await B.head(at('splat-0.ply')); let size = len;
      if (m === 'DELETE') { const o = await B.get(at('splat-0.ply')); if (!o) return err(404, 'This splat hasn’t been touched up.'); await B.put(at('splat.ply'), o.body, bin); size = o.size; }
      else {
        if (!len || len > SPLAT_BYTES) return err(413, 'That splat is too big to keep.'); if (len < 4096) return err(422, 'That splat is empty.');
        await B.put(at('touched.ply'), request.body, bin); // looked at before it takes the splat's place
        const n = await B.get(at('touched.ply')), head = await B.get(at('touched.ply'), { range: { offset: 0, length: 3 } }).then(o => o?.text()); if (head !== 'ply') { await n?.body.cancel(); await B.delete(at('touched.ply')); return err(415, 'That isn’t a splat.'); }
        if (!first) { const o = await B.get(at('splat.ply')); if (!o) { await n.body.cancel(); return err(404, 'This splat was deleted.'); } await B.put(at('splat-0.ply'), o.body, bin); }
        await B.put(at('splat.ply'), n.body, bin);
      }
      const v = await B.get(at('view.json')).then(o => o?.json()).catch(() => null), spots = m === 'PUT' ? await B.get(at('healed.json')).then(o => o?.json()).catch(() => null) : null;
      if (v) { if (spots?.length) v.healed = spots; else delete v.healed; await B.put(at('view.json'), JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } }); }
      await B.delete(m === 'DELETE' ? [at('splat-0.ply'), at('healed.json')] : [at('touched.ply'), at('healed.json')]);
      const now = await getJob(B, id); if (!now) { await deletePrefix(B, `jobs/${id}/`); return err(404, 'This splat was deleted.'); } now.size = size; await putJob(B, now);
      return json({ ok: true });
    }
    if (!sub && m === 'DELETE') {
      const u = await currentUser(env, request).catch(() => null), db = u && await authDb(env), keeper = !!(db && await db.prepare('SELECT 1 FROM keepers WHERE job = ? AND user_id = ?').bind(id, u.id).first());
      if (!mayDelete(job, { uid: u?.id, key, keeper, owner: isOwner(env, u) })) return err(403, 'Only the device or the account that made this splat can delete it.');
      if (env.DB) await (await authDb(env)).prepare('DELETE FROM keepers WHERE job = ?').bind(id).run().catch(() => {});
      await deletePrefix(B, `jobs/${id}/`); await B.delete([`live/${id}`, upKey(job)]);
      if (job.owner) await B.delete(`rq/${job.owner}/${id}`);
      if (job.owner && job.video) { // the saved video goes once no splat made from it is left
        const v = await videoMeta(B, job.owner, job.video);
        if (v) { const rest = (v.jobs || []).filter(x => x !== id); if (rest.length) await B.put(videoMetaKey(job.owner, v.id), JSON.stringify({ ...v, jobs: rest })); else await dropVideo(B, job.owner, v.id, null); }
      }
      if (job.queueKey) await B.delete(job.queueKey);
      return json({ ok: true });
    }

    if (sub === 'report' && m === 'POST') { // someone says this splat shouldn't be here (the iPhone app's Report; Apple asks for one): emails the owner
      if (!env.DB || !env.RESEND_API_KEY || !env.OWNER_EMAIL) return err(503, 'Reports can’t be sent just now. Please try again later.');
      const b = await request.json().catch(() => ({})), reason = String(b?.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), note = String(b?.note ?? '').trim().slice(0, 1000);
      if (!reason) return err(400, 'Say what’s wrong with it.');
      const db = await authDb(env);
      if (!(await rateOk(db, `report-ip:${request.headers.get('cf-connecting-ip') || 'unknown'}`, 10, 3600000)) || !(await rateOk(db, 'report-all', 200, 86400000))) return err(429, 'That’s a lot of reports. Please try again in an hour.');
      const r = await fetch(env.RESEND_API || 'https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM || 'splatify <hello@splatify.net>', to: [env.OWNER_EMAIL], subject: 'splatify: a splat was reported', text: `${reason}${note ? `\n\n${note}` : ''}\n\nThe splat: https://splatify.net/s/${id}\n\nLook at it within a day. Signed in as the owner, you can delete it from its page.` }) }).catch(() => null);
      return r?.ok ? json({ ok: true }) : err(502, 'That didn’t send. Please try again in a minute.');
    }
    if (sub === 'frames' && m === 'PUT') {
      const i = Number(n), len = Number(request.headers.get('content-length') || 0);
      if (job.status !== 'uploading') return err(409, 'This splat is already sent.');
      if (!Number.isInteger(i) || i < 0 || i >= job.frames) return err(400, 'Frame number out of range.');
      if (!len || len > LIMITS.frameBytes) return err(413, 'Each frame must be under 6 MB.');
      if (!/^image\/jpeg/.test(request.headers.get('content-type') || '')) return err(415, 'Frames must be JPEG.');
      const bytes = new Uint8Array(await request.arrayBuffer()); if (bytes.length > LIMITS.frameBytes || !isJpeg(bytes)) return err(415, 'Frames must be JPEG.');
      await B.put(frameKey(id, i), bytes, { httpMetadata: { contentType: 'image/jpeg' } });
      return json({ ok: true });
    }

    if (sub === 'submit' && m === 'POST') {
      if (job.status !== 'uploading') return json({ ...publicJob(job), ...(key && key === job.deleteKey ? { token: job.phoneToken || job.linkToken || undefined } : {}) }); // asked again, as the first answer was lost
      const have = (await listAll(B, `jobs/${id}/frames/`)).length;
      if (have < job.frames) return err(409, `Only ${have} of ${job.frames} frames arrived. Try sending again.`);
      await B.delete(upKey(job));
      const thumb = await B.get(frameKey(id, 0));
      if (thumb) await B.put(`jobs/${id}/thumb.jpg`, thumb.body, { httpMetadata: { contentType: 'image/jpeg' } });
      const opts = await request.json().catch(() => ({}));
      if (opts?.phone) { // the phone makes it itself, straight away: it never joins the Mac's queue
        Object.assign(job, { status: 'processing', stage: 'cameras', progress: 0, queuedAt: Date.now(), startedAt: Date.now(), worker: 'phone', phoneToken: newId(), phoneTries: 1 });
        await putJob(B, job);
        return json({ ...publicJob(job), token: job.phoneToken });
      }
      if (!(job.prefer === 'mac' && job.keepFrames)) { // waits for the device that opens its link; never the Mac's line
        Object.assign(job, { status: 'queued', stage: 'queued', progress: 0, queuedAt: Date.now(), prefer: 'link', linkToken: newId() });
        await putJob(B, job);
        if (job.renderQueue) await B.put(`rq/${job.owner}/${id}`, '');
        return json({ ...publicJob(job), token: job.linkToken });
      }
      job.queueKey = queueKey(Date.now(), id); // test mode only: the owner asked for their Mac
      Object.assign(job, { status: 'queued', stage: 'queued', progress: 0, queuedAt: Date.now() });
      await B.put(job.queueKey, '');
      await putJob(B, job);
      return json(publicJob(job));
    }

    // ── A phone making the splat itself ──
    // Claim a waiting job (or one a phone started and went quiet on). The token it gets back signs its later calls.
    if (sub === 'claim' && m === 'POST') {
      const { token } = await request.json().catch(() => ({}));
      if (!canClaim(job, Date.now(), token)) return err(409, job.prefer === 'mac' ? 'This one is waiting for the Mac.' : job.status === 'queued' && job.prefer === 'link' ? 'This one is waiting for the device with its link.' : job.worker === 'phone' ? 'Another device is making this one.' : 'The Mac is making this one.');
      const trusted = !!token && (token === job.linkToken || token === job.phoneToken); // it came with the link's secret, not just the id: it may delete what it makes
      const tries = (job.worker === 'phone' ? job.phoneTries || 1 : 0) + 1;
      if (tries > PHONE_TRIES) {
        Object.assign(job, { status: 'failed', error: "The device making it stopped partway through a few times, probably running out of memory. Close other tabs and apps and try again, or try a shorter video." });
        await putJob(B, job); await dropFrames(B, job);
        return err(409, job.error);
      }
      // the last try's log, before this one writes over it: it's the only record of a tab the phone closed (Splat 30, 2026-12-22)
      if (tries > 1 && job.hasLog) { const o = await B.get(`jobs/${id}/log.txt`); if (o) await B.put(`jobs/${id}/log-${tries - 1}.txt`, await o.text(), { httpMetadata: { contentType: 'text/plain; charset=utf-8' } }); }
      if (job.queueKey) await B.delete(job.queueKey);
      Object.assign(job, { status: 'processing', stage: 'cameras', progress: 0, eta: undefined, detail: undefined, startedAt: Date.now(), queueKey: null, worker: 'phone', phoneToken: newId(), phoneTries: tries });
      await putJob(B, job);
      return json({ ...publicJob(job), token: job.phoneToken, ...(trusted && job.deleteKey ? { deleteKey: job.deleteKey } : {}) });
    }
    // Frames, for a phone picking up a job it didn't film (kept only until the splat is made).
    if (sub === 'frames' && m === 'GET') {
      const o = await B.get(frameKey(id, Number(n)));
      return o ? new Response(o.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } }) : err(404, 'That frame is gone.');
    }
    const phoneOwns = () => job.worker === 'phone' && job.status === 'processing' && !!job.phoneToken && request.headers.get('x-phone-token') === job.phoneToken;
    if (sub === 'progress' && m === 'POST') {
      if (!phoneOwns()) return err(409, 'This phone is no longer making this splat.');
      const u = await request.json().catch(() => ({}));
      Object.assign(job, cleanProgress(u));
      if (u.status !== 'failed') { await putJob(B, job, true); return json({ ok: true }); } // one that crosses the finished splat is dropped: it put a splat that was ready back to "making"
      {
        Object.assign(job, { status: 'failed', error: String(u.error || 'Something went wrong making the splat.').slice(0, 300) });
        job.hasLog = typeof u.log === 'string' && u.log.length > 0; // Splat.js's log from the phone, for working out why
        if (job.hasLog) await B.put(`jobs/${id}/log.txt`, u.log.slice(-60000), { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
        await dropFrames(B, job);
      }
      await putJob(B, job);
      return json({ ok: true });
    }
    // a few photos of the head, all round it (face-0.jpg…face-11.jpg), and of the whole body (body-0.jpg…body-15.jpg),
    // kept after the frames go: a 3D model's face is textured from the clearest head photo, and its fine detail (a print,
    // the letters on a pair of trousers) comes from the body photos (js/texture.js)
    if (PHOTO.test(sub || '') && m === 'PUT') {
      if (!phoneOwns()) return err(409, 'This phone is no longer making this splat.');
      const len = Number(request.headers.get('content-length') || 0);
      if (!len || len > (sub.startsWith('body') ? 4 : 2) * 1048576) return err(413, 'That photo is too big.');
      if (!/^image\/jpeg/.test(request.headers.get('content-type') || '')) return err(415, 'Photos must be JPEG.');
      const bytes = new Uint8Array(await request.arrayBuffer()); if (!isJpeg(bytes)) return err(415, 'Photos must be JPEG.');
      await B.put(`jobs/${id}/${sub}`, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
      return json({ ok: true });
    }
    if (sub === 'log.txt' && m === 'PUT') { // the run's log, kept with a finished splat too
      if (!phoneOwns()) return err(409, 'This phone is no longer making this splat.');
      const log = (await request.text()).slice(-60000);
      if (log) { await B.put(`jobs/${id}/log.txt`, log, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } }); if (!job.hasLog) { job.hasLog = true; await putJob(B, job); } }
      return json({ ok: true });
    }
    if ((sub === 'splat.ply' || sub === 'view.json' || sub === 'points.bin' || sub === 'photos.bin') && m === 'PUT') { // points.bin: a room's measured surfaces (js/stereo.js); photos.bin: some of its frames, for its model's colours (js/housepaint.js)
      if (!phoneOwns()) return err(409, 'This phone is no longer making this splat.');
      const len = Number(request.headers.get('content-length') || 0);
      if (!len || len > SPLAT_BYTES) return err(413, 'That splat is too big to keep.');
      if (sub === 'splat.ply' && len < 4096) return err(422, 'That splat is empty.'); // its frames would go with it
      await B.put(`jobs/${id}/${sub}`, request.body, { httpMetadata: { contentType: sub === 'view.json' ? 'application/json' : 'application/octet-stream' } });
      if (sub === 'splat.ply') {
        const head = await B.get(`jobs/${id}/${sub}`, { range: { offset: 0, length: 3 } }).then(o => o?.text()); // looked at once it's stored: too big to hold on the way in
        if (head !== 'ply') { await B.delete(`jobs/${id}/${sub}`); return err(415, 'That isn’t a splat.'); }
        const now = await getJob(B, id); // read again: sending took minutes, and a video kept meanwhile, or a delete, was undone by the record from before it
        if (!now) { await deletePrefix(B, `jobs/${id}/`); return err(404, 'This splat was deleted.'); }
        Object.assign(now, { status: 'ready', stage: 'ready', progress: 1, eta: 0, finishedAt: Date.now(), size: len, format: 'ply', phoneToken: null });
        await putJob(B, now);
        await dropFrames(B, now);
      }
      return json({ ok: true });
    }

    if (m === 'GET' && (sub === 'thumb.jpg' || sub === 'splat.sog' || sub === 'splat.ply' || sub === 'view.json' || sub === 'points.bin' || sub === 'photos.bin' || sub === 'log.txt' || /^log-\d\.txt$/.test(sub || '') || PHOTO.test(sub || ''))) {
      // Its tag, so a browser that has the file only asks whether it changed: without one a splat, 20-50 MB, came down whole every time it was opened.
      // The -2 is how the bytes are served (repackOldRotations): raise it when that changes. A proxy may hand the tag back as W/"…".
      const tagOf = o => `"${o.etag}-2"`, have = request.headers.get('if-none-match');
      if (have) { const now = await B.head(`jobs/${id}/${sub}`); if (now && have.split(',').some(t => t.trim().replace(/^W\//, '') === tagOf(now))) return new Response(null, { status: 304, headers: { etag: tagOf(now), 'cache-control': cacheFor(sub) } }); }
      const o = await B.get(`jobs/${id}/${sub}`);
      // no picture of the splat itself (still being made, or made before 2026-12-22): the first frame, asked about again next time
      const frame = !o && sub === 'pic.jpg' ? await B.get(`jobs/${id}/thumb.jpg`) : null;
      if (frame) return new Response(frame.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-cache' } });
      if (!o) return err(404, 'Not ready yet.');
      const h = new Headers(); o.writeHttpMetadata(h); h.set('etag', tagOf(o));
      // splat.ply revalidates: its bytes can change as served (old rotations put right, below)
      h.set('cache-control', cacheFor(sub));
      if (sub.startsWith('splat.')) h.set('content-disposition', `inline; filename="${(job.name || 'splat').replace(/[^\w .-]/g, '')}.${sub.slice(6)}"`);
      // splats saved before 2026-12-03 carry their rotations in the wrong order: put right as they're served. Only those are held whole: a house is 75 MB and a Worker has 128
      if (sub === 'splat.ply' && (await B.get(`jobs/${id}/${sub}`, { range: { offset: 0, length: 4096 } }).then(x => x?.text()))?.includes(OLD_COMMENT)) {
        const bytes = new Uint8Array(await o.arrayBuffer());
        repackOldRotations(bytes);
        return new Response(bytes, { headers: h });
      }
      return new Response(o.body, { headers: h });
    }
    return err(405, 'Not allowed');
  } catch (e) {
    console.log('api', m, p[0], p[2], e?.stack || JSON.stringify(e));
    return err(500, 'Something went wrong on our side. Try again.');
  }
}

// ── Videos kept with an account (2026-12-07) ──
// The video a splat was made from, as filmed, so it can be made again later (a newer version, a fix to the pipeline):
// accounts only, up to LIMITS.videoCap each, the oldest dropped to make room. videos/<user>/<vid>.<ext> and its
// videos/<user>/<vid>.json ({ id, key, name, type, size, jobs: splats made from it, status, uploadId, createdAt }).
// Sent in pieces after the splat's frames (POST, then PUT /<vid>/<n>?u=<uploadId>, then POST /<vid>/done); only its
// owner can fetch it. It goes when the last splat made from it is deleted, or with the account.
const videoMetaKey = (uid, vid) => `videos/${uid}/${vid}.json`;
async function videoMeta(B, uid, vid) { if (!/^[\w-]{1,40}$/.test(vid || '')) return null; const o = await B.get(videoMetaKey(uid, vid)); return o ? o.json() : null; }
async function videosOf(B, uid) { const out = []; for (const k of (await listAll(B, `videos/${uid}/`)).filter(k => k.endsWith('.json'))) { const o = await B.get(k); if (o) out.push(await o.json()); } return out; }
async function dropVideo(B, uid, vid, keepJob) {
  const v = await videoMeta(B, uid, vid); if (!v) return;
  if (v.status === 'uploading' && v.uploadId) await B.resumeMultipartUpload(v.key, v.uploadId).abort().catch(() => {});
  await B.delete(v.key); await B.delete(videoMetaKey(uid, vid));
  for (const jid of v.jobs || []) { if (jid === keepJob) continue; const j = await getJob(B, jid); if (j?.video === vid) { delete j.video; await putJob(B, j); } }
}
async function videos(request, env, [vid, sub]) {
  const B = env.BUCKET, m = request.method, url = new URL(request.url), u = await currentUser(env, request);
  if (!u) return err(401, 'Sign in to keep your videos.');
  const ext = t => (/quicktime/.test(t) ? 'mov' : /webm/.test(t) ? 'webm' : 'mp4');
  if (!vid && m === 'GET') { const all = await videosOf(B, u.id); return json({ videos: all.map(({ uploadId, key, ...v }) => v), total: all.reduce((a, v) => a + (v.size || 0), 0), cap: LIMITS.videoCap }); }
  if (!vid && m === 'POST') {
    const b = await request.json().catch(() => ({})), size = Number(b.size);
    if (!(size > 0) || size > Math.min(LIMITS.videoMax, LIMITS.videoCap)) return err(413, 'Videos up to 4 GB can be kept.');
    const job = /^[A-Za-z0-9_-]{22}$/.test(b.job || '') ? await getJob(B, b.job) : null;
    if (!job || job.owner !== u.id) return err(404, 'Not your splat.');
    if (job.video) { const v = await videoMeta(B, u.id, job.video); if (v?.status === 'kept') return json({ id: v.id, kept: true }); }
    // room: the oldest go first (a half-sent one over a day old too)
    let all = (await videosOf(B, u.id)).sort((a, c) => a.createdAt - c.createdAt);
    for (const v of all.filter(v => v.status !== 'kept' && Date.now() - v.createdAt > 864e5)) await dropVideo(B, u.id, v.id, null);
    all = (await videosOf(B, u.id)).sort((a, c) => a.createdAt - c.createdAt);
    let total = all.reduce((a, v) => a + (v.size || 0), 0);
    let kept = 0, cursor; do { const l = await B.list({ prefix: 'videos/', cursor }); for (const o of l.objects) kept += o.size; cursor = l.truncated ? l.cursor : null; } while (cursor);
    if (kept + size > LIMITS.videosAll || await B.head(PAUSED)) return err(413, 'splatify can’t keep any more videos right now. Your splat isn’t affected.');
    while (total + size > LIMITS.videoCap && all.length) { const v = all.shift(); total -= v.size || 0; await dropVideo(B, u.id, v.id, null); }
    const type = /^video\/[\w.+-]{1,40}$/.test(b.type || '') ? b.type : 'video/mp4', id = newId(), key = `videos/${u.id}/${id}.${ext(type)}`;
    const up = await B.createMultipartUpload(key, { httpMetadata: { contentType: type } });
    await B.put(videoMetaKey(u.id, id), JSON.stringify({ id, key, name: String(b.name || 'video').slice(0, 120), type, size, jobs: [job.id], status: 'uploading', uploadId: up.uploadId, createdAt: Date.now() }));
    job.video = id; await putJob(B, job);
    return json({ id, uploadId: up.uploadId });
  }
  const v = await videoMeta(B, u.id, vid);
  if (!v) return err(404, 'That video is no longer kept.');
  if (m === 'PUT' && /^\d+$/.test(sub || '')) {
    if (v.status !== 'uploading' || url.searchParams.get('u') !== v.uploadId) return err(409, 'This video is already sent.');
    if (+sub < 1 || +sub > Math.ceil(v.size / 5e6) + 1) return err(413, 'That’s more than the video’s size.');
    const part = await B.resumeMultipartUpload(v.key, v.uploadId).uploadPart(+sub, request.body);
    return json({ etag: part.etag });
  }
  if (m === 'POST' && sub === 'done') {
    if (v.status === 'kept') return json({ ok: true });
    const b = await request.json().catch(() => ({}));
    await B.resumeMultipartUpload(v.key, v.uploadId).complete((b.parts || []).map(x => ({ partNumber: +x.partNumber, etag: String(x.etag) })));
    const real = (await B.head(v.key))?.size || 0; // the limits go by the size it said
    if (real > v.size * 1.01 + 1e6) { await dropVideo(B, u.id, vid, null); return err(413, 'That video is bigger than it said.'); }
    const { uploadId, ...rest } = v; await B.put(videoMetaKey(u.id, vid), JSON.stringify({ ...rest, status: 'kept', keptAt: Date.now() }));
    return json({ ok: true });
  }
  if (m === 'GET' && !sub) {
    const o = await B.get(v.key); if (!o || v.status !== 'kept') return err(404, 'Not sent yet.');
    const h = new Headers(); o.writeHttpMetadata(h); h.set('cache-control', 'private, no-store'); h.set('content-length', String(o.size));
    h.set('content-disposition', `attachment; filename="${v.name.replace(/[^\w .-]/g, '') || 'video'}"`);
    return new Response(o.body, { headers: h });
  }
  if (m === 'DELETE' && !sub) { await dropVideo(B, u.id, vid, null); return json({ ok: true }); }
  return err(405, 'Not allowed');
}

// Mac worker endpoints. Bearer token must match the WORKER_TOKEN secret.
async function worker(request, env, p) {
  const B = env.BUCKET, m = request.method;
  const auth = request.headers.get('authorization') || '';
  if (!env.WORKER_TOKEN || auth !== `Bearer ${env.WORKER_TOKEN}`) return err(401, 'Unauthorized');

  // For the developer: every splat created since a time (ms), newest first, with where each got to. Splats aren't
  // listed anywhere else, and a first-time user's stuck run had no other way to be found (2026-12-08).
  if (p[0] === 'recent' && m === 'GET') {
    const since = Number(new URL(request.url).searchParams.get('since')) || Date.now() - 864e5, out = [];
    let cursor; do {
      const l = await B.list({ prefix: 'jobs/', cursor });
      for (const o of l.objects) if (o.key.endsWith('/job.json') && o.uploaded.getTime() >= since) { const j = await B.get(o.key).then(x => x?.json()); if (j && j.createdAt >= since) out.push({ ...publicJob(j), phoneTries: j.phoneTries, owner: !!j.owner, renderQueue: j.renderQueue }); }
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    return json({ jobs: out.sort((a, b) => b.createdAt - a.createdAt) });
  }

  // Heartbeat. When the Mac says it can take work, hand it the oldest waiting job.
  if (p[0] === 'heartbeat' && m === 'POST') {
    const hb = await request.json().catch(() => ({}));
    await B.put('mac.json', JSON.stringify({ at: Date.now(), power: hb.power, battery: hb.battery, busy: !!hb.busy, accepting: !!hb.accepting, reason: hb.reason || '', etaMin: Number(hb.etaMin) || undefined }));
    if (!hb.accepting || hb.busy) return json({ job: null });
    for (const key of (await listAll(B, 'queue/')).sort()) {
      const id = key.split('-').slice(1).join('-');
      const job = await getJob(B, id);
      if (job && job.status === 'queued' && !macMayTake(job, Date.now())) continue; // waiting for its owner's phone
      await B.delete(key);
      if (!job || job.status !== 'queued') continue;
      Object.assign(job, { status: 'processing', stage: 'download', progress: 0, startedAt: Date.now(), queueKey: null });
      await putJob(B, job);
      return json({ job });
    }
    return json({ job: null });
  }

  const [kind, id, sub, n] = p;
  if (kind !== 'jobs' || !/^[A-Za-z0-9_-]{22}$/.test(id || '')) return err(404, 'Not found');
  const job = await getJob(B, id);
  if (!job) return err(404, 'Gone');

  if (sub === 'frames' && m === 'GET') {
    const o = await B.get(frameKey(id, Number(n)));
    return o ? new Response(o.body, { headers: { 'content-type': 'image/jpeg' } }) : err(404, 'No frame');
  }
  // Progress, failure, or a fresh start after a Mac restart.
  if (!sub && m === 'POST') {
    const u = await request.json();
    for (const k of ['stage', 'progress', 'eta', 'status', 'error', 'detail']) if (k in u) job[k] = u[k];
    if (u.status === 'failed') await dropFrames(B, job);
    await putJob(B, job);
    return json({ ok: true });
  }
  if ((sub === 'splat.sog' || sub === 'view.json') && m === 'PUT') {
    await B.put(`jobs/${id}/${sub}`, request.body, { httpMetadata: { contentType: sub === 'view.json' ? 'application/json' : 'application/octet-stream' } });
    if (sub === 'splat.sog') {
      Object.assign(job, { status: 'ready', stage: 'ready', progress: 1, eta: 0, finishedAt: Date.now(), size: Number(request.headers.get('content-length') || 0) });
      await putJob(B, job);
      await dropFrames(B, job); // frames are only needed to train; keep just the splat and thumbnail
    }
    return json({ ok: true });
  }
  return err(405, 'Not allowed');
}

// Sample mode: a phone opened with #sample=<key> (env.SAMPLE_KEY) also sends each video it makes a splat of, whole and
// as filmed, so the pipeline can be tested on more than one capture. In pieces (R2 multipart; a request body is capped
// at 100 MB): POST samples { name, type, size, note } -> { id, uploadId }; PUT samples/<id>/<n>?u=<uploadId> (5 MB or
// more but the last) -> { etag }; POST samples/<id>/done { uploadId, parts } -> { ok }. GET samples lists them;
// GET samples/<id> streams one. All with the key in x-sample-key.
async function samples(request, env, [id, sub]) {
  const B = env.BUCKET, m = request.method, url = new URL(request.url);
  if (!env.SAMPLE_KEY || request.headers.get('x-sample-key') !== env.SAMPLE_KEY) return err(401, 'Unauthorized');
  const ext = t => (/quicktime/.test(t) ? 'mov' : /webm/.test(t) ? 'webm' : 'mp4');
  if (!id && m === 'POST') {
    const b = await request.json().catch(() => ({}));
    if (!(b.size > 0) || b.size > 4e9) return err(400, 'A video of up to 4 GB, please.');
    const sid = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${newId().slice(0, 8)}`, key = `samples/${sid}.${ext(b.type || '')}`;
    const up = await B.createMultipartUpload(key, { httpMetadata: { contentType: b.type || 'video/mp4' } });
    const meta = { id: sid, key, name: String(b.name || 'video').slice(0, 120), note: String(b.note || '').slice(0, 2000), type: b.type, size: b.size, ua: request.headers.get('user-agent')?.slice(0, 300), status: 'uploading', createdAt: Date.now() };
    await B.put(`samples/${sid}.json`, JSON.stringify(meta));
    return json({ id: sid, uploadId: up.uploadId });
  }
  if (!id && m === 'GET') {
    const out = [];
    for (const k of (await listAll(B, 'samples/')).filter(k => k.endsWith('.json'))) { const o = await B.get(k); if (o) out.push(await o.json()); }
    return json({ samples: out.sort((a, b) => b.createdAt - a.createdAt) });
  }
  if (!/^[\w-]+$/.test(id || '')) return err(404, 'Not found');
  const mo = await B.get(`samples/${id}.json`), meta = mo ? await mo.json() : null;
  if (!meta) return err(404, 'Not found');
  if (m === 'PUT' && /^\d+$/.test(sub || '')) {
    const part = await B.resumeMultipartUpload(meta.key, url.searchParams.get('u') || '').uploadPart(+sub, request.body);
    return json({ etag: part.etag });
  }
  if (m === 'POST' && sub === 'done') {
    const b = await request.json().catch(() => ({}));
    await B.resumeMultipartUpload(meta.key, b.uploadId || '').complete((b.parts || []).map(x => ({ partNumber: +x.partNumber, etag: String(x.etag) })));
    await B.put(`samples/${id}.json`, JSON.stringify({ ...meta, status: 'sent', sentAt: Date.now() }));
    return json({ ok: true });
  }
  if (m === 'GET' && !sub) {
    const o = await B.get(meta.key); if (!o) return err(404, 'Not sent yet.');
    const h = new Headers(); o.writeHttpMetadata(h); h.set('content-disposition', `attachment; filename="${id}.${meta.key.split('.').pop()}"`);
    return new Response(o.body, { headers: h });
  }
  return err(405, 'Not allowed');
}
