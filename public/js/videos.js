// Videos kept with your account (2026-12-07): after a splat's frames are sent, the video it was made from goes to your
// account in the background, so the splat can be made again later from the video as filmed (Remake). In 16 MB
// pieces; what's sent is remembered (splatlet.vup), so a video carries on where it stopped the next time splatify is
// open, after the phone was closed or went offline. The file comes from this device's own copy (app.js keepVideo).
// Server: functions/api/[[path]].js videos().
const KEY = 'splatlet.vup', PART = 16 * 1024 * 1024;
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = l => localStorage.setItem(KEY, JSON.stringify(l));
const api = async (path, init = {}) => {
  const r = await fetch(`/api/videos${path}`, init), b = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(b.error || `${r.status}`), { status: r.status });
  return b;
};

export const pendingUploads = () => read();
export const isPending = job => read().some(u => u.job === job);
export function queueUpload(job, name) { if (!isPending(job)) write([...read(), { job, name, parts: [] }]); }
const forget = job => write(read().filter(u => u.job !== job));

let busy = false;
// Sends what's waiting, one video at a time. getFile(job) -> File or null (this device's copy); onState({ job, name,
// sent, size, done, error }) for the page to show; canRun() -> false to pause (this device sending frames).
export async function runUploads({ getFile, onState = () => {}, canRun = () => true }) {
  if (busy) return; busy = true;
  try {
    for (let u = read()[0]; u && canRun() && navigator.onLine !== false; u = read()[0]) {
      const file = await getFile(u.job);
      if (!file) { forget(u.job); onState({ job: u.job, name: u.name, error: 'gone' }); continue; } // this device's copy is gone: nothing to send
      try {
        if (!u.vid) {
          const r = await api('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job: u.job, type: file.type, size: file.size, name: file.name }) });
          if (r.kept) { forget(u.job); onState({ job: u.job, name: u.name, done: true }); continue; }
          Object.assign(u, { vid: r.id, uploadId: r.uploadId, size: file.size, parts: [] }); write([u, ...read().filter(x => x.job !== u.job)]);
        }
        const n = Math.max(1, Math.ceil(file.size / PART));
        for (let i = u.parts.length; i < n; i++) {
          if (!canRun()) return;
          const body = file.slice(i * PART, Math.min(file.size, (i + 1) * PART));
          let etag;
          for (let a = 0; ; a++) {
            try { ({ etag } = await api(`/${u.vid}/${i + 1}?u=${encodeURIComponent(u.uploadId)}`, { method: 'PUT', body })); break; }
            catch (e) { if (a >= 3 || e.status === 404 || e.status === 409) throw e; await new Promise(r => setTimeout(r, 3000 * (a + 1))); }
          }
          u.parts.push({ partNumber: i + 1, etag }); write([u, ...read().filter(x => x.job !== u.job)]);
          onState({ job: u.job, name: u.name, sent: Math.min(file.size, (i + 1) * PART), size: file.size });
        }
        await api(`/${u.vid}/done`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ parts: u.parts }) });
        forget(u.job); onState({ job: u.job, name: u.name, done: true });
      } catch (e) {
        if (e.status === 401) return; // signed out: it waits until you sign in again
        if (e.status === 404 || e.status === 409 || e.status === 413) { forget(u.job); onState({ job: u.job, name: u.name, error: e.message }); continue; } // the splat or the upload is gone, or too big: start over isn't possible
        onState({ job: u.job, name: u.name, error: e.message }); return; // offline or the server is down: try again later
      }
    }
  } finally { busy = false; }
}

// What your account keeps: { videos, total, cap } (bytes)
export const accountVideos = () => api('');
// A kept video, downloaded for a remake: a File
export async function fetchVideo(vid, name, onProgress = () => {}) {
  const r = await fetch(`/api/videos/${vid}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
  const size = +r.headers.get('content-length') || 0, reader = r.body.getReader(), chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; if (size) onProgress(got / size); }
  return new File(chunks, name, { type: r.headers.get('content-type') || 'video/mp4' });
}
