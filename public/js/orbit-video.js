// A 360° video of a splat as an .mp4, made on this device (the user, 2026-12-12): the view as it stands when the button
// is pressed (where it looks from, the pan, the zoom, the tilt, the window's shape), carried round the subject, as many times and as fast as asked, and
// back to where it began, so it loops. Each frame is drawn in the viewer and encoded by the browser (WebCodecs).
const MB = '/vendor/splatjs-a84620c/vendor/mediabunny.min.mjs';

// The video's size: the view's own shape with its long side at `long`, both sides even (H.264 needs it).
export function videoSize(w, h, long = 1920) { const k = long / Math.max(w, h), even = v => Math.max(2, 2 * Math.round(v * k / 2)); return [even(w), even(h)]; }
// A point carried round the axis `u` (unit) through `c` by `a` radians, the way the orbit's azimuth grows.
export function aroundAxis(p, c, u, a) {
  const d = p.map((v, i) => v - c[i]), k = d[0] * u[0] + d[1] * u[1] + d[2] * u[2], s = Math.sin(a), q = Math.cos(a);
  const x = [u[1] * d[2] - u[2] * d[1], u[2] * d[0] - u[0] * d[2], u[0] * d[1] - u[1] * d[0]];
  return d.map((v, i) => c[i] + v * q + x[i] * s + u[i] * k * (1 - q));
}

// pc, app: PlayCanvas and its app; controls: mountControls' result; pivot, up: the subject's middle and the way up.
export async function orbitVideo({ pc, app, controls, canvas, stage, pivot, up, turns = 1, seconds = 10, fps = 30, onProgress = () => {}, signal }) {
  if (!('VideoEncoder' in globalThis)) throw new Error("This browser can't make videos. Try Chrome or Edge.");
  const mb = await import(MB), [w, h] = videoSize(stage.clientWidth, stage.clientHeight), bitrate = 16e6;
  const codec = await mb.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h, bitrate });
  if (!codec) throw new Error("This browser can't make videos. Try Chrome or Edge.");
  const st = controls.state, start = { T: [st.T.x, st.T.y, st.T.z], az: st.az, el: st.el, dist: st.dist, auto: st.auto }, N = turns * seconds * fps;
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() }), src = new mb.CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(src, { frameRate: fps }); await output.start();
  const dev = app.graphicsDevice, ratio = dev.maxPixelRatio;
  dev.maxPixelRatio = 1; app.setCanvasResolution(pc.RESOLUTION_FIXED, w, h);
  let i = 0, drawnAt = 0, busy = false, onFrame, onAbort;
  const pose = a => { const T = aroundAxis(start.T, pivot, up, a); st.T.set(T[0], T[1], T[2]); st.az = start.az + a; st.el = start.el; st.dist = start.dist; st.vaz = st.vel = 0; };
  try {
    controls.drive(() => pose(2 * Math.PI * turns * i / N));
    await new Promise((res, rej) => {
      onAbort = () => rej(Object.assign(new Error('Stopped'), { name: 'AbortError' })); signal?.addEventListener('abort', onAbort);
      if (signal?.aborted) onAbort();
      onFrame = () => { // right after a draw, while the canvas still holds it
        if (busy || ++drawnAt < (i ? 2 : 20)) return; // splats are sorted for a view a frame after it is drawn; the first also waits for the new size
        busy = true;
        src.add(i / fps, 1 / fps).then(() => { onProgress(++i / N); drawnAt = 0; busy = false; if (i >= N) res(); }, rej);
        if (i + 1 >= N) app.off('frameend', onFrame);
      };
      app.on('frameend', onFrame);
    });
    await output.finalize();
    return new Blob([output.target.buffer], { type: 'video/mp4' });
  } catch (e) { await output.cancel().catch(() => {}); throw e; } finally {
    app.off('frameend', onFrame); signal?.removeEventListener('abort', onAbort);
    pose(0); st.auto = start.auto; controls.drive(null);
    dev.maxPixelRatio = ratio; app.setCanvasResolution(pc.RESOLUTION_AUTO); app.resizeCanvas(stage.clientWidth, stage.clientHeight);
  }
}

