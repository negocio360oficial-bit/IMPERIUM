import type { BuildingType } from './buildings.js';
import { RESOURCE_KEYS, type Resources } from './resources.js';
import { techBonus, type ResearchLevels } from './research.js';

/**
 * Tropas que se entrenan en el Cuartel. Cada unidad cuesta recursos, tarda un
 * tiempo y consume comida mientras exista. Los valores de ataque y defensa
 * se usan en la defensa de la ciudad y, más adelante, en el combate.
 */

export const UNIT_TYPES = ['spearman', 'swordsman', 'archer', 'cavalry', 'catapult', 'transport', 'warship'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export type TroopCounts = Record<UnitType, number>;

export interface UnitDef {
  type: UnitType;
  name: string;
  plural: string;
  description: string;
  cost: Partial<Resources>;
  /** Segundos por unidad (antes de bonificaciones y velocidad del mundo). */
  trainSec: number;
  attack: number;
  defense: number;
  /** Comida por hora que consume cada unidad. */
  upkeep: number;
  power: number;
  /** Minutos por casilla del mapa (antes de la velocidad del mundo). */
  speedMinPerTile: number;
  /** Recursos que puede cargar cada unidad al volver de un saqueo. */
  carry: number;
  needs: { building: BuildingType; level: number }[];
  /** Edificio donde se entrena (fija el tamaño de tanda y su bonificación de tiempo). */
  trainedAt: TrainerBuilding;
  /** Daño extra contra murallas y torres (artillería). */
  siege?: number;
  /** Tropas de tierra que transporta (barcos). */
  capacity?: number;
  /** Unidad naval: solo navega hacia islas. */
  naval?: boolean;
}

export type TrainerBuilding = 'barracks' | 'workshop' | 'harbor';

export const UNITS: Record<UnitType, UnitDef> = {
  spearman: {
    type: 'spearman',
    name: 'Lancero',
    plural: 'Lanceros',
    description: 'Infantería barata y resistente. La base de cualquier guarnición.',
    cost: { food: 60, wood: 40, iron: 20, gold: 10 },
    trainSec: 30,
    attack: 10,
    defense: 18,
    upkeep: 1,
    power: 7,
    speedMinPerTile: 6,
    carry: 25,
    needs: [{ building: 'barracks', level: 1 }],
    trainedAt: 'barracks',
  },
  swordsman: {
    type: 'swordsman',
    name: 'Espadachín',
    plural: 'Espadachines',
    description: 'Infantería de choque con espada y escudo. Brilla en el combate dentro de las calles.',
    cost: { food: 80, wood: 30, iron: 45, gold: 20 },
    trainSec: 50,
    attack: 18,
    defense: 15,
    upkeep: 1,
    power: 10,
    speedMinPerTile: 6,
    carry: 30,
    needs: [
      { building: 'barracks', level: 4 },
      { building: 'smithy', level: 1 },
    ],
    trainedAt: 'barracks',
  },
  archer: {
    type: 'archer',
    name: 'Arquero',
    plural: 'Arqueros',
    description: 'Dispara desde lejos. Fuerte en ataque, frágil cuerpo a cuerpo.',
    cost: { food: 70, wood: 80, iron: 15, gold: 15 },
    trainSec: 40,
    attack: 16,
    defense: 10,
    upkeep: 1,
    power: 7,
    speedMinPerTile: 6,
    carry: 20,
    needs: [{ building: 'barracks', level: 3 }],
    trainedAt: 'barracks',
  },
  cavalry: {
    type: 'cavalry',
    name: 'Caballero',
    plural: 'Caballeros',
    description: 'Caballería pesada. Cara de mantener, decisiva en batalla.',
    cost: { food: 150, wood: 60, iron: 80, gold: 60 },
    trainSec: 90,
    attack: 30,
    defense: 22,
    upkeep: 3,
    power: 16,
    speedMinPerTile: 3,
    carry: 60,
    needs: [
      { building: 'barracks', level: 5 },
      { building: 'smithy', level: 1 },
    ],
    trainedAt: 'barracks',
  },
  catapult: {
    type: 'catapult',
    name: 'Catapulta',
    plural: 'Catapultas',
    description: 'Artillería de asedio. Lenta y frágil, pero derriba murallas y torres muy deprisa.',
    cost: { wood: 300, stone: 150, iron: 60, gold: 80 },
    trainSec: 180,
    attack: 15,
    defense: 4,
    upkeep: 3,
    power: 25,
    speedMinPerTile: 10,
    carry: 0,
    needs: [{ building: 'workshop', level: 1 }],
    trainedAt: 'workshop',
    siege: 120,
  },
  transport: {
    type: 'transport',
    name: 'Barco de transporte',
    plural: 'Barcos de transporte',
    description: 'Lleva hasta 40 soldados (o una catapulta por cada 10 plazas) a las islas. Apenas combate.',
    cost: { wood: 400, iron: 40, gold: 60 },
    trainSec: 150,
    attack: 0,
    defense: 6,
    upkeep: 2,
    power: 15,
    speedMinPerTile: 4,
    carry: 300,
    needs: [{ building: 'harbor', level: 1 }],
    trainedAt: 'harbor',
    capacity: 40,
    naval: true,
  },
  warship: {
    type: 'warship',
    name: 'Galera de guerra',
    plural: 'Galeras de guerra',
    description: 'Barco armado con arqueros y espolón. Escolta los desembarcos y defiende el puerto.',
    cost: { wood: 500, iron: 150, gold: 120 },
    trainSec: 240,
    attack: 40,
    defense: 35,
    upkeep: 4,
    power: 40,
    speedMinPerTile: 4,
    carry: 100,
    needs: [
      { building: 'harbor', level: 5 },
      { building: 'smithy', level: 3 },
    ],
    trainedAt: 'harbor',
    capacity: 10,
    naval: true,
  },
};

/** Plazas de transporte que ocupa cada unidad de tierra (la catapulta, 10). */
export function seatsOf(u: UnitType): number {
  return UNITS[u].naval ? 0 : u === 'catapult' ? 10 : 1;
}

/** Plazas que necesita un ejército de tierra y plazas que ofrecen sus barcos. */
export function navalNeeds(troops: TroopCounts): { seats: number; capacity: number; ships: number; land: number } {
  let seats = 0;
  let capacity = 0;
  let ships = 0;
  let land = 0;
  for (const u of UNIT_TYPES) {
    seats += troops[u] * seatsOf(u);
    capacity += troops[u] * (UNITS[u].capacity ?? 0);
    if (UNITS[u].naval) ships += troops[u];
    else land += troops[u];
  }
  return { seats, capacity, ships, land };
}

/** Daño de asedio de un ejército (contra muralla y torre). */
export function armySiege(troops: TroopCounts): number {
  let s = 0;
  for (const u of UNIT_TYPES) s += (troops[u] ?? 0) * (UNITS[u].siege ?? 0);
  return s;
}

export interface TrainingBatch {
  unit: UnitType;
  count: number;
  /** Epoch ms. */
  startedAt: number;
  /** Epoch ms. */
  endsAt: number;
}

/** Tandas que pueden esperar a la vez en el Cuartel. */
export const TRAINING_QUEUE_SLOTS = 2;

export function isUnitType(v: unknown): v is UnitType {
  return typeof v === 'string' && (UNIT_TYPES as readonly string[]).includes(v);
}

export function emptyTroops(): TroopCounts {
  return Object.fromEntries(UNIT_TYPES.map((u) => [u, 0])) as TroopCounts;
}

export function normalizeTroops(raw: unknown): TroopCounts {
  const out = emptyTroops();
  if (raw && typeof raw === 'object') {
    for (const u of UNIT_TYPES) {
      const v = Number((raw as Record<string, unknown>)[u] ?? 0);
      out[u] = Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
    }
  }
  return out;
}

export function normalizeTraining(raw: unknown): TrainingBatch[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b) => b && typeof b === 'object' && isUnitType(b.unit))
    .map((b) => ({
      unit: b.unit as UnitType,
      count: Math.max(0, Math.floor(Number(b.count) || 0)),
      startedAt: Number(b.startedAt) || 0,
      endsAt: Number(b.endsAt) || 0,
    }))
    .filter((b) => b.count > 0)
    .sort((a, b) => a.endsAt - b.endsAt);
}

