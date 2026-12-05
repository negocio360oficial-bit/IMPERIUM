import { ISLANDS, MAP_SIZE, VILLAGE_MAX_LEVEL } from '@imperium/shared';
import type { VillageRecord } from '../persistence/repository.js';
import { generateCamps } from './camps.js';

/**
 * Aldeas del mundo: unas en tierra firme y una en cada isla. Se generan de
 * forma determinista (misma semilla = mismas aldeas) para que la base de datos
 * y el modo local coincidan. `npm run villages:sql -w @imperium/server` imprime el INSERT.
 */
export const LAND_VILLAGES = 20;

const NAMES = ['Aldea de Robledo', 'Villa del Molino', 'Aldea del Vado', 'Pueblo de Encinar', 'Aldea de Piedrahita', 'Villa de los Sauces', 'Aldea del Cerro', 'Pueblo de Valdelobos', 'Aldea de Fuentefría', 'Villa del Trigo'];
const ISLAND_NAMES = ['Puerto Gaviota', 'Ámbar Viejo', 'Faro Brumoso', 'Roca del Dragón'];

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stableUuid(rnd: () => number): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(rnd() * 16).toString(16)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-b${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function generateVillages(): Omit<VillageRecord, 'ownerId' | 'collectedAt'>[] {
  const rnd = mulberry32(0x7b1e55);
  const taken = new Set(generateCamps().map((c) => `${c.x}:${c.y}`));
  const out: Omit<VillageRecord, 'ownerId' | 'collectedAt'>[] = [];
  let n = 0;
  while (out.length < LAND_VILLAGES) {
    const x = 4 + Math.floor(rnd() * (MAP_SIZE - 8));
    const y = 4 + Math.floor(rnd() * (MAP_SIZE - 8));
    const id = stableUuid(rnd);
    const lvl = rnd();
    const nx = (x / MAP_SIZE - 0.5) * 2;
    const ny = (y / MAP_SIZE - 0.5) * 2;
    if (Math.hypot(nx * 0.95, ny * 1.05) > 0.75) continue;
    // Separadas de campamentos y de otras aldeas.
    let near = false;
    for (const k of taken) {
      const [kx, ky] = k.split(':').map(Number);
      if (Math.hypot(kx! - x, ky! - y) < 2.5) near = true;
    }
    if (near) continue;
    taken.add(`${x}:${y}`);
    const level = Math.min(8, 1 + Math.floor(Math.pow(lvl, 1.6) * 8));
    out.push({ id, name: NAMES[n++ % NAMES.length]!, level, x, y, island: false });
  }
  ISLANDS.forEach((isl, i) => {
    const id = stableUuid(rnd);
    out.push({ id, name: ISLAND_NAMES[i]!, level: Math.min(VILLAGE_MAX_LEVEL, 7 + i), x: isl.x, y: isl.y, island: true });
  });
  return out;
}

/** SQL de siembra (idempotente) para la migración. */
export function villagesSql(): string {
  const rows = generateVillages().map((v) => `  ('${v.id}', '${v.name.replace(/'/g, "''")}', ${v.level}, ${v.x}, ${v.y}, ${v.island})`);
  return `insert into public.villages (id, name, level, x, y, island) values\n${rows.join(',\n')}\non conflict (id) do nothing;`;
}
