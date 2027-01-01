// Local imports carry ?v=2, which the deploy script (scripts/deploy-lab.mjs) swaps for the commit: splatify.net's Cloudflare
// zone caches scripts in browsers for 4 hours whatever the site's headers say, so each deploy needs new URLs.
import './move-first.js?v=2'; // first: the move from splattle.com (js/move.js)
import { visit, count as tally } from './visit.js?v=1'; // not `count`: start() has its own, and calling that ended every scan as it was sent (2026-12-14)
import { ask, unsaved } from './ask.js?v=1';
import { openSheet, closeSheet, openFrom, settleIn, flip, cue, roll, anim, fullScreen, fold } from './motion.js?v=9';
import { startWake, hold, awake, awakeWhy } from './wake.js?v=5';
import { initAccount, push as pushAccount, removed as removedFromAccount, savedAgain, syncCard, accountUser } from './account.js?v=15';
import { queueUpload, runUploads, isPending, accountVideos, fetchVideo } from './videos.js?v=1';
import { openVideo, videoFrames, pickSharpFrames, LIMITS, ROOM_FRAMES } from './frames.js?v=21';
import { cameraSupported, openCamera } from './capture.js?v=11';
import { canAsk, askNotes, showProgress, endProgress, tellDone } from './done.js?v=1';
import { runs, canTrainHere, makeSplat, PHONE, VERSIONS, DEFAULT_VERSION, phoneMinutes, computerMinutes, inAppBrowser } from './phone.js?v=267';

const $ = id => document.getElementById(id);
// Focus rings only while tabbing: opening a sheet or a page moves the focus by script, and the ring then showed seemingly at random (the owner, 2026-12-22)
document.documentElement.classList.add('no-ring');
addEventListener('keydown', e => { if (e.key === 'Tab') document.documentElement.classList.remove('no-ring'); }, true);
addEventListener('pointerdown', () => document.documentElement.classList.add('no-ring'), true);
document.querySelector('link[media="print"]')?.setAttribute('media', 'all'); // animations, not waited for by the first paint
addEventListener('error', e => { if (e.target.matches?.('img.thumb')) e.target.removeAttribute('src'); }, true); // a missing picture leaves its plain box
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ICON = {
  cube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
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
  const gone = opts.method === 'DELETE' && path.match(/^jobs\/([\w-]{22})$/)?.[1]; // a splat's delete key, told to the device that made it, proves it's theirs
  if (gone && localStorage.getItem(`splatlet.d.${gone}`)) opts = { ...opts, headers: { ...opts.headers, 'x-delete-key': localStorage.getItem(`splatlet.d.${gone}`) } };
  const r = await fetch(`/api/${path}`, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || `Something went wrong (${r.status}).`), { status: r.status });
  if (body.deleteKey && body.id) localStorage.setItem(`splatlet.d.${body.id}`, body.deleteKey);
  return body;
}

