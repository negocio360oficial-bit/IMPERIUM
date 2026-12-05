import type { ResourceKey, Resources } from './resources.js';

/**
 * Catálogo de edificios de la ciudad.
 *
 * Este catálogo es la única fuente de verdad para costes, tiempos, producción
 * y requisitos. El servidor lo usa para validar; el cliente solo para mostrar.
 */
export const BUILDING_TYPES = [
  'castle',
  'town_hall',
  'farm',
  'sawmill',
  'quarry',
  'iron_mine',
  'warehouse',
  'barracks',
  'smithy',
  'academy',
  'market',
  'wall',
  'watchtower',
  'workshop',
  'harbor',
] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

export type BuildingCategory = 'core' | 'economy' | 'military' | 'defense';

export interface ProductionDef {
  resource: ResourceKey;
  /** Producción por hora en el nivel 1 (antes de multiplicadores de velocidad). */
  base: number;
  growth: number;
}

export interface Requirement {
  building: BuildingType;
  /** Nivel mínimo requerido, calculado a partir del nivel objetivo. */
  level: (targetLevel: number) => number;
}

export interface BuildingDef {
  type: BuildingType;
  name: string;
  description: string;
  category: BuildingCategory;
  maxLevel: number;
  baseCost: Partial<Resources>;
  costGrowth: number;
  /** Segundos de construcción para el nivel 1 (antes de GAME_SPEED). */
  baseTimeSec: number;
  timeGrowth: number;
  production?: ProductionDef;
  /** Puntos de poder que aporta cada nivel. */
  powerPerLevel: number;
  requirements: Requirement[];
}

