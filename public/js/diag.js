// splatify.net/?diag: a small readout of how long taps and frames take on this device, for working out lag we can't see
// on a computer (the owner's iPhone leaving full screen, 2026-12-14). Nothing is sent anywhere: it's read off the screen.
export function startDiag(getApp) {
  const box = Object.assign(document.createElement('pre'), { id: 'diag' });
  Object.assign(box.style, { position: 'fixed', left: '6px', top: 'calc(env(safe-area-inset-top) + 64px)', zIndex: 70, margin: 0, padding: '6px 8px', maxWidth: 'calc(100% - 12px)', font: '11px/1.35 ui-monospace, monospace', color: '#c6f24e', background: 'rgba(0,0,0,.78)', borderRadius: '8px', pointerEvents: 'none', whiteSpace: 'pre-wrap' });
  document.body.append(box);
  const taps = [], gaps = [], pc = []; let last = 0, start = null;
  const now = () => performance.now(), r = x => Math.round(x);
  // a tap: how late each step was handled after the finger touched, and when the screen next changed
  addEventListener('touchstart', e => { start = { at: e.timeStamp, seen: now(), what: e.target.closest?.('button')?.id || e.target.closest?.('button')?.className || e.target.tagName }; }, { capture: true, passive: true });
  addEventListener('pointerdown', e => { if (start) start.down = now() - start.at; }, { capture: true, passive: true });
  addEventListener('click', e => {
    const s = start || { at: e.timeStamp, seen: now(), what: '?' }; start = null; s.click = now() - s.at; s.touch = s.seen - s.at;
    requestAnimationFrame(() => requestAnimationFrame(() => { s.drawn = now() - s.at; taps.unshift(s); taps.length = Math.min(taps.length, 4); }));
  }, { capture: true });
  let hooked = null;
  const loop = () => {
    const t = now(); if (last) { gaps.push(t - last); if (gaps.length > 60) gaps.shift(); } last = t;
    const app = getApp?.(); if (app && app !== hooked) { hooked = app; app.on('frameupdate', ms => { pc.push(ms); if (pc.length > 60) pc.shift(); }); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const avg = a => (a.length ? r(a.reduce((x, y) => x + y, 0) / a.length) : '-'), max = a => (a.length ? r(Math.max(...a)) : '-');
  setInterval(() => {
    const app = getApp?.(), d = app?.graphicsDevice, c = d?.canvas, full = document.getElementById('stage')?.classList.contains('full');
    box.textContent = [
      `screen ${innerWidth}x${innerHeight} @${devicePixelRatio}  ${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'home screen app' : 'browser'}  ${full ? 'FULL' : 'card'}`,
      `page frames: avg ${avg(gaps)} ms, worst ${max(gaps)} ms`,
      app ? `3D: ${app.autoRender ? 'drawing' : 'still'}, frames avg ${avg(pc)} ms, worst ${max(pc)} ms, ${c?.width}x${c?.height} px (ratio ${d?.maxPixelRatio?.toFixed(2)})` : '3D: none',
      ...taps.map((s, i) => `tap ${i + 1} ${String(s.what).slice(0, 18)}: touch seen ${r(s.touch)}, click ${r(s.click)}, on screen ${r(s.drawn)} ms`),
    ].join('\n');
  }, 500);
}
