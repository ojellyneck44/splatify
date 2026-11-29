import { openSheet, closeSheet, openFrom, settleIn, flip, cue, roll } from './motion.js';
import { openVideo, videoFrames, photoFrames, LIMITS } from './frames.js';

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
const mine = () => JSON.parse(localStorage.getItem(KEY) || '[]');
const saveMine = list => localStorage.setItem(KEY, JSON.stringify(list));
const remember = job => saveMine([{ id: job.id, name: job.name, createdAt: job.createdAt, status: job.status }, ...mine().filter(j => j.id !== job.id)]);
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
function statusLine(j) {
  if (j.status === 'uploading') return ['Not sent yet', ''];
  if (j.status === 'queued') return ['Waiting for the Mac', 'working'];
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
  if (m.busy) return ['busy', 'Mac busy', `The Mac is making a splat right now${q ? `, with ${q} waiting` : ''}. Yours joins the line, and each one takes about 5 minutes.`];
  if (m.reason === 'low-battery' || m.reason === 'resting') return ['busy', 'Mac resting', "The Mac is on battery and saving power. Your splat keeps its place in line and starts when the Mac is opened or plugged in."];
  if (m.reason === 'cooling') return ['busy', 'Mac cooling', 'The Mac is cooling down. Splats start again in a few minutes.'];
  return ['on', 'Mac ready', 'The Mac is awake and free, so a new splat starts as soon as it arrives. Most take about 5 minutes.'];
}
async function refreshMac() {
  try { const s = await api('status'); mac = s.mac; queueLen = s.queue; } catch { mac = null; }
  paintMac();
}
function paintMac() {
  const [state, pill, note] = macWords(mac, queueLen);
  document.body.dataset.mac = state;
  $('mac-pill-text').textContent = pill;
  $('mac-note-text').textContent = note;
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
    <img class="thumb" src="/api/jobs/${j.id}/thumb.jpg" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    <span class="row-text"><strong>${esc(j.name)}</strong><span class="status ${cls}">${esc(text)}</span></span>${ICON.chev}</a></li>`;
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
$('new-btn').addEventListener('click', () => {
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
    let frames, count, kind, opened;
    if (video) {
      label.textContent = 'Opening the video…';
      opened = await openVideo(video);
      ({ count } = opened); kind = 'video'; frames = videoFrames(opened);
    } else {
      if (photos.length < LIMITS.min) throw new Error(`Choose at least ${LIMITS.min} photos, taken while walking around the subject. You picked ${photos.length}.`);
      if (photos.length > 160) throw new Error(`Choose up to 160 photos. You picked ${photos.length}.`);
      count = photos.length; kind = 'photos'; frames = photoFrames(photos);
    }
    job = await api('jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, kind, frames: count }), signal: ctrl.signal });

    // Read and send at the same time: up to 4 frames in flight while the next ones are cut.
    let read = 0, sent = 0, t0 = performance.now();
    const inflight = new Set();
    const show = () => {
      const p = (read * 0.35 + sent * 0.65) / count;
      setMeter(meter, p);
      label.textContent = sent < count ? `Sending ${sent} of ${count} frames` : 'Handing it to the Mac…';
      if (sent > 3) { const left = (performance.now() - t0) / 1000 * (count - sent) / sent; $('send-hint').textContent = `Keep this screen open until it's sent. ${left < 60 ? 'Less than a minute' : `About ${Math.ceil(left / 60)} minutes`} left.`; }
    };
    for await (const blob of frames) {
      if (ctrl.signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const i = read++;
      addFilm(film, blob);
      const p = putFrame(job.id, i, blob, ctrl.signal).then(() => { sent++; show(); }).finally(() => inflight.delete(p));
      inflight.add(p); show();
      if (inflight.size >= 4) await Promise.race(inflight);
    }
    await Promise.all(inflight);
    opened?.close();
    const done = await api(`jobs/${job.id}/submit`, { method: 'POST', signal: ctrl.signal });
    remember({ ...job, status: done.status });
    setMeter(meter, 1);
    label.textContent = 'Sent';
    sending = null;
    closeSheet(sheet);
    location.hash = `#/s/${job.id}`;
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
    if (e.status === 404) forget(id);
    page.innerHTML = `<div class="pass"><h1>Splat not found</h1><p class="muted">${esc(e.message)}</p><a class="btn big" href="#/">Back to your splats</a></div>`;
    return;
  }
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
  const head = `<div class="pass-head"><img class="thumb" src="/api/jobs/${j.id}/thumb.jpg" alt="" onerror="this.style.visibility='hidden'">
    <div><h1>${esc(j.name)}</h1><p class="meta">${date} · ${j.frames} frames${j.size ? ` · ${(j.size / 1048576).toFixed(1)} MB` : ''}</p></div></div>`;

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
        <a class="btn big" href="/api/jobs/${j.id}/splat.sog" download="${esc(j.name)}.sog">${ICON.down}Download</a>
        <button class="btn big ghost wide" id="del">${ICON.trash}Delete</button>
      </div>`;
    wireReady(j);
    return;
  }

  page.dataset.state = j.status;
  const now = stageIndex(j.stage), failed = j.status === 'failed';
  const steps = STAGES.map(([, label], i) => {
    const cls = failed ? (i < now ? 'done' : '') : i < now ? 'done' : i === now ? 'now' : '';
    return `<li class="${cls}"><span class="mark">${cls === 'done' ? ICON.tick : ''}</span>${label}</li>`;
  }).join('');
  let top = '', note = '';
  if (failed) {
    top = `<div class="callout bad" role="alert"><strong>This one didn't work.</strong> ${esc(j.error || 'Try again with a slower, steadier video.')}</div>`;
  } else if (j.status === 'queued') {
    const [, , words] = macWords(j.mac, j.ahead);
    top = `<p class="eta">${j.ahead ? `${j.ahead} ahead of yours` : 'Next in line'}<small>${esc(words)}</small></p>`;
  } else if (j.status === 'processing') {
    top = `<p class="eta"><span id="eta">${mins(j.eta || 240)}</span><small>${esc(STAGES[now]?.[1] || 'Working')}${j.detail ? ` · ${esc(j.detail)}` : ''}</small></p>
      <div class="meter" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((j.progress || 0) * 100)}"><i style="width:${Math.round((j.progress || 0) * 100)}%"></i></div>`;
  } else if (j.status === 'uploading') {
    top = '<div class="callout">This splat was never fully sent. Delete it and send the video again.</div>';
  }
  if (!failed && j.status !== 'uploading') note = '<p class="fine">You can close this page. Your splat keeps going on the Mac, and it\'s here when you come back.</p>';
  page.innerHTML = `<div class="pass">${head}${top}<ol class="steps" aria-label="Progress">${steps}</ol></div>${note}
    <div class="tools">${failed ? `<button class="btn big primary" id="again">${ICON.redo}Try again</button>` : ''}
    <button class="btn big ghost ${failed ? '' : 'wide'}" id="del">${ICON.trash}${j.status === 'ready' ? 'Delete' : failed || j.status === 'uploading' ? 'Delete' : 'Cancel and delete'}</button></div>`;
  $('again')?.addEventListener('click', () => $('new-btn').click());
  $('del').addEventListener('click', () => askDelete(j));
}

async function wireReady(j) {
  const stage = $('stage');
  $('del').addEventListener('click', () => askDelete(j));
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
    const { mountViewer } = await import('./viewer.js');
    viewer = await mountViewer(stage, {
      sogUrl: `/api/jobs/${j.id}/splat.sog`, viewUrl: `/api/jobs/${j.id}/view.json`,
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
route();
refreshMac();
setInterval(() => { if (!document.hidden) { refreshMac(); if (document.body.dataset.view === 'home') refreshRows(); } }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshMac(); route(); } });
