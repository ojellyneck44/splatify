// Makes a splat on this phone instead of the Mac: Splat.js (MIT, vendored) solves where each frame was taken and trains
// the splat on WebGPU, in this tab. The result is packed into a compressed .ply and uploaded, so the splat page, the
// share link and the list work exactly as they do for splats made on the Mac.
// Settings are the lab's (public/lab/lab.js), measured on an iPhone and on the benchmark videos (test/BENCHMARK.md).
const SPLATJS = '/vendor/splatjs-a84620c/index.js';
export const PHONE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// Splat versions, matching the Mac's presets (mac/pipeline.mjs) by name. On an iPhone they differ in training steps and
// training size; the splat ceiling and degree-1 colour stay, since iOS closes the tab for memory before the GPU runs out.
// localStorage 'splatlet.iters' shortens any of them, for testing.
export const VERSIONS = {
  stamp: { iters: 7000, dim: 720 },
  chisel: { iters: 15000, dim: 720 },
  forge: { iters: 20000, dim: 960 },
};
export const DEFAULT_VERSION = 'stamp';

// Minutes a version takes on this phone: placing the cameras plus training plus packing. Starts from the one iPhone
// timing measured (stamp: about 10 minutes, about 3 of them placing cameras), then uses this phone's own times from its
// earlier splats. Training speed scales with the training size's pixel count.
export function phoneMinutes(version) {
  const v = VERSIONS[version] || VERSIONS[DEFAULT_VERSION];
  const solve = +localStorage.getItem('splatlet.solveSec') || 180;
  const base = +localStorage.getItem('splatlet.ips.720') || 16.7;
  const ips = +localStorage.getItem(`splatlet.ips.${v.dim}`) || base * (720 / v.dim) ** 2;
  return Math.max(1, Math.round((solve + v.iters / ips + 30) / 60));
}
const learn = (key, value) => { const old = +localStorage.getItem(key); localStorage.setItem(key, String(old ? old * 0.5 + value * 0.5 : value)); };
export const PHONE_MAX_FRAMES = 80; // iOS kills the tab for memory above about this many frames (lab runs, 2026-11-29)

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
export function makeSplat({ id, token, count, frames = null, version = DEFAULT_VERSION, onState = () => {} }) {
  const V = VERSIONS[version] || VERSIONS[DEFAULT_VERSION];
  const ITERS = +localStorage.getItem('splatlet.iters') || V.iters, DIM = PHONE ? V.dim : 960;
  const estimate = phoneMinutes(version) * 60;
  let tSolve = 0, lastIps = 0;
  const ctrl = { id, state: { stage: 'cameras', progress: 0, detail: 'Starting' }, live: null, stopped: false };
  let session = null, wake = null, lastSent = 0, sending = null;
  ctrl.debugSession = () => session; // for testing GPU loss from the console
  let onEnd = () => {}, onLost = () => {};
  // Splat.js's own log (which frames failed to line up, and why), kept to upload with a failure.
  const logLines = [`device: ${navigator.userAgent}`, `job: ${count} frames${frames ? ' (just sent)' : ' (fetched back)'}`];
  const keepLog = m => { logLines.push(String(m).slice(0, 400)); if (logLines.length > 600) logLines.splice(2, logLines.length - 600); };
  // The splat was deleted, or the server gave it to someone else. With the GPU gone, finish() would wait on a readback
  // that never comes, so the run is just ended.
  ctrl.stop = () => { ctrl.stopped = true; if (session?.deviceLost) onEnd(); else session?.finish(); };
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
    document.documentElement.classList.add('making'); // turns off the page's blur effects, which share the GPU (app.css)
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
      // Leaving the app (a text, a call) takes the GPU from the tab on iOS. Nothing is lost that can't be rebuilt: the
      // frames and the solved cameras live on the CPU. So training pauses while the app is in the background, and
      // when the GPU has gone it's rebuilt from the solved cameras and training starts again (Splat.js recover()).
      // Only a GPU lost again and again, with the page open, ends the run.
      const visible = () => new Promise(res => {
        if (document.visibilityState === 'visible') return res();
        const f = () => { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', f); res(); } };
        document.addEventListener('visibilitychange', f);
      });
      const away = () => set({ detail: 'Paused while splattle is in the background. Come back to carry on.' }, true);

      function newSession() {
        // Phones: iOS kills the tab for memory long before the GPU is the limit, so lowMem frees each stage's buffers,
        // fewer SIFT workers, a smaller training size, a splat ceiling and degree-1 colour. 'standard' solve placed
        // 67/68 frames on the normal benchmark video against 57/68 for 'quick'.
        const ses = createSession({
          maxIters: ITERS, initTarget: 60000,
          // Phones: at most 2 batches of about 120 ms queued on the GPU (Splat.js's phone pacing; its defaults are for
          // desktops and queue up to 4 x 400 ms, which leaves the whole phone stuttering behind the training).
          ...(PHONE ? { lowMem: true, fenceRing: 2, gpuChunkMs: 120 } : {}),
          sfm: { ...solveTierOpts('standard'), ...(PHONE ? { workers: 3, uiYield: true } : {}) },
          frames: { trainMaxDim: DIM },
          trainer: PHONE ? { maxSplats: 250000, shDeg: 1 } : {},
        });
        ses.on('log', keepLog);
        ses.on('event', e => { if (e.kind === 'train-complete') onEnd(); if (e.kind === 'device-lost') onLost(); });
        // Splat.js stages → the app's stages and an overall progress (cameras 3–25%, training 25–90%, packing 90–100%).
        const span = { decode: [0.03, 0.05, 'Reading frames'], features: [0.05, 0.12, 'Finding features'], matching: [0.12, 0.18, 'Matching frames'],
          focal: [0.18, 0.2, 'Placing cameras'], pass: [0.2, 0.24, 'Placing cameras'], register: [0.2, 0.24, 'Placing cameras'], solved: [0.24, 0.25, 'Cameras placed'], seed: [0.25, 0.25, 'Placing splats'] };
        ses.on('stage', e => {
          const sp = span[e.stage]; if (!sp) return;
          const p = sp[0] + (sp[1] - sp[0]) * (e.total ? e.done / e.total : 0);
          set({ stage: 'cameras', progress: p, eta: Math.round(estimate * (1 - p)), detail: sp[2] + (e.total > 1 ? ` ${e.done} of ${e.total}` : '') });
        });
        ses.on('metrics', m => {
          if (m.itersPerSec) lastIps = m.itersPerSec;
          const left = m.itersPerSec ? (ITERS - m.iter) / m.itersPerSec : null;
          set({ stage: 'training', progress: 0.25 + 0.65 * Math.min(1, m.iter / ITERS), eta: left == null ? undefined : Math.round(left + 20), detail: `Step ${m.iter.toLocaleString()} of ${ITERS.toLocaleString()} · ${m.splats.toLocaleString()} splats` });
        });
        return ses;
      }

      // Camera solve. If the GPU goes while it runs, solve again once the app is back (3 tries).
      let recon = null;
      tSolve = performance.now();
      for (let attempt = 1; !recon; attempt++) {
        session = newSession();
        try { check(); await session.load(files); check(); recon = await session.solve(); }
        catch (e) { if (e.name === 'AbortError' || !session.deviceLost) throw e; }
        check();
        if (recon) break;
        if (attempt >= 3) throw new Friendly('Your phone kept taking the graphics chip back while placing the cameras. Keep splattle open until it finishes, and close other apps first.');
        try { session.dispose(); } catch {}
        away(); await visible();
      }
      if (PHONE) learn('splatlet.solveSec', (performance.now() - tSolve) / 1000); // this phone's speed, for the next estimate
      const placed = recon?.cams?.length ?? 0;
      if (placed < Math.max(12, files.length * 0.3))
        throw new Friendly(`Only ${placed} of ${files.length} frames lined up. The subject has to stay completely still while you walk all the way around it. If it moved or turned, or the camera stayed in one place, nothing lines up. For a person: they stand still and you do the walking.`);
      set({ detail: `${placed} of ${files.length} frames placed` }, true);
      await session.seed(); check();

      // Show it training: a canvas the splat page can hold, with the same orbit as the lab.
      const { mountOrbit, cameraView } = await import('/lab/orbit.js?v=2');
      let metas = session.trainer.camMeta;
      const live = document.createElement('div'); live.className = 'live';
      const attach = () => {
        const canvas = document.createElement('canvas'); canvas.width = metas[0].w; canvas.height = metas[0].h;
        live.replaceChildren(canvas); session.view.attach(canvas);
      };
      attach();
      const orbit = mountOrbit(live, session.view, metas, { w: metas[0].w, h: metas[0].h });
      ctrl.live = live;

      // Train, pausing in the background and rebuilding after a lost GPU.
      await new Promise((resolve, reject) => {
        let rebuilds = 0, busy = false, over = false;
        const end = f => { over = true; document.removeEventListener('visibilitychange', onVisible); f(); };
        onEnd = () => end(resolve);
        async function carryOn() {
          if (over || busy || ctrl.stopped || document.visibilityState !== 'visible') return;
          if (!session.deviceLost) { if (!session.training) session.start(); return; }
          if (++rebuilds > 3) return end(() => reject(new Friendly('Your phone kept taking the graphics chip back, usually from running low on memory. Close other apps and try again.')));
          busy = true;
          try {
            set({ stage: 'training', progress: 0.25, detail: 'Starting training again' }, true);
            await session.recover(); metas = session.trainer.camMeta;
            attach(); orbit.place();
            session.start();
          } catch (e) { end(() => reject(e)); } finally { busy = false; }
        }
        function onVisible() { if (document.visibilityState === 'hidden') { if (session.training) { session.pause(); away(); } } else carryOn(); }
        onLost = () => { if (document.visibilityState === 'hidden') away(); carryOn(); };
        document.addEventListener('visibilitychange', onVisible);
        set({ stage: 'training', progress: 0.25, detail: 'Training' }, true);
        if (document.visibilityState === 'hidden') away(); else session.start();
      });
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
          if (a >= 3) throw new Friendly('The connection dropped while uploading the splat. Check your signal and open splattle again to retry.');
          await new Promise(res => setTimeout(res, 1500 * (a + 1)));
        }
      };
      await put('view.json', JSON.stringify(view), 'application/json');
      if (PHONE && lastIps && !localStorage.getItem('splatlet.iters')) learn(`splatlet.ips.${DIM}`, lastIps); // this phone's training speed at this size
      await put('splat.ply', ply, 'application/octet-stream');
      set({ stage: 'ready', progress: 1, eta: 0, detail: 'Ready' });
    } catch (e) {
      // A clear reason (bad video, lost GPU) fails the job; anything else leaves it to be picked up again next time.
      if (e instanceof Friendly && !ctrl.stopped) {
        ctrl.state.error = e.message;
        await api('progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'failed', error: e.message, log: logLines.join('\n') }) }).catch(() => {});
      }
      throw e;
    } finally {
      document.removeEventListener('visibilitychange', onVis); removeEventListener('beforeunload', onLeave);
      wake?.release?.(); wake = null;
      document.documentElement.classList.remove('making');
      try { session?.dispose(); } catch {}
    }
  })();
  return ctrl;
}
