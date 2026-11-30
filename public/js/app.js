// Local imports carry ?v=2, which the deploy script (scripts/deploy-lab.mjs) swaps for the commit: splattle.com's Cloudflare
// zone caches scripts in browsers for 4 hours whatever the site's headers say, so each deploy needs new URLs.
import { openSheet, closeSheet, openFrom, settleIn, flip, cue, roll } from './motion.js?v=2';
import { openVideo, videoFrames, photoFrames, pickSharpFrames, LIMITS } from './frames.js?v=2';
import { canTrainHere, makeSplat, PHONE, PHONE_MAX_FRAMES } from './phone.js?v=2';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ICON = {
  chev: '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  tick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  shrink: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M5 20h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  redo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>',
};

// ── API ──
async function api(path, opts = {}) {
  const r = await fetch(`/api/${path}`, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || `Something went wrong (${r.status}).`), { status: r.status });
  return body;
}

// ── My splats: ids live on this phone only ──
const KEY = 'splatlet.v1';
// Test mode (keeps a splat's frames on the server so it can be trained again with other settings): opening
// splattle once with #dev=<token> turns it on for this phone, #dev=off turns it off. The server checks the token.
const DEV_KEY = 'splatlet.dev';
{
  const m = location.hash.match(/^#dev=([\w-]+)$/);
  if (m) {
    if (m[1] === 'off') localStorage.removeItem(DEV_KEY); else localStorage.setItem(DEV_KEY, m[1]);
    history.replaceState(null, '', location.pathname);
    addEventListener('load', () => toast(m[1] === 'off' ? 'Test mode off' : 'Test mode on: frames are kept'));
  }
}
const mine = () => JSON.parse(localStorage.getItem(KEY) || '[]');
const saveMine = list => localStorage.setItem(KEY, JSON.stringify(list));
// Entries are splats made on this phone, or (saved: true) ones someone shared that were saved here: those can be
// removed from the list but never deleted from the server, and this phone never makes them.
const remember = job => { const old = mine().find(j => j.id === job.id); saveMine([{ id: job.id, name: job.name, createdAt: job.createdAt, status: job.status, saved: job.saved ?? old?.saved }, ...mine().filter(j => j.id !== job.id)]); };
const entry = id => mine().find(j => j.id === id);
const isSaved = id => !!entry(id)?.saved;
const forget = id => saveMine(mine().filter(j => j.id !== id));
const final = s => s === 'ready' || s === 'failed';

// ── Words ──
const STAGES = [
  ['queued', 'Waiting for the Mac'],
  ['cameras', 'Finding where each frame was taken'],
  ['training', 'Training the splat'],
  ['packing', 'Packing it to view on a phone'],
  ['ready', 'Ready to spin'],
];
const stageIndex = s => ({ upload: -1, queued: 0, download: 1, cameras: 1, training: 2, packing: 3, ready: 4 }[s] ?? 0);
const DEVICE = PHONE ? 'phone' : 'computer';
const DEVICE_NAME = /iPhone/.test(navigator.userAgent) ? 'This iPhone' : /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'This iPad' : `This ${DEVICE}`;
// Where new splats are made: 'phone' (this device, with WebGPU) or 'mac'. Remembered between visits.
const METHOD_KEY = 'splatlet.method';
const PHONE_MIN = 10; // an iPhone with 80 frames, measured in the lab (public/lab, 2026-11-29)
function statusLine(j) {
  if (j.status === 'uploading') return ['Not sent yet', ''];
  if (j.status === 'queued') return [here && j.prefer !== 'mac' && !isSaved(j.id) ? `Starting on this ${DEVICE}` : 'Waiting for the Mac', 'working'];
  if (j.status === 'processing') return [`${STAGES[stageIndex(j.stage)]?.[1] || 'Working'} · ${Math.round((j.progress || 0) * 100)}%`, 'working'];
  if (j.status === 'ready') return ['Ready', 'ready'];
  if (j.status === 'failed') return ["Didn't work", 'failed'];
  return [j.status, ''];
}
const mins = s => (s < 90 ? 'Under 2 minutes' : `About ${Math.round(s / 60)} minutes`);
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 1440 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`;
}

// ── The Mac ──
let mac = null, queueLen = 0;
function macWords(m, q) {
  if (!m || !m.online) return ['off', 'Mac asleep', `The Mac is asleep or off right now${m?.lastSeen ? ` (last seen ${ago(m.lastSeen)})` : ''}. You can still send one: it waits in line and starts when the Mac wakes up.`];
  if (m.busy) return ['busy', 'Mac busy', `The Mac is making a splat right now${q ? `, with ${q} waiting` : ''}. Yours joins the line, and each one takes about 15 minutes.`];
  if (m.reason === 'low-battery' || m.reason === 'resting') return ['busy', 'Mac resting', "The Mac is on battery and saving power. Your splat keeps its place in line and starts when the Mac is opened or plugged in."];
  if (m.reason === 'cooling') return ['busy', 'Mac cooling', 'The Mac is cooling down. Splats start again in a few minutes.'];
  return ['on', 'Mac ready', 'The Mac is awake and free, so a new splat starts as soon as it arrives. Most take about 15 minutes.'];
}
async function refreshMac() {
  try { const s = await api('status'); mac = s.mac; queueLen = s.queue; } catch { mac = null; }
  paintMac();
}
function paintMac() {
  if (here) {
    document.body.dataset.mac = running ? 'busy' : 'on';
    $('mac-pill-text').textContent = running ? `Making one on this ${DEVICE}` : `Made on this ${DEVICE}`;
    $('mac-note-title').textContent = `Made right here on your ${DEVICE}`;
    $('mac-note').querySelector('.mac-icon').innerHTML = PHONE ? '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>' : '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>'; // the device that makes it
    $('mac-note-text').textContent = `Your ${DEVICE} works out where each frame was taken and trains the splat itself, in about ten minutes. Keep splattle open with the screen on while it does. If it gets closed, it carries on next time you open splattle.`;
    $('lede').textContent = `Walk slowly around something, pick the video, and your ${DEVICE} turns it into a Gaussian splat you can spin.`;
    return;
  }
  const [state, pill, note] = macWords(mac, queueLen);
  document.body.dataset.mac = state;
  $('mac-pill-text').textContent = pill;
  $('mac-note-text').textContent = note;
}

// ── Making splats on this device ──
// `here`: this browser has WebGPU, so it makes splats itself (phone.js) and the Mac only gets jobs no phone takes.
// One at a time: the one just sent, otherwise the oldest of this phone's splats still waiting (including any sent
// before this phone could make them, and any a closed tab left half done).
let here = false, running = null, claiming = false;
globalThis.__splatlet = { get running() { return running; } }; // for testing from the console
const tried = new Set(); // jobs that failed here this visit: not retried until the next one
const tokenKey = id => `splatlet.t.${id}`;
function makeHere(job, token, frames = null) {
  localStorage.setItem(tokenKey(job.id), token);
  let painted = 0;
  running = makeSplat({
    id: job.id, token, count: job.frames, frames,
    onState: s => { const now = performance.now(); if (now - painted > 400 || s.stage === 'ready') { painted = now; paintLive(job.id, s); } },
  });
  paintMac();
  const r = running;
  r.promise.then(() => toast(`${job.name} is ready`))
    .catch(e => {
      tried.add(job.id);
      if (e.name !== 'AbortError') { console.warn('making the splat failed', e); toast(r.state.error ? `${job.name} didn't work` : `${job.name} stopped. It'll try again next time.`); }
    })
    .finally(() => {
      localStorage.removeItem(tokenKey(job.id));
      running = null; paintMac();
      statusCache.delete(job.id);
      if (shownId === job.id) { $('splat').dataset.state = ''; showSplat(job.id); }
      else if (document.body.dataset.view === 'home') refreshRows();
      setTimeout(runPending, 1500);
    });
}
async function runPending() {
  if (!here || running || claiming || sending) return;
  claiming = true;
  try {
    for (const j of [...mine()].reverse()) { // oldest first
      if (final(j.status) || tried.has(j.id) || j.saved) continue; // someone else's splat: not this phone's to make
      const f = await api(`jobs/${j.id}`).catch(() => null);
      if (!f || f.prefer === 'mac' || !(f.status === 'queued' || (f.status === 'processing' && f.worker === 'phone'))) continue;
      try {
        const c = await api(`jobs/${j.id}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem(tokenKey(j.id)) }) });
        if (running || sending) return; // something else started meanwhile; this one goes stale and is picked up later
        remember({ ...j, status: c.status });
        makeHere(c, c.token);
        return;
      } catch (e) { if (e.status !== 409) tried.add(j.id); } // 409: another phone has it, or it just failed for good
    }
  } finally { claiming = false; }
}
// Live progress for the job this tab is making: its row on the home page, and its page if open.
function paintLive(id, s) {
  const cached = { ...(statusCache.get(id) || {}), status: 'processing', stage: s.stage, progress: s.progress, eta: s.eta, detail: s.detail };
  statusCache.set(id, cached);
  const row = document.querySelector(`#rows li[data-key="${id}"] .status`);
  if (row) { const [text, cls] = statusLine(cached); row.textContent = text; row.className = `status ${cls}`; }
  if (shownId !== id || $('splat').dataset.state !== 'processing') return;
  const p = Math.round((s.progress || 0) * 100);
  $('eta') && ($('eta').textContent = mins(s.eta || 240));
  $('eta-detail') && ($('eta-detail').textContent = `${STAGES[stageIndex(s.stage)]?.[1] || 'Working'}${s.detail ? ` · ${s.detail}` : ''}`);
  const m = document.querySelector('#splat .meter'); if (m) { m.querySelector('i').style.width = `${p}%`; m.setAttribute('aria-valuenow', p); }
  const steps = document.querySelectorAll('#splat .steps li'), now = stageIndex(s.stage);
  steps.forEach((li, i) => { const cls = i < now ? 'done' : i === now ? 'now' : ''; if (li.className !== cls) { li.className = cls; li.querySelector('.mark').innerHTML = cls === 'done' ? ICON.tick : ''; } });
  placeLive();
}
function placeLive() {
  const slot = $('live-slot');
  if (slot && running?.live && running.live.parentNode !== slot) { slot.querySelector('.loading')?.remove(); slot.append(running.live); }
}
$('mac-pill').addEventListener('click', () => {
  if (location.hash.startsWith('#/s/')) { location.hash = '#/'; return; }
  $('mac-note').scrollIntoView({ behavior: 'smooth', block: 'center' }); cue($('mac-note'), 'pulse');
});