// The button in the viewer's bar: press for how many turns and how fast, then Make video; press again to stop. Nothing
// moves the view meanwhile. A phone gets its share sheet (Save Video is in
// it), which has to come from a tap of its own, so there the button asks for a second one; a computer just downloads it.
export function orbitButton({ bar, before, name = 'splat', make, say = () => {} }) {
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10.5l6-3.5v10l-6-3.5z"/></svg>';
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sv-video' });
  const idle = () => { b.innerHTML = `${ICON}<span class="sv-word">360° video</span>`; b.title = 'Save a video that circles the subject, from the view you have now'; b.setAttribute('aria-label', 'Make a 360° video from this view'); };
  let stop = null, ready = null; idle(); bar.insertBefore(b, before);
  const kept = k => { try { return localStorage.getItem(`splatlet.orbitVideo.${k}`); } catch { return null; } }, choice = (k, list, d) => (list.includes(+kept(k)) ? +kept(k) : d);
  const TURNS = [1, 2, 3], SPEED = [[6, 'Fast'], [10, 'Medium'], [18, 'Slow']], radio = (k, v, t, on) => `<label><input type="radio" name="sv-${k}" value="${v}"${on ? ' checked' : ''}>${t}</label>`;
  const t0 = choice('turns', TURNS, 1), s0 = choice('seconds', SPEED.map(s => s[0]), 10), panel = Object.assign(document.createElement('div'), { className: 'sv-panel', hidden: true });
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '360° video');
  panel.innerHTML = `<fieldset><legend>Turns</legend>${TURNS.map(n => radio('turns', n, n, n === t0)).join('')}</fieldset><fieldset><legend>Speed</legend>${SPEED.map(([s, t]) => radio('seconds', s, `&nbsp;${t}&nbsp;`, s === s0)).join('')}</fieldset><small></small><button type="button" class="sv-go">Make video</button>`;
  const val = k => +panel.querySelector(`input[name=sv-${k}]:checked`).value, words = () => { panel.querySelector('small').textContent = `${val('turns') * val('seconds')} seconds, from the view you have now`; };
  panel.addEventListener('change', () => { words(); try { for (const k of ['turns', 'seconds']) localStorage.setItem(`splatlet.orbitVideo.${k}`, val(k)); } catch { /* private browsing */ } }); words();
  const shut = () => { panel.hidden = true; b.setAttribute('aria-expanded', 'false'); };
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); b.focus(); } }); bar.parentNode.append(panel);
  b.addEventListener('pointerdown', e => e.stopPropagation());
  const save = f => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  b.addEventListener('click', async () => {
    if (ready) { const f = ready; try { await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; save(f); } ready = null; return idle(); }
    if (stop) return stop.abort();
    panel.hidden = !panel.hidden; b.setAttribute('aria-expanded', String(!panel.hidden)); if (!panel.hidden) panel.querySelector('input:checked').focus();
  });
  panel.querySelector('.sv-go').addEventListener('click', async () => {
    shut(); stop = new AbortController();
    try {
      b.setAttribute('aria-label', 'Stop making the video'); b.title = 'Press to stop'; b.textContent = '0%';
      const blob = await make({ turns: val('turns'), seconds: val('seconds'), signal: stop.signal, onProgress: p => { b.textContent = `${Math.round(100 * p)}%`; } });
      const f = new File([blob], `${name.replace(/[^\w .-]/g, '') || 'splat'} 360.mp4`, { type: 'video/mp4' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { ready = f; b.textContent = 'Save'; b.setAttribute('aria-label', 'Save the 360° video'); say('Your 360° video is ready. Tap Save.'); } else { save(f); idle(); say('Your 360° video is in your downloads.'); }
    } catch (e) { idle(); if (e.name !== 'AbortError') say(e.message); }
    stop = null;
  });
  return { destroy: () => { stop?.abort(); panel.remove(); } };
}
