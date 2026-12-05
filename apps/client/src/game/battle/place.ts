import {
  campTroops,
  villageGuards,
  visualTier,
  totalTroops,
  UNIT_TYPES,
  type BattleReportDTO,
  type CityDTO,
  type MapBattleDTO,
  type BuildingType,
  type MapDTO,
  type MapSiegeDTO,
  type TroopCounts,
  type UnitType,
  type WorldMarchDTO,
} from '@imperium/shared';
import { castleColor } from '../world/WorldScene';

/**
 * Modelo de un lugar que se puede "visitar": una ciudad, un campamento o un
 * ejército en campo abierto. Se calcula en el cliente solo con lo que el
 * servidor ya publica en el mapa (y, si eres parte, tu informe de batalla).
 */

export type PlaceRef =
  | { kind: 'city'; id: string }
  | { kind: 'camp'; id: string }
  | { kind: 'village'; id: string }
  | { kind: 'march'; id: string }
  | { kind: 'battle'; id: string };

export interface PlaceArmy {
  id: string;
  name: string;
  color: string;
  size: number;
  approx: boolean;
  mix: Record<UnitType, number>;
  departAt: number;
  arriveAt: number;
  isOwn: boolean;
  againstMe: boolean;
}

export interface PlaceBattle {
  id: string;
  marchId: string;
  at: number;
  attackerWon: boolean;
  attackerName: string;
  defenderName: string;
  attackerColor: string;
  defenderColor: string;
  attackerLoss: number;
  defenderLoss: number;
  /** Informe completo si participaste (bajas exactas). */
  report: BattleReportDTO | null;
  /** Batallas por rondas: ejércitos y bajas de cada uno. */
  armies: { marchId: string; side: 'attack' | 'defense'; loss: number }[];
  rounds: number;
  startAt: number | null;
  /** Ronda en la que cayó la muralla (0 = no había; null = resistió). */
  breachRound: number | null;
}

export interface PlaceModel {
  key: string;
  kind: 'city' | 'camp' | 'field';
  name: string;
  owner: string;
  color: string;
  /** Color de sprite (red/blue/green/yellow) para la fortaleza. */
  spriteColor: string;
  /** 0 = empalizada ... 3 = gran castillo. Por el nivel de Castillo (público). */
  tier: number;
  x: number;
  y: number;
  burningUntil: number | null;
  looted: boolean;
  /** Guarnición visible: exacta si es tuya o un campamento; si no, null (secreta). */
  garrison: TroopCounts | null;
  /** En campo abierto: el ejército que se está viendo. */
  defender: PlaceArmy | null;
  attackers: PlaceArmy[];
  /** Refuerzos aliados en camino o esperando en la ciudad. */
  allies: PlaceArmy[];
  battles: PlaceBattle[];
  /** Batalla en curso (rondas calculadas por el servidor). */
  siege: MapSiegeDTO | null;
  /** Aspecto de cada edificio (0..3): el castillo real, visto desde fuera. */
  look: Record<BuildingType, 0 | 1 | 2 | 3> | null;
  /** Aldea en una isla: el atacante llega por mar. */
  island?: boolean;
}

const BANDIT = '#5b4636';

function army(m: WorldMarchDTO): PlaceArmy {
  return {
    id: m.id,
    name: m.ownerName,
    color: m.color,
    size: m.size,
    approx: !m.isOwn,
    mix: m.mix,
    departAt: m.departAt,
    arriveAt: m.arriveAt,
    isOwn: m.isOwn,
    againstMe: m.againstMe,
  };
}

function battle(b: MapBattleDTO, reports: BattleReportDTO[] | null): PlaceBattle {
  return {
    id: b.id,
    marchId: b.marchId,
    at: b.at,
    attackerWon: b.attackerWon,
    attackerName: b.attackerName,
    defenderName: b.defenderName,
    attackerColor: b.attackerColor,
    defenderColor: b.defenderColor,
    attackerLoss: b.attackerLoss,
    defenderLoss: b.defenderLoss,
    report: reports?.find((r) => r.id === b.id) ?? null,
    armies: b.armies ?? [{ marchId: b.marchId, side: 'attack', loss: b.attackerWon ? b.attackerLoss : 1 }],
    rounds: b.rounds ?? 1,
    startAt: b.startAt ?? null,
    breachRound: b.breachRound ?? null,
  };
}

const tierOfCastle = (lvl: number) => (lvl >= 20 ? 3 : lvl >= 10 ? 2 : lvl >= 5 ? 1 : 0);