const castleCap: Requirement = { building: 'castle', level: (t) => t };

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  castle: {
    type: 'castle',
    name: 'Castillo',
    description: 'Sede del poder del señor. Su nivel limita el nivel máximo del resto de edificios.',
    category: 'core',
    maxLevel: 30,
    baseCost: { wood: 400, stone: 500, food: 150, iron: 120, gold: 200 },
    costGrowth: 1.3,
    baseTimeSec: 90,
    timeGrowth: 1.24,
    powerPerLevel: 2500,
    requirements: [
      { building: 'town_hall', level: (t) => t - 1 },
      { building: 'wall', level: (t) => t - 3 },
    ],
  },
  town_hall: {
    type: 'town_hall',
    name: 'Ayuntamiento',
    description: 'Administra la población y recauda impuestos en oro.',
    category: 'core',
    maxLevel: 30,
    baseCost: { wood: 220, stone: 260, food: 80, gold: 60 },
    costGrowth: 1.27,
    baseTimeSec: 60,
    timeGrowth: 1.22,
    production: { resource: 'gold', base: 50, growth: 1.165 },
    powerPerLevel: 900,
    requirements: [castleCap],
  },
  farm: {
    type: 'farm',
    name: 'Granja',
    description: 'Campos de cultivo y molinos que alimentan a la población y al ejército.',
    category: 'economy',
    maxLevel: 30,
    baseCost: { wood: 120, stone: 60, gold: 20 },
    costGrowth: 1.26,
    baseTimeSec: 40,
    timeGrowth: 1.2,
    production: { resource: 'food', base: 130, growth: 1.16 },
    powerPerLevel: 500,
    requirements: [castleCap],
  },
  sawmill: {
    type: 'sawmill',
    name: 'Aserradero',
    description: 'Tala y procesa madera de los bosques cercanos.',
    category: 'economy',
    maxLevel: 30,
    baseCost: { wood: 60, stone: 90, food: 40, gold: 20 },
    costGrowth: 1.26,
    baseTimeSec: 40,
    timeGrowth: 1.2,
    production: { resource: 'wood', base: 125, growth: 1.16 },
    powerPerLevel: 500,
    requirements: [castleCap],
  },
  quarry: {
    type: 'quarry',
    name: 'Cantera',
    description: 'Extrae y talla bloques de piedra para murallas y edificios.',
    category: 'economy',
    maxLevel: 30,
    baseCost: { wood: 110, stone: 40, food: 50, gold: 25 },
    costGrowth: 1.26,
    baseTimeSec: 45,
    timeGrowth: 1.2,
    production: { resource: 'stone', base: 110, growth: 1.16 },
    powerPerLevel: 500,
    requirements: [castleCap],
  },
  iron_mine: {
    type: 'iron_mine',
    name: 'Mina de hierro',
    description: 'Galerías excavadas en la montaña que producen mineral de hierro.',
    category: 'economy',
    maxLevel: 30,
    baseCost: { wood: 140, stone: 120, food: 70, gold: 40 },
    costGrowth: 1.27,
    baseTimeSec: 55,
    timeGrowth: 1.21,
    production: { resource: 'iron', base: 70, growth: 1.16 },
    powerPerLevel: 600,
    requirements: [castleCap, { building: 'quarry', level: () => 1 }],
  },
  warehouse: {
    type: 'warehouse',
    name: 'Almacén',
    description: 'Protege y amplía la capacidad de almacenamiento de recursos.',
    category: 'economy',
    maxLevel: 30,
    baseCost: { wood: 150, stone: 150, gold: 30 },
    costGrowth: 1.26,
    baseTimeSec: 50,
    timeGrowth: 1.2,
    powerPerLevel: 450,
    requirements: [castleCap],
  },
  barracks: {
    type: 'barracks',
    name: 'Cuartel',
    description: 'Recluta y entrena infantería, arqueros y caballería.',
    category: 'military',
    maxLevel: 30,
    baseCost: { wood: 200, stone: 160, food: 120, iron: 60, gold: 50 },
    costGrowth: 1.27,
    baseTimeSec: 70,
    timeGrowth: 1.21,
    powerPerLevel: 1100,
    requirements: [castleCap],
  },
  smithy: {
    type: 'smithy',
    name: 'Herrería',
    description: 'Forja armas y armaduras; mejora el equipamiento de las tropas.',
    category: 'military',
    maxLevel: 30,
    baseCost: { wood: 160, stone: 140, iron: 120, gold: 60 },
    costGrowth: 1.27,
    baseTimeSec: 65,
    timeGrowth: 1.21,
    powerPerLevel: 900,
    requirements: [castleCap, { building: 'barracks', level: () => 1 }],
  },
  academy: {
    type: 'academy',
    name: 'Academia',
    description: 'Centro de saber donde se investigan nuevas tecnologías.',
    category: 'core',
    maxLevel: 30,
    baseCost: { wood: 260, stone: 240, food: 100, gold: 120 },
    costGrowth: 1.28,
    baseTimeSec: 80,
    timeGrowth: 1.22,
    powerPerLevel: 1000,
    requirements: [castleCap, { building: 'town_hall', level: () => 3 }],
  },
  market: {
    type: 'market',
    name: 'Mercado',
    description: 'Permite comerciar recursos con otros señores y mercaderes.',
    category: 'economy',
    maxLevel: 30,
    baseCost: { wood: 180, stone: 120, food: 60, gold: 80 },
    costGrowth: 1.26,
    baseTimeSec: 60,
    timeGrowth: 1.2,
    powerPerLevel: 400,
    requirements: [castleCap, { building: 'warehouse', level: () => 3 }],
  },
  wall: {
    type: 'wall',
    name: 'Muralla',
    description: 'Fortificación que rodea la ciudad y aumenta la defensa.',
    category: 'defense',
    maxLevel: 30,
    baseCost: { wood: 100, stone: 400, iron: 50, gold: 40 },
    costGrowth: 1.28,
    baseTimeSec: 75,
    timeGrowth: 1.22,
    powerPerLevel: 1300,
    requirements: [castleCap],
  },
  watchtower: {
    type: 'watchtower',
    name: 'Torre defensiva',
    description: 'Torre de arqueros que vigila los accesos y detecta ejércitos.',
    category: 'defense',
    maxLevel: 30,
    baseCost: { wood: 180, stone: 260, iron: 80, gold: 50 },
    costGrowth: 1.27,
    baseTimeSec: 60,
    timeGrowth: 1.21,
    powerPerLevel: 800,
    requirements: [castleCap, { building: 'wall', level: () => 5 }],
  },
  workshop: {
    type: 'workshop',
    name: 'Taller de asedio',
    description: 'Construye catapultas y fabrica escaleras, arietes y defensas para la muralla.',
    category: 'military',
    maxLevel: 30,
    baseCost: { wood: 300, stone: 180, iron: 100, gold: 70 },
    costGrowth: 1.27,
    baseTimeSec: 80,
    timeGrowth: 1.21,
    powerPerLevel: 1000,
    requirements: [castleCap, { building: 'smithy', level: () => 1 }, { building: 'barracks', level: () => 3 }],
  },
  harbor: {
    type: 'harbor',
    name: 'Puerto',
    description: 'Muelles junto al río donde se botan barcos de transporte y galeras de guerra.',
    category: 'military',
    maxLevel: 30,
    baseCost: { wood: 350, stone: 150, food: 100, gold: 80 },
    costGrowth: 1.27,
    baseTimeSec: 85,
    timeGrowth: 1.21,
    powerPerLevel: 1000,
    requirements: [castleCap, { building: 'sawmill', level: () => 5 }],
  },
};

/**
 * Aspecto de un edificio visto desde fuera: 0 = sin construir, 1 = nv. 1-9,
 * 2 = nv. 10-19, 3 = nv. 20+. Es lo único que se publica de la ciudad de otro
 * jugador (sus niveles exactos, tropas y recursos siguen siendo secretos).
 */
export function visualTier(level: number): 0 | 1 | 2 | 3 {
  if (level <= 0) return 0;
  if (level >= 20) return 3;
  if (level >= 10) return 2;
  return 1;
}

export function isBuildingType(v: unknown): v is BuildingType {
  return typeof v === 'string' && (BUILDING_TYPES as readonly string[]).includes(v);
}