// ── Home ──
const statusCache = new Map();
function rowHtml(j) {
  const [text, cls] = statusLine(statusCache.get(j.id) || j);
  return `<li data-key="${j.id}"><a class="row-link" href="#/s/${j.id}">
    <img class="thumb" src="/api/jobs/${j.id}/thumb.jpg" alt="" loading="lazy" onerror="this.removeAttribute('src')">
    <span class="row-text"><strong>${esc(j.name)}</strong><span class="status ${cls}">${esc(text)}${j.saved ? ' · saved' : ''}</span></span>${ICON.chev}</a></li>`;
}
function renderHome(animate) {
  const list = mine();
  document.body.classList.toggle('has-splats', list.length > 0);
  $('list-title').hidden = !list.length;
  const rows = $('rows');
  flip(rows.children, () => { rows.innerHTML = list.map(rowHtml).join(''); }, { targets: rows.children });
  if (animate) settleIn([...$('home').children].filter(e => !e.hidden));
}
async function refreshRows() {
  const open = mine().filter(j => !final(j.status));
  await Promise.all(open.map(async j => {
    try { const f = await api(`jobs/${j.id}`); statusCache.set(j.id, f); remember({ ...j, status: f.status }); }
    catch (e) { if (e.status === 404) forget(j.id); }
  }));
  if (document.body.dataset.view === 'home') renderHome();
}