/**
 * Construye el lugar. `memory` guarda los ejércitos ya vistos llegando para
 * enlazar su combate aunque desaparezcan del mapa.
 */
export function buildPlace(ref: PlaceRef, map: MapDTO, city: CityDTO | null, reports: BattleReportDTO[] | null, memory: Map<string, PlaceArmy>, now: number): PlaceModel | null {
  const remember = (list: PlaceArmy[]) => list.forEach((a) => memory.set(a.id, a));
  const battlesFor = (pred: (b: MapBattleDTO) => boolean) =>
    map.battles.filter(pred).map((b) => battle(b, reports)).sort((a, b) => a.at - b.at);

  if (ref.kind === 'battle') {
    const b = map.battles.find((x) => x.id === ref.id);
    if (!b) return null;
    if (b.kind === 'city') {
      const c = map.cities.find((x) => x.x === b.x && x.y === b.y);
      if (c) return buildPlace({ kind: 'city', id: c.playerId }, map, city, reports, memory, now);
    }
    if (b.kind === 'camp') {
      const c = map.camps.find((x) => x.x === b.x && x.y === b.y);
      if (c) return buildPlace({ kind: 'camp', id: c.id }, map, city, reports, memory, now);
    }
    if (b.kind === 'village') {
      const v = map.villages?.find((x) => x.x === b.x && x.y === b.y);
      if (v) return buildPlace({ kind: 'village', id: v.id }, map, city, reports, memory, now);
    }
    return {
      key: `battle:${b.id}`,
      kind: 'field',
      name: 'Campo de batalla',
      owner: b.defenderName,
      color: b.defenderColor,
      spriteColor: castleColor(b.defenderColor),
      tier: 0,
      x: b.x,
      y: b.y,
      burningUntil: null,
      looted: false,
      garrison: null,
      defender: null,
      attackers: [],
      allies: [],
      battles: [battle(b, reports)],
      siege: null,
      look: null,
    };
  }

  if (ref.kind === 'city') {
    const c = map.cities.find((x) => x.playerId === ref.id);
    if (!c) return null;
    const toCity = map.marches.filter((m) => m.state === 'outbound' && m.targetKind === 'city' && m.targetId === c.playerId);
    const attackers = toCity.filter((m) => m.mission !== 'support').map(army);
    const allies = toCity.filter((m) => m.mission === 'support').map(army);
    remember(attackers);
    remember(allies);
    const look = c.isOwn && city ? (Object.fromEntries(Object.entries(city.buildings).map(([t, b]) => [t, visualTier(b.level)])) as PlaceModel['look']) : c.look;
    return {
      key: `city:${c.playerId}`,
      kind: 'city',
      name: c.name,
      owner: c.name,
      color: c.color,
      spriteColor: castleColor(c.color),
      tier: tierOfCastle(c.castleLevel),
      x: c.x,
      y: c.y,
      burningUntil: c.burningUntil,
      looted: false,
      garrison: c.isOwn && city ? city.troops : null,
      defender: null,
      attackers,
      allies,
      battles: battlesFor((b) => b.kind === 'city' && b.x === c.x && b.y === c.y),
      siege: map.sieges?.find((s) => s.targetKind === 'city' && s.targetId === c.playerId) ?? null,
      look: look ?? null,
    };
  }

  if (ref.kind === 'camp') {
    const c = map.camps.find((x) => x.id === ref.id);
    if (!c) return null;
    const attackers = map.marches.filter((m) => m.state === 'outbound' && m.targetKind === 'camp' && m.targetId === c.id).map(army);
    remember(attackers);
    const looted = c.respawnAt !== null && c.respawnAt > now;
    return {
      key: `camp:${c.id}`,
      kind: 'camp',
      name: `${c.name} (Nv. ${c.level})`,
      owner: 'Bandidos',
      color: BANDIT,
      spriteColor: 'red',
      tier: 0,
      x: c.x,
      y: c.y,
      burningUntil: null,
      looted,
      garrison: looted ? null : campTroops(c.level),
      defender: null,
      attackers,
      allies: [],
      battles: battlesFor((b) => b.kind === 'camp' && b.x === c.x && b.y === c.y),
      siege: map.sieges?.find((s) => s.targetKind === 'camp' && s.targetId === c.id) ?? null,
      look: null,
    };
  }

  if (ref.kind === 'village') {
    const v = map.villages?.find((x) => x.id === ref.id);
    if (!v) return null;
    const attackers = map.marches.filter((m) => m.state === 'outbound' && m.targetKind === 'village' && m.targetId === v.id).map(army);
    remember(attackers);
    // Se ve como un poblado con empalizada; la milicia es pública (depende del nivel).
    return {
      key: `village:${v.id}`,
      kind: 'camp',
      name: `${v.name} (Nv. ${v.level})`,
      owner: v.ownerName ?? 'Aldea libre',
      color: v.color ?? '#8a7a55',
      spriteColor: castleColor(v.color ?? '#8a7a55'),
      tier: 0,
      x: v.x,
      y: v.y,
      burningUntil: null,
      looted: false,
      garrison: villageGuards(v.level, v.island),
      defender: null,
      attackers,
      allies: [],
      battles: battlesFor((b) => b.kind === 'village' && b.x === v.x && b.y === v.y),
      siege: map.sieges?.find((s) => s.targetKind === 'village' && s.targetId === v.id) ?? null,
      look: null,
      island: v.island,
    };
  }

  // Ejército en campo abierto (y las emboscadas que van a por él).
  const m = map.marches.find((x) => x.id === ref.id);
  const prev = memory.get(`def:${ref.id}`);
  const def = m ? army(m) : prev ?? null;
  if (def) memory.set(`def:${ref.id}`, def);
  const attackers = map.marches.filter((x) => x.state === 'outbound' && x.targetKind === 'march' && x.targetId === ref.id).map(army);
  remember(attackers);
  const known = new Set([...memory.keys()]);
  const pos = m ? fieldPos(m, now) : { x: 0, y: 0 };
  if (!def) return null;
  return {
    key: `march:${ref.id}`,
    kind: 'field',
    name: m ? (m.state === 'returning' ? `Volviendo de ${m.targetName}` : `Hacia ${m.targetName}`) : 'Campo de batalla',
    owner: def.name,
    color: def.color,
    spriteColor: castleColor(def.color),
    tier: 0,
    x: pos.x,
    y: pos.y,
    burningUntil: null,
    looted: false,
    garrison: null,
    defender: def,
    attackers,
    allies: [],
    battles: battlesFor((b) => b.kind === 'march' && known.has(b.marchId)),
    siege: null,
    look: null,
  };
}