// ── My splats: ids live on this phone only ──
const KEY = 'splatlet.v1';
// Test mode (keeps a splat's frames on the server so it can be trained again with other settings): opening
// splatify once with #dev=<token> turns it on for this phone, #dev=off turns it off. The server checks the token.
const DEV_KEY = 'splatlet.dev';
{
  const m = location.hash.match(/^#dev=([\w-]+)$/);
  if (m) {
    if (m[1] === 'off') localStorage.removeItem(DEV_KEY); else localStorage.setItem(DEV_KEY, m[1]);
    history.replaceState(null, '', location.pathname);
    addEventListener('load', () => toast(m[1] === 'off' ? 'Test mode off' : 'Test mode on: frames are kept'));
  }
}
// Sample mode (js/sample.js): opening splatify once with #sample=<key> makes this phone also send each video it makes a
// splat of, whole, to the developer's test set; #sample=off stops it. The server checks the key.
const SAMPLE_KEY = 'splatlet.sample';
{
  const m = location.hash.match(/^#sample=([\w-]+)$/);
  if (m) {
    if (m[1] === 'off') localStorage.removeItem(SAMPLE_KEY); else localStorage.setItem(SAMPLE_KEY, m[1]);
    history.replaceState(null, '', location.pathname);
    addEventListener('load', () => toast(m[1] === 'off' ? 'Sample mode off' : 'Sample mode on: each video you make a splat of is also sent whole for testing'));
  }
}
// Which camera solve this phone uses (js/phone.js): #solver=colmap or #solver=splatjs, #solver=off for the default.
{
  const m = location.hash.match(/^#solver=(colmap|splatjs|off)$/);
  if (m) {
    if (m[1] === 'off') localStorage.removeItem('splatlet.solver'); else localStorage.setItem('splatlet.solver', m[1]);
    history.replaceState(null, '', location.pathname);
    addEventListener('load', () => toast(m[1] === 'off' ? 'Camera solve: the default' : `Camera solve: ${m[1] === 'colmap' ? 'COLMAP' : 'Splat.js'}`));
  }
}
// Each video is kept on this device (the browser's private file storage) until its splat is ready, so Try again can make
// it again from the same video in one tap. At most three are kept; a ready splat's goes at once.
const videoDir = () => navigator.storage?.getDirectory?.().then(r => r.getDirectoryHandle('videos', { create: true }));
async function keepVideo(id, file) {
  try {
    const d = await videoDir(); if (!d) return;
    const w = await (await d.getFileHandle(id, { create: true })).createWritable(); await w.write(file); await w.close();
    localStorage.setItem(`splatlet.video.${id}`, JSON.stringify({ name: file.name, type: file.type, at: Date.now() }));
    const kept = Object.keys(localStorage).filter(k => k.startsWith('splatlet.video.')).map(k => ({ id: k.slice(15), at: JSON.parse(localStorage.getItem(k)).at })).sort((a, b) => b.at - a.at);
    for (const old of kept.slice(3).filter(k => !isPending(k.id))) dropVideo(old.id); // a copy still going to your account stays
  } catch {} // no room or no private storage: Try again picks a video instead
}
async function keptVideo(id) {
  try { const meta = JSON.parse(localStorage.getItem(`splatlet.video.${id}`) || 'null'); if (!meta) return null; const f = await (await (await videoDir()).getFileHandle(id)).getFile(); return new File([f], meta.name, { type: meta.type }); } catch { return null; }
}
function dropVideo(id) { localStorage.removeItem(`splatlet.video.${id}`); videoDir()?.then(d => d.removeEntry(id)).catch(() => {}); }
const mine = () => JSON.parse(localStorage.getItem(KEY) || '[]');
const saveMine = list => { localStorage.setItem(KEY, JSON.stringify(list)); pushAccount(); };
// Entries are splats made on this phone, or (saved: true) ones someone shared that were saved here: those can be
// removed from the list but never deleted from the server, and this phone never makes them.
const remember = job => { const old = mine().find(j => j.id === job.id), v = old ? old.v : job.saved ? savedAgain(job.id) : undefined; saveMine([{ id: job.id, name: job.name, createdAt: job.createdAt, status: job.status, saved: job.saved ?? old?.saved, ...(v ? { v } : {}), ...(job.renderQueue || old?.renderQueue ? { renderQueue: true, prefer: 'link' } : {}) }, ...mine().filter(j => j.id !== job.id)]); };
const entry = id => mine().find(j => j.id === id);
const isSaved = id => !!entry(id)?.saved;
// Deleted with no signal: off the list at once, and off the server when it can be reached again
const LATER = 'splatlet.deletes', later = () => JSON.parse(localStorage.getItem(LATER) || '[]');
const deleteLater = id => { localStorage.setItem(LATER, JSON.stringify([...later().filter(x => x.id !== id), { id, key: localStorage.getItem(`splatlet.d.${id}`) }])); };
async function sendDeletes() {
  for (const { id, key } of later()) {
    try { await api(`jobs/${id}`, { method: 'DELETE', headers: key ? { 'x-delete-key': key } : {} }); } catch (e) { if (!e.status || e.status >= 500 || e.status === 429) return; }
    localStorage.setItem(LATER, JSON.stringify(later().filter(x => x.id !== id)));
  }
}
addEventListener('online', sendDeletes); addEventListener('splatify-account', sendDeletes); setTimeout(sendDeletes, 3000);
const forget = id => { const v = entry(id)?.v; localStorage.removeItem(`splatlet.d.${id}`); localStorage.removeItem(`splatlet.dk.${id}`); saveMine(mine().filter(j => j.id !== id)); removedFromAccount(id, v); };
const final = s => s === 'ready' || s === 'failed';

// ── Words ──
const STAGES = [
  ['queued', 'Waiting to start'],
  ['cameras', 'Finding where each frame was taken'],
  ['training', 'Training the splat'],
  ['packing', 'Packing it to view on a phone'],
  ['ready', 'Ready to spin'],
];
const stageIndex = s => ({ upload: -1, queued: 0, download: 1, cameras: 1, training: 2, packing: 3, ready: 4 }[s] ?? 0);
const DEVICE = PHONE ? 'phone' : 'computer';
// The splat version (stamp, chisel; forge until 2026-12-05; v1, v2fast and v2 before 2026-11-30: see VERSIONS in phone.js and PRESETS in mac/pipeline.mjs). Remembered between visits.
const VERSION_KEY = 'splatlet.version';
// forge went 2026-12-05 (phone.js): a saved forge is chisel now
const chosenVersion = () => { const v = localStorage.getItem(VERSION_KEY), n = { v1: 'stamp', v2fast: 'chisel', v2: 'chisel', forge: 'chisel' }[v] || v; return VERSIONS[n] ? n : DEFAULT_VERSION; };
function statusLine(j) {
  if (j.status === 'uploading') return ['Not sent yet', ''];
  if (j.status === 'queued') return [j.renderQueue && waitsForLink(j) ? 'In your render queue' : waitsForLink(j) ? 'Waiting for your other device' : `Starting on this ${DEVICE}`, 'working'];
  if (j.status === 'processing') return [`${STAGES[stageIndex(j.stage)]?.[1] || 'Working'} · ${Math.round((j.progress || 0) * 100)}%`, 'working'];
  if (j.status === 'ready') return ['Ready', 'ready'];
  if (j.status === 'failed') return ["Didn't work", 'failed'];
  return [j.status, ''];
}
const mins = s => (s < 90 ? 'Under 2 minutes' : `About ${Math.round(s / 60)} minutes`);
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  const say = (n, what) => `${n} ${what}${n === 1 ? '' : 's'} ago`;
  return m < 2 ? 'just now' : m < 60 ? say(m, 'minute') : m < 1440 ? say(Math.round(m / 60), 'hour') : say(Math.round(m / 1440), 'day');
}

// ── Where splats are made ──
// On the device that filmed it ('here': its browser has WebGPU), or on another device of the owner's that opens the
// splat's link ('link'), e.g. a computer, for more detail. Splatify's own Mac isn't part of it for users (2026-12-01):
// it only takes test-mode jobs that ask for it. A splat being made can still move with the handoff link (#/make/).
const WHERE_KEY = 'splatlet.where', intentKey = id => `splatlet.w.${id}`;
// A computer only ever makes its own splats (its GPU is the better one). A phone chooses, and photo sets always go to
// another device from a phone: dozens of full photos need more memory than a phone browser gets.
// 'queue': the render queue, signed in only (sent now, made later on a computer signed in to the same account)
const chosenWhere = () => { const w = localStorage.getItem(WHERE_KEY); if (PHONE && w === 'queue' && accountUser()) return 'queue'; return !PHONE || (here && w !== 'link') ? 'here' : 'link'; };
const photosOnPhone = j => PHONE && j.kind === 'photos';
// A splat sent to wait for its link, and not one this device was asked to make (see "Make it here instead").
const waitsForLink = j => j.prefer === 'link' && j.status === 'queued' && localStorage.getItem(intentKey(j.id)) !== 'here' && !claimNow.has(j.id);
const claimNow = new Set(); // splats this device was just asked to make (a handoff link, or "make it here instead")
function paintMac() {
  const icon = $('mac-note').querySelector('.mac-icon');
  if (here) {
    document.body.dataset.mac = running ? 'busy' : 'on';
    $('mac-pill').hidden = !running; // shown only while this device is making one (the "makes your splats" blurb removed, 2026-12-06)
    $('mac-pill-text').textContent = `Making one on this ${DEVICE}`;
    $('mac-note-title').textContent = `Made right here on your ${DEVICE}`;
    icon.innerHTML = PHONE ? '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>' : '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>'; // the device that makes it
    $('mac-note-text').textContent = PHONE
      ? `Your phone works out where each frame was taken and trains the splat itself, in about ten minutes. Keep splatify open with the screen on while it does. If it gets closed, it carries on next time you open splatify. For more detail, choose Another device when you send it and open the link on a computer.`
      : `Your computer works out where each frame was taken and trains the splat itself. Keep splatify open while it does. If it gets closed, it carries on next time you open splatify.`;
    $('lede').textContent = `Walk slowly around a person, a thing or a whole room and pick the video. This ${DEVICE} trains the 3D scan itself, a Gaussian splat, right in the browser: not in the cloud.`;
    return;
  }
  document.body.dataset.mac = 'on';
  $('mac-pill').hidden = true;
  $('mac-note-title').textContent = 'Made on another device';
  icon.innerHTML = '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>';
  $('mac-note-text').textContent = "This browser can't make splats itself. Send your video from here, then open the link you get on a computer with Chrome or Edge (or a recent iPhone): that device makes it.";
}

// ── Making splats on this device ──
// `here`: this browser has WebGPU, so it can make splats itself (phone.js).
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
    id: job.id, token, count: job.frames, frames, version: job.method, kind: job.kind, isolate: !!job.isolate, room: !!job.room, tries: job.phoneTries || 1,
    onState: s => { const now = performance.now(); if (now - painted > 400 || s.stage === 'ready') { painted = now; paintLive(job.id, s); showProgress(s.progress || 0, job.name); } },
  });
  paintMac();
  claimNow.delete(job.id);
  const r = running;
  return r.promise.then(() => { tally('made'); toast(`${job.name} is ready`); tellDone(`${job.name} is ready`, `#/s/${job.id}`); })
    .catch(e => {
      tried.add(job.id);
      if (e.name !== 'AbortError') tellDone(`${job.name} stopped`, `#/s/${job.id}`); else endProgress();
      if (e.name !== 'AbortError') { console.warn('making the splat failed', e); toast(r.state.error ? `${job.name} didn't work` : `${job.name} stopped. It'll try again next time.`); }
      else if (r.movedAway) toast(`${job.name} is being made on another device now`);
    })
    .finally(() => {
      localStorage.removeItem(tokenKey(job.id));
      running = null; paintMac();
      statusCache.delete(job.id); if (!queueRun) refreshQueue();
      if (shownId === job.id) { $('splat').dataset.state = ''; showSplat(job.id); }
      else if (document.body.dataset.view === 'home') refreshRows();
      setTimeout(runPending, 1500);
    });
}
async function runPending() {
  if (!here || running || claiming || sending || queueRun) return;
  claiming = true;
  try {
    for (const j of [...mine()].reverse()) { // oldest first
      if (final(j.status) || tried.has(j.id) || j.saved) continue; // someone else's splat: not this phone's to make
      const f = await api(`jobs/${j.id}`).catch(() => null);
      if (!f || f.prefer === 'mac' || waitsForLink(f) || photosOnPhone(f) || !(f.status === 'queued' || (f.status === 'processing' && f.worker === 'phone'))) continue;
      try {
        // a render-queue splat's key comes from your account's queue, not this device (it was sent from another one):
        // without it the claim was refused and its page sat at "Starting on this computer" (the user, 2026-12-07)
        let token = localStorage.getItem(tokenKey(j.id));
        if (f.status === 'processing' && !token) continue; // another of your devices is making it: its page has a button to move it here, it's never just taken
        if (!token && f.renderQueue) { if (!queueItems.some(q => q.id === j.id)) await refreshQueue(); token = queueItems.find(q => q.id === j.id)?.token; }
        const c = await api(`jobs/${j.id}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
        if (running || sending) return; // something else started meanwhile; this one goes stale and is picked up later
        remember({ ...j, status: c.status });
        makeHere(c, c.token);
        return;
      } catch (e) { if (e.status !== 409) tried.add(j.id); } // 409: another phone has it, or it just failed for good
    }
  } finally { claiming = false; }
}
// ── The render queue (2026-12-07) ──
// Videos sent to your account from another device (a phone), listed here with a tick each; Make selected claims and
// makes them one after another on this device, each straight after the one before (makeHere). Accounts only.
let queueRun = null, queueItems = [];
const QSTATE = { queued: 'Waiting', processing: 'Being made', uploading: 'Still sending' };
async function refreshQueue() {
  const card = $('rq-card');
  if (!accountUser()) { card.hidden = true; return; }
  const r = await fetch('/api/queue').then(x => (x.ok ? x.json() : null)).catch(() => null);
  if (!r) return;
  queueItems = r.jobs;
  let added = 0; for (const j of queueItems) if (!entry(j.id)) { remember(j); added++; } // on your dashboard too, from any device
  if (added && document.body.dataset.view === 'home') renderHome();
  paintQueue();
}
function paintQueue() {
  const card = $('rq-card'), list = $('rq-list'), was = new Set([...list.querySelectorAll('input:checked')].map(i => i.value)), first = !list.children.length;
  card.hidden = !accountUser(); // always there once signed in, so it can be found before anything is in it
  if (card.hidden) return;
  card.classList.toggle('rq-empty', !queueItems.length);
  const waiting = queueItems.filter(j => j.status === 'queued');
  $('rq-text').textContent = queueRun ? `Making ${Math.min(queueRun.done + 1, queueRun.ids.length)} of ${queueRun.ids.length}. Keep this page open.`
    : !queueItems.length ? (PHONE ? 'Nothing queued. When you send a video, choose Render queue under How it’s made, then make them all later on a computer signed in here.' : 'Nothing queued yet. On your phone, send a video with Render queue chosen under How it’s made: it shows up here to make.')
    : !here ? 'Open splatify in Chrome or Edge on a computer to make these.' : waiting.length ? `${waiting.length} waiting. Each is made after the one before it.` : 'Nothing waiting.';
  const items = queueItems.map(j => `<li><label><input type="checkbox" value="${j.id}"${j.status !== 'queued' || queueRun || !here ? ' disabled' : ''}${(first || was.has(j.id)) && j.status === 'queued' ? ' checked' : ''}>
    <span class="rq-name">${esc(j.name)}</span><span class="rq-meta">${j.frames} frames · ${new Date(j.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${queueRun?.ids.includes(j.id) && running?.id === j.id ? 'Being made here' : QSTATE[j.status] || j.status}</span></label></li>`).join('');
  if (list._html !== items) { list.innerHTML = items; list._html = items; }
  const n = list.querySelectorAll('input:checked').length;
  $('rq-start').hidden = !queueItems.length;
  $('rq-start').disabled = !here || !!queueRun || !n; $('rq-start').textContent = queueRun ? 'Making…' : n ? `Make ${n === waiting.length && n > 1 ? `all ${n}` : n}` : 'Make selected';
}
$('rq-list').addEventListener('change', paintQueue);
$('rq-start').addEventListener('click', async () => {
  const ids = [...$('rq-list').querySelectorAll('input:checked')].map(i => i.value);
  if (!ids.length || queueRun || !here) return;
  if (running) return toast('This device is making another splat. The queue starts once it is done.');
  queueRun = { ids, done: 0 }; paintQueue();
  let made = 0;
  for (const id of ids) {
    const j = queueItems.find(x => x.id === id);
    try {
      const c = await api(`jobs/${id}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: j.token }) });
      remember({ ...j, status: c.status }); claimNow.add(id); paintQueue();
      await makeHere(c, c.token); // the whole pipeline; the next one starts when this one is done
      if ((await api(`jobs/${id}`).catch(() => null))?.status === 'ready') made++;
    } catch (e) { toast(`${j.name} couldn't start: ${e.message}`); }
    queueRun.done++; await refreshQueue();
  }
  queueRun = null; await refreshQueue(); paintQueue();
  toast(`Render queue done: ${made} of ${ids.length} made. They're in your splats.`);
  if (document.body.dataset.view === 'home') renderHome();
  runPending();
});
addEventListener('splatify-account', () => { refreshQueue(); if (sheet.open) paintVersions(); });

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
  if (location.hash.startsWith('#/s/')) location.hash = '#/';
});