// ── New splat: pick → frames → send ──
const sheet = $('new-sheet');
let sending = null;
const chosenMethod = () => (here && localStorage.getItem(METHOD_KEY) !== 'mac' ? 'phone' : 'mac');
function paintMethod() {
  const phone = document.querySelector('input[name=method][value=phone]'), macOpt = document.querySelector('input[name=method][value=mac]');
  $('m-phone-title').textContent = DEVICE_NAME;
  phone.disabled = !here;
  if (!here) { $('m-phone-eta').textContent = 'Not here'; $('m-phone-note').textContent = "This browser can't make splats itself (it needs WebGPU)."; }
  else if (running) { $('m-phone-eta').textContent = `About ${PHONE_MIN * 2} min`; $('m-phone-note').textContent = 'Starts after the one it is making now. Keep splattle open.'; }
  else { $('m-phone-eta').textContent = `About ${PHONE_MIN} min`; $('m-phone-note').textContent = 'Keep splattle open with the screen on while it works.'; }
  const per = mac?.etaMin || 16, ahead = queueLen + (mac?.busy ? 1 : 0);
  if (!mac?.online) { $('m-mac-eta').textContent = 'When it wakes'; $('m-mac-note').textContent = "It's asleep or off right now. Yours waits in line, and you can close splattle."; }
  else if (mac.reason === 'low-battery' || mac.reason === 'resting') { $('m-mac-eta').textContent = 'When plugged in'; $('m-mac-note').textContent = "It's saving battery right now. Yours waits in line."; }
  else { $('m-mac-eta').textContent = `About ${per * (ahead + 1)} min`; $('m-mac-note').textContent = `${ahead ? `${ahead} ahead of yours. ` : ''}More detail. You can close splattle once it's sent.`; }
  (chosenMethod() === 'phone' ? phone : macOpt).checked = true;
}
document.querySelectorAll('input[name=method]').forEach(r => r.addEventListener('change', () => { localStorage.setItem(METHOD_KEY, r.value); paintMethod(); }));
$('new-btn').addEventListener('click', () => {
  paintMethod();
  $('pick').hidden = false; $('send').hidden = true; $('send-error').hidden = true;
  $('name').placeholder = `Splat ${mine().length + 1}`;
  openSheet(sheet);
});
sheet.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === sheet) cancelOrClose(); });
sheet.addEventListener('cancel', e => { e.preventDefault(); cancelOrClose(); });
function cancelOrClose() {
  if (sending && !confirm('Stop sending? The frames sent so far are thrown away.')) return;
  sending?.abort(); closeSheet(sheet);
}
$('send-cancel').addEventListener('click', cancelOrClose);
for (const id of ['record', 'library']) $(id).addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) start(files); });

