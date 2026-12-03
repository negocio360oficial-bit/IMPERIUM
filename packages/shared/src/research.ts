import type { BuildingType } from './buildings.js';
import { RESOURCE_KEYS, type ResourceKey, type Resources } from './resources.js';

/**
 * Árbol de investigación de la Academia. Cada tecnología tiene niveles; su
 * nivel no puede superar el de la Academia. Los efectos son porcentajes
 * acumulativos por nivel y los aplica siempre el servidor.
 */

export const TECH_IDS = [
  'agriculture',
  'forestry',
  'masonry',
  'mining',
  'taxation',
  'architecture',
  'drills',
  'weaponry',
  'armor',
  'fortification',
  'rationing',
] as const;
export type TechId = (typeof TECH_IDS)[number];

export type ResearchLevels = Record<TechId, number>;

export interface TechDef {
  id: TechId;
  name: string;
  description: string;
  category: 'economy' | 'military';
  maxLevel: number;
  /** Efecto por nivel (fracción: 0.06 = 6 %). */
  perLevel: number;
  /** Texto del efecto para un nivel dado. */
  effect: (level: number) => string;
  /** Edificios necesarios además de la Academia (nivel mínimo). */
  needs: { building: BuildingType; level: number }[];
  baseCost: Partial<Resources>;
  costGrowth: number;
  baseTimeSec: number;
  timeGrowth: number;
  /** Recurso cuya producción recolectable mejora (tecnologías económicas). */
  boosts?: ResourceKey;
}

const pct = (n: number) => `${Math.round(n * 100)} %`;

function prodTech(id: TechId, name: string, resource: ResourceKey, description: string, baseCost: Partial<Resources>): TechDef {
  return {
    id,
    name,
    description,
    category: 'economy',
    maxLevel: 10,
    perLevel: 0.06,
    effect: (l) => `+${pct(0.06 * l)} de producción`,
    needs: [],
    baseCost,
    costGrowth: 1.45,
    baseTimeSec: 120,
    timeGrowth: 1.32,
    boosts: resource,
  };
}

export const TECHS: Record<TechId, TechDef> = {
  agriculture: prodTech('agriculture', 'Rotación de cultivos', 'food', 'Mejores cosechas en las granjas.', { wood: 300, stone: 200, gold: 100 }),
  forestry: prodTech('forestry', 'Silvicultura', 'wood', 'Talas más ordenadas y sierras mejores.', { food: 300, stone: 200, gold: 100 }),
  masonry: prodTech('masonry', 'Cantería', 'stone', 'Técnicas para cortar la piedra sin desperdicio.', { wood: 300, food: 200, gold: 100 }),
  mining: prodTech('mining', 'Galerías profundas', 'iron', 'Vetas más ricas en la mina de hierro.', { wood: 350, stone: 300, gold: 150 }),
  taxation: prodTech('taxation', 'Recaudación', 'gold', 'Un censo más preciso llena las arcas.', { wood: 300, stone: 300, food: 200 }),
  architecture: {
    id: 'architecture',
    name: 'Arquitectura',
    description: 'Planos y andamios que aceleran todas las obras.',
    category: 'economy',
    maxLevel: 10,
    perLevel: 0.03,
    effect: (l) => `−${pct(0.03 * l)} de tiempo de construcción`,
    needs: [],
    baseCost: { wood: 400, stone: 400, gold: 200 },
    costGrowth: 1.5,
    baseTimeSec: 180,
    timeGrowth: 1.33,
  },
  drills: {
    id: 'drills',
    name: 'Instrucción militar',
    description: 'Sargentos veteranos entrenan a los reclutas más rápido.',
    category: 'military',
    maxLevel: 10,
    perLevel: 0.04,
    effect: (l) => `−${pct(0.04 * l)} de tiempo de entrenamiento`,
    needs: [{ building: 'barracks', level: 1 }],
    baseCost: { food: 400, wood: 300, gold: 150 },
    costGrowth: 1.45,
    baseTimeSec: 150,
    timeGrowth: 1.32,
  },
  weaponry: {
    id: 'weaponry',
    name: 'Forja de armas',
    description: 'Hojas templadas y puntas de flecha de acero.',
    category: 'military',
    maxLevel: 10,
    perLevel: 0.04,
    effect: (l) => `+${pct(0.04 * l)} de ataque de las tropas`,
    needs: [{ building: 'smithy', level: 1 }],
    baseCost: { wood: 300, iron: 300, gold: 200 },
    costGrowth: 1.48,
    baseTimeSec: 180,
    timeGrowth: 1.33,
  },
  armor: {
    id: 'armor',
    name: 'Armaduras',
    description: 'Cotas de malla y escudos reforzados.',
    category: 'military',
    maxLevel: 10,
    perLevel: 0.04,
    effect: (l) => `+${pct(0.04 * l)} de defensa de las tropas`,
    needs: [{ building: 'smithy', level: 1 }],
    baseCost: { stone: 200, iron: 350, gold: 200 },
    costGrowth: 1.48,
    baseTimeSec: 180,
    timeGrowth: 1.33,
  },
  fortification: {
    id: 'fortification',
    name: 'Fortificación',
    description: 'Muros más gruesos y torres mejor situadas.',
    category: 'military',
    maxLevel: 10,
    perLevel: 0.06,
    effect: (l) => `+${pct(0.06 * l)} de defensa de muralla y torre`,
    needs: [{ building: 'wall', level: 3 }],
    baseCost: { stone: 500, wood: 200, gold: 150 },
    costGrowth: 1.46,
    baseTimeSec: 160,
    timeGrowth: 1.32,
  },
  rationing: {
    id: 'rationing',
    name: 'Intendencia',
    description: 'Raciones bien administradas: el ejército come menos.',
    category: 'military',
    maxLevel: 10,
    perLevel: 0.04,
    effect: (l) => `−${pct(0.04 * l)} de consumo de comida`,
    needs: [{ building: 'barracks', level: 1 }],
    baseCost: { food: 500, wood: 250, gold: 150 },
    costGrowth: 1.45,
    baseTimeSec: 150,
    timeGrowth: 1.32,
  },
};

