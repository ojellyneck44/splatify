// Deploys the site to Cloudflare Pages: the lab-phone-training preview by default, or production with `main`
// (npm run deploy). It uploads a copy of public/ without the local-only test folders (public/lab/_scene, _bench: big,
// git-ignored), with every "?v=N" in the app's script and style links swapped for the current commit: splatify.net's
// Cloudflare zone tells browsers to cache scripts for 4 hours whatever public/_headers says, so phones would keep
// running the old app after a deploy unless the URLs change.
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { execSync } from 'node:child_process';

const branch = process.argv[2] || 'lab-phone-training';
const rev = execSync('git rev-parse --short HEAD').toString().trim() + (execSync('git status --porcelain').toString().trim() ? `-${Date.now().toString(36)}` : '');
const out = mkdtempSync(join(tmpdir(), 'splatlet-deploy-'));
// vendor/brush-js: Brush's WebAssembly (35.6 MB) is over Pages' 25 MiB a file; a lab experiment until it ships split
const localOnly = src => { const parts = relative('public', src).split(sep); return (parts[0] === 'lab' && ['_scene', '_bench', '_mesh', '_art'].includes(parts[1])) || (parts[0] === 'vendor' && parts[1] === 'brush-js') || (parts[0] === 'models' && /-fp16\.onnx$/.test(parts[1])); }; // fp16 depth model (47 MB): lab only
cpSync('public', out, { recursive: true, filter: src => !localOnly(src) });

let stamped = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (relative(out, p) !== 'vendor') walk(p); continue; }
    if (!/\.(html|js|css)$/.test(name)) continue;
    const s = readFileSync(p, 'utf8'), t = s.replace(/\?v=\d+(?=['"`)])/g, `?v=${rev}`);
    if (t !== s) { writeFileSync(p, t); stamped++; }
  }
})(out);
// Splat.js is edited here but its files import each other by plain names: each gets the version too, or a phone can mix a saved
// old file with new ones (the likely cause of Splat 27's missing head, 2026-12-22)
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.m?js$/.test(name) || /\.min\./.test(name)) continue;
    const s = readFileSync(p, 'utf8'), t = s.replace(/(\b(?:from|import)\s*\(?\s*)(['"])(\.\.?\/[^'"?]+\.m?js)\2/g, `$1$2$3?v=${rev}$2`);
    if (t !== s) { writeFileSync(p, t); stamped++; }
  }
})(join(out, 'vendor', 'splatjs-a84620c'));
console.log(`deploying ${branch} at ${rev} (${stamped} files stamped)`);
try {
  execSync(`npx wrangler pages deploy "${out}" --branch ${branch} --commit-dirty=true`, { stdio: 'inherit' });
} finally {
  rmSync(out, { recursive: true, force: true });
}