async function start(files) {
  const err = $('send-error'), label = $('send-label'), meter = $('send-meter'), film = $('film');
  const name = $('name').value.trim() || $('name').placeholder;
  const video = files.find(f => f.type.startsWith('video/'));
  const photos = files.filter(f => f.type.startsWith('image/'));
  $('pick').hidden = true; $('send').hidden = false; err.hidden = true; film.innerHTML = ''; setMeter(meter, 0);
  $('send-cancel').textContent = 'Cancel';
  const ctrl = new AbortController(); sending = ctrl;
  let job = null, wake = null;
  try {
    wake = await navigator.wakeLock?.request('screen').catch(() => null);
    let frames, count, kind, opened, how = 'photos';
    const useMac = chosenMethod() === 'mac';
    if (video) {
      label.textContent = 'Opening the video…';
      opened = await openVideo(video); // checks the length before the slower scan
      const seconds = opened.duration; opened.close(); opened = null;
      kind = 'video';
      try {
        ({ count, frames, how } = await pickSharpFrames(video, e => {
          if (ctrl.signal.aborted) return;
          label.textContent = e.stage === 'scan' ? 'Finding the sharpest frames…' : `Keeping ${e.done} of ${e.total} frames`;
          setMeter(meter, 0.15 * (e.stage === 'scan' ? e.done / e.total : 1));
        }, useMac || !here || !PHONE || running ? LIMITS.max : PHONE_MAX_FRAMES, seconds)); // a phone making it itself trains on 80: let the picker choose them, spread over the whole video
      } catch (e) {
        if (e.message.startsWith('Only ')) throw e;
        // The sharp picker couldn't read this video here: fall back to evenly spaced frames.
        console.warn('sharp frame picker failed, using even frames', e);
        opened = await openVideo(video);
        ({ count } = opened); frames = videoFrames(opened);
        how = `even, ${count} frames (sharp picker failed: ${e.message})`;
      }
      if (ctrl.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    } else {
      if (photos.length < LIMITS.min) throw new Error(`Choose at least ${LIMITS.min} photos, taken while walking around the subject. You picked ${photos.length}.`);
      if (photos.length > 160) throw new Error(`Choose up to 160 photos. You picked ${photos.length}.`);
      count = photos.length; kind = 'photos'; frames = photoFrames(photos);
    }
    job = await api('jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, kind, frames: count, pick: how, dev: localStorage.getItem(DEV_KEY) || undefined, prefer: useMac ? 'mac' : 'phone' }), signal: ctrl.signal });

    // Read and send at the same time: up to 4 frames in flight while the next ones are cut.
    let read = 0, sent = 0, t0 = performance.now();
    const inflight = new Set();
    // Made here (unless this device is busy making another one): keep the frames, so they needn't come back down.
    const local = !useMac && here && !running, kept = local ? [] : null;
    const show = () => {
      const base = kind === 'video' ? 0.15 : 0; // the first 15% of the bar is finding the sharp frames
      const p = base + (1 - base) * (read * 0.35 + sent * 0.65) / count;
      setMeter(meter, p);
      label.textContent = sent < count ? `Sending ${sent} of ${count} frames` : local ? 'Starting…' : 'Handing it to the Mac…';
      if (sent > 3) { const left = (performance.now() - t0) / 1000 * (count - sent) / sent; $('send-hint').textContent = `Keep this screen open until it's sent. ${left < 60 ? 'Less than a minute' : `About ${Math.ceil(left / 60)} minutes`} left.`; }
    };
    for await (const blob of frames) {
      if (ctrl.signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const i = read++;
      addFilm(film, blob);
      kept?.push(blob);
      const p = putFrame(job.id, i, blob, ctrl.signal).then(() => { sent++; show(); }).finally(() => inflight.delete(p));
      inflight.add(p); show();
      if (inflight.size >= 4) await Promise.race(inflight);
    }
    await Promise.all(inflight);
    opened?.close();
    const done = await api(`jobs/${job.id}/submit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: local }), signal: ctrl.signal });
    remember({ ...job, status: done.status });
    if (done.token) makeHere(done, done.token, kept);
    setMeter(meter, 1);
    label.textContent = 'Sent';
    sending = null;
    closeSheet(sheet);
    location.hash = `#/s/${job.id}`;
    if (!done.token) runPending();
  } catch (e) {
    sending = null;
    if (job) api(`jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
    if (e.name === 'AbortError') return;
    err.textContent = e.message; err.hidden = false;
    label.textContent = "That didn't send";
    $('send-cancel').textContent = 'Close';
    cue(err, 'headShake');
  } finally { wake?.release?.(); }
}
async function putFrame(id, i, blob, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(`/api/jobs/${id}/frames/${i}`, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' }, signal });
      if (r.ok) return;
      if (r.status < 500 && r.status !== 429) throw new Error((await r.json().catch(() => ({}))).error || 'A frame was refused.');
    } catch (e) { if (e.name === 'AbortError' || attempt >= 3) throw e.name === 'AbortError' ? e : new Error('The connection dropped while sending. Check your signal and try again.'); }
    await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
  }
}
function addFilm(film, blob) {
  const img = new Image(); img.alt = ''; img.src = URL.createObjectURL(blob);
  img.onload = () => URL.revokeObjectURL(img.src);
  film.prepend(img);
  while (film.children.length > 8) film.lastChild.remove();
  globalThis.gsap && !matchMedia('(prefers-reduced-motion: reduce)').matches && gsap.from(img, { scale: 0.6, opacity: 0, duration: 0.4, ease: 'back.out(1.6)' });
}
function setMeter(m, p) { m.querySelector('i').style.width = `${Math.round(p * 100)}%`; m.setAttribute('aria-valuenow', Math.round(p * 100)); }

// ── Splat page ──
let poll = null, viewer = null, shownId = null;
async function showSplat(id, fromRect) {
  const page = $('splat');
  if (shownId !== id) { viewer?.destroy(); viewer = null; page.innerHTML = ''; }
  shownId = id;
  let job;
  try { job = await api(`jobs/${id}`); }
  catch (e) {
    // A passing server or network hiccup while this splat is already on screen: keep the page and check again
    // (it showed "Splat not found" twice mid-run on 2026-11-30 while the job was fine).
    if (e.status !== 404 && shownId === id && page.dataset.state) {
      clearTimeout(poll);
      poll = setTimeout(() => location.hash === `#/s/${id}` && showSplat(id), 5000);
      return;
    }
    if (e.status === 404) forget(id);
    page.innerHTML = `<div class="pass"><h1>Splat not found</h1><p class="muted">${esc(e.message)}</p><a class="btn big" href="#/">Back to your splats</a></div>`;
    return;
  }
  if (running?.id === id && job.status === 'processing') Object.assign(job, running.state, { status: 'processing' }); // this tab is ahead of the server
  if (mine().some(j => j.id === id)) remember({ ...job });
  mac = job.mac; paintMac();
  renderSplat(page, job);
  if (fromRect !== undefined) openFrom(page, fromRect);
  clearTimeout(poll);
  if (!final(job.status) && job.status !== 'uploading') poll = setTimeout(() => location.hash === `#/s/${id}` && showSplat(id), job.status === 'processing' ? 4000 : 10000);
}

function renderSplat(page, j) {
  const aura = $('aura-img');
  if (aura.dataset.id !== j.id) { aura.classList.remove('on'); aura.onload = () => aura.classList.add('on'); aura.src = `/api/jobs/${j.id}/thumb.jpg`; aura.dataset.id = j.id; }
  const date = new Date(j.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const head = `<div class="pass-head"><img class="thumb" src="/api/jobs/${j.id}/thumb.jpg" alt="" onerror="this.removeAttribute('src')">
    <div><h1>${esc(j.name)}</h1><p class="meta">${date} · ${j.frames} frames${j.keepFrames ? ' · frames kept for testing' : ''}${j.size ? ` · ${(j.size / 1048576).toFixed(1)} MB` : ''}</p></div></div>`;

  if (j.status === 'ready') {
    if (page.dataset.state === 'ready') return;
    page.dataset.state = 'ready';
    page.innerHTML = `
      <div class="pass">${head}</div>
      <div class="stage" id="stage" aria-label="3D view of ${esc(j.name)}. Drag to turn it, pinch to zoom, double-tap to reset." role="img">
        <div class="loading" id="stage-loading">Loading the splat…</div>
        <button class="icon-btn glass fs-btn" id="fs" aria-label="Full screen">${ICON.expand}</button>
        <span class="hint glass" id="hint">Drag to spin · pinch to zoom</span>
      </div>
      <div class="tools">
        <button class="btn big" id="share">${ICON.share}Share link</button>
        <a class="btn big" href="/api/jobs/${j.id}/splat.${ext(j)}" download="${esc(j.name)}.${ext(j)}">${ICON.down}Download</a>
        ${ownButton(j, 'wide', 'Delete')}
      </div>`;
    wireReady(j);
    return;
  }

  const mineHere = running?.id === j.id && j.status === 'processing';
  if (mineHere && page.dataset.state === 'processing') { paintLive(j.id, running.state); return; } // keep the live view as it is
  page.dataset.state = j.status;
  const phoneMakes = here && j.prefer !== 'mac' && !isSaved(j.id) && !!entry(j.id); // a queued job this phone will start
  const now = stageIndex(j.stage), failed = j.status === 'failed', byPhone = j.worker === 'phone' || (phoneMakes && j.status === 'queued');
  const steps = STAGES.map(([, label0], i) => {
    const label = i === 0 && byPhone ? 'Sent' : label0;
    const cls = failed ? (i < now ? 'done' : '') : i < now ? 'done' : i === now ? 'now' : '';
    return `<li class="${cls}"><span class="mark">${cls === 'done' ? ICON.tick : ''}</span>${label}</li>`;
  }).join('');
  let top = '', note = '';
  if (failed) {
    const details = j.pick || j.hasLog ? `<details class="fine"><summary>Details</summary>${j.pick ? `Frames: ${esc(j.pick)}` : ''}
      ${j.hasLog ? `<p><button class="btn" id="copy-log">Copy the log</button></p><textarea id="log-text" readonly hidden rows="8" style="width:100%"></textarea>` : ''}</details>` : '';
    top = `<div class="callout bad" role="alert"><strong>This one didn't work.</strong> ${esc(j.error || 'Try again with a slower, steadier video.')}${details}</div>`;
  } else if (j.status === 'queued' && phoneMakes) {
    top = `<p class="eta">Starting on this ${DEVICE}<small>${running ? 'It begins as soon as the one before it is done.' : 'It begins in a moment.'}</small></p>`;
  } else if (j.status === 'queued') {
    const [, , words] = macWords(j.mac, j.ahead);
    top = `<p class="eta">${j.ahead ? `${j.ahead} ahead of yours` : 'Next in line'}<small>${esc(words)}</small></p>`;
  } else if (j.status === 'processing') {
    top = `<p class="eta"><span id="eta">${mins(j.eta || 240)}</span><small id="eta-detail">${esc(STAGES[now]?.[1] || 'Working')}${j.detail ? ` · ${esc(j.detail)}` : ''}</small></p>
      <div class="meter" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((j.progress || 0) * 100)}"><i style="width:${Math.round((j.progress || 0) * 100)}%"></i></div>`;
  } else if (j.status === 'uploading') {
    top = '<div class="callout">This splat was never fully sent. Delete it and send the video again.</div>';
  }
  if (mineHere) note = `<div class="stage" id="live-slot" aria-label="The splat as it trains. Drag to turn it."><div class="loading">You can watch it train here once the cameras are placed.</div></div>
    <p class="fine">Keep this page open with the screen on: your ${DEVICE} is making this splat. If splattle gets closed, it starts again next time you open it.</p>`;
  else if (j.status === 'processing' && j.worker === 'phone') note = `<p class="fine">A phone is making this one. It's here when it's done.</p>`;
  else if (!failed && j.status !== 'uploading' && !(phoneMakes && j.status === 'queued')) note = '<p class="fine">You can close this page. Your splat keeps going on the Mac, and it\'s here when you come back.</p>';
  page.innerHTML = `<div class="pass">${head}${top}${j.status === 'uploading' ? '' : `<ol class="steps" aria-label="Progress">${steps}</ol>`}</div>${note}
    <div class="tools">${failed ? `<button class="btn big primary" id="again">${ICON.redo}Try again</button>` : ''}
    ${ownButton(j, failed ? '' : 'wide', failed || j.status === 'uploading' ? 'Delete' : 'Cancel and delete')}</div>`;
  $('again')?.addEventListener('click', () => $('new-btn').click());
  wireOwn(j);
  // The phone's solve log, to paste into a bug report. Safari keeps the tap's permission to copy only if the
  // clipboard write starts during the tap, so the fetch goes inside the ClipboardItem; failing that, it's shown selected.
  $('copy-log')?.addEventListener('click', async () => {
    const text = fetch(`/api/jobs/${j.id}/log.txt`).then(r => r.text());
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(t => new Blob([t], { type: 'text/plain' })) })]); toast('Log copied'); }
    catch { const box = $('log-text'); box.value = await text; box.hidden = false; box.focus(); box.select(); toast('Log shown below: select all and copy'); }
  });
  if (mineHere) placeLive();
}

