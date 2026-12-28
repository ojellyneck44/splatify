// The app's side of the website's engine: Swift (Engine/SplatEngine.swift) calls these, and hears back through say(). The work itself is the
// site's own modules, untouched; only the sending below follows app.js start(), which is tied to the site's own page.
import { openVideo, videoFrames, pickSharpFrames } from '/js/frames.js';
import { queueUpload, runUploads, isPending } from '/js/videos.js';
import { runs, canTrainHere, makeSplat, phoneMinutes, computerMinutes, versionHere } from '/js/phone.js';

const json = { 'content-type': 'application/json' }, tokenKey = id => `splatlet.t.${id}`;
async function api(path, opts = {}) {
  const r = await fetch(`/api/${path}`, opts), body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || `Something went wrong (${r.status}).`), { status: r.status });
  return body;
}
async function putFrame(id, i, blob, signal) {
  for (let a = 0; ; a++) {
    try {
      const r = await fetch(`/api/jobs/${id}/frames/${i}`, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' }, signal });
      if (r.ok) return;
      if (r.status < 500 && r.status !== 429) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'A frame was refused.'), { refused: true });
    } catch (e) { if (e.refused || e.name === 'AbortError') throw e; if (a >= 3) throw new Error('The connection dropped while sending. Check your signal and try again.'); }
    await new Promise(r => setTimeout(r, 800 * (a + 1)));
  }
}
// As app.js submit(): one dropped answer threw every frame away
async function submit(job, local, signal) {
  for (let a = 0; ; a++) {
    try { return await api(`jobs/${job.id}/submit`, { method: 'POST', headers: { ...json, 'x-delete-key': job.deleteKey || '' }, body: JSON.stringify({ phone: local }), signal }); }
    catch (e) { if (e.name === 'AbortError' || (e.status && e.status < 500) || a >= 4) throw e; }
    await new Promise(r => setTimeout(r, 1500 * (a + 1)));
  }
}
const thumb = async blob => { const b = await createImageBitmap(blob), k = 120 / Math.max(b.width, b.height), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); return c.toDataURL('image/jpeg', 0.7); };

let running = null, sending = null, painted = 0;
function make(job, token, frames = null) {
  localStorage.setItem(tokenKey(job.id), token);
  const r = running = makeSplat({
    id: job.id, token, count: job.frames, frames, version: job.method, kind: job.kind, isolate: !!job.isolate, room: !!job.room, tries: job.phoneTries || 1,
    onState: (s, c) => {
      if (c?.live && c.live.parentNode?.id !== 'live') document.getElementById('live').replaceChildren(c.live);
      const now = performance.now(); if (now - painted > 400 || s.stage === 'ready') { painted = now; say('state', { id: job.id, stage: s.stage, progress: s.progress || 0, eta: s.eta || 0, detail: s.detail || '', live: !!c?.live }); }
    },
  });
  r.promise.then(() => say('done', { id: job.id, name: job.name }), e => { if (e.name !== 'AbortError') console.error(e); say('stopped', { id: job.id, name: job.name, error: r.state.error || '', cancelled: e.name === 'AbortError', movedAway: !!r.movedAway, message: e.message }); })
    .finally(() => { localStorage.removeItem(tokenKey(job.id)); running = null; document.getElementById('live').replaceChildren(); });
}

