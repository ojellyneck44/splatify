// splatify.net/?diag: a small readout of how long taps and frames take on this device, for working out lag we can't see
// on a computer (the owner's iPhone leaving full screen, 2026-12-14). Nothing is sent anywhere: it's read off the screen.
export function startDiag(getApp) {
  const box = Object.assign(document.createElement('pre'), { id: 'diag' });
  Object.assign(box.style, { position: 'fixed', left: '6px', top: 'calc(env(safe-area-inset-top) + 64px)', zIndex: 70, margin: 0, padding: '6px 8px', maxWidth: 'calc(100% - 12px)', font: '11px/1.35 ui-monospace, monospace', color: '#c6f24e', background: 'rgba(0,0,0,.78)', borderRadius: '8px', pointerEvents: 'none', whiteSpace: 'pre-wrap' });
  document.body.append(box);
  const taps = [], gaps = [], pc = []; let last = 0, start = null;
  const now = () => performance.now(), r = x => Math.round(x);
  // a tap: how late each step was handled after the finger touched, and when the screen next changed
  const name = t => t?.closest?.('button')?.id || t?.closest?.('button')?.className?.split(' ')[0] || t?.tagName;
  addEventListener('touchstart', e => { const p = e.touches[0]; start = { at: e.timeStamp, seen: now(), what: name(e.target), x: p?.clientX, y: p?.clientY }; }, { capture: true, passive: true });
  addEventListener('pointerdown', e => { if (start) start.down = now() - start.at; }, { capture: true, passive: true });
  addEventListener('pointerup', e => { if (start) start.up = now() - start.at; }, { capture: true, passive: true });
  addEventListener('pointercancel', () => { if (start) start.cancel = true; }, { capture: true, passive: true });
  // a tap that never became a click: how far the finger moved, whether the browser took it over
  const ended = e => { const s = start, p = e.changedTouches?.[0]; if (!s) return; s.moved = p ? Math.hypot(p.clientX - s.x, p.clientY - s.y) : 0; s.ended = e.type; setTimeout(() => { if (start === s) { start = null; taps.unshift({ ...s, none: true }); taps.length = Math.min(taps.length, 5); } }, 700); };
  addEventListener('touchend', ended, { capture: true, passive: true }); addEventListener('touchcancel', ended, { capture: true, passive: true });
  addEventListener('click', e => {
    const s = start || { at: e.timeStamp, seen: now(), what: '?' }; start = null; s.spent = spent; s.click = now() - s.at; s.touch = s.seen - s.at;
    requestAnimationFrame(() => requestAnimationFrame(() => { s.drawn = now() - s.at; taps.unshift(s); taps.length = Math.min(taps.length, 5); }));
  }, { capture: true });
  const spent = { handler: 0, draw: 0, drawMax: 0, resize: 0, draws: 0, resizes: 0 }; let watch = null;
  const timed = (o, k, into) => { const f = o[k]; o[k] = function (...a) { const t = now(); try { return f.apply(this, a); } finally { const d = now() - t; if (watch) { spent[into] += d; if (into === 'draw') { spent.draws++; spent.drawMax = Math.max(spent.drawMax, d); } else spent.resizes++; } } }; };
  const open = () => { Object.assign(spent, { handler: 0, draw: 0, drawMax: 0, resize: 0, draws: 0, resizes: 0, opened: now() }); watch = true; setTimeout(() => { watch = false; }, 2500); };
  for (const k of ['pointerup', 'click']) { // the full-screen button acts as the finger lifts, before the click
    addEventListener(k, e => { if (k === 'pointerup' ? e.pointerType !== 'mouse' : now() - (spent.opened || 0) > 1000) open(); spent.t = now(); }, { capture: true });
    addEventListener(k, () => { if (spent.t) { spent.handler += now() - spent.t; spent.t = 0; } }); // bubble: after the page's own handlers
  }
  let hooked = null;
  const loop = () => {
    const t = now(); if (last) { gaps.push(t - last); if (gaps.length > 60) gaps.shift(); } last = t;
    const app = getApp?.(); if (app && app !== hooked) { hooked = app; app.on('frameupdate', ms => { pc.push(ms); if (pc.length > 60) pc.shift(); }); timed(app, 'render', 'draw'); timed(app, 'resizeCanvas', 'resize'); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const avg = a => (a.length ? r(a.reduce((x, y) => x + y, 0) / a.length) : '-'), max = a => (a.length ? r(Math.max(...a)) : '-');
  setInterval(() => {
    const app = getApp?.(), d = app?.graphicsDevice, c = d?.canvas, full = document.getElementById('stage')?.classList.contains('full');
    box.textContent = [
      `version ${(document.querySelector('script[src*="app.js"]')?.src.match(/v=([\w-]+)/) || [])[1] || '?'}`,
      `screen ${innerWidth}x${innerHeight} @${devicePixelRatio}  ${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'home screen app' : 'browser'}  ${full ? 'FULL' : 'card'}`,
      `page frames: avg ${avg(gaps)} ms, worst ${max(gaps)} ms`,
      app ? `3D: ${app.autoRender ? 'drawing' : 'still'}, frames avg ${avg(pc)} ms, worst ${max(pc)} ms, ${c?.width}x${c?.height} px (ratio ${d?.maxPixelRatio?.toFixed(2)})` : '3D: none',
      ...(taps[0]?.spent ? [`  after the last lift, 2.5 s: buttons ${r(taps[0].spent.handler)} ms; 3D drawing ${r(taps[0].spent.draw)} ms in ${taps[0].spent.draws} (longest ${r(taps[0].spent.drawMax)}); 3D resizing ${r(taps[0].spent.resize)} ms in ${taps[0].spent.resizes}`] : []),
      ...taps.map((s, i) => s.none ? `tap ${i + 1} ${String(s.what).slice(0, 18)}: NO CLICK (${s.ended}${s.cancel ? ', cancelled' : ''}${s.up != null ? `, lifted ${r(s.up)}` : ', never lifted'}, moved ${r(s.moved)} px)` : `tap ${i + 1} ${String(s.what).slice(0, 18)}: touch seen ${r(s.touch)}, lifted ${s.up != null ? r(s.up) : '-'}, click ${r(s.click)}, on screen ${r(s.drawn)} ms`),
    ].join('\n');
  }, 500);
}
