// node recent.mjs [hours]: splats created on the live site in the last hours (developer route, the Mac worker's key)
import { readFileSync } from 'node:fs'; import { join } from 'node:path'; import { homedir } from 'node:os';
const cfg = JSON.parse(readFileSync(join(homedir(), 'Library/Application Support/Splatlet/config.json'), 'utf8'));
const since = Date.now() - (+process.argv[2] || 48) * 36e5;
const r = await fetch(`https://splatify.net/api/worker/recent?since=${since}`, { headers: { authorization: `Bearer ${cfg.token}` } }).then(r => r.json());
for (const j of r.jobs || [r]) console.log(j.id, JSON.stringify(j.name), j.status, j.stage, j.worker || '-', j.method, j.frames, 'tries', j.phoneTries ?? '-', 'owner', j.owner, new Date(j.createdAt).toLocaleString(), '| upd', j.updatedAt ? new Date(j.updatedAt).toLocaleString() : '', '|', (j.detail || '').slice(0, 70), j.error || '');