export function isTechId(v: unknown): v is TechId {
  return typeof v === 'string' && (TECH_IDS as readonly string[]).includes(v);
}

export function emptyResearch(): ResearchLevels {
  return Object.fromEntries(TECH_IDS.map((t) => [t, 0])) as ResearchLevels;
}

/** Normaliza datos guardados: solo tecnologías conocidas y niveles enteros válidos. */
export function normalizeResearch(raw: unknown): ResearchLevels {
  const out = emptyResearch();
  if (raw && typeof raw === 'object') {
    for (const t of TECH_IDS) {
      const v = Number((raw as Record<string, unknown>)[t] ?? 0);
      out[t] = Number.isFinite(v) ? Math.max(0, Math.min(TECHS[t].maxLevel, Math.floor(v))) : 0;
    }
  }
  return out;
}

export function researchCost(tech: TechId, targetLevel: number): Partial<Resources> {
  const def = TECHS[tech];
  const mult = Math.pow(def.costGrowth, targetLevel - 1);
  const cost: Partial<Resources> = {};
  for (const k of RESOURCE_KEYS) {
    const base = def.baseCost[k];
    if (base) cost[k] = Math.round(base * mult);
  }
  return cost;
}

export function researchTimeSec(tech: TechId, targetLevel: number, gameSpeed = 1, academyLevel = 1): number {
  const def = TECHS[tech];
  // Cada nivel de Academia por encima del requerido acelera un 2 %.
  const academy = Math.max(0, 1 - 0.02 * Math.max(0, academyLevel - targetLevel));
  const raw = def.baseTimeSec * Math.pow(def.timeGrowth, targetLevel - 1) * academy;
  return Math.max(3, Math.round(raw / Math.max(gameSpeed, 0.01)));
}

/** Bonificación total (fracción) de una tecnología. */
export function techBonus(research: ResearchLevels | undefined, tech: TechId): number {
  return (research?.[tech] ?? 0) * TECHS[tech].perLevel;
}

/** Multiplicador de producción recolectable para un recurso. */
export function harvestMultiplier(research: ResearchLevels | undefined, resource: ResourceKey): number {
  const tech = TECH_IDS.find((t) => TECHS[t].boosts === resource);
  return 1 + (tech ? techBonus(research, tech) : 0);
}

/** Experiencia por completar un nivel de investigación. */
export function researchXp(level: number): number {
  return 40 * level;
}