// ── Home ──
const statusCache = new Map();
// A test run's score (2026-12-21, the owner's ask): how closely it renders the frames held out of its training, in dB, higher
// is better; only runs that held frames out have one (scripts/dev/benchrun.mjs, setscore.py). Splats made in the app have none.
const scoreTag = j => (j.score?.db ? ` · <span class="score" title="Test score: how closely it matches ${j.score.frames || ''} video frames it wasn't trained on (higher is better)">${j.score.db.toFixed(1)} dB</span>` : '');
function rowHtml(j) {
  const [text, cls] = statusLine(statusCache.get(j.id) || j);
  return `<li data-key="${j.id}"><a class="row-link" href="#/s/${j.id}" data-id="${j.id}">
    <input type="checkbox" class="pick" tabindex="-1" aria-hidden="true"${picked.has(j.id) ? ' checked' : ''}>
    <img class="thumb" src="/api/jobs/${j.id}/pic.jpg" alt="" loading="lazy">
    <span class="row-text"><strong>${esc(j.name)}</strong><span class="status ${cls}">${esc(text)}${j.saved ? ' · saved' : ''}${scoreTag(statusCache.get(j.id) || j)}</span></span>${ICON.chev}</a></li>`;
}
// Your splats by day, newest first, each day a folding section: the newest open, the rest folded until opened
// (what you open or fold is remembered per day).
const FOLDS = 'splatlet.days';
const folds = () => { try { return JSON.parse(localStorage.getItem(FOLDS) || '{}'); } catch { return {}; } };
const dayKey = t => (t ? new Date(t).toDateString() : 'Earlier');
function dayLabel(key) {
  if (key === 'Earlier') return key;
  const d = new Date(key), today = new Date(new Date().toDateString()), ago = Math.round((today - d) / 864e5);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
}
function dayGroups(list) {
  const groups = [];
  for (const j of [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))) {
    const k = dayKey(j.createdAt); let g = groups.at(-1);
    if (!g || g.k !== k) groups.push(g = { k, items: [] });
    g.items.push(j);
  }
  return groups;
}
function dayHtml(g) {
  const f = folds(), todayKey = dayKey(Date.now()), open = query() ? true : g.k in f ? f[g.k] : g.k === todayKey; // all days collapsed by default except today
  return `<li class="day" data-key="day ${esc(g.k)}"><details data-day="${esc(g.k)}" data-was="${open}"${open ? ' open' : ''}>
    <summary><h3 class="day-name">${esc(dayLabel(g.k))}</h3><span class="day-count">${g.items.length}</span>${ICON.chev}</summary>
    <ul class="day-rows">${g.items.map(rowHtml).join('')}</ul></details></li>`;
}
$('rows').addEventListener('toggle', e => {
  const d = e.target.closest?.('details[data-day]'); if (!d) return;
  if (d.dataset.was === String(d.open)) return; // just drawn this way (a new <details open> fires toggle too), not opened by hand
  d.dataset.was = String(d.open);
  localStorage.setItem(FOLDS, JSON.stringify({ ...folds(), [d.dataset.day]: d.open }));
}, true);
// both grow and shrink instead of jumping (motion.js fold)
$('rows').addEventListener('click', e => { const s = e.target.closest('details[data-day] > summary'); if (s) fold(s.parentElement, e); });
for (const id of ['tips-fold', 'how-made']) $(id)?.querySelector(':scope > summary').addEventListener('click', e => fold(e.currentTarget.parentElement, e));
// Search by name, and Select for deleting several at once (the audit, 2026-12-06: 221 splats and no way through them).
const query = () => $('find').value.trim().toLowerCase();
const picked = new Set();
// The list is asked for every 15 s. Nothing changed: it's left alone. The same splats with new words (a run moving on):
// only those rows. Redrawing it all made it blink, pictures and unfolding included (the user, 2026-12-12).
let drawn = { ids: '', rows: new Map() };
function drawRows(rows, html, list) {
  const ids = `${html.startsWith('<li class="day"><ul') ? 'skeleton' : ''}${query()}|${list.map(j => `${j.id} ${dayKey(j.createdAt)}`).join()}`, now = new Map(list.map(j => [j.id, rowHtml(j).replace(' checked>', '>')]));
  if (ids === drawn.ids && rows.children.length) {
    for (const [id, h] of now) if (h !== drawn.rows.get(id)) { const li = rows.querySelector(`li[data-key="${id}"]`); if (li) li.outerHTML = rowHtml(list.find(j => j.id === id)); }
  } else flip(rows.children, () => { rows.innerHTML = html; }, { targets: rows.children });
  drawn = { ids, rows: now };
}
function renderHome(animate) {
  mainHeading();
  const all = mine(), q = query(), list = q ? all.filter(j => (j.name || '').toLowerCase().includes(q)) : all;
  document.body.classList.toggle('has-splats', all.length > 0);
  $('list-head').hidden = !all.length;
  $('find').hidden = all.length < 6; // a short list needs neither
  $('select-btn').hidden = all.length < 6 || document.body.classList.contains('selecting');
  $('find-none').hidden = !q || list.length > 0;
  $('find-none').textContent = `No splats called “${$('find').value.trim()}”.`;
  syncCard(all.length);
  const rows = $('rows');
  const skeletonRows = !all.length && !accountUser() && localStorage.getItem('splatlet.account')
    ? `<li class="day"><ul class="day-rows">${Array(3).fill('<li class="skel-row"><span class="skeleton skel-thumb"></span><span class="skel-lines"><span class="skeleton skel-line"></span><span class="skeleton skel-line short"></span></span></li>').join('')}</ul></li>`
    : '';
  drawRows(rows, skeletonRows || dayGroups(list).map(dayHtml).join(''), list);
  if (animate) settleIn([...$('home').children].filter(e => !e.hidden));
}
$('find').addEventListener('input', () => renderHome());
function paintPicked() {
  const n = picked.size;
  $('select-count').textContent = n ? `${n} selected` : 'Select splats';
  $('select-del').disabled = !n; $('select-del').textContent = n ? `Delete ${n}` : 'Delete';
}
function selecting(on) {
  // the list glides to where it goes (the search field leaves): it jumped 36 px in one frame (audit, 2026-12-15)
  flip($('rows'), () => { document.body.classList.toggle('selecting', on); $('select-bar').hidden = !on; $('select-btn').hidden = on || mine().length < 6; }, { absolute: false, duration: 0.28, ease: 'power2.out' });
  if (on) {
    anim(document.querySelectorAll('#rows .pick'), { x: -20, opacity: 0, scale: 0.6 }, { x: 0, opacity: 1, scale: 1, duration: 0.3, stagger: 0.02, ease: 'back.out(1.6)' });
    anim($('select-bar'), { x: 16, opacity: 0 }, { x: 0, opacity: 1, duration: 0.32 });
  } else {
    picked.clear(); for (const c of document.querySelectorAll('#rows .pick')) c.checked = false;
  }
  paintPicked();
}
$('select-btn').addEventListener('click', () => selecting(true));
$('select-cancel').addEventListener('click', () => selecting(false));
$('rows').addEventListener('click', e => {
  const a = e.target.closest('a.row-link'); if (!a || !document.body.classList.contains('selecting')) return;
  e.preventDefault();
  const id = a.dataset.id, box = a.querySelector('.pick');
  if (picked.has(id)) picked.delete(id); else picked.add(id);
  box.checked = picked.has(id); a.setAttribute('aria-pressed', String(box.checked));
  anim(box, { scale: 0.65 }, { scale: 1, duration: 0.25, ease: 'back.out(2)' });
  paintPicked();
});
$('select-del').addEventListener('click', () => askDelete(mine().filter(j => picked.has(j.id))));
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
// Times shown follow where it'll be made: this phone's own speed (an iPhone's, until it has made splats of its own), or
// a recent computer's for Another device (computerMinutes in phone.js).
const NOTES = {
  phone: { stamp: 'Quickest, and the safest on older iPhones.', chisel: 'Trained at a larger size: finer detail.' },
  computer: { stamp: 'Quickest.', chisel: 'Trained at a larger size: finer detail.' },
};
function paintVersions() {
  const where = chosenWhere(), onPhone = where === 'here' && PHONE, v = chosenVersion();
  // a room against a person: on a computer a whole floor took 55 minutes at 20,000 steps and trains three times as long since 2026-12-21; phones as before
  const roomOn = phone => (isRoom() ? (phone ? 1.6 : 4.5) : 1), roomFactor = roomOn(onPhone);
  const minutes = k => Math.round((onPhone ? phoneMinutes(k) : computerMinutes(k)) * roomFactor);
  const hereOpt = document.querySelector('input[name=where][value=here]');
  hereOpt.disabled = !here;
  $('where').hidden = !PHONE; // a computer makes its own
  $('no-gpu').hidden = PHONE || here;
  document.querySelectorAll('#pick .actions button, #pick .actions input').forEach(b => { b.disabled = !PHONE && !here; });
  $('where-here-title').textContent = `This ${DEVICE}`;
  $('where-here-note').textContent = !here ? (inAppBrowser ? `${inAppBrowser}'s built-in browser can't make splats. Open splatify in Safari or Chrome to make them on this phone.` : "This browser can't make splats itself (it needs WebGPU).")
    : PHONE ? "Nothing leaves your phone but the frames. The catch: less detail than a computer. Keep splatify open with the screen on while it works: it gets warm and uses battery."
    : 'Keep splatify open while it works.';
  $('where-here-eta').textContent = here ? `${Math.round((PHONE ? phoneMinutes(v) : computerMinutes(v)) * roomOn(PHONE))} min` : '';
  $('where-link-eta').textContent = `${Math.round(computerMinutes(v) * roomOn(false))} min`;
  document.querySelector(`input[name=where][value=${where}]`).checked = true;
  $('phone-catch').hidden = !(onPhone && here); // the phone's downsides, next to the buttons (the user, 2026-12-06), and the way out of them
  // folded, as most people never change it: what will happen, in a few words
  $('how-made-sum').textContent = where === 'queue' ? 'Render queue' : where === 'link' ? 'On another device' : here ? `On this ${DEVICE}, about ${minutes(v)} min` : '';
  // the render queue is for accounts (the user, 2026-12-07: a reason to sign in)
  const qIn = document.querySelector('input[name=where][value=queue]'); qIn.disabled = !accountUser();
  $('where-queue-note').textContent = accountUser() ? 'Send it now and make it later on a computer signed in to your account. Queue up several, then start them all there.'
    : 'For accounts: queue up videos here, then make them all on a computer.';
  // its Sign in sits under the option, not inside its label: there it made the whole option one long control, and a tap near it chose the option (audit, 2026-12-15)
  let si = $('where-queue-signin'); const opt = $('where-queue-note').closest('label');
  if (!si && opt) { si = Object.assign(document.createElement('button'), { type: 'button', className: 'linkish where-signin', id: 'where-queue-signin', textContent: 'Sign in to use the render queue' }); si.addEventListener('click', () => $('account-btn').click()); opt.after(si); }
  if (si) si.hidden = !!accountUser();
  $('versions-where').textContent = onPhone ? 'times on this phone' : PHONE ? 'times on a recent computer' : 'times on a recent computer like this one';
  for (const el of document.querySelectorAll('[data-eta]')) el.textContent = `About ${minutes(el.dataset.eta)} min`;
  for (const el of document.querySelectorAll('[data-note]')) el.textContent = NOTES[onPhone ? 'phone' : 'computer'][el.dataset.note];
  document.querySelector(`input[name=version][value=${v}]`).checked = true;
}
// What's being filmed: a thing (or a person), walked round in three laps, or a room, filmed from its edge facing in. A
// room hides "Isolate the object" (there's no one object), swaps in its own tips, coaches its own laps in the camera, and
// its 3D models default to the whole scene. Rooms are remembered by id on this device (splatlet.rooms).
const WHAT_KEY = 'splatlet.what', ROOMS_KEY = 'splatlet.rooms';
const isRoom = () => document.querySelector('input[name=what]:checked')?.value === 'room';
const roomIds = () => { try { return JSON.parse(localStorage.getItem(ROOMS_KEY) || '[]'); } catch { return []; } };
const paintWhat = () => { sheet.dataset.what = isRoom() ? 'room' : 'thing'; $('isolate-row').hidden = isRoom(); paintVersions(); };
{ const w = localStorage.getItem(WHAT_KEY) === 'room' ? 'room' : 'thing'; document.querySelector(`input[name=what][value=${w}]`).checked = true; }
document.querySelectorAll('input[name=what]').forEach(r => r.addEventListener('change', () => { localStorage.setItem(WHAT_KEY, r.value); paintWhat(); if (isRoom() && !roomIds().length) $('tips-fold').open = true; })); // a first room: the tour only showed how to film a person
paintWhat();
$('isolate').checked = localStorage.getItem('splatlet.isolate') === '1';
$('isolate').addEventListener('change', e => localStorage.setItem('splatlet.isolate', e.target.checked ? '1' : '0'));
document.querySelectorAll('input[name=where]').forEach(r => r.addEventListener('change', () => { localStorage.setItem(WHERE_KEY, r.value); paintVersions(); }));
$('use-computer').addEventListener('click', () => { localStorage.setItem(WHERE_KEY, 'link'); paintVersions(); toast('You’ll get a link to open on a computer'); });
document.querySelectorAll('input[name=version]').forEach(r => r.addEventListener('change', () => { localStorage.setItem(VERSION_KEY, r.value); paintVersions(); }));
$('hero-new').addEventListener('click', () => $('new-btn').click()); // the dashboard's own New splat (wide screens hide the dock)
// Wide screens: once the rail's New splat has scrolled away, the floating one comes back (css: .hero-off)
new IntersectionObserver(([e]) => document.body.classList.toggle('hero-off', !e.isIntersecting)).observe($('hero-new'));
// with splats the hero (and its h1) is hidden: then "Your splats" is the page's main heading
const mainHeading = () => { const h = !!mine().length; $('list-title').setAttribute('aria-level', h ? '1' : '2'); };
$('new-btn').addEventListener('click', () => newScan()); $('how-open').addEventListener('click', () => showGuide());
function openNew() {
  paintVersions();
  canTrainHere().then(v => { here = v; paintVersions(); }); // the WebGPU check may still be running if New splat is tapped right away
  $('pick').hidden = false; $('send').hidden = true; $('send-error').hidden = true;
  $('name').placeholder = `Splat ${nextNumber()}`;
  $('how-made').open = false;
  $('tips-fold').open = mine().length < 3 && !localStorage.getItem('splatlet.guide'); // not again right after the tour; the tips first for a newcomer; folded once there are splats, so the buttons are in reach
  openSheet(sheet);
}
sheet.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === sheet) cancelOrClose(); });
sheet.addEventListener('cancel', e => { e.preventDefault(); cancelOrClose(); });
async function cancelOrClose() {
  if (sending && await ask({ title: 'Stop sending?', text: 'The frames sent so far are thrown away.', buttons: [['stay', 'Keep sending', 'primary'], ['stop', 'Stop', 'danger']] }) !== 'stop') return;
  sending?.abort(); closeSheet(sheet);
}
$('send-cancel').addEventListener('click', cancelOrClose);
// The in-app camera where the browser can film (live advice, 60 fps); the phone's own camera app otherwise.
if (cameraSupported()) { $('cam-btn').hidden = false; $('record-label').hidden = true; }
// A computer's webcam can't walk round anything: choosing a video comes first there, the webcam second.
if (!PHONE) { $('cam-btn').classList.remove('primary'); $('library-label').classList.add('primary'); $('library-label').parentElement.prepend($('library-label')); }
$('ios-tip').hidden = !/iPhone|iPad|iPod/.test(navigator.userAgent);
// "Splat N" counts on from the highest one there is, so a delete doesn't bring back a name already in the list
// ── Videos kept with your account (js/videos.js, 2026-12-07) ──
const KEEPV = 'splatlet.keepvideos', keepVideos = () => localStorage.getItem(KEEPV) !== '0';
let remakeOf = null; // the kept video the next send makes a splat from again
function uploads() {
  if (!accountUser()) return;
  runUploads({ getFile: keptVideo, canRun: () => !sending, onState: s => {
    if (s.done) { toast(`${s.name}: its video is saved to your account, for remakes`); if (shownId === s.job) { $('splat').dataset.state = ''; showSplat(s.job); } }
    const el = $('video-state'); if (el && shownId === s.job) el.textContent = s.done ? 'Video saved to your account' : s.size ? `Saving the video to your account… ${Math.round(100 * s.sent / s.size)}%` : '';
  } });
}
addEventListener('online', uploads);
// The Remake button on a splat made from a video your account keeps: the video comes back down and is made again with
// this device's current choices (version, where), as a new splat beside this one.
function remakeButton(j) {
  if (!accountUser() || isSaved(j.id)) return '';
  if (j.video) return `<div class="tools"><button class="btn big wide" id="remake" data-vid="${esc(j.video)}">${ICON.redo}Remake from the video</button></div><p class="fine" id="video-state">Its video is kept with your account, so it can be made again with the latest version.</p>`;
  if (isPending(j.id)) return '<p class="fine" id="video-state">Saving the video to your account…</p>';
  return '';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('#remake'); if (!b || sending) return;
  const j = statusCache.get(shownId) || entry(shownId) || {}, label = b.innerHTML; b.disabled = true;
  try {
    const file = await fetchVideo(b.dataset.vid, `${j.name || 'video'}.mp4`, p => { b.textContent = `Getting the video… ${Math.round(100 * p)}%`; });
    remakeOf = b.dataset.vid;
    openNew(); $('name').value = `${j.name || 'Splat'} (remake)`;
    start([file]);
  } catch (err) { toast(`The video couldn't be fetched: ${err.message}`); remakeOf = null; }
  finally { b.disabled = false; b.innerHTML = label; }
});
// Your account's kept videos, in the account sheet: the switch and how much is kept
async function paintKept() {
  const box = $('acct-keep'); if (!box) return;
  box.hidden = !accountUser(); if (!accountUser()) return;
  $('acct-keepv').checked = keepVideos();
  const r = await accountVideos().catch(() => null);
  $('acct-keep-note').textContent = r ? `${r.videos.filter(v => v.status === 'kept').length} kept, ${(r.total / 1e9).toFixed(1)} of ${Math.round(r.cap / 1e9)} GB; the oldest go first when it's full. Each goes when its splats are deleted.` : '';
}
$('acct-keepv').addEventListener('change', e => { localStorage.setItem(KEEPV, e.target.checked ? '1' : '0'); if (e.target.checked) uploads(); });
$('account-btn').addEventListener('click', paintKept);
addEventListener('splatify-account', () => { paintKept(); uploads(); });

