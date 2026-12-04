import { armyAttack, cityDefense, emptyTroops, UNIT_TYPES, type TroopCounts } from './military.js';
import type { ResearchLevels } from './research.js';

/**
 * Batallas con duración: un asedio se libra por RONDAS a partir de la llegada
 * del primer atacante. Es determinista y causal: el estado en la ronda r solo
 * depende de los ejércitos que llegaron antes de esa ronda, así que el servidor
 * puede calcularlo en cualquier momento (para mostrarlo en vivo) y cerrarlo de
 * forma perezosa cuando termina, con el mismo resultado lo pida quien lo pida.
 *
 * Cada ronda, cada bando pierde una fracción de su fuerza proporcional a la
 * fuerza del contrario. Los ejércitos que llegan durante la batalla se unen a
 * su bando en la ronda siguiente (y la alargan unas rondas). Termina cuando un
 * bando se desmorona (por debajo del 15 % de su fuerza máxima) o al agotar las
 * rondas: entonces resiste el defensor.
 */

/** Rondas de una batalla sin refuerzos. */
export const SIEGE_BASE_ROUNDS = 8;
/** Rondas extra que concede un ejército que se une tarde. */
export const SIEGE_EXTRA_ROUNDS = 3;
/** Límite absoluto de rondas. */
export const SIEGE_MAX_ROUNDS = 16;
/** Fracción de la fuerza enemiga que se convierte en bajas propias cada ronda. */
export const SIEGE_ROUND_DAMAGE = 0.2;
/** Bajas máximas por ronda: ni el ejército más fuerte arrasa en un instante (mínimo 3 rondas). */
export const SIEGE_MAX_ROUND_LOSS = 0.5;
/** Un bando se desmorona por debajo de esta fracción de su fuerza máxima. */
export const SIEGE_ROUT_BELOW = 0.15;

/** Duración de una ronda (30 s de juego, mínimo 4 s reales). */
export function siegeRoundMs(gameSpeed: number): number {
  return Math.max(4000, Math.round(30_000 / Math.max(gameSpeed, 0.01)));
}

/** Cuánto espera un refuerzo en la ciudad aliada a que empiece una batalla (30 min de juego). */
export function supportHoldMs(gameSpeed: number): number {
  return Math.max(60_000, Math.round((30 * 60_000) / Math.max(gameSpeed, 0.01)));
}

export type SiegeSide = 'attack' | 'defense';

export interface SiegeArmy {
  id: string;
  side: SiegeSide;
  /** Instante en que llega al campo de batalla. */
  joinAt: number;
  troops: TroopCounts;
  research?: ResearchLevels | null;
}

export interface SiegeInput {
  startAt: number;
  roundMs: number;
  armies: SiegeArmy[];
  /** Tropas propias del lugar (guarnición de la ciudad o bandidos). */
  garrison: TroopCounts;
  garrisonResearch?: ResearchLevels | null;
  wall: number;
  watchtower: number;
  /** Se simulan las rondas que ocurren hasta este instante (Infinity = hasta el final). */
  until: number;
}

export interface SiegeRound {
  at: number;
  /** Fuerza que le queda a cada bando tras la ronda. */
  attack: number;
  defense: number;
}

export interface SiegeResult {
  rounds: SiegeRound[];
  /** null mientras sigue en curso en `until`. */
  winner: SiegeSide | null;
  endAt: number | null;
  /** Rondas máximas con los refuerzos llegados hasta ahora. */
  maxRounds: number;
  /** Fracción viva de cada ejército, de la guarnición ('garrison') y de las defensas ('fort'). */
  alive: Record<string, number>;
  /** Ronda en la que se unió cada ejército (solo los que llegaron a combatir). */
  joined: Record<string, number>;
  attackPeak: number;
  defensePeak: number;
}

/** Fuerza de un ejército en su bando: ataque si ataca, defensa (con Armaduras) si defiende. */
export function armyStrength(side: SiegeSide, troops: TroopCounts, research?: ResearchLevels | null): number {
  return side === 'attack' ? armyAttack(troops, research ?? undefined) : cityDefense({ wall: 0, watchtower: 0 }, troops, research ?? undefined).troops;
}

