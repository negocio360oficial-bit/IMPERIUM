/**
 * Genera las hojas de sprites de las tropas:  node tools/sprites/units.mjs [--only spearman] [--measure]
 *
 * 1. Descarga (una vez) KayKit Adventurers Character Pack 1.0 (CC0, Kay Lousberg) en .cache/.
 * 2. Renderiza cada tropa con sus animaciones (andar, quieto, atacar, morir,
 *    celebrar) en dos direcciones (de frente y de espaldas, mirando a la
 *    derecha; la izquierda se obtiene con flipX) con three.js en Chromium.
 * 3. Guarda apps/client/public/sprites/units/<tropa>.webp (+ -mask.webp con las
 *    piezas que se tiñen del color del reino) y el manifiesto
 *    apps/client/src/game/art/units.json.
 */
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const outDir = join(repo, 'apps/client/public/sprites/units');
const manifestPath = join(repo, 'apps/client/src/game/art/units.json');
const packDir = join(here, '.cache/kaykit-adventurers');
const chars = join(packDir, 'addons/kaykit_character_pack_adventures/Characters/gltf');

if (!existsSync(chars)) {
  mkdirSync(join(here, '.cache'), { recursive: true });
  execFileSync('git', ['clone', '--depth', '1', 'https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0.git', packDir], { stdio: 'inherit' });
}

// Celda de cada fotograma (px) y píxeles por unidad del mundo 3D.
const PPU = 30;
const DIRS = [
  { key: 'f', rot: 90 }, // de frente, hacia la derecha de la pantalla (+X de rejilla)
  { key: 'b', rot: 180 }, // de espaldas, hacia arriba a la derecha (−Y de rejilla)
];
const COMMON = (attack) => [
  { key: 'walk', clip: 'Walking_A', frames: 8, loop: true },
  { key: 'idle', clip: 'Idle', frames: 1, loop: true, at: 0 },
  attack,
  { key: 'die', clip: 'Death_A', frames: 6, loop: false },
  { key: 'cheer', clip: 'Cheer', frames: 6, loop: true },
];

const UNITS = [
  {
    name: 'spearman',
    model: 'Knight',
    body: ['Knight_'],
    weapons: ['Round_Shield'],
    team: ['Knight_Cape'],
    // Lanza propia en la mano derecha (KayKit no trae lanzas).
    props: [{ bone: 'handslotr', kind: 'spear', rot: [-Math.PI / 2, 0, 0], pos: [0, 0, 0] }],
    cell: { w: 84, h: 96, ax: 42, ay: 80 },
    anims: COMMON({ key: 'attack', clip: '1H_Melee_Attack_Stab', frames: 6, loop: true }),
  },
  {
    name: 'swordsman',
    model: 'Knight',
    body: ['Knight_'],
    weapons: ['1H_Sword', 'Rectangle_Shield', 'Knight_Helmet'],
    team: ['Knight_Cape'],
    cell: { w: 84, h: 84, ax: 42, ay: 72 },
    anims: COMMON({ key: 'attack', clip: '1H_Melee_Attack_Chop', frames: 6, loop: true }),
  },
  {
    name: 'archer',
    model: 'Rogue_Hooded',
    body: ['Rogue_'],
    weapons: ['2H_Crossbow'],
    team: ['Rogue_Cape'],
    cell: { w: 84, h: 84, ax: 42, ay: 72 },
    anims: COMMON({ key: 'attack', clip: '2H_Ranged_Shoot', frames: 6, loop: true }),
  },
  {
    name: 'cavalry',
    model: 'Knight',
    body: ['Knight_'],
    weapons: ['1H_Sword', 'Badge_Shield'],
    team: ['Knight_Cape'],
    horse: true,
    horseScale: 1.4,
    riderY: 1.2,
    riderZ: -0.1,
    cell: { w: 112, h: 128, ax: 56, ay: 106 },
    anims: [
      { key: 'walk', clip: 'Sit_Chair_Pose', frames: 8, loop: true, horseMode: 'gallop' },
      { key: 'idle', clip: 'Sit_Chair_Pose', frames: 1, loop: true, at: 0, horseMode: 'still' },
      { key: 'attack', clip: 'Sit_Chair_Pose', upper: '1H_Melee_Attack_Chop', frames: 6, loop: true, horseMode: 'rear' },
      { key: 'die', clip: 'Death_A', frames: 6, loop: false, horseMode: 'still', riderDrop: true },
      { key: 'cheer', clip: 'Sit_Chair_Pose', upper: 'Cheer', frames: 6, loop: true, horseMode: 'still' },
    ],
  },
];

// Máquinas y barcos: geometría propia (sin personaje ni clips).
const MACHINE_ANIMS = [
  { key: 'walk', frames: 8, loop: true },
  { key: 'idle', frames: 1, loop: true },
  { key: 'attack', frames: 6, loop: true },
  { key: 'die', frames: 6, loop: false },
  { key: 'cheer', frames: 6, loop: true },
];
UNITS.push(
  { name: 'catapult', machine: 'catapult', scale: 0.9, cell: { w: 112, h: 104, ax: 56, ay: 76 }, anims: MACHINE_ANIMS },
  { name: 'transport', machine: 'transport', scale: 0.8, cell: { w: 136, h: 120, ax: 68, ay: 82 }, anims: MACHINE_ANIMS },
  { name: 'warship', machine: 'warship', scale: 0.8, cell: { w: 144, h: 124, ax: 72, ay: 84 }, anims: MACHINE_ANIMS },
);

const roots = { '/three/': join(here, 'node_modules/three/'), '/chars/': chars + '/', '/': here + '/' };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png' };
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
await page.goto(`http://127.0.0.1:${port}/units.html`);
await page.waitForFunction(() => window.ready);

if (process.argv.includes('--measure')) {
  for (const m of ['Knight', 'Rogue_Hooded']) console.log(m, await page.evaluate((x) => window.measure(x), m));
} else {
  const onlyIdx = process.argv.indexOf('--only');
  const only = onlyIdx > 0 ? new RegExp(process.argv[onlyIdx + 1]) : null;
  mkdirSync(outDir, { recursive: true });
  const manifest = {};
  for (const u of UNITS) {
    if (only && !only.test(u.name)) continue;
    const r = await page.evaluate((j) => window.renderUnit(j), { ...u, ppu: PPU, dirs: DIRS });
    writeFileSync(join(outDir, `${u.name}.webp`), Buffer.from(r.base.split(',')[1], 'base64'));
    writeFileSync(join(outDir, `${u.name}-mask.webp`), Buffer.from(r.mask.split(',')[1], 'base64'));
    const rows = {};
    for (const l of r.layout) rows[`${l.anim}:${l.dir}`] = { row: l.row, frames: l.frames };
    manifest[u.name] = { w: u.cell.w, h: u.cell.h, ax: u.cell.ax, ay: u.cell.ay, cols: r.cols, rows };
    console.log(`${u.name}: ${r.cols}×${r.rows} fotogramas`);
  }
  if (!only) writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
}
await browser.close();
server.close();
