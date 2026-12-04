import { UNITS, UNIT_TYPES, armyAttack, cityDefense, emptyTroops, totalTroops, type TroopCounts } from './military.js';
import type { ResearchLevels } from './research.js';
import type { ResourceKey, Resources } from './resources.js';

/**
 * Mapa del mundo, marchas y combate. Todo se calcula en el servidor: el
 * cliente solo elige objetivo y tropas. Las reglas son deterministas (sin
 * azar) para que un informe pueda reproducirse y auditarse.
 */

/** Lado del mapa en casillas. */
export const MAP_SIZE = 64;
/** Marchas que pueden estar fuera a la vez por ciudad. */
export const MARCH_SLOTS = 2;
/** Nivel de Castillo por debajo del cual una ciudad no puede ser atacada. */
export const PROTECTION_CASTLE_LEVEL = 5;
/** Recursos que se pueden saquear (los caballos no se roban). */
export const LOOT_KEYS: ResourceKey[] = ['wood', 'stone', 'food', 'iron', 'gold'];

export type TargetKind = 'camp' | 'city';

export interface Tile {
  x: number;
  y: number;
}

/** Casilla a partir de coordenadas normalizadas (0..1) del reino. */
export function tileOf(nx: number, ny: number): Tile {
  const c = (v: number) => Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(v * MAP_SIZE)));
  return { x: c(nx), y: c(ny) };
}

export function tileDistance(a: Tile, b: Tile): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Duración del viaje de ida (segundos): manda la unidad más lenta. */
export function marchTimeSec(troops: TroopCounts, distance: number, gameSpeed: number): number {
  let slowest = 0;
  for (const u of UNIT_TYPES) if (troops[u] > 0) slowest = Math.max(slowest, UNITS[u].speedMinPerTile);
  const raw = slowest * 60 * Math.max(1, distance);
  return Math.max(10, Math.round(raw / Math.max(gameSpeed, 0.01)));
}

export function carryCapacity(troops: TroopCounts): number {
  return UNIT_TYPES.reduce((a, u) => a + troops[u] * UNITS[u].carry, 0);
}

// ── Campamentos de bandidos (PvE) ───────────────────────────────────────
export const CAMP_MAX_LEVEL = 10;

export function campTroops(level: number): TroopCounts {
  const l = Math.max(1, Math.min(CAMP_MAX_LEVEL, level));
  return {
    spearman: Math.round(12 * Math.pow(l, 1.6)),
    archer: Math.round(6 * Math.pow(l, 1.6)),
    cavalry: l >= 4 ? Math.round(2 * Math.pow(l, 1.5)) : 0,
  };
}

/** Defensa de un campamento: sus tropas, sin murallas ni investigaciones. */
export function campDefense(level: number): number {
  return cityDefense({ wall: 0, watchtower: 0 }, campTroops(level)).total;
}

/** Botín de un campamento (antes de la capacidad de carga). */
export function campLoot(level: number): Partial<Resources> {
  const base = Math.round(400 * Math.pow(Math.max(1, level), 1.5));
  return { wood: base, stone: base, food: base, iron: Math.round(base * 0.5), gold: Math.round(base * 0.4) };
}

/** Minutos de juego que tarda un campamento en rearmarse tras ser saqueado. */
export const CAMP_RESPAWN_MIN = 30;

export function campRespawnMs(gameSpeed: number): number {
  return Math.max(30_000, Math.round((CAMP_RESPAWN_MIN * 60_000) / Math.max(gameSpeed, 0.01)));
}

export function campXp(level: number): number {
  return 25 * level;
}

// ── Saqueo de ciudades (PvP) ────────────────────────────────────────────
/** Cantidad protegida por el Almacén: no se puede saquear. */
export function protectedAmount(warehouseLevel: number): number {
  return 1000 + 600 * Math.max(0, warehouseLevel);
}

/** Fracción de lo no protegido que se puede llevar un atacante victorioso. */
export const RAID_FRACTION = 0.25;