export function simulateSiege(input: SiegeInput): SiegeResult {
  const base = new Map(input.armies.map((a) => [a.id, armyStrength(a.side, a.troops, a.research)]));
  const garrisonBase = armyStrength('defense', input.garrison, input.garrisonResearch);
  const fortDef = cityDefense({ wall: input.wall, watchtower: input.watchtower }, emptyTroops(), input.garrisonResearch ?? undefined);
  const fortBase = fortDef.wall + fortDef.tower;
  const alive: Record<string, number> = { garrison: 1, fort: 1 };
  for (const a of input.armies) alive[a.id] = 1;
  const joined: Record<string, number> = {};
  const rounds: SiegeRound[] = [];
  let peakA = 0;
  let peakD = 0;
  let maxRounds = SIEGE_BASE_ROUNDS;
  const res = (winner: SiegeSide | null, endAt: number | null): SiegeResult => ({
    rounds,
    winner,
    endAt,
    maxRounds,
    alive,
    joined,
    attackPeak: peakA,
    defensePeak: peakD,
  });

  for (let r = 1; r <= SIEGE_MAX_ROUNDS; r++) {
    const at = input.startAt + r * input.roundMs;
    if (at > input.until) return res(null, null);
    for (const a of input.armies) {
      if (joined[a.id] === undefined && a.joinAt <= at) {
        joined[a.id] = r;
        if (r > 1) maxRounds = Math.min(SIEGE_MAX_ROUNDS, Math.max(maxRounds, r + SIEGE_EXTRA_ROUNDS));
      }
    }
    const inSide = (side: SiegeSide) => input.armies.filter((a) => a.side === side && joined[a.id] !== undefined);
    const A = inSide('attack').reduce((s, a) => s + base.get(a.id)! * alive[a.id]!, 0);
    const D = garrisonBase * alive.garrison! + fortBase * alive.fort! + inSide('defense').reduce((s, a) => s + base.get(a.id)! * alive[a.id]!, 0);
    peakA = Math.max(peakA, A);
    peakD = Math.max(peakD, D);
    if (A <= 0) {
      rounds.push({ at, attack: 0, defense: D });
      return res('defense', at);
    }
    if (D <= 0) {
      rounds.push({ at, attack: A, defense: 0 });
      return res('attack', at);
    }
    const fa = Math.min(SIEGE_MAX_ROUND_LOSS, (SIEGE_ROUND_DAMAGE * D) / A);
    const fd = Math.min(SIEGE_MAX_ROUND_LOSS, (SIEGE_ROUND_DAMAGE * A) / D);
    for (const a of inSide('attack')) alive[a.id] = alive[a.id]! * (1 - fa);
    for (const a of inSide('defense')) alive[a.id] = alive[a.id]! * (1 - fd);
    alive.garrison = alive.garrison! * (1 - fd);
    alive.fort = alive.fort! * (1 - fd);
    const A2 = A * (1 - fa);
    const D2 = D * (1 - fd);
    rounds.push({ at, attack: A2, defense: D2 });
    const routA = A2 < SIEGE_ROUT_BELOW * peakA;
    const routD = D2 < SIEGE_ROUT_BELOW * peakD;
    if (routA || routD) {
      // Si caen los dos a la vez, gana quien conserve más de su fuerza; el empate, para el defensor.
      const attackWins = routD && (!routA || A2 / peakA > D2 / peakD);
      return res(attackWins ? 'attack' : 'defense', at);
    }
    if (r >= maxRounds) return res('defense', at);
  }
  return res('defense', input.startAt + SIEGE_MAX_ROUNDS * input.roundMs);
}

/** Bajas de un ejército según la fracción que sigue viva. */
export function siegeLosses(troops: TroopCounts, alive: number): TroopCounts {
  const out = emptyTroops();
  for (const u of UNIT_TYPES) out[u] = Math.min(troops[u], Math.max(0, Math.round(troops[u] * (1 - alive))));
  return out;
}
