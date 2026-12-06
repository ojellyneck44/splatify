// Keeping the screen on (2026-12-05). A phone that dims and locks stops running the page, and a splat being made or a
// model being exported stops with it. So while splatify is open and in front the screen stays on: always while something
// is running (hold(), counted), and otherwise until IDLE without a tap, then the phone may sleep as usual (battery).
// The browser drops the lock whenever the page is hidden; it's asked for again when it's back (the old code kept a dead
// lock and never asked again, so a phone could sleep halfway through training). Where the Screen Wake Lock API is
// missing or refused (iPhone home-screen apps before iOS 18.4), a muted, invisible looping video keeps iOS awake instead,
// started on the first tap (a video may only play after one).
const IDLE = 10 * 60_000;
let lock = null, asking = false, busy = 0, lastTouch = Date.now(), video = null, videoOn = false, started = false;

const want = () => document.visibilityState === 'visible' && (busy > 0 || Date.now() - lastTouch < IDLE);

function fallback(on) {
  if (on && !video) {
    video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, loop: true, src: '/media/awake.mp4' });
    video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
    Object.assign(video.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none', left: '0', top: '0' });
    document.body.append(video);
  }
  if (!video || on === videoOn) return;
  videoOn = on;
  if (on) video.play().catch(() => { videoOn = false; }); else video.pause();
}

async function sync() {
  const on = want();
  if (!on) { if (lock) { const l = lock; lock = null; l.release().catch(() => {}); } fallback(false); return; }
  if (lock || asking) return;
  if (!navigator.wakeLock) { fallback(true); return; }
  asking = true;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; }); // the browser let go (page hidden): asked again when visible
    fallback(false);
  } catch { fallback(true); } finally { asking = false; }
}

// Keeps the screen on until the returned function is called (or the promise given settles).
export function hold(promise) {
  busy++; sync();
  let done = false;
  const release = () => { if (done) return; done = true; busy--; lastTouch = Date.now(); sync(); };
  if (promise?.finally) promise.finally(release);
  return release;
}

export function startWake() {
  if (started) return; started = true;
  const touch = () => { lastTouch = Date.now(); sync(); };
  for (const e of ['pointerdown', 'keydown', 'scroll', 'wheel']) addEventListener(e, touch, { passive: true, capture: true });
  document.addEventListener('visibilitychange', sync);
  setInterval(sync, 30_000);
  sync();
}

// For checks: whether the screen is being kept on now, and how.
export const awake = () => (lock ? 'lock' : videoOn ? 'video' : null);
