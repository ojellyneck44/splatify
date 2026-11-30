// Makes a splat on this phone instead of the Mac: Splat.js (MIT, vendored) solves where each frame was taken and trains
// the splat on WebGPU, in this tab. The result is packed into a compressed .ply and uploaded, so the splat page, the
// share link and the list work exactly as they do for splats made on the Mac.
// Settings are the lab's (public/lab/lab.js), measured on an iPhone and on the benchmark videos (test/BENCHMARK.md).
const SPLATJS = '/vendor/splatjs-a84620c/index.js';
export const PHONE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// 7,000 steps, as on the Mac. localStorage 'splatlet.iters' shortens it for testing.
const ITERS = +localStorage.getItem('splatlet.iters') || 7000;
const PHONE_MAX_FRAMES = 80; // iOS kills the tab for memory above about this many frames (lab runs, 2026-11-29)

let can = null;
// Whether this browser can make splats itself: it needs WebGPU with a real adapter.
export function canTrainHere() {
  return can ??= (async () => {
    if (!navigator.gpu || localStorage.getItem('splatlet.mac') === '1') return false; // 'splatlet.mac' forces the Mac, for testing
    try { return !!(await navigator.gpu.requestAdapter()); } catch { return false; }
  })();
}

export class Friendly extends Error {}

const evenly = (n, k) => (n <= k ? [...Array(n).keys()] : Array.from({ length: k }, (_, i) => Math.round(i * (n - 1) / (k - 1))));

