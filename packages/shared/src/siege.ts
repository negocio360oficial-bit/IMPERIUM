import { armyAttack, armySiege, cityDefense, emptyTroops, UNIT_TYPES, type TroopCounts } from './military.js';
import type { ToolCounts } from './tools.js';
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
export const SIEGE_BASE_ROUNDS = 10;
/** Rondas extra que concede un ejército que se une tarde. */
export const SIEGE_EXTRA_ROUNDS = 3;
/** Límite absoluto de rondas. */
export const SIEGE_MAX_ROUNDS = 18;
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
  /** Herramientas de asalto que lleva (solo atacantes). */
  tools?: Partial<ToolCounts> | null;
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
  /** Herramientas de defensa que usa el lugar atacado (aceite, estacas, flechas incendiarias). */
  defenseTools?: Partial<ToolCounts> | null;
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
  /** Ronda en la que cae la muralla (0 = no había; null = sigue en pie). */
  breachRound: number | null;
  attackPeak: number;
  defensePeak: number;
}

/** Fuerza de un ejército en su bando: ataque si ataca, defensa (con Armaduras) si defiende. */
export function armyStrength(side: SiegeSide, troops: TroopCounts, research?: ResearchLevels | null): number {
  return side === 'attack' ? armyAttack(troops, research ?? undefined) : cityDefense({ wall: 0, watchtower: 0 }, troops, research ?? undefined).troops;
}

/** Parte del poder de asedio de las catapultas que se aplica a la muralla en cada ronda. */
export const SIEGE_CATAPULT_SHARE = 0.25;

/** La muralla cae (brecha) cuando le queda esta fracción o menos. */
export const SIEGE_BREACH_AT = 0.35;
/** Mientras la muralla resiste, se lleva esta parte del daño; el resto, las tropas que la defienden. */
export const SIEGE_WALL_SHARE = 0.8;

/**
 * Etapas: 1) asalto a la muralla: el daño de los atacantes va sobre todo a la
 * muralla y la torre (las tropas de dentro sufren poco) mientras los arqueros
 * del muro les castigan; 2) brecha: la muralla cae y deja de contar; 3) combate
 * dentro: todo el daño va a las tropas. La defensa solo se rinde tras la brecha.
 */
export function simulateSiege(input: SiegeInput): SiegeResult {
  const base = new Map(input.armies.map((a) => [a.id, armyStrength(a.side, a.troops, a.research)]));
  const garrisonBase = armyStrength('defense', input.garrison, input.garrisonResearch);
  const fortDef = cityDefense({ wall: input.wall, watchtower: input.watchtower }, emptyTroops(), input.garrisonResearch ?? undefined);
  const dt = input.defenseTools ?? {};
  const fortBase = (fortDef.wall + fortDef.tower) * (1 + 0.05 * (dt.stakes ?? 0));
  // Bajas extra del atacante: aceite (antes de la brecha) y flechas incendiarias (siempre).
  const oilMul = 1 + 0.04 * (dt.oil ?? 0);
  const arrowMul = 1 + 0.03 * (dt.fire_arrows ?? 0);
  const siegeOf = new Map(input.armies.map((a) => [a.id, armySiege(a.troops)]));
  const toolMul = (a: SiegeArmy) => 1 + 0.04 * (a.tools?.ladder ?? 0) + 0.06 * (a.tools?.ram ?? 0);
  const alive: Record<string, number> = { garrison: 1, fort: 1 };
  for (const a of input.armies) alive[a.id] = 1;
  const joined: Record<string, number> = {};
  const rounds: SiegeRound[] = [];
  let peakA = 0;
  let peakD = 0;
  let peakT = 0;
  let breach: number | null = fortBase > 0 ? null : 0;
  let maxRounds = SIEGE_BASE_ROUNDS;
  const res = (winner: SiegeSide | null, endAt: number | null): SiegeResult => ({
    rounds,
    winner,
    endAt,
    maxRounds,
    alive,
    joined,
    breachRound: breach,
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
    const T = garrisonBase * alive.garrison! + inSide('defense').reduce((s, a) => s + base.get(a.id)! * alive[a.id]!, 0);
    const F = breach === null ? fortBase * alive.fort! : 0;
    const D = T + F;
    peakA = Math.max(peakA, A);
    peakD = Math.max(peakD, D);
    peakT = Math.max(peakT, T);
    if (A <= 0) {
      rounds.push({ at, attack: 0, defense: D });
      return res('defense', at);
    }
    if (D <= 0) {
      if (breach === null) breach = r;
      rounds.push({ at, attack: A, defense: 0 });
      return res('attack', at);
    }
    const walled = breach === null;
    const fa = Math.min(SIEGE_MAX_ROUND_LOSS, (SIEGE_ROUND_DAMAGE * D) / A) * arrowMul * (walled ? oilMul : 1);
    const lossD = Math.min(SIEGE_MAX_ROUND_LOSS * D, SIEGE_ROUND_DAMAGE * A);
    let fortLoss = 0;
    if (walled) {
      // Escaleras y arietes multiplican el daño a la muralla (según el peso de cada ejército);
      // las catapultas añaden daño propio que solo va a la muralla.
      const atk = inSide('attack');
      const mul = atk.reduce((s, a) => s + base.get(a.id)! * alive[a.id]! * toolMul(a), 0) / A;
      const siege = SIEGE_CATAPULT_SHARE * atk.reduce((s, a) => s + siegeOf.get(a.id)! * alive[a.id]!, 0);
      fortLoss = Math.min(F, lossD * (T > 0 ? SIEGE_WALL_SHARE : 1) * mul + siege);
    }
    const ft = T > 0 ? Math.min(1, Math.max(0, lossD - Math.min(lossD, fortLoss)) / T) : 0;
    for (const a of inSide('attack')) {
      const shield = walled ? Math.max(0.5, 1 - 0.03 * (a.tools?.mantlet ?? 0)) : 1;
      alive[a.id] = alive[a.id]! * (1 - Math.min(SIEGE_MAX_ROUND_LOSS * 1.5, fa * shield));
    }
    for (const a of inSide('defense')) alive[a.id] = alive[a.id]! * (1 - ft);
    alive.garrison = alive.garrison! * (1 - ft);
    if (fortBase > 0 && breach === null) {
      alive.fort = Math.max(0, alive.fort! - fortLoss / fortBase);
      if (alive.fort <= SIEGE_BREACH_AT) breach = r;
    }
    const A2 = inSide('attack').reduce((s, a) => s + base.get(a.id)! * alive[a.id]!, 0);
    const T2 = T * (1 - ft);
    const D2 = T2 + (breach === null ? fortBase * alive.fort! : 0);
    rounds.push({ at, attack: A2, defense: D2 });
    const routA = A2 < SIEGE_ROUT_BELOW * peakA;
    // La defensa solo cae con la muralla rota y sus tropas deshechas (o sin tropas).
    const routD = breach !== null && (T2 <= 0 || T2 < SIEGE_ROUT_BELOW * peakT);
    if (routA || routD) {
      // Si caen los dos a la vez, gana quien conserve más de su fuerza; el empate, para el defensor.
      const attackWins = routD && (!routA || A2 / peakA > (peakT > 0 ? T2 / peakT : 0));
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
