import { BUILDINGS, BUILDING_TYPES, type BuildingType } from './buildings.js';
import {
  RESOURCE_KEYS,
  addResources,
  emptyResources,
  hasEnough,
  missingResources,
  type Resources,
} from './resources.js';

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

export interface CityState {
  id: string;
  playerId: string;
  name: string;
  resources: Resources;
  /** Momento (epoch ms) hasta el que están liquidados los recursos. */
  resourcesAt: number;
  buildings: Record<BuildingType, BuildingState>;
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
export function buildTimeSec(type: BuildingType, targetLevel: number, gameSpeed = 1): number {
  const def = BUILDINGS[type];
  const raw = def.baseTimeSec * Math.pow(def.timeGrowth, targetLevel - 1);
  return Math.max(3, Math.round(raw / Math.max(gameSpeed, 0.01)));
}

export function productionPerHour(type: BuildingType, level: number): number {
  const prod = BUILDINGS[type].production;
  if (!prod || level <= 0) return 0;
  return Math.round(prod.base * Math.pow(prod.growth, level - 1));
}

export function storageCapacity(city: Pick<CityState, 'buildings'>): number {
  const lvl = city.buildings.warehouse.level;
  if (lvl <= 0) return BASE_STORAGE;
  return Math.round(BASE_STORAGE + 20_000 * Math.pow(1.33, lvl - 1));
}

/**
 * Producción automática por hora (antes de la velocidad del mundo): la del
 * castillo, que entra sola en el almacén.
 */
export function passiveRates(): Resources {
  const rates = emptyResources();
  for (const k of RESOURCE_KEYS) rates[k] = CASTLE_BASE_PRODUCTION[k] ?? 0;
  return rates;
}

/** Producción por hora de los edificios productores, que hay que recolectar. */
export function harvestRates(city: Pick<CityState, 'buildings'>): Resources {
  const rates = emptyResources();
  for (const type of BUILDING_TYPES) {
    const prod = BUILDINGS[type].production;
    if (!prod) continue;
    rates[prod.resource] += productionPerHour(type, city.buildings[type].level);
  }
  return rates;
}

/** Producción total por hora (automática + recolectable). */
export function cityRates(city: Pick<CityState, 'buildings'>): Resources {
  return addResources(passiveRates(), harvestRates(city));
}

// ── Recolección ─────────────────────────────────────────────────────────
/** Horas de producción que un edificio acumula antes de detenerse. */
export const HARVEST_CAP_HOURS = 4;

export function isProducer(type: BuildingType): boolean {
  return !!BUILDINGS[type].production;
}

/** Máximo que puede acumular un edificio productor. */
export function harvestCap(type: BuildingType, level: number): number {
  return Math.max(0, productionPerHour(type, level) * HARVEST_CAP_HOURS);
}

/** Producción acumulada (sin recolectar) de un edificio en `now`. */
export function pendingHarvest(b: BuildingState, now: number, gameSpeed = 1): number {
  if (!isProducer(b.type) || b.level <= 0) return b.banked;
  const hours = (Math.max(0, now - b.collectedAt) / 3_600_000) * gameSpeed;
  const cap = harvestCap(b.type, b.level);
  return Math.min(Math.max(cap, b.banked), b.banked + productionPerHour(b.type, b.level) * hours);
}

/** Guarda lo acumulado al nivel actual (antes de cambiar de nivel). */
export function bankHarvest(b: BuildingState, at: number, gameSpeed = 1): BuildingState {
  return { ...b, banked: pendingHarvest(b, at, gameSpeed), collectedAt: at };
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
    const pending = pendingHarvest(b, now, gameSpeed);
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
 * Liquida la producción automática (castillo) hasta `now`. Los recursos que ya superan la
 * capacidad no se reducen, simplemente dejan de crecer.
 */
export function settleResources(city: CityState, now: number, gameSpeed = 1): CityState {
  const dtMs = now - city.resourcesAt;
  if (dtMs <= 0) return city;
  const hours = (dtMs / 3_600_000) * gameSpeed;
  const rates = passiveRates();
  const cap = storageCapacity(city);
  const resources = { ...city.resources };
  for (const k of RESOURCE_KEYS) {
    const current = resources[k];
    if (current >= cap) continue;
    resources[k] = Math.min(cap, current + rates[k] * hours);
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
  const timeSec = buildTimeSec(type, targetLevel, opts.gameSpeed);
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

/** Poder total aportado por los edificios de la ciudad. */
export function cityPower(city: Pick<CityState, 'buildings'>): number {
  let p = 0;
  for (const t of BUILDING_TYPES) p += BUILDINGS[t].powerPerLevel * city.buildings[t].level;
  return p;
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