function fieldPos(m: WorldMarchDTO, now: number) {
  const back = m.state === 'returning';
  const t0 = back ? Math.max(m.departAt, m.arriveAt) : m.departAt;
  const t1 = back ? m.returnAt : m.arriveAt;
  const p = Math.min(1, Math.max(0, (now - t0) / Math.max(1, t1 - t0)));
  const [ax, ay, bx, by] = back ? [m.targetX, m.targetY, m.originX, m.originY] : [m.originX, m.originY, m.targetX, m.targetY];
  return { x: Math.round(ax + (bx - ax) * p), y: Math.round(ay + (by - ay) * p) };
}

/** Número de figuras que representan a un ejército de `size` tropas. */
export function figuresFor(size: number): number {
  if (size <= 0) return 0;
  return Math.max(2, Math.min(24, Math.round(Math.log2(size + 1) * 3)));
}

/** Reparte n figuras según la composición. */
export function splitFigures(n: number, mix: Record<UnitType, number>): UnitType[] {
  const order: UnitType[] = ['cavalry', 'swordsman', 'spearman', 'archer', 'catapult', 'warship', 'transport'];
  const present = order.filter((u) => (mix[u] ?? 0) > 0);
  const sum = present.reduce((a, u) => a + mix[u], 0) || 1;
  // Cada tipo presente se ve al menos una vez (catapultas y barcos suelen ser pocos);
  // el resto de figuras se reparte en proporción.
  const counts = new Map<UnitType, number>(present.map((u) => [u, 1]));
  const rest = Math.max(0, n - present.length);
  for (const u of present) counts.set(u, counts.get(u)! + Math.floor((mix[u] / sum) * rest));
  let left = n - [...counts.values()].reduce((a, b) => a + b, 0);
  for (const u of [...present].sort((a, b) => mix[b] - mix[a])) if (left-- > 0) counts.set(u, counts.get(u)! + 1);
  const out = order.flatMap((u) => Array<UnitType>(counts.get(u) ?? 0).fill(u)).slice(0, Math.max(n, present.length));
  while (out.length < n) out.push(present[0] ?? 'spearman');
  return out;
}

export function mixOf(t: TroopCounts): Record<UnitType, number> {
  const total = totalTroops(t) || 1;
  return Object.fromEntries(UNIT_TYPES.map((u) => [u, t[u] / total])) as Record<UnitType, number>;
}
