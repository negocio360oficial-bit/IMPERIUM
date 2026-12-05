import { CRAFT_QUEUE_SLOTS, TOOLS, TOOL_STOCK_MAX, craftBatch, craftCost, craftTimeSec, type CraftJob, type ToolCounts, type ToolType } from './tools.js';
import { BUILDINGS, BUILDING_TYPES, type BuildingType } from './buildings.js';
import {
  RESOURCE_KEYS,
  addResources,
  emptyResources,
  hasEnough,
  missingResources,
  type Resources,
  type ResourceKey,
} from './resources.js';
import {
  TECHS,
  harvestMultiplier,
  researchCost,
  researchTimeSec,
  techBonus,
  type ResearchLevels,
  type TechId,
} from './research.js';
import {
  TRAINING_QUEUE_SLOTS,
  UNITS,
  maxBatch,
  trainCost,
  trainTimeSec,
  troopPower,
  troopUpkeep,
  type TrainingBatch,
  type TroopCounts,
  type UnitType,
} from './military.js';

/**
 * Núcleo económico puro (sin E/S). El servidor lo ejecuta de forma autoritativa;
 * el cliente lo reutiliza solo para mostrar previsiones (costes, tiempos,
 * interpolación visual de recursos entre sincronizaciones).
 */

export interface ConstructionState {
  targetLevel: number;
  /** Epoch ms. */
  startedAt: number;
  /** Epoch ms. */
  endsAt: number;
}

export interface BuildingState {
  type: BuildingType;
  level: number;
  construction: ConstructionState | null;
  /** Edificios productores: última recolección (epoch ms). */
  collectedAt: number;
  /** Producción guardada al cambiar de nivel, pendiente de recolectar. */
  banked: number;
}

export function newBuilding(type: BuildingType, level: number, now: number): BuildingState {
  return { type, level, construction: null, collectedAt: now, banked: 0 };
}

export interface ResearchJob {
  tech: TechId;
  targetLevel: number;
  /** Epoch ms. */
  startedAt: number;
  /** Epoch ms. */
  endsAt: number;
}

export interface CityState {
  id: string;
  playerId: string;
  name: string;
  resources: Resources;
  /** Momento (epoch ms) hasta el que están liquidados los recursos. */
  resourcesAt: number;
  buildings: Record<BuildingType, BuildingState>;
  /** Niveles de investigación de la Academia. */
  research: ResearchLevels;
  /** Investigación en curso (una a la vez). */
  researchJob: ResearchJob | null;
  /** Tropas en la ciudad. */
  troops: TroopCounts;
  /** Tandas de entrenamiento del Cuartel, en orden. */
  training: TrainingBatch[];
  /** Herramientas de asedio almacenadas (Taller). */
  tools: ToolCounts;
  /** Tandas de fabricación del Taller, en orden. */
  crafting: CraftJob[];
  /** Versión para control de concurrencia optimista en persistencia. */
  version: number;
}

/** Producción base del castillo (por hora), independiente de edificios. */
export const CASTLE_BASE_PRODUCTION: Partial<Resources> = { wood: 30, stone: 30, food: 40, iron: 10, gold: 15 };
export const BASE_STORAGE = 15_000;

export function upgradeCost(type: BuildingType, targetLevel: number): Partial<Resources> {
  const def = BUILDINGS[type];
  const mult = Math.pow(def.costGrowth, targetLevel - 1);
  const cost: Partial<Resources> = {};
  for (const k of RESOURCE_KEYS) {
    const base = def.baseCost[k];
    if (base) cost[k] = Math.round(base * mult);
  }
  return cost;
}

/** Duración de construcción en segundos, ya escalada por la velocidad del mundo. */
export function buildTimeSec(type: BuildingType, targetLevel: number, gameSpeed = 1, research?: ResearchLevels): number {
  const def = BUILDINGS[type];
  const arch = Math.max(0.5, 1 - techBonus(research, 'architecture'));
  const raw = def.baseTimeSec * Math.pow(def.timeGrowth, targetLevel - 1) * arch;
  return Math.max(3, Math.round(raw / Math.max(gameSpeed, 0.01)));
}

