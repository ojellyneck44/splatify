// Pure helpers for the API, kept apart so they can be tested without Cloudflare.
export const LIMITS = { minFrames: 20, maxFrames: 1250, frameBytes: 6 * 1024 * 1024, queue: 12, nameLen: 60, renderQueue: 20, videoCap: 10e9, videoMax: 4e9,
  // so a busy day, or a bot, can't run up a bill (Cloudflare has no spending cap of its own, 2026-12-22): new scans an hour from one address and a
  // day from everyone, price requests likewise, and all accounts' kept videos together (500 GB: about $9 a month)
  scansIp: 60, scansAll: 3000, pricesIp: 40, pricesAll: 500, videosAll: 500e9 };
export const PAUSED = 'paused'; // while this is in the bucket nothing that costs money is started (the owner's switch, #/orders)
export const ABANDONED_MS = 7 * 864e5; // a scan never fully sent is cleared away after this
// Splat versions a job can ask for (phone.js VERSIONS, mac/pipeline.mjs PRESETS).
export const VERSIONS = ['stamp', 'chisel', 'forge'];
// Their names before 2026-11-30; jobs made then still say these, and are read as the new names.
export const RENAMED = { v1: 'stamp', v2fast: 'chisel', v2: 'forge' };
export const versionOf = m => RENAMED[m] || m;
export const MAC_ONLINE_MS = 75_000; // the worker checks in every 15 s; five misses means it's asleep or off

export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const frameKey = (id, i) => `jobs/${id}/frames/${String(i).padStart(4, '0')}.jpg`;
export const queueKey = (t, id) => `queue/${String(t).padStart(15, '0')}-${id}`;

export function validateCreate(b) {
  if (!b || typeof b !== 'object') return 'Send JSON.';
  if (typeof b.name !== 'string' || b.name.length > LIMITS.nameLen) return `Name must be text under ${LIMITS.nameLen} characters.`;
  if (b.kind !== 'video' && b.kind !== 'photos') return 'Kind must be video or photos.';
  if (b.method !== undefined && !VERSIONS.includes(versionOf(b.method))) return `method must be one of ${VERSIONS.join(', ')}.`;
  if (b.prefer !== undefined && !['mac', 'phone', 'link'].includes(b.prefer)) return 'prefer must be phone, link or mac.';
  if (b.isolate !== undefined && typeof b.isolate !== 'boolean') return 'isolate must be true or false.';
  if (b.room !== undefined && typeof b.room !== 'boolean') return 'room must be true or false.';
  if (b.queue !== undefined && typeof b.queue !== 'boolean') return 'queue must be true or false.';
  if (b.video !== undefined && !/^[\w-]{1,40}$/.test(String(b.video))) return 'video must be a saved video id.';
  if (!Number.isInteger(b.frames) || b.frames < LIMITS.minFrames || b.frames > LIMITS.maxFrames)
    return `Use between ${LIMITS.minFrames} and ${LIMITS.maxFrames} frames.`;
  return null;
}

const PUBLIC = ['score', 'id', 'name', 'kind', 'frames', 'status', 'stage', 'progress', 'eta', 'error', 'detail', 'createdAt', 'queuedAt', 'startedAt', 'finishedAt', 'size', 'worker', 'format', 'updatedAt', 'pick', 'hasLog', 'keepFrames', 'prefer', 'method', 'isolate', 'room', 'renderQueue', 'video', 'phoneTries'];
// What the device making a splat may say about it, kept to its kind and size.
export function cleanProgress(u) {
  const out = {}; for (const [k, n] of [['stage', 40], ['detail', 300]]) if (typeof u?.[k] === 'string') out[k] = u[k].slice(0, n);
  for (const [k, hi] of [['progress', 1], ['eta', 86400]]) if (Number.isFinite(u?.[k])) out[k] = Math.min(hi, Math.max(0, u[k])); else if (u?.[k] === null) out[k] = null;
  return out;
}
export const isJpeg = b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const publicJob = j => Object.fromEntries(PUBLIC.filter(k => j[k] !== undefined).map(k => [k, j[k]]));

export function macState(hb, now) {
  if (!hb) return { online: false, lastSeen: null, reason: 'never' };
  const online = now - hb.at < MAC_ONLINE_MS;
  return { online, lastSeen: hb.at, busy: online && hb.busy, accepting: online && hb.accepting, power: hb.power, reason: online ? hb.reason : 'asleep', etaMin: hb.etaMin };
}

// Phones that can run WebGPU make splats themselves. A phone claims a job, posts progress every few seconds, and
// uploads the finished splat. If it goes quiet (tab closed, or iOS killed it for memory) the job can be claimed again
// next time the app is open, up to PHONE_TRIES times.
export const PHONE_STALE_MS = 150_000, PHONE_TRIES = 3, SPLAT_BYTES = 90 * 1024 * 1024;
// The Mac leaves a job someone chose to make on their phone alone this long (their phone may just be busy with another).
export const PHONE_HOLD_MS = 20 * 60_000;
export const macMayTake = (job, now) => job.prefer !== 'link' && (job.prefer !== 'phone' || now - (job.queuedAt || 0) > PHONE_HOLD_MS);

// Where a splat is made (since 2026-12-01): on the phone that filmed it ('phone'), or on another device of the
// owner's that opens the link it was given ('link': only that link's token can claim it while it waits). Splatify's own
// Mac only takes test-mode jobs that ask for it ('mac'); it isn't part of the service for anyone else.
export function canClaim(job, now, token) {
  if (job.prefer === 'mac') return false; // its owner chose the Mac
  if (job.status === 'queued' && job.prefer === 'link') return !!token && token === job.linkToken;
  if (job.status === 'queued') return true;
  if (job.status !== 'processing' || job.worker !== 'phone') return false;
  return (!!token && token === job.phoneToken) || now - (job.updatedAt || 0) > PHONE_STALE_MS;
}

// Who may delete a splat (2026-12-14: anyone with its link could). Its id is in every link to it, so that proves nothing. It takes the
// key given to the device that made it, the account it was made in, an account that showed the key or had it in its list before
// there were keys (the keepers table), or the site's owner.
export const mayDelete = (job, { uid = null, key = null, keeper = false, owner = false } = {}) => owner || keeper || !!(uid && job.owner === uid) || !!(key && job.deleteKey && key === job.deleteKey);
