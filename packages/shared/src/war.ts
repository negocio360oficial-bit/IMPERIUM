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

/** camp = campamento de bandidos, city = ciudad de otro jugador, march = ejército enemigo en camino (emboscada), village = aldea conquistable. */
export type TargetKind = 'camp' | 'city' | 'march' | 'village';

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

// ── Posición de una marcha y emboscadas ───────────────────────────────
export interface MarchPath {
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  state: 'outbound' | 'returning';
  departAt: number;
  arriveAt: number;
  returnAt: number;
}

/** Posición (en casillas, con decimales) de una marcha en el instante t. */
export function marchPosition(m: MarchPath, t: number): { x: number; y: number } {
  const back = m.state === 'returning';
  // En la vuelta, departAt marca el inicio del tramo (fin de la batalla o acelerador);
  // en marchas antiguas la vuelta empezaba al llegar.
  const t0 = back ? Math.max(m.departAt, m.arriveAt) : m.departAt;
  const t1 = back ? m.returnAt : m.arriveAt;
  const p = Math.min(1, Math.max(0, (t - t0) / Math.max(1, t1 - t0)));
  const [ax, ay, bx, by] = back ? [m.targetX, m.targetY, m.originX, m.originY] : [m.originX, m.originY, m.targetX, m.targetY];
  return { x: ax + (bx - ax) * p, y: ay + (by - ay) * p };
}

// ── Aceleradores de marcha ──────────────────────────────────────────────
export type SpeedupMode = 'half' | 'instant';
/** Gemas por cada minuto de juego que se ahorra. */
export const SPEEDUP_GEMS_PER_MINUTE = 1;

/** Coste (gemas) y tiempo ahorrado al acelerar lo que le queda a una marcha. */
export function speedupCost(remainingMs: number, mode: SpeedupMode, gameSpeed: number): { gems: number; saveMs: number } {
  const rem = Math.max(0, remainingMs);
  const saveMs = mode === 'instant' ? rem : Math.floor(rem / 2);
  const minutes = (saveMs * gameSpeed) / 60_000;
  return { gems: saveMs > 0 ? Math.max(1, Math.ceil(minutes * SPEEDUP_GEMS_PER_MINUTE)) : 0, saveMs };
}

/** Duración del viaje de vuelta (ms) con las tropas que quedan. */
export function returnLegMs(m: Pick<MarchPath, 'originX' | 'originY' | 'targetX' | 'targetY'> & { troops: TroopCounts }, gameSpeed: number): number {
  return marchTimeSec(m.troops, tileDistance({ x: m.originX, y: m.originY }, { x: m.targetX, y: m.targetY }), gameSpeed) * 1000;
}

/** attack = ir a combatir; support = reforzar la defensa de otra ciudad. */
export type MarchMission = 'attack' | 'support';

/** Instante en que termina el tramo actual de una marcha (llegada o regreso). */
export function marchPhaseEnd(m: MarchPath): number {
  return m.state === 'returning' ? m.returnAt : m.arriveAt;
}

/** Una emboscada debe llegar al menos este tiempo antes de que el ejército enemigo termine su tramo. */
export const INTERCEPT_MARGIN_MS = 3000;

/**
 * Primer instante en que unas tropas que salen de `from` ahora pueden
 * alcanzar a la marcha `target` antes de que termine su tramo actual.
 * Devuelve null si no llegan a tiempo.
 */
export function findIntercept(
  from: Tile,
  troops: TroopCounts,
  gameSpeed: number,
  target: MarchPath,
  now: number,
): { at: number; x: number; y: number } | null {
  const end = marchPhaseEnd(target) - INTERCEPT_MARGIN_MS;
  if (end <= now) return null;
  const reach = (t: number) => {
    const p = marchPosition(target, t);
    return now + marchTimeSec(troops, tileDistance(from, p), gameSpeed) * 1000 <= t;
  };
  const STEPS = 240;
  let prev = now;
  for (let i = 1; i <= STEPS; i++) {
    const t = now + ((end - now) * i) / STEPS;
    if (reach(t)) {
      // Afina entre el paso anterior y este.
      let lo = prev;
      let hi = t;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (reach(mid)) hi = mid;
        else lo = mid;
      }
      const at = Math.ceil(hi);
      const p = marchPosition(target, at);
      return { at, x: p.x, y: p.y };
    }
    prev = t;
  }
  return null;
}

export function carryCapacity(troops: TroopCounts): number {
  return UNIT_TYPES.reduce((a, u) => a + troops[u] * UNITS[u].carry, 0);
}

// ── Campamentos de bandidos (PvE) ───────────────────────────────────────
export const CAMP_MAX_LEVEL = 10;

export function campTroops(level: number): TroopCounts {
  const l = Math.max(1, Math.min(CAMP_MAX_LEVEL, level));
  return {
    ...emptyTroops(),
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
  /** Las ciudades conservan parte de sus tropas al perder; los campamentos y los ejércitos emboscados no. */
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
 * pierde pierde el 70 % de sus tropas (el resto se refugia); un campamento o
 * un ejército emboscado en campo abierto, todas.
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
      defenderLost: applyLoss(defender.troops, defender.kind === 'city' ? 0.7 : 1),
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