/** Producción por hora de un edificio (con la bonificación de investigación, si se indica). */
export function productionPerHour(type: BuildingType, level: number, research?: ResearchLevels): number {
  const prod = BUILDINGS[type].production;
  if (!prod || level <= 0) return 0;
  return Math.round(prod.base * Math.pow(prod.growth, level - 1) * harvestMultiplier(research, prod.resource));
}

export function storageCapacity(city: Pick<CityState, 'buildings'>): number {
  const lvl = city.buildings.warehouse.level;
  if (lvl <= 0) return BASE_STORAGE;
  return Math.round(BASE_STORAGE + 20_000 * Math.pow(1.33, lvl - 1));
}

/**
 * Variación automática por hora (antes de la velocidad del mundo): la renta
 * del castillo, que entra sola en el almacén, menos la comida que consume el
 * ejército. La comida puede tener variación negativa.
 */
export function passiveRates(city?: Pick<CityState, 'troops' | 'research'>): Resources {
  const rates = emptyResources();
  for (const k of RESOURCE_KEYS) rates[k] = CASTLE_BASE_PRODUCTION[k] ?? 0;
  if (city?.troops) rates.food -= troopUpkeep(city.troops, city.research);
  return rates;
}

/** Producción por hora de los edificios productores, que hay que recolectar. */
export function harvestRates(city: Pick<CityState, 'buildings'> & { research?: ResearchLevels }): Resources {
  const rates = emptyResources();
  for (const type of BUILDING_TYPES) {
    const prod = BUILDINGS[type].production;
    if (!prod) continue;
    rates[prod.resource] += productionPerHour(type, city.buildings[type].level, city.research);
  }
  return rates;
}

/** Producción total por hora (automática + recolectable). */
export function cityRates(city: Pick<CityState, 'buildings' | 'troops' | 'research'>): Resources {
  return addResources(passiveRates(city), harvestRates(city));
}

// ── Recolección ─────────────────────────────────────────────────────────
/** Horas de producción que un edificio acumula antes de detenerse. */
export const HARVEST_CAP_HOURS = 4;

export function isProducer(type: BuildingType): boolean {
  return !!BUILDINGS[type].production;
}

/** Máximo que puede acumular un edificio productor. */
export function harvestCap(type: BuildingType, level: number, research?: ResearchLevels): number {
  return Math.max(0, productionPerHour(type, level, research) * HARVEST_CAP_HOURS);
}

/** Producción acumulada (sin recolectar) de un edificio en `now`. */
export function pendingHarvest(b: BuildingState, now: number, gameSpeed = 1, research?: ResearchLevels): number {
  if (!isProducer(b.type) || b.level <= 0) return b.banked;
  const hours = (Math.max(0, now - b.collectedAt) / 3_600_000) * gameSpeed;
  const cap = harvestCap(b.type, b.level, research);
  return Math.min(Math.max(cap, b.banked), b.banked + productionPerHour(b.type, b.level, research) * hours);
}

/** Guarda lo acumulado al ritmo actual (antes de cambiar de nivel o de investigación). */
export function bankHarvest(b: BuildingState, at: number, gameSpeed = 1, research?: ResearchLevels): BuildingState {
  return { ...b, banked: pendingHarvest(b, at, gameSpeed, research), collectedAt: at };
}

export interface CollectResult {
  city: CityState;
  gained: Partial<Resources>;
  /** Edificios de los que se recolectó algo. */
  from: BuildingType[];
  /** `true` si algo se quedó sin recoger por falta de espacio en el almacén. */
  storageFull: boolean;
}

/**
 * Recolecta la producción acumulada de los edificios indicados (todos si no
 * se indica ninguno). Lo que no cabe en el almacén se queda en el edificio.
 */