const engine = window.engine = {
  async caps() {
    const room = 1.6, v = k => ({ phone: phoneMinutes(k), computer: computerMinutes(k), phoneRoom: Math.round(phoneMinutes(k) * room), computerRoom: Math.round(computerMinutes(k) * 4.5) });
    return { train: await canTrainHere(), stamp: v('stamp'), chisel: v('chisel'), running: running?.id || null, ...(await fetch('/engine.json').then(r => r.json())) };
  },
  // A video in the app's own folder (/local/...) becomes frames, the frames are sent, and unless it's for another device the splat is made here
  scan({ video, type, name, version, where, isolate, room, remake }) {
    if (sending) throw new Error('Another video is being sent.');
    const ctrl = sending = new AbortController(), step = (label, p, extra = {}) => { if (!ctrl.signal.aborted) say('sending', { label, progress: p, ...extra }); };
    (async () => {
      let job = null;
      try {
        step('Opening the video…', 0);
        const file = new File([await fetch(video).then(r => r.blob())], video.split('/').pop(), { type: type || 'video/quicktime' });
        let opened = await openVideo(file, room), count, frames, how; const seconds = opened.duration; opened.close(); opened = null;
        try { ({ count, frames, how } = await pickSharpFrames(file, e => step(e.stage === 'scan' ? 'Finding the sharpest frames…' : `Keeping ${e.done} of ${e.total} frames`, 0.15 * (e.stage === 'scan' ? e.done / e.total : 1)), 150, seconds, room)); }
        catch (e) { if (e.message.startsWith('Only ')) throw e; console.warn('sharp frame picker failed, using even frames', e); opened = await openVideo(file, room); ({ count } = opened); frames = videoFrames(opened); how = `even, ${count} frames (sharp picker failed: ${e.message})`; }
        const gone = () => { if (ctrl.signal.aborted) throw new DOMException('Stopped', 'AbortError'); }; gone();
        job = await api('jobs', { method: 'POST', headers: json, body: JSON.stringify({ name, kind: 'video', frames: count, pick: how, prefer: where === 'here' ? 'phone' : 'link', queue: where === 'queue' || undefined, video: remake || undefined, method: versionHere(version), isolate: (!room && isolate) || undefined, room: room || undefined }), signal: ctrl.signal });
        say('created', { job });
        const local = where === 'here' && !running, kept = local ? [] : null, inflight = new Set(); let read = 0, sent = 0; const t0 = performance.now();
        const show = () => { const left = sent > 3 ? (performance.now() - t0) / 1000 * (count - sent) / sent : 0; step(sent < count ? `Sending ${sent} of ${count} frames` : local ? 'Starting…' : 'Almost sent…', 0.15 + 0.85 * (read * 0.35 + sent * 0.65) / count, { left }); };
        for await (const blob of frames) {
          gone(); const i = read++; kept?.push(blob); if (i % 4 === 0) thumb(blob).then(t => say('film', { jpeg: t }), () => {});
          const p = putFrame(job.id, i, blob, ctrl.signal).then(() => { sent++; show(); }).finally(() => inflight.delete(p)); inflight.add(p); show();
          if (inflight.size >= 4) await Promise.race(inflight);
        }
        await Promise.all(inflight); opened?.close();
        const done = await submit(job, local, ctrl.signal);
        if (local && done.token) make(done, done.token, kept); else if (done.token) localStorage.setItem(tokenKey(job.id), done.token);
        say('sent', { job: { ...job, status: done.status, prefer: done.prefer }, local, token: done.token || null, where });
      } catch (e) {
        if (job) api(`jobs/${job.id}`, { method: 'DELETE', headers: { 'x-delete-key': job.deleteKey || '' } }).catch(() => {});
        say('sendfailed', { id: job?.id || null, cancelled: e.name === 'AbortError', message: e.message });
      } finally { sending = null; }
    })();
  },
  cancelSend() { sending?.abort(); },
  token: ({ id }) => localStorage.getItem(tokenKey(id)),
  // A splat waiting for this phone, one it left partway, or one handed to it by a link
  async claim({ id, token }) {
    if (running || sending) throw new Error('This phone is busy with another splat.');
    const c = await api(`jobs/${id}/claim`, { method: 'POST', headers: json, body: JSON.stringify({ token: token || localStorage.getItem(tokenKey(id)) }) });
    make(c, c.token); return c;
  },
  stop({ id }) { if (running?.id === id) running.stop(); },
  // What's kept to carry a run on goes once its splat is finished or gone
  prune: () => runs.prune(async id => { const r = await fetch(`/api/jobs/${id}`); return r.status === 404 ? 'gone' : r.ok ? (await r.json()).status : null; }),
  // The video itself to the account after its frames, for remakes (js/videos.js); the app keeps the file as videos/<job>
  async keep({ job, name, type }) { queueUpload(job, name); types.set(job, type); await engine.uploads(); },
  uploads: () => runUploads({
    getFile: async job => { const r = await fetch(`/local/videos/${job}`); return r.ok ? new File([await r.blob()], 'video.mov', { type: types.get(job) || 'video/quicktime' }) : null; },
    canRun: () => !sending, onState: s => say('upload', s),
  }),
  pending: ({ job }) => isPending(job),
};
const types = new Map();
say('ready');
