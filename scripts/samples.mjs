// Fetches the test videos sent from phones in sample mode (#sample=<key>, js/sample.js) into public/lab/_bench/samples/,
// one .mov/.mp4 and one .json (name, note, phone) each, skipping those already here.
//   node scripts/samples.mjs            the key from ~/.splatify/sample-key (or SAMPLE_KEY), from splatify.net
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.SPLATIFY_URL || process.env.SPLATTLE_URL || 'https://splatify.net'; // SPLATTLE_URL: the name before the rename
const keyFile = [join(homedir(), '.splatify', 'sample-key'), join(homedir(), '.splattle', 'sample-key')].find(existsSync); // ~/.splattle before the rename
const key = process.env.SAMPLE_KEY || readFileSync(keyFile ?? join(homedir(), '.splatify', 'sample-key'), 'utf8').trim();
const dir = new URL('../public/lab/_bench/samples/', import.meta.url).pathname; mkdirSync(dir, { recursive: true });
const get = p => fetch(`${BASE}/api/samples${p}`, { headers: { 'x-sample-key': key } });
const { samples = [], error } = await get('').then(r => r.json());
if (error) throw new Error(error);
for (const s of samples) {
  const file = join(dir, `${s.id}.${s.key.split('.').pop()}`);
  if (s.status !== 'sent') { console.log(`${s.id}  still uploading (${s.name})`); continue; }
  if (existsSync(file)) continue;
  const r = await get(`/${s.id}`); if (!r.ok) { console.log(`${s.id}  ${r.status}`); continue; }
  writeFileSync(file, Buffer.from(await r.arrayBuffer())); writeFileSync(file.replace(/\.\w+$/, '.json'), JSON.stringify(s, null, 1));
  console.log(`${s.id}  ${(s.size / 1048576).toFixed(0)} MB  ${s.note || s.name}`);
}
console.log(`${samples.length} sample(s) on the server`);