export function collectHarvest(city: CityState, now: number, gameSpeed: number, only?: BuildingType): CollectResult {
  let next = settleResources(city, now, gameSpeed);
  next = { ...next, resources: { ...next.resources }, buildings: { ...next.buildings } };
  const cap = storageCapacity(next);
  const gained: Partial<Resources> = {};
  const from: BuildingType[] = [];
  let storageFull = false;
  for (const type of BUILDING_TYPES) {
    if (only && type !== only) continue;
    const prod = BUILDINGS[type].production;
    const b = next.buildings[type];
    if (!prod) continue;
    const pending = pendingHarvest(b, now, gameSpeed, next.research);
    const whole = Math.floor(pending);
    if (whole < 1) continue;
    const space = Math.max(0, Math.floor(cap - next.resources[prod.resource]));
    const take = Math.min(whole, space);
    if (take < whole) storageFull = true;
    if (take <= 0) continue;
    next.resources[prod.resource] += take;
    gained[prod.resource] = (gained[prod.resource] ?? 0) + take;
    next.buildings[type] = { ...b, banked: pending - take, collectedAt: now };
    from.push(type);
  }
  return { city: next, gained, from, storageFull };
}

/**
 * Liquida la variación automática (castillo y consumo del ejército) hasta `now`.
 * Los recursos que ya superan la capacidad no se reducen, simplemente dejan de
 * crecer; la comida nunca baja de 0.
 */
export function settleResources(city: CityState, now: number, gameSpeed = 1): CityState {
  const dtMs = now - city.resourcesAt;
  if (dtMs <= 0) return city;
  const hours = (dtMs / 3_600_000) * gameSpeed;
  const rates = passiveRates(city);
  const cap = storageCapacity(city);
  const resources = { ...city.resources };
  for (const k of RESOURCE_KEYS) {
    const current = resources[k];
    const rate = rates[k];
    if (rate < 0) resources[k] = Math.max(0, current + rate * hours);
    else if (current < cap) resources[k] = Math.min(cap, current + rate * hours);
  }
  return { ...city, resources, resourcesAt: now };
}

export const VALIDATION_CODES = [
  'UNKNOWN_BUILDING',
  'MAX_LEVEL',
  'ALREADY_UPGRADING',
  'QUEUE_FULL',
  'REQUIREMENT',
  'INSUFFICIENT_RESOURCES',
] as const;
export type ValidationCode = (typeof VALIDATION_CODES)[number];

export interface UpgradeCheck {
  ok: boolean;
  code?: ValidationCode;
  message?: string;
  targetLevel: number;
  cost: Partial<Resources>;
  timeSec: number;
  missing: Partial<Resources>;
  unmetRequirements: { building: BuildingType; level: number }[];
}

export function queueSlots(vipLevel: number): number {
  return vipLevel >= 3 ? 2 : 1;
}

export function activeConstructions(city: Pick<CityState, 'buildings'>): BuildingState[] {
  return BUILDING_TYPES.map((t) => city.buildings[t]).filter((b) => b.construction !== null);
}

export function checkUpgrade(
  city: CityState,
  type: BuildingType,
  opts: { gameSpeed: number; vipLevel: number },
): UpgradeCheck {
  const def = BUILDINGS[type];
  const b = city.buildings[type];
  const targetLevel = b.level + 1;
  const cost = upgradeCost(type, targetLevel);
  const timeSec = buildTimeSec(type, targetLevel, opts.gameSpeed, city.research);
  const base: UpgradeCheck = { ok: false, targetLevel, cost, timeSec, missing: {}, unmetRequirements: [] };

  if (b.construction) return { ...base, code: 'ALREADY_UPGRADING', message: 'El edificio ya está en obras.' };
  if (targetLevel > def.maxLevel) return { ...base, code: 'MAX_LEVEL', message: 'Nivel máximo alcanzado.' };

  const unmet = def.requirements
    .map((r) => ({ building: r.building, level: r.level(targetLevel) }))
    .filter((r) => r.level > 0 && r.building !== type && city.buildings[r.building].level < r.level);
  if (unmet.length > 0) {
    const txt = unmet.map((u) => `${BUILDINGS[u.building].name} Nv. ${u.level}`).join(', ');
    return { ...base, code: 'REQUIREMENT', message: `Requiere: ${txt}.`, unmetRequirements: unmet };
  }

  if (activeConstructions(city).length >= queueSlots(opts.vipLevel)) {
    return { ...base, code: 'QUEUE_FULL', message: 'Todas las cuadrillas de obra están ocupadas.' };
  }

  if (!hasEnough(city.resources, cost)) {
    return {
      ...base,
      code: 'INSUFFICIENT_RESOURCES',
      message: 'Recursos insuficientes.',
      missing: missingResources(city.resources, cost),
    };
  }
  return { ...base, ok: true };
}