/** Tamaño máximo de una tanda según el nivel del edificio que entrena. */
export function maxBatch(trainerLevel: number, unit: UnitType = 'spearman'): number {
  if (trainerLevel <= 0) return 0;
  const t = UNITS[unit].trainedAt;
  return t === 'barracks' ? 20 + 10 * trainerLevel : t === 'workshop' ? 2 + trainerLevel : 1 + Math.ceil(trainerLevel / 2);
}

export function trainCost(unit: UnitType, count: number): Partial<Resources> {
  const cost: Partial<Resources> = {};
  for (const k of RESOURCE_KEYS) {
    const c = UNITS[unit].cost[k];
    if (c) cost[k] = c * count;
  }
  return cost;
}

/** Duración de una tanda en segundos (Cuartel −2 %/nivel, Instrucción militar, velocidad del mundo). */
export function trainTimeSec(
  unit: UnitType,
  count: number,
  opts: { gameSpeed: number; barracksLevel: number; research?: ResearchLevels },
): number {
  // opts.barracksLevel: nivel del edificio que entrena esta unidad (Cuartel, Taller o Puerto).
  const barracks = Math.max(0.5, 1 - 0.02 * Math.max(0, opts.barracksLevel - 1));
  const drills = Math.max(0.4, 1 - techBonus(opts.research, 'drills'));
  const raw = UNITS[unit].trainSec * count * barracks * drills;
  return Math.max(3, Math.round(raw / Math.max(opts.gameSpeed, 0.01)));
}

