/**
 * Genera los sprites de la ciudad:  node tools/sprites/build.mjs [--only patrón]
 *
 * 1. Descarga (una vez) KayKit Medieval Hexagon Pack 1.0 (CC0) en .cache/.
 * 2. Renderiza cada composición de sprites.config.mjs con three.js en Chromium
 *    sin pantalla (Playwright) y guarda PNG recortados en
 *    apps/client/public/sprites/ junto a un manifiesto con anclas.
 */
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import jobs from './sprites.config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const outDir = join(repo, 'apps/client/public/sprites');
const manifestPath = join(repo, 'apps/client/src/game/art/sprites.json');
const kaykitDir = join(here, '.cache/kaykit');
const assets = join(kaykitDir, 'addons/kaykit_medieval_hexagon_pack/Assets/gltf');

if (!existsSync(assets)) {
  mkdirSync(join(here, '.cache'), { recursive: true });
  execFileSync('git', ['clone', '--depth', '1', 'https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0.git', kaykitDir], { stdio: 'inherit' });
}

const roots = {
  '/three/': join(here, 'node_modules/three/'),
  '/kaykit/': assets + '/',
  '/': here + '/',
};
const types = { '.html': 'text/html', '.js': 'text/javascript', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.png': 'image/png', '.webp': 'image/webp' };
const server = createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const prefix = Object.keys(roots).find((p) => url.startsWith(p));
  const file = normalize(join(roots[prefix], url.slice(prefix.length)));
  if (!file.startsWith(roots[prefix]) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`http://127.0.0.1:${port}/render.html`);
await page.waitForFunction(() => window.ready);

const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > 0 ? new RegExp(process.argv[onlyIdx + 1]) : null;
mkdirSync(outDir, { recursive: true });
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
let n = 0;
for (const job of jobs) {
  if (only && !only.test(job.name)) continue;
  const r = await page.evaluate((j) => window.renderJob(j), job);
  writeFileSync(join(outDir, `${job.name}.webp`), Buffer.from(r.png.split(',')[1], 'base64'));
  manifest[job.name] = { w: r.w, h: r.h, ax: r.ax, ay: r.ay, tx: r.tx, ty: r.ty };
  n++;
  process.stdout.write(`\r${n} sprites…`);
}
const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
writeFileSync(manifestPath, JSON.stringify(sorted, null, 1) + '\n');
console.log(`\n${n} sprites → ${outDir}`);
await browser.close();
server.close();