/** Poder total de la ciudad: edificios, tropas e investigación. */
export function cityPower(city: Pick<CityState, 'buildings'> & Partial<Pick<CityState, 'troops' | 'research'>>): number {
  let p = 0;
  for (const t of BUILDING_TYPES) p += BUILDINGS[t].powerPerLevel * city.buildings[t].level;
  if (city.troops) p += troopPower(city.troops);
  if (city.research) for (const lvl of Object.values(city.research)) p += 300 * lvl;
  return p;
}

// ── Investigación ───────────────────────────────────────────────────────
export interface ResearchCheck {
  ok: boolean;
  code?: string;
  message?: string;
  targetLevel: number;
  cost: Partial<Resources>;
  timeSec: number;
  missing: Partial<Resources>;
}

export function checkResearch(city: CityState, tech: TechId, opts: { gameSpeed: number }): ResearchCheck {
  const def = TECHS[tech];
  const targetLevel = (city.research[tech] ?? 0) + 1;
  const academy = city.buildings.academy.level;
  const cost = researchCost(tech, targetLevel);
  const timeSec = researchTimeSec(tech, targetLevel, opts.gameSpeed, academy);
  const base: ResearchCheck = { ok: false, targetLevel, cost, timeSec, missing: {} };
  if (academy <= 0) return { ...base, code: 'NO_ACADEMY', message: 'Construye la Academia para investigar.' };
  if (city.researchJob) return { ...base, code: 'RESEARCH_BUSY', message: 'Los eruditos ya están investigando otra cosa.' };
  if (targetLevel > def.maxLevel) return { ...base, code: 'MAX_LEVEL', message: 'Nivel máximo alcanzado.' };
  if (targetLevel > academy) {
    return { ...base, code: 'REQUIREMENT', message: `Requiere: ${BUILDINGS.academy.name} Nv. ${targetLevel}.` };
  }
  const unmet = def.needs.filter((n) => city.buildings[n.building].level < n.level);
  if (unmet.length) {
    const txt = unmet.map((u) => `${BUILDINGS[u.building].name} Nv. ${u.level}`).join(', ');
    return { ...base, code: 'REQUIREMENT', message: `Requiere: ${txt}.` };
  }
  if (!hasEnough(city.resources, cost)) {
    return { ...base, code: 'INSUFFICIENT_RESOURCES', message: 'Recursos insuficientes.', missing: missingResources(city.resources, cost) };
  }
  return { ...base, ok: true };
}

// ── Entrenamiento ───────────────────────────────────────────────────────
export interface TrainCheck {
  ok: boolean;
  code?: string;
  message?: string;
  cost: Partial<Resources>;
  timeSec: number;
  missing: Partial<Resources>;
  maxCount: number;
}

