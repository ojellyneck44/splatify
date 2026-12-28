// Keeping the screen on (2026-12-05). A phone that dims and locks stops running the page, and a splat being made or a
// model being exported stops with it. So while splatify is open and in front the screen stays on: always while something
// is running (hold(), counted), and otherwise until IDLE without a tap, then the phone may sleep as usual (battery).
// The browser drops the lock whenever the page is hidden; it's asked for again when it's back (the old code kept a dead
// lock and never asked again, so a phone could sleep halfway through training).
// Two ways, whichever the phone allows: the Screen Wake Lock API, and a muted, invisible looping video (iOS stays awake
// while a video plays). iOS lets a page start a video, and may only grant the lock, during a tap: on the user's iPhone
// both were asked for after awaiting the first, outside the tap, and neither held ("Screen kept on: no", 2026-12-05). So
// on every tap while nothing holds the screen, the video starts right there in the tap and the lock is asked for too;
// once the lock holds, the video stops.
const IDLE = 10 * 60_000;
let lock = null, asking = false, busy = 0, lastTouch = Date.now(), video = null, videoOn = false, started = false;
const why = { lock: '', video: '' }; // the last refusal of each, for the ?awake note

const want = () => document.visibilityState === 'visible' && (busy > 0 || Date.now() - lastTouch < IDLE);

function playVideo() { // call inside a tap on iOS
  if (!video) {
    video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, loop: true, src: '/media/awake.mp4' });
    video.setAttribute('playsinline', ''); video.setAttribute('muted', ''); video.setAttribute('aria-hidden', 'true');
    Object.assign(video.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0.01', pointerEvents: 'none', left: '0', top: '0' });
    document.body.append(video);
  }
  if (videoOn) return;
  videoOn = true;
  const p = video.play(); if (p?.catch) p.then(() => { why.video = ''; }, e => { videoOn = false; why.video = e?.name || 'refused'; });
}
function stopVideo() { if (video && videoOn) { video.pause(); videoOn = false; } }

function askLock() {
  if (lock || asking || !navigator.wakeLock) { if (!navigator.wakeLock) why.lock = 'not supported'; return; }
  asking = true;
  navigator.wakeLock.request('screen').then(l => {
    asking = false; why.lock = '';
    if (!want()) { l.release().catch(() => {}); return; }
    lock = l; lock.addEventListener('release', () => { lock = null; }); // the browser let go (page hidden): asked again when visible
    stopVideo();
  }, e => { asking = false; why.lock = e?.name || 'refused'; if (want()) playVideo(); });
}

function sync() {
  if (!want()) { if (lock) { const l = lock; lock = null; l.release().catch(() => {}); } stopVideo(); return; }
  if (!lock) askLock();
}

// Keeps the screen on until the returned function is called (or the promise given settles).
// While anything holds, a Web Lock too: Chrome doesn't freeze a background tab that holds one (its energy and memory savers
// otherwise may, after minutes hidden), so a model or a splat being made keeps going when you switch tabs (the owner, 2026-12-21).
let unlockWeb = null;
function webLock(on) {
  if (on && !unlockWeb && navigator.locks?.request) navigator.locks.request('splatlet.busy', { mode: 'shared' }, () => (busy && !unlockWeb ? new Promise(r => { unlockWeb = r; }) : null)).catch(() => {}); // shared: every busy tab holds it. Granted a moment later, when it may no longer be wanted: it was then held for good
  if (!on && unlockWeb) { unlockWeb(); unlockWeb = null; }
}
export function hold(promise) {
  busy++; sync(); webLock(true);
  let done = false;
  const release = () => { if (done) return; done = true; busy--; lastTouch = Date.now(); sync(); if (!busy) webLock(false); };
  if (promise?.finally) promise.finally(release);
  return release;
}

export function startWake() {
  if (started) return; started = true;
  const tap = () => { lastTouch = Date.now(); if (!lock) { playVideo(); askLock(); } }; // inside the tap: iOS allows both here
  for (const e of ['pointerdown', 'touchend', 'keydown']) addEventListener(e, tap, { passive: true, capture: true });
  addEventListener('scroll', () => { lastTouch = Date.now(); }, { passive: true, capture: true });
  document.addEventListener('visibilitychange', sync);
  setInterval(sync, 30_000);
  sync();
}

// For checks: whether the screen is being kept on now, and how (or why not).
export const awake = () => (lock ? 'lock' : videoOn ? 'video' : null);
export const awakeWhy = () => `lock: ${why.lock || (navigator.wakeLock ? 'not yet' : 'not supported')}, video: ${why.video || (video ? 'stopped' : 'not tried')}`;
