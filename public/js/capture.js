// The in-app camera: films with live advice (too fast, too dark, too close, how far around), then hands the video to
// the send flow or saves a copy. It records ordinary (SDR) video, which also avoids the iPhone HDR trouble the frame
// picker has with videos from the Camera app. The checks themselves are in capture-analysis.js.
// It asks for 60 fps, whatever the Camera app is set to: each frame's exposure is then at most 1/60 s instead of 1/30 s,
// so indoors (where the phone otherwise uses the whole 1/30 s) a moving camera smears each frame half as far, and the
// frame picker has twice as many frames to choose the sharpest from.
import { ask } from './ask.js?v=1';
import { hold } from './wake.js?v=5';
import { toGray, mean, sharpness, projections, shift1d, yawRate, turnRate, Judge, SECTORS, lapOf } from './capture-analysis.js?v=5';

const $ = id => document.getElementById(id);
const MAX_SECONDS = 180, TICK_MS = 100, AW = 96; // analysis image width
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

export const cameraSupported = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

function pickMime() {
  for (const m of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'])
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  return '';
}
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Opens the camera. Must be called from a tap: iOS asks for motion access and the camera only then.
// onUse(file) gets the recorded video. Locally, ?fakecam=normal films a benchmark video instead of the camera.
export async function openCamera({ onUse, room = false }) {
  const dlg = $('camera'), video = $('cam-video'), advice = $('cam-advice'), shutter = $('cam-shutter'), time = $('cam-time');
  // ring is an <svg>, which has no .hidden property (setting it did nothing, so the ring never showed): toggle the attribute
  const ring = $('cam-ring'), ringText = $('cam-ring-text'), ringDot = $('cam-ring-dot'), review = $('cam-review');
  // The ring: one arc per stretch of the walk (SECTORS), clockwise from the top in the direction walked, so it reads
  // as a map seen from above. Grey: not filmed yet. Green: filmed well. Amber: filmed, but shaky or blurry: go back.
  const segs = $('cam-ring-segs'), R = 52, at = deg => [60 + R * Math.sin(deg * Math.PI / 180), 60 - R * Math.cos(deg * Math.PI / 180)];
  if (!segs.childElementCount) for (let k = 0; k < SECTORS; k++) {
    const a0 = k * 360 / SECTORS + 1.5, a1 = (k + 1) * 360 / SECTORS - 1.5, [x0, y0] = at(a0), [x1, y1] = at(a1);
    segs.append(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'path'), {}));
    segs.lastChild.setAttribute('d', `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`);
  }
  const paintRing = j => {
    j.coverage.forEach((c, k) => segs.children[k].setAttribute('class', c === 'none' ? '' : c));
    const [x, y] = at(j.around % 360); ringDot.setAttribute('cx', x.toFixed(2)); ringDot.setAttribute('cy', y.toFixed(2));
    const lap = lapOf(j.around); ringText.textContent = lap > 1 ? `lap ${lap}` : `${Math.round(j.around)}°`;
  };

  // Motion first: Safari only shows its permission prompt during the tap.
  let gyro = null, lastMotion = 0;
  const onMotion = e => { if (e.rotationRate && e.accelerationIncludingGravity) { gyro = { rot: e.rotationRate, grav: e.accelerationIncludingGravity }; lastMotion = performance.now(); } };
  try { if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) await DeviceMotionEvent.requestPermission(); } catch {}
  addEventListener('devicemotion', onMotion);

  dlg.showModal(); review.hidden = true; time.hidden = true; ring.toggleAttribute('hidden', true);
  shutter.disabled = true; shutter.classList.remove('on'); shutter.setAttribute('aria-label', 'Start recording');
  advice.dataset.level = ''; advice.textContent = 'Starting the camera…';

  let stream, fakeVideo = null, fakeGyro = null;
  const fake = LOCAL && new URLSearchParams(location.search).get('fakecam');
  try {
    if (fake) {
      fakeVideo = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, src: `/lab/_bench/${fake}.mov` });
      fakeVideo.style.cssText = 'position:fixed;left:0;bottom:0;width:160px;opacity:.01;pointer-events:none'; document.body.append(fakeVideo); // Chrome pauses a video-only clip it thinks nobody sees
      await fakeVideo.play(); stream = fakeVideo.captureStream();
      // no gyroscope on a computer: a steady walk round at 12°/s (?fakeyaw=…), so the ring can be checked
      const yaw = +new URLSearchParams(location.search).get('fakeyaw') || 12;
      fakeGyro = setInterval(() => onMotion({ rotationRate: { alpha: 0, beta: 0, gamma: yaw }, accelerationIncludingGravity: { x: 0, y: 9.8, z: 0 } }), 50);
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } } });
    }
  } catch (e) {
    advice.dataset.level = 'bad';
    advice.textContent = e.name === 'NotAllowedError' ? 'Camera access is off. Allow it in Settings › Safari › Camera, or use Record a video instead.' : `The camera didn't start (${e.message}).`;
    removeEventListener('devicemotion', onMotion);
    $('cam-close').onclick = () => dlg.close();
    return;
  }
  video.srcObject = stream; await video.play().catch(() => {});
  shutter.disabled = false;

  // ── Live checks, ten a second ──
  const canvas = document.createElement('canvas'), g2 = canvas.getContext('2d', { willReadFrequently: true });
  let judge = new Judge({ room }), prevProj = null, prevT = 0, lastKey = '', recorder = null, chunks = [], recStart = 0, wake = null;
  const tick = setInterval(() => {
    if (video.readyState < 2 || !video.videoWidth) return;
    const ah = Math.round(AW * video.videoHeight / video.videoWidth);
    if (canvas.width !== AW || canvas.height !== ah) { canvas.width = AW; canvas.height = ah; }
    g2.drawImage(video, 0, 0, AW, ah);
    const g = toGray(g2.getImageData(0, 0, AW, ah).data, AW, ah), t = performance.now() / 1000;
    const proj = projections(g, AW, ah);
    let slide = 0;
    if (prevProj && t > prevT) {
      const dx = shift1d(prevProj.cols, proj.cols, 12) / AW, dy = shift1d(prevProj.rows, proj.rows, 12) / ah;
      slide = Math.hypot(dx, dy) / (t - prevT);
    }
    prevProj = proj; prevT = t;
    const cx0 = AW * 0.3, cx1 = AW * 0.7, cy0 = ah * 0.3, cy1 = ah * 0.7, qw = AW * 0.25, qh = ah * 0.2;
    const edge = (sharpness(g, AW, ah, 0, 0, qw, qh) + sharpness(g, AW, ah, AW - qw, 0, AW, qh) + sharpness(g, AW, ah, 0, ah - qh, qw, ah) + sharpness(g, AW, ah, AW - qw, ah - qh, AW, ah)) / 4;
    const fresh = gyro && performance.now() - lastMotion < 1000;
    const a = judge.push({
      t, lum: mean(g), sharp: sharpness(g, AW, ah), sharpCenter: sharpness(g, AW, ah, cx0, cy0, cx1, cy1), sharpEdge: edge, slide,
      turn: fresh ? turnRate(gyro.rot) : null, yaw: fresh && recorder ? yawRate(gyro.rot, gyro.grav) : fresh ? 0 : null,
    });
    // Before recording only the picture checks matter (light, focus); while recording, everything.
    const show = recorder || ['dark', 'close'].includes(a.key) ? a : { level: 'good', key: 'ready', text: 'Fit all of it in the frame, with space above a person\'s head. Then tap record and walk slowly around.' };
    if (show.key !== lastKey) { advice.dataset.level = show.level; advice.textContent = show.text; lastKey = show.key; }
    if (recorder) {
      const secs = t - recStart;
      time.textContent = clock(secs);
      if (fresh) { ring.toggleAttribute('hidden', false); paintRing(judge); }
      if (secs >= MAX_SECONDS) stop();
    }
  }, TICK_MS);

  // ── Recording ──
  function startRec() {
    const mimeType = pickMime();
    recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: (stream.getVideoTracks()[0]?.getSettings().frameRate || 30) > 40 ? 20_000_000 : 12_000_000 });
    chunks = []; recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.start(1000);
    judge = new Judge({ room }); lastKey = ''; recStart = performance.now() / 1000;
    shutter.classList.add('on'); shutter.setAttribute('aria-label', 'Stop recording');
    time.hidden = false; time.classList.add('rec'); time.textContent = '0:00';
    wake ??= hold(); // the screen stays on while filming (js/wake.js)
  }
  async function stop() {
    if (!recorder) return;
    const r = recorder, secs = performance.now() / 1000 - recStart; recorder = null;
    await new Promise(res => { r.onstop = res; r.stop(); });
    wake?.(); wake = null;
    shutter.classList.remove('on'); shutter.setAttribute('aria-label', 'Start recording'); time.classList.remove('rec');
    const type = (r.mimeType || 'video/mp4').split(';')[0], ext = type.includes('webm') ? 'webm' : 'mp4';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    const file = new File(chunks, `splatify-${stamp}.${ext}`, { type, lastModified: Date.now() });
    showReview(file, secs);
  }
  function showReview(file, secs) {
    const notes = judge.summary(secs);
    $('cam-review-title').textContent = notes.length ? 'Usable, but…' : 'Looks good';
    $('cam-notes').innerHTML = '';
    for (const n of notes.length ? notes : [`${clock(secs)} long${judge.around ? `, ${Math.round(judge.around)}° around` : ''}.`]) $('cam-notes').append(Object.assign(document.createElement('li'), { textContent: n }));
    review.hidden = false; shutter.disabled = true;
    $('cam-use').onclick = () => { close(); onUse(file); };
    $('cam-save').onclick = async () => {
      try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e.name === 'AbortError') return; }
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    };
    $('cam-again').onclick = () => { review.hidden = true; shutter.disabled = false; ring.toggleAttribute('hidden', true); time.hidden = true; judge = new Judge({ room }); lastKey = ''; };
  }
  shutter.onclick = () => (recorder ? stop() : startRec());

  function close() {
    clearInterval(tick);
    if (recorder) { recorder.ondataavailable = null; try { recorder.stop(); } catch {} recorder = null; }
    wake?.(); wake = null;
    removeEventListener('devicemotion', onMotion);
    stream.getTracks().forEach(tr => tr.stop()); video.srcObject = null; fakeVideo?.pause(); fakeVideo?.remove(); clearInterval(fakeGyro);
    dlg.close();
  }
  $('cam-close').onclick = async () => { if (!recorder || await ask({ title: 'Throw this video away?', text: 'It’s still filming. Closing the camera stops it, and the video isn’t kept.', buttons: [['stay', 'Keep filming', 'primary'], ['go', 'Throw it away', 'danger']] }) === 'go') close(); };
  dlg.oncancel = e => { e.preventDefault(); $('cam-close').click(); };
}