export function checkTrain(city: CityState, unit: UnitType, count: number, opts: { gameSpeed: number }): TrainCheck {
  const def = UNITS[unit];
  const trainer = def.trainedAt;
  const barracksLevel = city.buildings[trainer].level;
  const maxCount = maxBatch(barracksLevel, unit);
  const n = Math.max(0, Math.floor(count));
  const cost = trainCost(unit, n);
  const timeSec = trainTimeSec(unit, Math.max(1, n), { gameSpeed: opts.gameSpeed, barracksLevel, research: city.research });
  const base: TrainCheck = { ok: false, cost, timeSec, missing: {}, maxCount };
  if (barracksLevel <= 0) return { ...base, code: 'NO_BARRACKS', message: `Construye el ${BUILDINGS[trainer].name} para entrenar ${def.name}.` };
  const unmet = def.needs.filter((r) => city.buildings[r.building].level < r.level);
  if (unmet.length) {
    const txt = unmet.map((u) => `${BUILDINGS[u.building].name} Nv. ${u.level}`).join(', ');
    return { ...base, code: 'REQUIREMENT', message: `Requiere: ${txt}.` };
  }
  if (n < 1 || n > maxCount) return { ...base, code: 'BAD_COUNT', message: `Puedes entrenar entre 1 y ${maxCount} por tanda.` };
  if (city.training.filter((j) => UNITS[j.unit].trainedAt === trainer).length >= TRAINING_QUEUE_SLOTS) {
    return { ...base, code: 'QUEUE_FULL', message: `La cola del ${BUILDINGS[trainer].name} está llena.` };
  }
  if (!hasEnough(city.resources, cost)) {
    return { ...base, code: 'INSUFFICIENT_RESOURCES', message: 'Recursos insuficientes.', missing: missingResources(city.resources, cost) };
  }
  return { ...base, ok: true };
}

/** Bonificación de producción por recurso (para mostrar). */
export function productionBonus(research: ResearchLevels | undefined, resource: ResourceKey): number {
  return harvestMultiplier(research, resource) - 1;
}

/** Experiencia otorgada al completar un nivel de edificio. */
export function constructionXp(type: BuildingType, level: number): number {
  return Math.round(BUILDINGS[type].powerPerLevel * 0.04 * level);
}

/** Experiencia total necesaria para alcanzar `level` (nivel 1 = 0 xp). */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(120 * Math.pow(level - 1, 2.15));
}

export function levelFromXp(xp: number): number {
  let lvl = 1;
  while (lvl < 100 && xp >= xpForLevel(lvl + 1)) lvl++;
  return lvl;
}

export interface CraftCheck {
  ok: boolean;
  code?: string;
  message?: string;
  cost: Partial<Resources>;
  timeSec: number;
  missing: Partial<Resources>;
  maxCount: number;
}

/** Valida la fabricación de herramientas en el Taller de asedio. */
export function checkCraft(city: CityState, tool: ToolType, count: number, opts: { gameSpeed: number }): CraftCheck {
  const def = TOOLS[tool];
  const level = city.buildings.workshop.level;
  const maxCount = craftBatch(level);
  const n = Math.max(0, Math.floor(count));
  const cost = craftCost(tool, n);
  const timeSec = craftTimeSec(tool, Math.max(1, n), { gameSpeed: opts.gameSpeed, workshopLevel: level });
  const base: CraftCheck = { ok: false, cost, timeSec, missing: {}, maxCount };
  if (level <= 0) return { ...base, code: 'NO_WORKSHOP', message: 'Construye el Taller de asedio para fabricar herramientas.' };
  if (level < def.workshop) return { ...base, code: 'REQUIREMENT', message: `Requiere: Taller de asedio Nv. ${def.workshop}.` };
  if (n < 1 || n > maxCount) return { ...base, code: 'BAD_COUNT', message: `Puedes fabricar entre 1 y ${maxCount} por tanda.` };
  const queued = city.crafting.filter((j) => j.tool === tool).reduce((a, j) => a + j.count, 0);
  if (city.tools[tool] + queued + n > TOOL_STOCK_MAX) return { ...base, code: 'STOCK_FULL', message: `Solo puedes guardar ${TOOL_STOCK_MAX} de cada herramienta.` };
  if (city.crafting.length >= CRAFT_QUEUE_SLOTS) return { ...base, code: 'QUEUE_FULL', message: 'La cola del Taller está llena.' };
  if (!hasEnough(city.resources, cost)) {
    return { ...base, code: 'INSUFFICIENT_RESOURCES', message: 'Recursos insuficientes.', missing: missingResources(city.resources, cost) };
  }
  return { ...base, ok: true };
}
