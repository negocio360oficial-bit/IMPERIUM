import type { Resources } from './resources.js';
import { RESOURCE_KEYS } from './resources.js';

/**
 * Herramientas de asedio fabricadas en el Taller.
 * - Las de ataque se eligen al enviar una marcha y se gastan en la batalla.
 * - Las de defensa se quedan en la ciudad y se gastan solas cuando la atacan.
 * Todas las cifras las aplica el servidor; el cliente solo las muestra.
 */
export const TOOL_TYPES = ['ladder', 'ram', 'mantlet', 'oil', 'stakes', 'fire_arrows'] as const;
export type ToolType = (typeof TOOL_TYPES)[number];
export type ToolCounts = Record<ToolType, number>;

export interface ToolDef {
  type: ToolType;
  name: string;
  description: string;
  side: 'attack' | 'defense';
  cost: Partial<Resources>;
  /** Segundos de fabricación por unidad (antes de GAME_SPEED). */
  timeSec: number;
  /** Máximo que puede llevar un ejército (ataque) o usarse por batalla (defensa). */
  maxPerBattle: number;
  /** Nivel del Taller necesario. */
  workshop: number;
}

export const TOOLS: Record<ToolType, ToolDef> = {
  ladder: { type: 'ladder', name: 'Escalera de asalto', description: '+4 % de daño a la muralla cada una.', side: 'attack', cost: { wood: 60, gold: 5 }, timeSec: 20, maxPerBattle: 10, workshop: 1 },
  ram: { type: 'ram', name: 'Ariete', description: '+6 % de daño a la muralla cada uno.', side: 'attack', cost: { wood: 140, iron: 40, gold: 15 }, timeSec: 45, maxPerBattle: 5, workshop: 3 },
  mantlet: { type: 'mantlet', name: 'Mantelete', description: '−3 % de bajas propias antes de la brecha cada uno.', side: 'attack', cost: { wood: 90, iron: 10, gold: 10 }, timeSec: 30, maxPerBattle: 10, workshop: 2 },
  oil: { type: 'oil', name: 'Aceite hirviendo', description: '+4 % de bajas al atacante antes de la brecha cada uno.', side: 'defense', cost: { food: 60, wood: 40, gold: 15 }, timeSec: 30, maxPerBattle: 10, workshop: 2 },
  stakes: { type: 'stakes', name: 'Estacas', description: '+5 % de aguante de la muralla cada una.', side: 'defense', cost: { wood: 80, stone: 30, gold: 5 }, timeSec: 25, maxPerBattle: 10, workshop: 1 },
  fire_arrows: { type: 'fire_arrows', name: 'Flechas incendiarias', description: '+3 % de bajas al atacante cada una.', side: 'defense', cost: { wood: 50, iron: 20, gold: 10 }, timeSec: 25, maxPerBattle: 10, workshop: 4 },
};

export const CRAFT_QUEUE_SLOTS = 2;
/** Máximo almacenado de cada herramienta. */
export const TOOL_STOCK_MAX = 50;

export interface CraftJob {
  tool: ToolType;
  count: number;
  startedAt: number;
  endsAt: number;
}

export function emptyTools(): ToolCounts {
  return { ladder: 0, ram: 0, mantlet: 0, oil: 0, stakes: 0, fire_arrows: 0 };
}

export function isToolType(v: unknown): v is ToolType {
  return typeof v === 'string' && (TOOL_TYPES as readonly string[]).includes(v);
}

export function normalizeTools(raw: unknown): ToolCounts {
  const out = emptyTools();
  if (raw && typeof raw === 'object') {
    for (const t of TOOL_TYPES) {
      const v = Number((raw as Record<string, unknown>)[t] ?? 0);
      out[t] = Number.isFinite(v) ? Math.max(0, Math.min(10_000, Math.floor(v))) : 0;
    }
  }
  return out;
}

export function normalizeCrafting(raw: unknown): CraftJob[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((j) => j && typeof j === 'object' && isToolType(j.tool))
    .map((j) => ({
      tool: j.tool as ToolType,
      count: Math.max(0, Math.floor(Number(j.count) || 0)),
      startedAt: Number(j.startedAt) || 0,
      endsAt: Number(j.endsAt) || 0,
    }))
    .filter((j) => j.count > 0);
}

export function craftCost(tool: ToolType, count: number): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const k of RESOURCE_KEYS) {
    const c = TOOLS[tool].cost[k];
    if (c) out[k] = c * count;
  }
  return out;
}

export function craftTimeSec(tool: ToolType, count: number, opts: { gameSpeed: number; workshopLevel: number }): number {
  const speed = Math.max(0.5, 1 - 0.02 * Math.max(0, opts.workshopLevel - 1));
  return Math.max(1, Math.round((TOOLS[tool].timeSec * count * speed) / Math.max(1, opts.gameSpeed)));
}

/** Máximo por tanda de fabricación. */
export function craftBatch(workshopLevel: number): number {
  return workshopLevel <= 0 ? 0 : 5 + workshopLevel;
}

/** Herramientas de ataque que puede llevar una marcha (solo las de ataque, con su máximo). */
export function clampAttackTools(raw: unknown): ToolCounts {
  const t = normalizeTools(raw);
  for (const k of TOOL_TYPES) t[k] = TOOLS[k].side === 'attack' ? Math.min(t[k], TOOLS[k].maxPerBattle) : 0;
  return t;
}

/** Herramientas de defensa que la ciudad usaría en una batalla (sin pasar del stock). */
export function defenseToolsFor(stock: ToolCounts): ToolCounts {
  const t = emptyTools();
  for (const k of TOOL_TYPES) if (TOOLS[k].side === 'defense') t[k] = Math.min(stock[k], TOOLS[k].maxPerBattle);
  return t;
}

export function toolsTotal(t: Partial<ToolCounts> | null | undefined): number {
  if (!t) return 0;
  return TOOL_TYPES.reduce((s, k) => s + (t[k] ?? 0), 0);
}