export function cityLootable(resources: Resources, warehouseLevel: number): Partial<Resources> {
  const safe = protectedAmount(warehouseLevel);
  const out: Partial<Resources> = {};
  for (const k of LOOT_KEYS) {
    const v = Math.floor(Math.max(0, resources[k] - safe) * RAID_FRACTION);
    if (v > 0) out[k] = v;
  }
  return out;
}

/** Reparte la capacidad de carga entre los recursos disponibles, en proporción. */
export function takeLoot(available: Partial<Resources>, capacity: number): Partial<Resources> {
  const total = LOOT_KEYS.reduce((a, k) => a + (available[k] ?? 0), 0);
  if (total <= 0 || capacity <= 0) return {};
  const ratio = Math.min(1, capacity / total);
  const out: Partial<Resources> = {};
  for (const k of LOOT_KEYS) {
    const v = Math.floor((available[k] ?? 0) * ratio);
    if (v > 0) out[k] = v;
  }
  return out;
}

// ── Combate ─────────────────────────────────────────────────────────────
export interface BattleSide {
  troops: TroopCounts;
  research?: ResearchLevels;
}

export interface BattleDefender extends BattleSide {
  wall: number;
  watchtower: number;
  /** Las ciudades conservan parte de sus tropas al perder; los campamentos no. */
  kind: TargetKind;
}

export interface BattleResult {
  win: boolean;
  attackPower: number;
  defensePower: number;
  attackerLost: TroopCounts;
  defenderLost: TroopCounts;
}

/** Bajas del ganador: crecen cuanto más igualada fue la batalla. */
const winnerLossFraction = (loser: number, winner: number) => Math.min(0.9, 0.5 * Math.pow(loser / Math.max(1, winner), 1.5));

function applyLoss(troops: TroopCounts, fraction: number): TroopCounts {
  const out = emptyTroops();
  for (const u of UNIT_TYPES) out[u] = Math.min(troops[u], Math.round(troops[u] * fraction));
  return out;
}

/**
 * Batalla en una sola ronda: ataque total del atacante contra defensa total
 * del defensor (muralla, torre y tropas). Gana quien tenga más; empate = gana
 * el defensor. El perdedor que ataca pierde todas sus tropas; una ciudad que
 * pierde pierde el 70 % de sus tropas (el resto se refugia); un campamento,
 * todas.
 */
export function resolveBattle(attacker: BattleSide, defender: BattleDefender): BattleResult {
  const attackPower = armyAttack(attacker.troops, attacker.research);
  const defensePower = cityDefense({ wall: defender.wall, watchtower: defender.watchtower }, defender.troops, defender.research).total;
  const win = totalTroops(attacker.troops) > 0 && attackPower > defensePower;
  if (win) {
    return {
      win,
      attackPower,
      defensePower,
      attackerLost: applyLoss(attacker.troops, winnerLossFraction(defensePower, attackPower)),
      defenderLost: applyLoss(defender.troops, defender.kind === 'camp' ? 1 : 0.7),
    };
  }
  return {
    win,
    attackPower,
    defensePower,
    attackerLost: applyLoss(attacker.troops, 1),
    defenderLost: applyLoss(defender.troops, winnerLossFraction(attackPower, defensePower)),
  };
}

export function subtractTroops(a: TroopCounts, b: TroopCounts): TroopCounts {
  const out = emptyTroops();
  for (const u of UNIT_TYPES) out[u] = Math.max(0, a[u] - b[u]);
  return out;
}

export function addTroops(a: TroopCounts, b: TroopCounts): TroopCounts {
  const out = emptyTroops();
  for (const u of UNIT_TYPES) out[u] = a[u] + b[u];
  return out;
}

/** Experiencia por una batalla ganada contra una ciudad. */
export function raidXp(defenderLost: TroopCounts): number {
  return Math.round(UNIT_TYPES.reduce((a, u) => a + defenderLost[u] * UNITS[u].power, 0) * 0.2);
}