// A send the page didn't live to finish (see start): said once, its half-sent splat deleted
const SEND_KEY = 'splatlet.sending';
// The page sending holds this lock, which goes with it: splatify opened in a second tab took the first one's send for a lost one, and deleted it
const SENDING = 'splatlet.sending', sendLock = () => { let free = () => {}; navigator.locks?.request(SENDING, () => new Promise(r => { free = r; })).catch(() => {}); return () => free(); };
async function unfinishedSend() {
  if (navigator.locks && !(await navigator.locks.request(SENDING, { ifAvailable: true }, l => !!l).catch(() => true))) return;
  let m = null; try { m = JSON.parse(localStorage.getItem(SEND_KEY) || 'null'); } catch {}
  localStorage.removeItem(SEND_KEY);
  if (!m || Date.now() - m.at > 86400000) return;
  console.warn('a send did not finish', m);
  if (m.id) api(`jobs/${m.id}`).then(j => { if (j.status === 'uploading') api(`jobs/${m.id}`, { method: 'DELETE' }).catch(() => {}); }).catch(() => {});
  const big = m.width && m.height ? ` (${m.width}×${m.height}, ${m.seconds} s)` : '';
  showNotice(`“${m.name}” didn’t finish sending${m.stage === 'sending' ? ` (${m.frames} frames)` : ''}: the page reloaded while it was ${m.stage === 'sending' ? 'uploading' : 'reading the video'}${big}. Phones reload a page that runs out of memory. Try again with splatify open the whole time; if it happens again, film at 1080p or trim the video shorter.`);
}
const nextNumber = () => 1 + Math.max(0, ...mine().map(j => +(/^Splat (\d+)$/.exec(j.name || '')?.[1] || 0)));
$('cam-btn').addEventListener('click', () => openCamera({ onUse: file => start([file]), room: isRoom() }));
for (const id of ['record', 'library']) $(id).addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) start(files); });

