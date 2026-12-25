// node scripts/dev/thumbs.mjs OUTDIR IDS.txt [SHARD OF]: each live splat's own picture (js/thumb.js) as OUTDIR/<id>.jpg, for scans made before
// the app drew one. IDS.txt: a job id at the start of each line. AGAIN=1 redraws. Upload: put.sh jobs/<id>/pic.jpg OUTDIR/<id>.jpg
import { readFileSync, existsSync, mkdirSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
import { readSplats } from '../../public/js/mesh.js?v=29'; import { drawThumb } from '../../public/js/thumb.js';
const [OUT, IDS, K = '0', N = '1'] = process.argv.slice(2); mkdirSync(OUT, { recursive: true });
const get = async (id, f) => { for (let k = 0; k < 3; k++) { const r = await fetch(`https://splatify.net/api/jobs/${id}/${f}`).catch(() => null); if (r?.ok) return r.arrayBuffer(); if (r?.status === 404) return null; await new Promise(q => setTimeout(q, 1000)); } return null; };
for (const id of readFileSync(IDS, 'utf8').trim().split('\n').map(l => l.split(/\s/)[0]).filter((_, i) => i % N == K)) {
  const out = `${OUT}/${id}.jpg`; if (existsSync(out) && !process.env.AGAIN) continue;
  try {
    const v = await get(id, 'view.json'), b = v && await get(id, 'splat.ply?r=2'); if (!b) { console.log(id, 'no files'); continue; }
    const T = drawThumb(readSplats(b), JSON.parse(Buffer.from(v))); if (!T) { console.log(id, 'no view'); continue; }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${T.w}x${T.h}`, '-i', '-', '-q:v', '3', '-frames:v', '1', out], { input: Buffer.from(T.rgba.buffer) }); console.log(id, 'ok');
  } catch (e) { console.log(id, 'failed', e.message); }
}
