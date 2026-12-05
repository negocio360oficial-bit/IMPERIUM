import { emptyTroops, type TroopCounts } from './military.js';
import type { Resources } from './resources.js';

/**
 * Aldeas conquistables. Al ganar un ataque contra una aldea, el atacante la
 * conquista (si tiene hueco según su Castillo) y empieza a cobrar un tributo
 * por hora que se acumula hasta un máximo y se recoge desde el mapa. Las aldeas
 * de las islas solo se alcanzan por mar, con barcos de transporte.
 * Todas las reglas las aplica el servidor.
 */
export const VILLAGE_MAX_LEVEL = 10;
/** Horas de tributo que se acumulan como máximo. */
export const VILLAGE_TRIBUTE_CAP_H = 8;

/** Islas del mapa (centro en casillas y radio). El cliente las dibuja; el servidor coloca allí sus aldeas. */
export const ISLANDS: { x: number; y: number; r: number; name: string }[] = [
  { x: 6, y: 7, r: 3.2, name: 'Isla del Norte' },
  { x: 57, y: 6, r: 3.2, name: 'Isla del Ámbar' },
  { x: 6, y: 57, r: 3.2, name: 'Isla de la Niebla' },
  { x: 57, y: 57, r: 3.4, name: 'Isla del Dragón' },
];

/** Aldeas que puede tener un señor: 1 + 1 cada 5 niveles de Castillo (máx. 6). */
export function villageSlots(castleLevel: number): number {
  return Math.min(6, 1 + Math.floor(Math.max(0, castleLevel) / 5));
}

/** Milicia que defiende una aldea (siempre la misma para su nivel, tenga dueño o no). */
export function villageGuards(level: number, island = false): TroopCounts {
  const l = Math.max(1, Math.min(VILLAGE_MAX_LEVEL, level));
  const m = island ? 1.3 : 1;
  return {
    ...emptyTroops(),
    spearman: Math.round(15 * Math.pow(l, 1.6) * m),
    archer: Math.round(8 * Math.pow(l, 1.6) * m),
    swordsman: l >= 3 ? Math.round(4 * Math.pow(l, 1.5) * m) : 0,
  };
}

/** Empalizada de la aldea (nivel de muralla equivalente). */
export function villageWall(level: number): number {
  return Math.floor(Math.max(1, level) / 2);
}

/** Tributo por hora (antes de la velocidad del mundo). */
export function villageTributePerHour(level: number, island = false): Partial<Resources> {
  const l = Math.max(1, Math.min(VILLAGE_MAX_LEVEL, level));
  const m = island ? 1.5 : 1;
  return { wood: 60 * l * m, stone: 60 * l * m, food: 60 * l * m, iron: 20 * l * m, gold: 25 * l * m };
}

/** Tributo acumulado entre `from` y `to` (enteros, con el tope de horas). */
export function villageTribute(level: number, island: boolean, from: number, to: number, gameSpeed: number): Partial<Resources> {
  const hours = Math.min(VILLAGE_TRIBUTE_CAP_H, (Math.max(0, to - from) / 3_600_000) * gameSpeed);
  const out: Partial<Resources> = {};
  for (const [k, v] of Object.entries(villageTributePerHour(level, island)) as [keyof Resources, number][]) {
    const n = Math.floor(v * hours);
    if (n > 0) out[k] = n;
  }
  return out;
}

/** Botín de una aldea libre (sus reservas) al conquistarla. */
export function villageStash(level: number, island = false): Partial<Resources> {
  return villageTribute(level, island, 0, 2 * 3_600_000, 1);
}

export function villageXp(level: number, island = false): number {
  return Math.round(60 * Math.pow(level, 1.4) * (island ? 1.5 : 1));
}