/** Comida por hora que consume el ejército (antes de la velocidad del mundo). */
export function troopUpkeep(troops: TroopCounts, research?: ResearchLevels): number {
  let food = 0;
  for (const u of UNIT_TYPES) food += troops[u] * UNITS[u].upkeep;
  return food * Math.max(0.4, 1 - techBonus(research, 'rationing'));
}

export function troopPower(troops: TroopCounts): number {
  let p = 0;
  for (const u of UNIT_TYPES) p += troops[u] * UNITS[u].power;
  return p;
}

export function totalTroops(troops: TroopCounts): number {
  return UNIT_TYPES.reduce((a, u) => a + troops[u], 0);
}

export function armyAttack(troops: TroopCounts, research?: ResearchLevels): number {
  let a = 0;
  for (const u of UNIT_TYPES) a += troops[u] * UNITS[u].attack;
  return Math.round(a * (1 + techBonus(research, 'weaponry')));
}

export interface DefenseBreakdown {
  wall: number;
  tower: number;
  troops: number;
  total: number;
}

/**
 * Defensa de la ciudad: muralla y torre (mejoradas por Fortificación) más la
 * defensa de las tropas en casa (mejorada por Armaduras).
 */
export function cityDefense(
  levels: { wall: number; watchtower: number },
  troops: TroopCounts,
  research?: ResearchLevels,
): DefenseBreakdown {
  const fort = 1 + techBonus(research, 'fortification');
  const wall = levels.wall > 0 ? Math.round(250 * Math.pow(levels.wall, 1.25) * fort) : 0;
  const tower = levels.watchtower > 0 ? Math.round(180 * Math.pow(levels.watchtower, 1.2) * fort) : 0;
  let t = 0;
  for (const u of UNIT_TYPES) t += troops[u] * UNITS[u].defense;
  const troopDef = Math.round(t * (1 + techBonus(research, 'armor')));
  return { wall, tower, troops: troopDef, total: wall + tower + troopDef };
}

/** Experiencia por terminar de entrenar una tanda. */
export function trainingXp(unit: UnitType, count: number): number {
  return Math.round(UNITS[unit].power * count * 0.25);
}
