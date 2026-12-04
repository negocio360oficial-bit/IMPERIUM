import { CAMP_MAX_LEVEL, MAP_SIZE } from '@imperium/shared';
import type { CampRecord } from '../persistence/repository.js';

/**
 * Campamentos de bandidos del mundo. Se generan de forma determinista (misma
 * semilla = mismos campamentos), así la base de datos y el modo local tienen
 * el mismo mapa. `npm run camps:sql -w @imperium/server` imprime el INSERT.
 */

export const CAMP_COUNT = 48;

const NAMES = ['Campamento de bandidos', 'Guarida de forajidos', 'Fortín saqueador', 'Cubil de mercenarios', 'Bastión renegado'];

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** UUID v4 con formato válido a partir del generador (estable entre ejecuciones). */
function stableUuid(rnd: () => number): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(rnd() * 16).toString(16)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function generateCamps(): Omit<CampRecord, 'defeatedUntil'>[] {
  const rnd = mulberry32(0x1a9e2f);
  const taken = new Set<string>();
  const out: Omit<CampRecord, 'defeatedUntil'>[] = [];
  while (out.length < CAMP_COUNT) {
    const x = 2 + Math.floor(rnd() * (MAP_SIZE - 4));
    const y = 2 + Math.floor(rnd() * (MAP_SIZE - 4));
    const id = stableUuid(rnd);
    const key = `${x}:${y}`;
    // Solo en tierra firme: la costa del mapa es una elipse (ver drawRealm en el cliente).
    const nx = (x / MAP_SIZE - 0.5) * 2;
    const ny = (y / MAP_SIZE - 0.5) * 2;
    if (Math.hypot(nx * 0.95, ny * 1.05) > 0.8) continue;
    if (taken.has(key)) continue;
    taken.add(key);
    // Más campamentos de nivel bajo que alto.
    const level = Math.min(CAMP_MAX_LEVEL, 1 + Math.floor(Math.pow(rnd(), 1.8) * CAMP_MAX_LEVEL));
    const name = `${NAMES[Math.min(NAMES.length - 1, Math.floor((level - 1) / 2))]}`;
    out.push({ id, name, level, x, y });
  }
  return out;
}

/** SQL de siembra (idempotente) para la migración. */
export function campsSql(): string {
  const rows = generateCamps().map((c) => `  ('${c.id}', '${c.name.replace(/'/g, "''")}', ${c.level}, ${c.x}, ${c.y})`);
  return `insert into public.npc_camps (id, name, level, x, y) values\n${rows.join(',\n')}\non conflict (id) do nothing;`;
}