// Trains one job. `frames` are the JPEG blobs just sent (null for a job picked up later: they're fetched back).
// onState gets { stage, progress, eta, detail, live } as it goes; `live` is the element showing the splat as it trains.
export function makeSplat({ id, token, count, frames = null, onState = () => {} }) {
  const ctrl = { id, state: { stage: 'cameras', progress: 0, detail: 'Starting' }, live: null, stopped: false };
  let session = null, wake = null, lastSent = 0, sending = null;
  ctrl.stop = () => { ctrl.stopped = true; session?.finish(); }; // the splat was deleted, or the server gave it to someone else
  const check = () => { if (ctrl.stopped) throw Object.assign(new Error('Stopped'), { name: 'AbortError' }); };
  const api = (path, opts = {}) => fetch(`/api/jobs/${id}/${path}`, { ...opts, headers: { ...opts.headers, 'x-phone-token': token } });

  // Progress to the server every 8 s (it's also how the server knows this phone is still at it).
  function set(s, force = false) {
    Object.assign(ctrl.state, s);
    onState(ctrl.state, ctrl);
    const now = Date.now();
    if ((force || now - lastSent > 8000) && !sending) {
      lastSent = now;
      const { stage, progress, eta, detail } = ctrl.state;
      sending = api('progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stage, progress, eta, detail }) })
        .then(r => { if (r.status === 409 || r.status === 404) ctrl.stop(); })
        .catch(() => {}).finally(() => { sending = null; });
    }
  }
  const keepAwake = async () => { if (!wake && document.visibilityState === 'visible') wake = await navigator.wakeLock?.request('screen').catch(() => null); };
  const onVis = () => { keepAwake(); if (document.visibilityState === 'visible') set({}, true); };
  const onLeave = e => { e.preventDefault(); e.returnValue = ''; };

  ctrl.promise = (async () => {
    document.addEventListener('visibilitychange', onVis); addEventListener('beforeunload', onLeave);
    keepAwake();
    try {
      // Which frames: all of them on a computer, an even 80 on a phone.
      const pick = evenly(count, PHONE ? PHONE_MAX_FRAMES : count);
      let files;
      if (frames) files = pick.map(i => frames[i]);
      else {
        files = new Array(pick.length); let got = 0, next = 0;
        set({ detail: `Getting the frames back 0 of ${pick.length}` }, true);
        await Promise.all(Array.from({ length: 4 }, async () => {
          while (next < pick.length) {
            const k = next++, r = await fetch(`/api/jobs/${id}/frames/${pick[k]}`);
            if (!r.ok) throw new Friendly('The frames for this splat are gone. Delete it and send the video again.');
            files[k] = await r.blob();
            set({ progress: 0.03 * ++got / pick.length, detail: `Getting the frames back ${got} of ${pick.length}` });
          }
        }));
      }
      files = files.map((b, i) => new File([b], `${String(i).padStart(4, '0')}.jpg`, { type: 'image/jpeg', lastModified: i }));

      const { createSession, solveTierOpts } = await import(SPLATJS);
      // Phones: iOS kills the tab for memory long before the GPU is the limit, so lowMem frees each stage's buffers,
      // fewer SIFT workers, a smaller training size, a splat ceiling and degree-1 colour. 'standard' solve placed 67/68
      // frames on the normal benchmark video against 57/68 for 'quick'.
      session = createSession({
        maxIters: ITERS, initTarget: 60000,
        ...(PHONE ? { lowMem: true } : {}),
        sfm: { ...solveTierOpts('standard'), ...(PHONE ? { workers: 3, uiYield: true } : {}) },
        frames: { trainMaxDim: PHONE ? 720 : 960 },
        trainer: PHONE ? { maxSplats: 250000, shDeg: 1 } : {},
      });
      const done = new Promise((res, rej) => session.on('event', e => {
        if (e.kind === 'train-complete') res(e);
        if (e.kind === 'device-lost') { rej(new Friendly("Your phone took the graphics chip back partway through, usually from running out of memory or leaving the page. Try again with this page open and other apps closed.")); }
      }));
      done.catch(() => {});
      // Splat.js stages → the app's stages and an overall progress (cameras 3–25%, training 25–90%, packing 90–100%).
      const span = { decode: [0.03, 0.05, 'Reading frames'], features: [0.05, 0.12, 'Finding features'], matching: [0.12, 0.18, 'Matching frames'],
        focal: [0.18, 0.2, 'Placing cameras'], pass: [0.2, 0.24, 'Placing cameras'], register: [0.2, 0.24, 'Placing cameras'], solved: [0.24, 0.25, 'Cameras placed'], seed: [0.25, 0.25, 'Placing splats'] };
      session.on('stage', e => {
        const s = span[e.stage]; if (!s) return;
        const f = e.total ? e.done / e.total : 0;
        const p = s[0] + (s[1] - s[0]) * f;
        set({ stage: 'cameras', progress: p, eta: Math.round((PHONE ? 620 : 240) * (1 - p)), detail: s[2] + (e.total > 1 ? ` ${e.done} of ${e.total}` : '') });
      });
      session.on('metrics', m => {
        const left = m.itersPerSec ? (ITERS - m.iter) / m.itersPerSec : null;
        set({ stage: 'training', progress: 0.25 + 0.65 * Math.min(1, m.iter / ITERS), eta: left == null ? undefined : Math.round(left + 20), detail: `Step ${m.iter.toLocaleString()} of ${ITERS.toLocaleString()} · ${m.splats.toLocaleString()} splats` });
      });

      check(); await session.load(files);
      check(); const recon = await session.solve();
      check();
      const placed = recon?.cams?.length ?? 0;
      if (placed < Math.max(12, files.length * 0.3))
        throw new Friendly(`Only ${placed} of ${files.length} frames lined up. Move slower and keep the subject in frame the whole time.`);
      set({ detail: `${placed} of ${files.length} frames placed` }, true);
      await session.seed(); check();

      // Show it training: a canvas the splat page can hold, with the same orbit as the lab.
      const metas = session.trainer.camMeta, { mountOrbit, cameraView } = await import('/lab/orbit.js?v=2');
      const live = document.createElement('div'); live.className = 'live';
      const canvas = document.createElement('canvas'); canvas.width = metas[0].w; canvas.height = metas[0].h;
      live.append(canvas);
      session.view.attach(canvas);
      mountOrbit(live, session.view, metas, { w: canvas.width, h: canvas.height });
      ctrl.live = live;
      set({ stage: 'training', progress: 0.25, detail: 'Training' }, true);
      session.start();
      await done;
      check();

      set({ stage: 'packing', progress: 0.9, eta: 15, detail: 'Packing it to view on a phone' }, true);
      const view = cameraView(metas);
      const { compressPlyBlob } = await import('./ply-compress.js?v=2');
      const ply = await compressPlyBlob(await session.exportPlyBlob());
      set({ progress: 0.94, detail: `Uploading ${(ply.size / 1048576).toFixed(1)} MB` }, true);
      const put = async (path, body, type) => {
        for (let a = 0; ; a++) {
          const r = await api(path, { method: 'PUT', body, headers: { 'content-type': type } }).catch(() => null);
          if (r?.ok) return;
          if (r && r.status < 500) throw new Error((await r.json().catch(() => ({}))).error || 'The splat was refused.');
          if (a >= 3) throw new Friendly('The connection dropped while uploading the splat. Check your signal and open Splatlet again to retry.');
          await new Promise(res => setTimeout(res, 1500 * (a + 1)));
        }
      };
      await put('view.json', JSON.stringify(view), 'application/json');
      await put('splat.ply', ply, 'application/octet-stream');
      set({ stage: 'ready', progress: 1, eta: 0, detail: 'Ready' });
    } catch (e) {
      // A clear reason (bad video, lost GPU) fails the job; anything else leaves it to be picked up again next time.
      if (e instanceof Friendly && !ctrl.stopped) {
        ctrl.state.error = e.message;
        await api('progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'failed', error: e.message }) }).catch(() => {});
      }
      throw e;
    } finally {
      document.removeEventListener('visibilitychange', onVis); removeEventListener('beforeunload', onLeave);
      wake?.release?.(); wake = null;
      try { session?.dispose(); } catch {}
    }
  })();
  return ctrl;
}