const ext = j => (j.format === 'ply' ? 'ply' : 'sog');
// Your own splat: Delete (from the server). One saved from a link: remove it from your list only.
// One you're just looking at: save it to your list.
const BOOKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>';
function ownButton(j, cls, deleteLabel) {
  const e = entry(j.id);
  if (e && !e.saved) return `<button class="btn big ghost ${cls}" id="del">${ICON.trash}${deleteLabel}</button>`;
  if (e?.saved) return `<button class="btn big ghost ${cls}" id="unsave">${BOOKMARK}Remove from your splats</button>`;
  return `<button class="btn big ${cls}" id="save">${BOOKMARK}Save to your splats</button>`;
}
function wireOwn(j) {
  $('del')?.addEventListener('click', () => askDelete(j));
  $('save')?.addEventListener('click', () => { remember({ ...j, saved: true }); toast('Saved to your splats'); swapOwn(j); });
  $('unsave')?.addEventListener('click', () => { forget(j.id); toast('Removed from your splats'); swapOwn(j); });
}
function swapOwn(j) { // replace the button in place, keeping its width class
  const old = $('del') || $('save') || $('unsave'), cls = old.classList.contains('wide') ? 'wide' : '';
  old.outerHTML = ownButton(j, cls, 'Delete');
  wireOwn(j);
}
async function wireReady(j) {
  const stage = $('stage');
  wireOwn(j);
  $('share').addEventListener('click', async () => {
    const url = `${location.origin}/#/s/${j.id}`;
    try { if (navigator.share) await navigator.share({ title: j.name, text: `${j.name}: a 3D splat`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch {}
  });
  $('fs').addEventListener('click', () => {
    const full = !stage.classList.contains('full');
    flip(stage, () => { stage.classList.toggle('full', full); document.body.style.overflow = full ? 'hidden' : ''; }, { absolute: false, duration: 0.45 });
    $('fs').innerHTML = full ? ICON.shrink : ICON.expand;
    $('fs').setAttribute('aria-label', full ? 'Leave full screen' : 'Full screen');
  });
  try {
    const { mountViewer } = await import('./viewer.js?v=2');
    viewer = await mountViewer(stage, {
      sogUrl: `/api/jobs/${j.id}/splat.${ext(j)}`, filename: `splat.${ext(j)}`, viewUrl: `/api/jobs/${j.id}/view.json`,
      onReady: () => { $('stage-loading')?.remove(); setTimeout(() => $('hint') && ($('hint').style.opacity = 0), 4000); },
      onError: () => { const l = $('stage-loading'); if (l) l.textContent = "This splat couldn't be shown here. Download it and open it in SuperSplat instead."; },
    });
  } catch {
    const l = $('stage-loading'); if (l) l.textContent = "3D view isn't available in this browser. Download the splat to open it elsewhere.";
  }
}

// ── Delete ──
const confirmDlg = $('confirm');
let toDelete = null;
function askDelete(j) { toDelete = j; openSheet(confirmDlg); }
confirmDlg.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === confirmDlg) closeSheet(confirmDlg); });
$('confirm-yes').addEventListener('click', async () => {
  const j = toDelete; closeSheet(confirmDlg);
  if (running?.id === j.id) running.stop();
  try { await api(`jobs/${j.id}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404) return toast(e.message); }
  forget(j.id); toast('Deleted'); location.hash = '#/';
});

let toastTimer;
function toast(text) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  globalThis.gsap?.fromTo(t, { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'back.out(1.6)' });
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

// ── Routing ──
let tapped;
document.addEventListener('click', e => { const a = e.target.closest('a.row-link'); tapped = a ? a.getBoundingClientRect() : null; }, true);
function route() {
  const m = location.hash.match(/^#\/s\/([\w-]{22})$/);
  const was = document.body.dataset.view;
  clearTimeout(poll);
  if (m) {
    document.body.dataset.view = 'splat';
    $('home').hidden = true; $('splat').hidden = false; $('back').hidden = false;
    scrollTo(0, 0);
    showSplat(m[1], was === 'home' ? tapped ?? null : undefined);
  } else {
    viewer?.destroy(); viewer = null; shownId = null; $('splat').dataset.state = '';
    document.body.dataset.view = 'home';
    $('aura-img').classList.remove('on'); $('aura-img').dataset.id = '';
    $('home').hidden = false; $('splat').hidden = true; $('back').hidden = true;
    document.body.style.overflow = '';
    renderHome(was !== 'home' || !was);
    refreshRows();
  }
  tapped = undefined;
}
$('back').addEventListener('click', () => { location.hash = '#/'; });
addEventListener('hashchange', route);

// ── Add to Home Screen (after Taglet and Any Day Now) ──
// On a phone in the browser rather than the Home Screen app, a sheet explains how to add splattle, each time it's
// opened. Android gets a one-tap Install button when the browser offers one. Not over a shared link someone just
// opened, and not while this phone is making a splat.
const isAndroid = /android/i.test(navigator.userAgent);
const isIOS = !isAndroid && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)); // iPads say MacIntel
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const installDlg = $('install-sheet');
let installEvent = null;
addEventListener('beforeinstallprompt', e => { if (!isAndroid) return; e.preventDefault(); installEvent = e; $('install-btn').hidden = false; });
addEventListener('appinstalled', () => { installEvent = null; if (installDlg.open) closeSheet(installDlg); });
$('install-btn').addEventListener('click', async () => { if (!installEvent) return; installEvent.prompt(); await installEvent.userChoice.catch(() => {}); installEvent = null; closeSheet(installDlg); });
installDlg.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === installDlg) closeSheet(installDlg); });
function installPrompt() {
  if (standalone || !(isIOS || isAndroid) || location.hash.startsWith('#/s/') || running) return;
  const share = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
  $('install-steps').innerHTML = isIOS
    ? `<li><span>Tap ${share} <b>Share</b> in Safari's toolbar.</span></li>
       <li><span>Choose <b>Add to Home Screen</b> (scroll down the list if you don't see it).</span></li>
       <li><span>Tap <b>Add</b>, then open splattle from your Home Screen.</span></li>`
    : `<li><span>Tap the browser's <b>⋮</b> menu.</span></li>
       <li><span>Choose <b>Add to Home screen</b> or <b>Install app</b>.</span></li>
       <li><span>Open splattle from your home screen.</span></li>`;
  $('install-btn').hidden = !installEvent;
  openSheet(installDlg);
}
setTimeout(installPrompt, 1200); // after the home screen has settled in

route();
refreshMac();
canTrainHere().then(v => { here = v; paintMac(); if (document.body.dataset.view === 'home') renderHome(); else if (shownId) { $('splat').dataset.state = ''; showSplat(shownId); } runPending(); });
setInterval(() => { if (!document.hidden) { refreshMac(); if (document.body.dataset.view === 'home') refreshRows(); runPending(); } }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshMac(); route(); } });