async function start(files) {
  const err = $('send-error'), label = $('send-label'), meter = $('send-meter'), film = $('film');
  const name = $('name').value.trim() || $('name').placeholder;
  const video = files.find(f => f.type.startsWith('video/'));
  const sampleKey = localStorage.getItem(SAMPLE_KEY);
  if (sampleKey && video) { // sent alongside, whole: the splat goes on as usual whether or not this finishes
    import('./sample.js?v=1').then(({ sendSample }) => sendSample(video, sampleKey, { note: `${name} · ${chosenVersion()} · ${PHONE ? 'phone' : 'computer'}` }))
      .then(() => toast('Test video sent'), e => toast(`The test video wasn't sent: ${e.message}`));
  }
  $('pick').hidden = true; $('send').hidden = false; err.hidden = true; film.innerHTML = ''; setMeter(meter, 0);
  $('send-cancel').textContent = 'Cancel';
  const ctrl = new AbortController(); sending = ctrl;
  // a send in progress, kept so a reload partway through (iOS reloads a tab that runs out of memory) is noticed next
  // time and said, not just a dashboard with nothing new on it (the user, 2026-12-07)
  const mark = (stage, extra = {}) => { try { localStorage.setItem(SEND_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(SEND_KEY) || '{}'), name, stage, at: Date.now(), ...extra })); } catch {} };
  localStorage.removeItem(SEND_KEY); mark('opening', { size: video?.size, type: video?.type });
  let job = null, wake = null; const unlock = sendLock();
  try {
    wake = hold(); // the screen stays on while sending (js/wake.js)
    if (!video) throw new Error('Choose a video. splatify makes splats from one video, not from photos.');
    let frames, count, opened, how;
    const version = chosenVersion();
    here = await canTrainHere(); // settled before choosing where (it's cached after the first check)
    const where = chosenWhere();
    if (!PHONE && !here) throw new Error("This browser can't make splats. Open splatify in Chrome or Edge on this computer.");
    label.textContent = 'Opening the video…';
    opened = await openVideo(video, isRoom()); // checks the length before the slower scan
    mark('picking', { seconds: Math.round(opened.duration), width: opened.video?.videoWidth, height: opened.video?.videoHeight });
    const seconds = opened.duration; opened.close(); opened = null;
    try {
      ({ count, frames, how } = await pickSharpFrames(video, e => {
        if (ctrl.signal.aborted) return;
        label.textContent = e.stage === 'scan' ? 'Finding the sharpest frames…' : `Keeping ${e.done} of ${e.total} frames`;
        setMeter(meter, 0.15 * (e.stage === 'scan' ? e.done / e.total : 1));
      }, PHONE ? 150 : (isRoom() ? ROOM_FRAMES : LIMITS.max), seconds, isRoom())); // phones 150 (240 kept all of them in memory and Safari killed the tab twice in a row, 2026-12-03); computers 240, rooms ROOM_FRAMES
    } catch (e) {
      if (e.message.startsWith('Only ')) throw e;
      // The sharp picker couldn't read this video here: fall back to evenly spaced frames.
      console.warn('sharp frame picker failed, using even frames', e);
      opened = await openVideo(video, isRoom());
      ({ count } = opened); frames = videoFrames(opened);
      how = `even, ${count} frames (sharp picker failed: ${e.message})`;
    }
    if (ctrl.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    job = await api('jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, kind: 'video', frames: count, pick: how, dev: localStorage.getItem(DEV_KEY) || undefined, prefer: where === 'here' ? 'phone' : 'link', queue: where === 'queue' || undefined, video: remakeOf || undefined, method: version, isolate: !isRoom() && $('isolate').checked || undefined, room: isRoom() || undefined }), signal: ctrl.signal });
    mark('sending', { id: job.id, frames: count, where });
    if (isRoom()) localStorage.setItem(ROOMS_KEY, JSON.stringify([...roomIds(), job.id].slice(-200)));

    // Read and send at the same time: up to 4 frames in flight while the next ones are cut.
    let read = 0, sent = 0, t0 = performance.now();
    const inflight = new Set();
    // Made here (unless this device is busy making another one): keep the frames, so they needn't come back down.
    const local = where === 'here' && !running, kept = local ? [] : null;
    const show = () => {
      const base = 0.15; // the first 15% of the bar is finding the sharp frames
      const p = base + (1 - base) * (read * 0.35 + sent * 0.65) / count;
      setMeter(meter, p);
      label.textContent = sent < count ? `Sending ${sent} of ${count} frames` : local ? 'Starting…' : 'Almost sent…';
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
    const done = await submit(job.id, local, ctrl.signal);
    remember({ ...job, status: done.status, prefer: done.prefer });
    tally('start');
    if (video) await keepVideo(job.id, video);
    // the video itself to your account, in the background (not for a remake: that one is kept already)
    if (video && !remakeOf && accountUser() && keepVideos()) { queueUpload(job.id, name); setTimeout(uploads, 500); }
    remakeOf = null;
    if (where === 'queue') { // in the render queue: back home to film the next one
      localStorage.removeItem(SEND_KEY); setMeter(meter, 1); sending = null; closeSheet(sheet); if (location.hash !== '#/') location.hash = '#/'; else renderHome(true);
      toast(`${name} is in your render queue. Start it on a computer signed in to your account.`); refreshQueue();
      return;
    }
    localStorage.removeItem(SEND_KEY);
    if (local && done.token) makeHere(done, done.token, kept);
    else if (done.token) { localStorage.setItem(tokenKey(job.id), done.token); localStorage.setItem(intentKey(job.id), where); } // its link's key, and whether this device makes it once free
    setMeter(meter, 1);
    label.textContent = 'Sent';
    sending = null;
    closeSheet(sheet);
    location.hash = `#/s/${job.id}`;
    if (!local) runPending();
  } catch (e) {
    sending = null; localStorage.removeItem(SEND_KEY); remakeOf = null;
    if (job) api(`jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
    if (e.name === 'AbortError') return;
    err.textContent = e.message; err.hidden = false;
    label.textContent = "That didn't send";
    $('send-cancel').textContent = 'Close';
    cue(err, 'headShake');
  } finally { wake?.(); unlock(); }
}
// The last word of a send, tried again when no answer comes: one dropped answer threw every frame away. The delete key gets back the token of an answer that was lost.
async function submit(id, local, signal) {
  for (let attempt = 0; ; attempt++) {
    try { return await api(`jobs/${id}/submit`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-delete-key': localStorage.getItem(`splatlet.d.${id}`) || '' }, body: JSON.stringify({ phone: local }), signal }); }
    catch (e) { if (e.name === 'AbortError' || (e.status && e.status < 500) || attempt >= 4) throw e; }
    await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
  }
}
async function putFrame(id, i, blob, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(`/api/jobs/${id}/frames/${i}`, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' }, signal });
      if (r.ok) return;
      if (r.status < 500 && r.status !== 429) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'A frame was refused.'), { refused: true });
    } catch (e) { if (e.refused) throw e; /* trying again won't help, and its reason was lost */ if (e.name === 'AbortError' || attempt >= 3) throw e.name === 'AbortError' ? e : new Error('The connection dropped while sending. Check your signal and try again.'); }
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
  if (shownId !== id) { viewer?.destroy(); viewer = null; page.innerHTML = ''; page.dataset.state = ''; } // a new splat draws from scratch (left 'ready', going from one ready splat to another showed a blank page)
  shownId = id;
  // a finished splat this device has seen is drawn at once from what it knows, and checked with the server after: the page waited
  // for the server with nothing on screen, then went black (audit, 2026-12-15)
  const known = mine().find(j => j.id === id);
  let early = false;
  if (known?.status === 'ready' && known.frames != null && known.format && !page.dataset.state) /* its file's kind too, or the viewer asks for the wrong one */ { renderSplat(page, known); if (fromRect !== undefined) openFrom(page, fromRect); early = true; }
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
    if (!e.status || e.status >= 500) return offline(page, id); // it said "Splat not found" when only the connection was gone
    viewer?.destroy(); viewer = null; page.dataset.state = '';
    page.innerHTML = `<div class="pass"><h1>Splat not found</h1><p class="muted">${esc(e.message)}</p><a class="btn big" href="#/">Back to your splats</a></div>`;
    return;
  }
  if (shownId !== id) return; // left meanwhile
  if (running?.id === id && job.status === 'processing') Object.assign(job, running.state, { status: 'processing' }); // this tab is ahead of the server
  if (mine().some(j => j.id === id)) remember({ ...job });
  paintMac();
  barTitle(job.name || 'Splat'); renderSplat(page, job);
  if (fromRect !== undefined && !early) openFrom(page, fromRect);
  clearTimeout(poll);
  if (!final(job.status) && job.status !== 'uploading') poll = setTimeout(() => location.hash === `#/s/${id}` && showSplat(id), job.status === 'processing' ? 4000 : 10000);
}

// No answer from the server: say so, count down and try again, at once when the connection is back
function offline(page, id) {
  viewer?.destroy(); viewer = null; page.dataset.state = 'offline'; clearTimeout(poll); let left = 5;
  page.innerHTML = '<div class="pass"><h1>Can’t reach splatify</h1><p class="muted" role="status">Your splat is safe. <span id="retry-in"></span></p><button class="btn big" type="button" id="retry-now">Try now</button></div>';
  const again = () => { clearTimeout(poll); removeEventListener('online', again); if (shownId === id && page.dataset.state === 'offline') { page.dataset.state = ''; showSplat(id); } };
  const tick = () => { if (shownId !== id || page.dataset.state !== 'offline') return removeEventListener('online', again); if (!left) return again(); $('retry-in').textContent = `Trying again in ${left--}…`; poll = setTimeout(tick, 1000); };
  addEventListener('online', again); $('retry-now').addEventListener('click', again); tick();
}

// Each splat's first picture, 24 pixels wide (about 700 bytes), kept on this device: shown at once behind the 3D view while it loads
const BLUR = 'splatlet.blur', blurs = () => { try { return JSON.parse(localStorage.getItem(BLUR) || '{}'); } catch { return {}; } };
function keepBlur(id, url) {
  const { [id]: _, ...rest } = blurs(); try { localStorage.setItem(BLUR, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-99), [id, url]]))); } catch {}
  const l = $('stage-loading'); if (l && shownId === id) { l.classList.remove('skeleton'); l.style.backgroundImage = `url(${url})`; }
}
function renderSplat(page, j) {
  const aura = $('aura-img');
  if (aura.dataset.id !== j.id) { // blurred once here, by drawing it tiny and letting it be stretched: Safari blurring it live (60 px) cost an iPhone most of a second each time it came back into view
    aura.classList.remove('on'); aura.dataset.id = j.id; const id = j.id, im = new Image();
    im.onload = () => { if (aura.dataset.id !== id) return; const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 24; c.height = Math.max(1, Math.round(24 * im.height / im.width)); x.filter = 'saturate(1.4)'; x.drawImage(im, 0, 0, c.width, c.height); keepBlur(id, c.toDataURL('image/jpeg', 0.6)); aura.onload = () => aura.classList.add('on'); aura.src = c.toDataURL(); };
    im.src = `/api/jobs/${j.id}/thumb.jpg`;
  }
  const date = new Date(j.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const head = `<div class="pass-head"><img class="thumb" src="/api/jobs/${j.id}/pic.jpg" alt="">
    <div><h1>${esc(j.name)}</h1><p class="meta">${date} · ${j.frames} frames${j.method ? ` · ${j.method}` : ''}${j.keepFrames ? ' · frames kept for testing' : ''}${j.size ? ` · ${(j.size / 1048576).toFixed(1)} MB` : ''}${scoreTag(j)}</p></div></div>`;

  if (j.status === 'ready') {
    if (localStorage.getItem(`splatlet.video.${j.id}`) && !isPending(j.id)) dropVideo(j.id);
    if (page.dataset.state === 'ready') return;
    page.dataset.state = 'ready';
    page.innerHTML = `
      <div class="pass">${head}</div>
      <div class="stage" id="stage" role="group" aria-label="3D view of ${esc(j.name)}. Drag to turn it, pinch to zoom; the bar below has auto-orbit, Clear view and back to the start.">
        <div class="loading${blurs()[j.id] ? '' : ' skeleton'}" id="stage-loading"${blurs()[j.id] ? ` style="background-image:url(${esc(blurs()[j.id])})"` : ''}><span>Loading the splat…</span></div>
        <button class="icon-btn glass fs-btn" id="fs" aria-label="Full screen">${ICON.expand}</button>
      </div>
      <div class="tools">
        <button class="btn big primary" id="share">${ICON.share}Share link</button>
        ${ext(j) === 'ply' ? '' /* with the other files, on the model page (the owner, 2026-12-22) */ : `<a class="btn big" href="/api/jobs/${j.id}/splat.${ext(j)}?r=2" download="${esc(j.name)}.${ext(j)}">${ICON.down}Download</a>`}
      </div>
      ${ext(j) === 'ply' && !j.room && !roomIds().includes(j.id) ? `<a class="nav-row fig-only" href="#/s/${j.id}/figurine"><span class="nav-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2.5"/><path d="M9 10h6l-1 7h-4zM6 21h12"/></svg></span><span class="nav-text"><b>Get it as a figurine</b><span>See it first, then have it printed and mailed to you. From about $69, shipping included</span></span>${ICON.chev}</a>` : ''}
      ${ext(j) === 'ply' ? `<a class="nav-row" href="#/s/${j.id}/model"><span class="nav-ico">${ICON.cube}</span><span class="nav-text">${j.room || roomIds().includes(j.id) ? '<b>Print this room</b><span>In pieces that fit your printer, with the furniture loose if you like. Files for 3D apps too</span>' : '<b>3D model and printing</b><span>Print it in colour, or download files for 3D apps, AR and splat viewers</span>'}</span>${ICON.chev}</a>` : ''}
      ${ext(j) === 'ply' && !isSaved(j.id) && entry(j.id) ? `<button type="button" class="nav-row" id="touch"><span class="nav-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5L9 20H4v-5z M12 7l5 5"/></svg></span><span class="nav-text"><b>Touch up</b><span>Heal a blemish, or erase what shouldn’t be there</span></span>${ICON.chev}</button>` : ''}
      <p class="fine" id="coverage-note" hidden></p>
      ${remakeButton(j)}
      <div class="tools-end">${ownButton(j, 'wide', 'Delete')}</div>`;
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
    top = `<div class="callout bad" role="alert"><strong>This one didn't work.</strong> ${esc(j.error || 'Try again with a slower, steadier video.')}${/memory/.test(j.error || '') && /OPR\//.test(navigator.userAgent) ? ' In Opera GX, turn off the RAM limiter in GX Control (or use Chrome or Edge): it closes a tab that needs a lot of memory.' : ''}${details}</div>`;
  } else if (waitsForLink(j) && j.renderQueue) {
    const now = here && !photosOnPhone(j);
    top = `<p class="eta">In your render queue<small>${now && !PHONE ? 'Make it here now, or with the others from Render queue on your home page.' : 'Open splatify on a computer signed in to your account and start it from Render queue. You can close splatify here.'}</small></p>`;
    note = now ? `<div class="tools"><button class="btn big ${PHONE ? 'ghost' : 'primary'} wide" id="make-here">${PHONE ? `Make it on this ${DEVICE} instead` : 'Make it now'}</button></div>` : '';
  } else if (waitsForLink(j)) {
    top = `<p class="eta">Waiting for your other device<small>${j.kind === 'photos' ? 'Photo sets are made on a computer. Open' : 'Open'} this splat's link on a computer with Chrome or Edge${j.kind === 'photos' ? '' : ' (or another phone)'}. That device makes it, and it shows up here when it's done.</small></p>`;
    note = `<div class="tools"><button class="btn big primary wide" id="send-link">${ICON.share}Send the link</button></div>
      ${here && !photosOnPhone(j) ? `<div class="tools"><button class="btn big ghost wide" id="make-here">Make it on this ${DEVICE} instead</button></div>` : ''}
      <p class="fine">Anyone with the link can make this one splat; it doesn't show them your others.</p>`;
  } else if (j.status === 'queued' && phoneMakes) {
    top = `<p class="eta">Starting on this ${DEVICE}<small>${running ? 'It begins as soon as the one before it is done.' : 'It begins in a moment.'}</small></p>`;
  } else if (j.status === 'queued') {
    top = `<p class="eta">Waiting to start<small>It starts when the device making it is ready.</small></p>`;
  } else if (j.status === 'processing' && j.worker === 'phone' && !mineHere && Date.now() - (j.updatedAt || 0) > 120_000) {
    top = `<p class="eta">Stopped partway<small>${esc(j.detail || 'The device stopped sending updates.')}</small></p>`;
    note = here && !photosOnPhone(j) ? `<div class="tools"><button class="btn big primary wide" id="resume-here">Resume on this ${DEVICE}</button></div>` : '';
  } else if (j.status === 'processing') {
    top = `<p class="eta"><span id="eta">${mins(j.eta || 240)}</span><small id="eta-detail">${esc(STAGES[now]?.[1] || 'Working')}${j.detail ? ` · ${esc(j.detail)}` : ''}</small></p>
      <div class="meter" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((j.progress || 0) * 100)}"><i style="width:${Math.round((j.progress || 0) * 100)}%"></i></div>`;
  } else if (j.status === 'uploading') {
    top = '<div class="callout">This splat was never fully sent. Delete it and send the video again.</div>';
  }
  if (note) { /* set above */ }
  else if (mineHere) note = `<div class="stage" id="live-slot" aria-label="The splat as it trains. Drag to turn it."><div class="loading">You can watch it train here once the cameras are placed.</div></div>
    <p class="fine">Keep this page open with the screen on: your ${DEVICE} is making this splat. If splatify gets closed, it carries on next time you open it. It gets warm; out of its case and off the charger it stays cooler, and a cooler phone trains faster.</p>
    ${canAsk() ? '<div class="tools"><button class="btn big wide" id="tell-me">Tell me when it’s done</button></div>' : ''}
    <div class="tools"><button class="btn big wide" id="handoff">${ICON.share}Make it on another device</button></div>
    <p class="fine">Send yourself the link and open it on a computer (Chrome or Edge) or another phone. That device takes over from the start and this ${DEVICE} stops; nobody else can use the link to see your other splats.</p>`;
  else if (j.status === 'processing' && j.worker === 'phone') note = `<p class="fine">Another device is making this one. It's here when it's done.</p>`;
  else if (!failed && j.status !== 'uploading' && !(phoneMakes && j.status === 'queued')) note = '<p class="fine">You can close this page. It keeps going, and it\'s here when you come back.</p>';
  page.innerHTML = `<div class="pass">${head}${top}${j.status === 'uploading' ? '' : `<ol class="steps" aria-label="Progress">${steps}</ol>`}</div>${note}
    ${failed ? remakeButton(j) : ''}
    <div class="tools">${failed ? `<button class="btn big primary" id="again">${ICON.redo}Try again</button>` : ''}
    ${ownButton(j, failed ? '' : 'wide', failed || j.status === 'uploading' ? 'Delete' : 'Cancel and delete')}</div>`;
  if ($('again')) keptVideo(j.id).then(f => { const b = $('again'); if (b) b.innerHTML = `${ICON.redo}${f ? 'Try again with the same video' : 'Pick the video again'}`; }); // say which it does
  $('again')?.addEventListener('click', async () => {
    const file = await keptVideo(j.id); // the same video again, same name and version, when this device kept it
    if (!file) return openNew();
    $('name').value = j.name;
    const v = document.querySelector(`input[name=version][value=${j.method || ''}]`); if (v) v.checked = true;
    openNew(); // the sheet the send shows its progress in, with this device's last choices
    $('name').value = j.name;
    const v2 = document.querySelector(`input[name=version][value=${j.method || ''}]`); if (v2) v2.checked = true;
    start([file]); // its kept copy stays until newer ones push it out (keepVideo): dropped first, there was nothing left to read
  });
  wireOwn(j);
  // The phone's solve log, to paste into a bug report. Safari keeps the tap's permission to copy only if the
  // clipboard write starts during the tap, so the fetch goes inside the ClipboardItem; failing that, it's shown selected.
  $('copy-log')?.addEventListener('click', async () => {
    const text = fetch(`/api/jobs/${j.id}/log.txt`).then(r => r.text());
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(t => new Blob([t], { type: 'text/plain' })) })]); toast('Log copied'); }
    catch { const box = $('log-text'); box.value = await text; box.hidden = false; box.focus(); box.select(); toast('Log shown below: select all and copy'); }
  });
  if (mineHere) placeLive();
  $('send-link')?.addEventListener('click', () => shareMakeLink(j));
  $('make-here')?.addEventListener('click', () => { localStorage.setItem(intentKey(j.id), 'here'); claimNow.add(j.id); tried.delete(j.id); toast(`Making ${j.name} on this ${DEVICE}`); showSplat(j.id); runPending(); });
  $('tell-me')?.addEventListener('click', async e => { const b = e.currentTarget, ok = await askNotes(); b.parentElement.remove(); toast(ok ? 'We’ll tell you here when it’s done' : 'Notifications are blocked for splatify in this browser'); });
  $('resume-here')?.addEventListener('click', async () => {
    if (running || sending) return toast('This device is busy with another splat.');
    try {
      const token = localStorage.getItem(tokenKey(j.id)) || queueItems.find(q => q.id === j.id)?.token;
      const c = await api(`jobs/${j.id}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
      remember({ ...j, status: c.status }); makeHere(c, c.token); showSplat(j.id);
    } catch (e) { toast(e.message || "Couldn't resume this splat"); }
  });
  $('handoff')?.addEventListener('click', () => shareMakeLink(j));
}
// The link that lets another device make this splat: the job's key rides in the hash, which browsers never send to a server.
async function shareMakeLink(j) {
  const token = localStorage.getItem(tokenKey(j.id));
  if (!token) return toast("This one can't move right now. Try again in a moment.");
  const url = `${location.origin}/#/make/${j.id}/${token}`;
  try { if (navigator.share) await navigator.share({ title: `Make ${j.name}`, text: `Open this on the device that should make "${j.name}"`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } }
  catch (e) { if (e.name !== 'AbortError') { await navigator.clipboard.writeText(url).catch(() => {}); toast('Link copied'); } }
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
// Was the top filmed from above? The highest camera's angle over the subject's top (its head, for a person): under 20°
// nothing looked down on it, so from high up it's thin (hair looks balding) and a face can look doubled (the user's
// Splat 4: 8°, Hank 15°, 2026-12-08). Said under the splat, with how to film it, for old splats too (view.json's cameras).
async function coverageNote(j) {
  const v = await fetch(`/api/jobs/${j.id}/view.json`).then(r => (r.ok ? r.json() : null)).catch(() => null), { coverage } = await import('./coverage.js?v=1'), el = $('coverage-note'), hi = coverage(v)?.top ?? 90;
  if (v?.room) document.querySelector(`a.fig-only[href="#/s/${j.id}/figurine"]`)?.remove(); // a room made before the room flag was kept (bench scans in an account): no figurine of a whole room
  if (!el || hi >= 20 || v?.room) return; // a room has no top to film; this is about a person's head
  el.textContent = `Nothing filmed the top from above (the highest view was ${Math.max(0, Math.round(hi))}° over it), so seen from high up it looks thin, and a face can look doubled. Next time, on the second lap hold the phone above your head, tilted down at the top.`;
  el.hidden = false;
}
// A second tap on the way out of full screen lands on the account button, right under it: not meant for it
let leftFull = -Infinity;
if (/[?&]diag\b/.test(location.search)) import('./diag.js?v=5').then(d => d.startDiag(() => viewer?.app)); // ?diag: tap and frame timings on screen
addEventListener('click', e => { if (e.timeStamp - leftFull < 600 && !$('stage')?.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
async function wireReady(j) {
  coverageNote(j);
  const stage = $('stage');
  // The wheel over the viewer is the viewer's from the start: the viewer's own zoom only takes it once the 3D engine
  // has loaded, and until then (a 35 MB splat loading, or a browser that can't show it) it scrolled the page.
  stage.addEventListener('wheel', e => e.preventDefault(), { passive: false });
  wireOwn(j);
  $('share').addEventListener('click', async () => {
    const url = `${location.origin}/s/${j.id}`; // functions/s/[id].js: a link preview, then the app at #/s/<id>
    try { if (navigator.share) await navigator.share({ title: j.name, text: `${j.name}: a 3D splat`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch {}
  });
  $('embed')?.addEventListener('click', async () => { // the frame: functions/embed/[id].js
    const code = `<iframe src="https://splatify.net/embed/${j.id}" title="${esc(j.name)}, a 3D scan" width="100%" height="480" style="border:0;border-radius:12px" loading="lazy"></iframe>\n<p><a href="https://splatify.net/?ref=embed">Made with splatify</a></p>`;
    try { await navigator.clipboard.writeText(code); toast('Code copied. Paste it into your page’s HTML.'); } catch { toast('Couldn’t copy the code here. Try another browser.'); }
  });
  let moving = false, byFinger = -Infinity, downOn = false;
  // Acted on as the finger lifts, not on the click after it: on the owner's iPhone taps on this button often never became a click
  // (?diag, 2026-12-14). The click still works for a mouse and the keyboard, but not twice for one tap.
  $('fs').addEventListener('pointerdown', e => { downOn = e.pointerType !== 'mouse'; });
  $('fs').addEventListener('pointerup', e => { if (!downOn || e.pointerType === 'mouse') return; downOn = false; byFinger = performance.now(); toggleFull(); });
  $('fs').addEventListener('pointercancel', () => { downOn = false; });
  $('fs').addEventListener('click', () => { if (performance.now() - byFinger > 800) toggleFull(); });
  function toggleFull() {
    if (moving) return; moving = true;
    const full = !stage.classList.contains('full');
    // Laid out at its new size at once and its edges cut into place (motion.js): growing it made the 3D canvas anew on every frame,
    // seconds on a phone, and the taps meanwhile went to whatever lay under the button.
    if (!full) leftFull = Infinity;
    fullScreen(stage, full, () => {
      const on = !stage.classList.contains('full');
      // its place in the page is held while it's full screen: the page under it moved up and back (layout shift 0.33 in, 0.56 out)
      if (on && !stage._hold) { const r = stage.getBoundingClientRect(), cs = getComputedStyle(stage); stage._hold = Object.assign(document.createElement('div'), { className: 'stage-hold' }); Object.assign(stage._hold.style, { height: `${r.height}px`, gridColumn: cs.gridColumn, gridRow: cs.gridRow }); stage.before(stage._hold); }
      if (!on) { stage._hold?.remove(); stage._hold = null; }
      stage.classList.toggle('full', on); document.body.style.overflow = on ? 'hidden' : '';
    }, () => {
      moving = false; if (!full) requestAnimationFrame(() => requestAnimationFrame(() => { leftFull = performance.now(); })); // counted from when it's back on screen
    });
    $('fs').innerHTML = full ? ICON.shrink : ICON.expand;
    $('fs').setAttribute('aria-label', full ? 'Leave full screen' : 'Full screen');
  }
  try {
    const { mountViewer } = await import('./viewer.js?v=65');
    const v = await mountViewer(stage, {
      sogUrl: `/api/jobs/${j.id}/splat.${ext(j)}?r=2`, /* the same address as the model and pose pages', which then have it already */ filename: `splat.${ext(j)}`, name: j.name, say: toast, viewUrl: `/api/jobs/${j.id}/view.json`,
      onReady: () => { $('stage-loading')?.remove(); },
      onError: () => { const l = $('stage-loading'); if (l) l.textContent = "This splat couldn't be shown here. Its file is under 3D model and printing: open it in SuperSplat instead."; },
    });
    $('touch')?.addEventListener('click', () => {
      const headers = () => { const k = localStorage.getItem(`splatlet.d.${j.id}`); return k ? { 'x-delete-key': k } : {}; }, send = async (path, method, body) => { const r = await fetch(`/api/jobs/${j.id}/${path}`, { method, body, headers: headers() }).catch(() => { throw new Error('That didn’t reach splatify. Try again.'); }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Something went wrong (${r.status}).`); };
      const again = text => { toast(text); if (stage.classList.contains('full')) document.body.style.overflow = ''; shownId = null; route(); };
      const grew = matchMedia('(pointer: coarse)').matches && !stage.classList.contains('full'); // put back as it was when the tools close
      if (matchMedia('(pointer: coarse)').matches) { if (grew) $('fs').click(); } else stage.scrollIntoView({ block: 'center' }); // on a phone the card is too small for the tools and the splat
      v.touchUp({ onEnd: () => { if (grew && stage.classList.contains('full')) $('fs').click(); $('touch')?.focus({ preventScroll: true }); }, save: async (blob, spots, sent) => { await send('healed.json', 'PUT', JSON.stringify(spots)); const { sendSure } = await import('./send.js?v=1'); await sendSure(`/api/jobs/${j.id}/touched.ply`, blob, { type: 'application/octet-stream', headers: headers(), onProgress: (a, b) => sent(b ? a / b : 0) }); again('Saved. The 3D model and figurine use it too.'); }, restore: async () => { await send('touched.ply', 'DELETE'); again('Back to how it was made'); } });
    });
    if (stage.isConnected && shownId === j.id) viewer = v; else v.destroy(); // left while it loaded: it went on drawing behind the next page
  } catch {
    const l = $('stage-loading'); if (l) l.textContent = "3D view isn't available in this browser. The splat's file is under 3D model and printing, to open elsewhere.";
  }
}

// ── Delete ──
const confirmDlg = $('confirm');
let toDelete = null;
function askDelete(j) {
  toDelete = j;
  const many = Array.isArray(j), n = many ? j.length : 1, theirs = many ? j.filter(x => x.saved).length : 0;
  $('confirm-title').textContent = many ? `Delete ${n} splat${n === 1 ? '' : 's'}?` : 'Delete this splat?';
  $('confirm-text').textContent = many
    ? `${n - theirs ? `${n - theirs === n ? 'They\'re' : `${n - theirs} of yours are`} removed from the server, and their share links stop working. ` : ''}${theirs ? `${theirs} saved from someone else ${theirs === 1 ? 'is' : 'are'} only taken off your list. ` : ''}This can't be undone.`
    : "It's removed from the server, and the share link stops working. This can't be undone.";
  openSheet(confirmDlg);
}
confirmDlg.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === confirmDlg) closeSheet(confirmDlg); });
$('confirm-yes').addEventListener('click', async () => {
  const j = toDelete; closeSheet(confirmDlg);
  if (Array.isArray(j)) {
    let failed = 0;
    for (const x of j) {
      if (running?.id === x.id) running.stop();
      if (!x.saved) try { await api(`jobs/${x.id}`, { method: 'DELETE' }); } catch (e) { if (!e.status) deleteLater(x.id); else if (e.status !== 404) { failed++; continue; } }
      forget(x.id);
    }
    selecting(false); renderHome();
    return toast(failed ? `Deleted ${j.length - failed}; ${failed} couldn't be deleted` : `Deleted ${j.length}`);
  }
  if (running?.id === j.id) running.stop();
  try { await api(`jobs/${j.id}`, { method: 'DELETE' }); }
  catch (e) {
    if (e.status === 403) { remember({ ...j, saved: true }); swapOwn(j); return toast('Only the device or account that made this can delete it. You can still take it off your list.'); }
    if (!e.status) { deleteLater(j.id); forget(j.id); location.hash = '#/'; return toast('Deleted. It goes from the server when you’re back online.'); }
    if (e.status !== 404) return toast(e.message);
  }
  forget(j.id); toast('Deleted'); location.hash = '#/';
});

let toastTimer;
// A notice that stays until it's closed (home, above your splats): for what a toast would be gone before it's read
function showNotice(text) { $('notice-text').textContent = text; $('notice').hidden = false; }
$('notice-close').addEventListener('click', () => { $('notice').hidden = true; });
function toast(text) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  globalThis.gsap?.fromTo(t, { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'back.out(1.6)' });
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

// ── Routing ──
// Pointing at a splat, or pressing it, gets what its page needs (the viewer, and a small splat's file), so it opens sooner
const warmed = new Set();
for (const ev of ['pointerover', 'pointerdown']) $('rows').addEventListener(ev, e => {
  const id = e.target.closest?.('a.row-link')?.dataset.id, j = id && !warmed.has(id) && mine().find(x => x.id === id);
  if (!j || j.status !== 'ready' || !j.format || navigator.connection?.saveData) return;
  setTimeout(() => {
    if (ev === 'pointerover' && !document.querySelector(`#rows a[data-id="${id}"]:hover`)) return; // only passing over it
    if (warmed.has(id)) return; warmed.add(id); import('./viewer.js?v=65').catch(() => {});
    if (ev === 'pointerover' && j.size < 8e6) fetch(`/api/jobs/${id}/splat.${ext(j)}?r=2`, { priority: 'low' }).then(r => r.arrayBuffer()).catch(() => warmed.delete(id));
  }, ev === 'pointerover' ? 150 : 0);
}, { passive: true });
let tapped;
document.addEventListener('click', e => { const a = e.target.closest('a.row-link'); tapped = a ? a.getBoundingClientRect() : null; }, true);
// A handoff link (#/make/<id>/<token>, from "Make it on another device"): this device takes the splat over if its
// browser can make splats. The token lets runPending claim it from the phone that has it; that phone then stops.
async function takeOver(id, token) {
  history.replaceState(null, '', `#/s/${id}`);
  if (!(await canTrainHere())) { toast("This browser can't make splats: it needs WebGPU (Chrome or Edge on a computer, or Safari on a recent iPhone)."); route(); return; }
  const j = await api(`jobs/${id}`).catch(() => null);
  if (!j || final(j.status)) { toast(j ? 'That splat is already finished.' : 'That splat is gone.'); route(); return; }
  if (photosOnPhone(j)) { toast('Photo sets are made on a computer. Open this link on one with Chrome or Edge.'); route(); return; }
  remember({ ...j, saved: false }); localStorage.setItem(tokenKey(id), token); tried.delete(id); claimNow.add(id);
  toast(`Making ${j.name} on this ${DEVICE}`);
  route(); runPending();
}
// A model, figurine or pose page opened in a tab left open since an update runs the old export code and keeps the model it made
// (in its worker), so the owner downloaded the same old model again after the export improved (2026-12-22). Opening one of those
// pages checks for a newer release and reloads to it, unless this tab is making a splat (that would lose it).
let freshChecked = 0;
async function reloadIfUpdated() {
  if (Date.now() - freshChecked < 60e3 || document.body.dataset.mac === 'busy') return; freshChecked = Date.now();
  try {
    const mine = (document.querySelector('script[src*="app.js"]')?.src.match(/app\.js\?v=([\w-]+)/) || [])[1];
    const live = ((await (await fetch('/', { cache: 'no-store' })).text()).match(/app\.js\?v=([\w-]+)/) || [])[1];
    if (mine && live && mine !== live && document.body.dataset.mac !== 'busy') location.reload();
  } catch { /* offline: carry on with this version */ }
}
function route() {
  if (!running) endProgress(); // a model's progress in the tab title ends with its page
  if (/^#\/(s\/[\w-]{22}\/(model|pose|figurine)|figurine)$/.test(location.hash)) reloadIfUpdated();
  const hand = location.hash.match(/^#\/make\/([\w-]{22})\/([\w-]+)$/);
  if (hand) { takeOver(hand[1], hand[2]); return; }
  const m = location.hash.match(/^#\/s\/([\w-]{22})$/), mp = location.hash.match(/^#\/s\/([\w-]{22})\/model$/), mpose = location.hash.match(/^#\/s\/([\w-]{22})\/pose$/);
  if (!m) document.body.style.overflow = ''; // left from full screen
  const was = document.body.dataset.view, fg = location.hash.match(/^#\/(figurine|orders|order\/[\w-]{22}|s\/[\w-]{22}\/figurine)$/);
  clearTimeout(poll);
  leaveFig?.(); leaveFig = null; $('fig-page').hidden = !fg; if (!fg) $('fig-page').innerHTML = '';
  if (!mp && !$('model-page').hidden) import('./print-page.js?v=214').then(m => { if ($('model-page').hidden) m.leaveModelPage(); }).catch(() => {});
  $('model-page').hidden = !mp;
  if (!mpose && !$('pose-page').hidden) { $('pose-page').dispatchEvent(new Event('pose-leave')); $('pose-page').innerHTML = ''; }
  $('pose-page').hidden = !mpose;
  if (fg) { // figurines by post (js/figurine.js)
    viewer?.destroy(); viewer = null; shownId = null; $('splat').dataset.state = '';
    document.body.dataset.view = 'fig'; barTitle(/^order/.test(fg[1]) ? 'Orders' : 'Figurine');
    $('home').hidden = true; $('splat').hidden = true; $('back').hidden = false;
    scrollTo(0, 0); showFigPage(fg[1]);
  } else if (mpose) { // the Pose page (js/pose-page.js)
    viewer?.destroy(); viewer = null; shownId = null; $('splat').dataset.state = '';
    document.body.dataset.view = 'pose'; barTitle(named(mpose[1], 'Pose'));
    $('home').hidden = true; $('splat').hidden = true; $('back').hidden = false;
    scrollTo(0, 0); showPosePage(mpose[1]);
  } else if (mp) { // the Model export page (js/print-page.js)
    viewer?.destroy(); viewer = null; shownId = null; $('splat').dataset.state = '';
    document.body.dataset.view = 'model'; barTitle(named(mp[1], '3D model')); // the scan's name: "3D model" told nobody which
    $('home').hidden = true; $('splat').hidden = true; $('back').hidden = false;
    scrollTo(0, 0); showModelPage(mp[1]);
  } else if (m) {
    document.body.dataset.view = 'splat'; barTitle(mine().find(j => j.id === m[1])?.name || 'Splat'); // its name from the server too, if this device doesn't know it (showSplat)
    $('home').hidden = true; $('splat').hidden = false; $('back').hidden = false;
    scrollTo(0, 0);
    showSplat(m[1], was === 'home' ? tapped ?? null : undefined);
  } else {
    viewer?.destroy(); viewer = null; shownId = null; $('splat').dataset.state = '';
    document.body.dataset.view = 'home'; barTitle('');
    $('aura-img').classList.remove('on'); $('aura-img').dataset.id = '';
    $('home').hidden = false; $('splat').hidden = true; $('back').hidden = true;
    renderHome(was !== 'home' || !was);
    refreshRows();
  }
  tapped = undefined;
}
$('back').addEventListener('click', () => { const fig = location.hash.match(/^#\/s\/([\w-]{22})\/figurine$/); if (fig) { location.hash = `#/s/${fig[1]}`; return; } const mp = location.hash.match(/^#\/s\/([\w-]{22})\/(model|pose)$/); location.hash = mp ? (mp[2] === 'pose' ? `#/s/${mp[1]}/model` : `#/s/${mp[1]}`) : '#/'; });
let leaveFig = null;
// Inside a splat the header says where you are, instead of the app's name again
const named = (id, what) => { const n = mine().find(j => j.id === id)?.name; return n ? `${n} · ${what}` : what; };
function barTitle(t) { $('bar-title').textContent = t; $('bar-title').hidden = !t; }
async function showFigPage(path) {
  const page = $('fig-page'), hash = location.hash; page.innerHTML = '<p class="muted">Loading…</p>';
  const f = await import('./figurine.js?v=178'), id = path.match(/[\w-]{22}/)?.[0]; if (location.hash !== hash) return;
  if (path === 'orders') return f.renderOrders(page, { toast });
  if (path === 'figurine') { leaveFig = await f.renderIntro(page, { scans: mine().filter(j => j.status === 'ready' && !roomIds().includes(j.id)), start: () => newScan(), guide: () => showFilmingGuide() }); return; }
  if (path.startsWith('order/')) { leaveFig = f.renderOrder(page, id); return; }
  const j = await api(`jobs/${id}`).catch(() => null); if (location.hash !== hash) return;
  if (!j || j.status !== 'ready' || ext(j) !== 'ply') { page.innerHTML = `<div class="pass"><h1 class="mp-title">${j ? 'Not ready yet' : 'That scan is gone'}</h1><p class="muted">${j ? 'You can see the figurine once the scan is finished.' : 'It was deleted, or the link is wrong.'}</p><a class="btn big" href="${j ? `#/s/${id}` : '#/figurine'}">${j ? 'See how it’s doing' : 'Figurines'}</a></div>`; return; }
  leaveFig = f.renderFigurine(page, j, { room: !!j.room || roomIds().includes(id) });
}
// The tour (js/guide.js): before a newcomer's first scan, and from How it works.
const showGuide = async (then = newScan) => { const { openGuide } = await import('./guide.js?v=8'), { open } = await figShop(); openGuide({ figurines: open, done: go => { if (go) then(); } }); };
const showFilmingGuide = async () => { const { openFilmingGuide } = await import('./guide.js?v=8'); openFilmingGuide(); };
const figShop = () => import('./figurine.js?v=178').then(f => f.shop()).catch(() => ({ open: false, owner: false }));
function newScan() { if (!localStorage.getItem('splatlet.guide') && !mine().length) return showGuide(openNew); openNew(); }
// Figurines are offered only once they can be ordered (the owner sees them before)
async function offerFigurines() { const s = await figShop(); document.body.classList.toggle('figurines', !!(s.open || s.owner)); }
async function showPosePage(id) {
  const page = $('pose-page'), hash = location.hash; page.innerHTML = '<p class="muted">Loading…</p>';
  const j = await api(`jobs/${id}`).catch(() => null); if (location.hash !== hash) return; // left meanwhile
  if (!j || j.status !== 'ready' || ext(j) !== 'ply') { page.innerHTML = `<p class="muted">${j ? 'It can be posed once the splat is ready.' : 'That splat is gone.'}</p>`; return; }
  const { renderPosePage } = await import('./pose-page.js?v=150');
  if (location.hash === hash) renderPosePage(page, j, { toast });
}
async function showModelPage(id) {
  const page = $('model-page'), hash = location.hash; page.innerHTML = '<p class="muted">Loading…</p>';
  const j = await api(`jobs/${id}`).catch(() => null); if (location.hash !== hash) return;
  if (!j || j.status !== 'ready' || ext(j) !== 'ply') { page.innerHTML = `<p class="muted">${j ? 'A 3D model can be made once the splat is ready.' : 'That splat is gone.'}</p>`; return; }
  if (j.name) barTitle(`${j.name} · 3D model`);
  const { renderModelPage } = await import('./print-page.js?v=214');
  // whole: a room whose walls were saved with it, so it's made as a room (js/room-mesh.js); the wording and options follow
  const room = !!j.room || roomIds().includes(j.id), whole = room && await fetch(`/api/jobs/${id}/view.json`).then(r => r.json()).then(v => (v.shape?.planes?.length >= 3 ? v : null)).catch(() => null);
  if (location.hash === hash) renderModelPage(page, j, { toast, room, whole });
}
let lastHash = location.hash;
addEventListener('beforeunload', e => { if (window.__splatifyGenerating || sending || (unsaved.leave && unsaved.any())) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('hashchange', async () => {
  const to = location.hash;
  if (to !== lastHash && (window.__splatifyGenerating || unsaved.leave)) { // back where it was while it's asked, then on
    if (window.__splatifyGenerating || unsaved.any()) {
      history.pushState(null, '', lastHash);
      if (!(window.__splatifyGenerating ? await ask({ title: 'Leave while it’s being made?', text: 'The 3D model isn’t finished. If you leave now, it starts over next time.', buttons: [['stay', 'Stay here', 'primary'], ['go', 'Leave', 'danger']] }) === 'go' : await unsaved.leave())) return;
      window.__splatifyGenerating = false; location.hash = to; return;
    }
  }
  lastHash = location.hash; if (sheet.open && !sending) closeSheet(sheet); // the phone's back gesture: the sheet stayed over the next page
  route();
});

// ── Add to Home Screen (after Taglet and Any Day Now) ──
// On a phone in the browser rather than the Home Screen app, a sheet explains how to add splatify, each time it's
// opened. Android gets a one-tap Install button when the browser offers one. Not over a shared link someone just
// opened, and not while this phone is making a splat.
const isAndroid = /android/i.test(navigator.userAgent);
const isIOS = !isAndroid && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)); // iPads say MacIntel
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const installDlg = $('install-sheet'), ASKED = 'splatlet.installAsked';
let installEvent = null;
addEventListener('beforeinstallprompt', e => { if (!isAndroid) return; e.preventDefault(); installEvent = e; $('install-btn').hidden = false; });
addEventListener('appinstalled', () => { installEvent = null; if (installDlg.open) closeSheet(installDlg); });
$('install-btn').addEventListener('click', async () => { if (!installEvent) return; installEvent.prompt(); await installEvent.userChoice.catch(() => {}); installEvent = null; closeSheet(installDlg); });
installDlg.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === installDlg) closeSheet(installDlg); });
function installPrompt() {
  if (Date.now() - (+localStorage.getItem(ASKED) || 0) < 7 * 864e5) return; // once a week at most: every visit was too often (audit, 2026-12-15)
  if (standalone || !(isIOS || isAndroid) || document.body.dataset.view !== 'home' || document.querySelector('dialog[open]') || !mine().length || running) return; // only at home, and once there's a splat to keep: over an order or before the tour it was one thing too many
  const share = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
  $('install-steps').innerHTML = isIOS
    ? `<li><span>Tap ${share} <b>Share</b> in Safari's toolbar.</span></li>
       <li><span>Choose <b>Add to Home Screen</b> (scroll down the list if you don't see it).</span></li>
       <li><span>Tap <b>Add</b>, then open splatify from your Home Screen.</span></li>`
    : `<li><span>Tap the browser's <b>⋮</b> menu.</span></li>
       <li><span>Choose <b>Add to Home screen</b> or <b>Install app</b>.</span></li>
       <li><span>Open splatify from your home screen.</span></li>`;
  $('install-btn').hidden = !installEvent;
  localStorage.setItem(ASKED, String(Date.now()));
  openSheet(installDlg);
}
// what's kept to carry a run on goes once its splat is finished or gone (js/phone.js)
setTimeout(() => runs.prune(async id => { const r = await fetch(`/api/jobs/${id}`); return r.status === 404 ? 'gone' : r.ok ? (await r.json()).status : null; }), 8000);
setTimeout(installPrompt, 1200); // after the home screen has settled in

visit(location.hash.startsWith('#/s/') ? 'scan' : 'home'); route(); offerFigurines();
unfinishedSend();
// inside an app's own browser (Instagram…): splats aren't made here (phone.js inAppBrowser), said up front
if (inAppBrowser) showNotice(`You're in ${inAppBrowser}'s built-in browser, which can't make splats on this phone. Tap ⋯ or the share icon and choose Open in browser (Safari or Chrome). From here you can still send a video to a computer.`);
paintMac();
startWake();
// ?awake: a note every 5 s saying whether the screen is being kept on, and how (for checking on real phones)
if (/[?&]awake\b/.test(location.search)) setInterval(() => toast(`Screen kept on: ${{ lock: 'yes (wake lock)', video: 'yes (video fallback)' }[awake()] || `no (${awakeWhy()}). Tap the page.`}`), 5000);
initAccount({ toast, changed: () => { if (document.body.dataset.view === 'home') { renderHome(); refreshRows(); } } });
canTrainHere().then(v => { here = v; paintMac(); paintQueue(); if (document.body.dataset.view === 'home') renderHome(); else if (shownId) { $('splat').dataset.state = ''; showSplat(shownId); } runPending(); });
setInterval(() => { if (!document.hidden) { if (document.body.dataset.view === 'home') { refreshRows(); if (!queueRun) refreshQueue(); } runPending(); } }, 15000);
// Back on the tab: fresh statuses, nothing redrawn. A whole route() here rebuilt the Model export page, which stopped the
// model being made and started it again at 0%, and scrolled every page to the top (2026-12-06).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const v = document.body.dataset.view;
  if (v === 'home') refreshRows(); else if (v === 'splat' && shownId) showSplat(shownId);
});
