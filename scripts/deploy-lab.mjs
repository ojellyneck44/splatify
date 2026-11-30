// Deploys the site to Cloudflare Pages: the lab-phone-training preview by default, or production with `main`
// (npm run deploy). The local-only test folders under public/lab/ (_scene, _bench: big, git-ignored) are moved aside
// for the upload and put back afterwards.
import { renameSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const branch = process.argv[2] || 'lab-phone-training';
const aside = mkdtempSync(join(tmpdir(), 'splatlet-lab-'));
const local = ['_scene', '_bench'].filter(d => existsSync(join('public/lab', d)));
for (const d of local) renameSync(join('public/lab', d), join(aside, d));
try {
  execSync(`npx wrangler pages deploy --branch ${branch} --commit-dirty=true`, { stdio: 'inherit' });
} finally {
  for (const d of local) renameSync(join(aside, d), join('public/lab', d));
}
