// Copies the website's own scan and model engine (public/js and what it loads) into the app, so an iPhone splat made in the app is made by
// the same code as on splatify.net: node ios/bundle-web.mjs. Run it before every build; the copy (Sources/Splatify/Web) isn't committed.
// Everything it needs is inside the app: Apple doesn't allow code to be downloaded after install (guideline 2.5.2), so the two libraries the
// site loads from a CDN (onnxruntime-web and PlayCanvas, both MIT) are taken from npm once, at the versions the site names, and kept in .web-cache.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), pub = join(here, '../public'), out = join(here, 'Sources/Splatify/Web'), cache = join(here, '.web-cache');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true }); mkdirSync(cache, { recursive: true });
const copy = (from, to = from) => cpSync(join(pub, from), join(out, to), { recursive: true, filter: f => !f.endsWith('.DS_Store') });
for (const d of ['js', 'css', 'fonts', 'anims', 'vendor/splatjs-a84620c', 'vendor/colmap-wasm-0.1.0-p1', 'models/body', 'models/face', 'models/face-landmarks.onnx', 'models/u2netp.onnx', 'icon.svg', 'lab/orbit.js']) copy(d);
cpSync(join(here, 'Engine'), out, { recursive: true });

const ver = (file, name) => readFileSync(join(pub, 'js', file), 'utf8').match(name)?.[1] ?? (() => { throw new Error(`no version in ${file}`); })();
const ort = ver('cutout.js', /ORT_VER = '([\d.]+)'/), pc = ver('viewer.js', /playcanvas@([\d.]+)/);
const npm = (pkg, v, files, to) => {
  const dir = join(cache, `${pkg}-${v}`);
  if (!existsSync(dir)) { mkdirSync(dir); execFileSync('npm', ['pack', `${pkg}@${v}`, '--pack-destination', dir], { stdio: 'ignore' }); execFileSync('tar', ['xzf', join(dir, readdirSync(dir).find(f => f.endsWith('.tgz'))), '-C', dir]); }
  mkdirSync(join(out, to), { recursive: true }); for (const f of files) cpSync(join(dir, 'package', f), join(out, to, f.split('/').pop()));
};
npm('onnxruntime-web', ort, ['dist/ort.wasm.min.mjs', 'dist/ort-wasm-simd-threaded.mjs', 'dist/ort-wasm-simd-threaded.wasm'], 'vendor/ort');
npm('playcanvas', pc, ['build/playcanvas.min.mjs'], 'vendor/playcanvas');

// One address per file: with "?v=N" left on, two files asking for different N would each get their own copy of a module
const model = readFileSync(join(pub, 'js/print-page.js'), 'utf8').match(/mesh-worker\.js\?v=(\d+)/)[1];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f); if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(m?js|html|css)$/.test(f) || /\.min\.m?js$/.test(f)) continue;
    const s = readFileSync(p, 'utf8'), t = s.replace(/\?v=[\w-]+(?=['"`)])/g, '')
      .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/onnxruntime-web@(\$\{ORT_VER\}|[\d.]+)\/dist\//g, '/vendor/ort/').replace(/ort\.\$\{cpu \? 'wasm' : 'webgpu'\}\.min\.mjs/g, 'ort.wasm.min.mjs').replace(/ort\.webgpu\.min\.mjs/g, 'ort.wasm.min.mjs')
      .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/playcanvas@[\d.]+\/build\/playcanvas\.mjs/g, '/vendor/playcanvas/playcanvas.min.mjs');
    if (/cdn\.jsdelivr|unpkg\.com|esm\.sh/.test(t)) throw new Error(`${p} still loads code from the web`);
    if (t !== s) writeFileSync(p, t);
  }
})(out);
// Every file the engine asks for by name is here: a missing one is only noticed when a run gets that far (lab/orbit.js, 5 minutes in)
const missing = [], skip = /^[^./]|^\/(api|local)\/|^\/engine\.json|\$\{/;
(function check(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f); if (statSync(p).isDirectory()) { check(p); continue; }
    if (!/\.m?js$/.test(f) || /\.min\.m?js$/.test(f)) continue;
    for (const [, ref] of readFileSync(p, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|new URL\(\s*|fetch\(\s*)['"`]([^'"`\n]+)['"`]/g)) if (!skip.test(ref) && !existsSync(ref.startsWith('/') ? join(out, ref) : resolve(dir, ref))) missing.push(`${p.slice(out.length + 1)} -> ${ref}`);
  }
})(out);
if (missing.length) { console.error(`not in the app:\n  ${missing.join('\n  ')}`); process.exit(1); }
const rev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: here }).toString().trim();
writeFileSync(join(out, 'engine.json'), JSON.stringify({ rev, model: `m${model}` }));
console.log(`web engine ${rev} bundled`);
