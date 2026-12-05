import {
  emptyResearch,
  emptyTroops,
  emptyTools,
  BUILDING_TYPES,
  newBuilding,
  type BuildingType,
  type CityState,
  type Resources,
} from '@imperium/shared';
import type { GameEventRecord, KingdomRecord } from '../persistence/repository.js';

/**
 * Datos iniciales del mundo: reinos controlados por el sistema (bots),
 * eventos de temporada y perfiles de inicio de los jugadores.
 */

export const WORLD_NAME = 'Reino de Valdoria';

/** Reinos del sistema. Su comportamiento (IA) se implementará en la etapa de bots. */
export const BOT_KINGDOMS: Omit<KingdomRecord, 'id' | 'ownerId'>[] = [
  { name: 'Marca de Hierroalto', kind: 'feudal_lord', color: '#7a4fa8', x: 0.78, y: 0.22, power: 2_400_000 },
  { name: 'Ducado de Brumafría', kind: 'neutral', color: '#3f6fb5', x: 0.42, y: 0.18, power: 1_850_000 },
  { name: 'Clan del Cuervo Rojo', kind: 'bandits', color: '#b23a32', x: 0.66, y: 0.52, power: 980_000 },
  { name: 'Liga Mercante de Saltmar', kind: 'merchants', color: '#c99a2e', x: 0.24, y: 0.42, power: 640_000 },
  { name: 'Hueste de los Páramos', kind: 'neutral_army', color: '#5d8a3a', x: 0.36, y: 0.76, power: 1_320_000 },
  { name: 'Señorío de Robledal', kind: 'feudal_lord', color: '#2f8a7a', x: 0.84, y: 0.68, power: 1_560_000 },
  { name: 'Condado de Piedragris', kind: 'neutral', color: '#8a7f6b', x: 0.14, y: 0.16, power: 720_000 },
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Eventos de temporada iniciales. `preview: true` = aún sin mecánica jugable. */
export function seasonEvents(now: number): Omit<GameEventRecord, 'id'>[] {
  return [
    {
      kind: 'invasion',
      title: 'Invasión Bárbara',
      subtitle: 'Hordas del norte asedian las fronteras',
      startsAt: now - HOUR,
      endsAt: now + 2 * DAY + 14 * HOUR,
      preview: true,
      maxProgress: null,
    },
    {
      kind: 'season',
      title: 'Temporada I',
      subtitle: 'Conquista del Norte',
      startsAt: now - 2 * DAY,
      endsAt: now + 12 * DAY + 8 * HOUR,
      preview: true,
      maxProgress: null,
    },
    {
      kind: 'pass',
      title: 'Pase Imperial',
      subtitle: 'Recompensas de temporada',
      startsAt: now - 2 * DAY,
      endsAt: now + 12 * DAY + 8 * HOUR,
      preview: true,
      maxProgress: 50,
    },
  ];
}

type Levels = Record<BuildingType, number>;

const DEMO_LEVELS: Levels = {
  castle: 22,
  town_hall: 21,
  farm: 17,
  sawmill: 16,
  quarry: 16,
  iron_mine: 16,
  warehouse: 21,
  barracks: 18,
  smithy: 17,
  academy: 17,
  market: 0,
  wall: 20,
  watchtower: 0,
  workshop: 5,
  harbor: 5,
};

const FRESH_LEVELS: Levels = {
  castle: 1,
  town_hall: 1,
  farm: 1,
  sawmill: 1,
  quarry: 0,
  iron_mine: 0,
  warehouse: 1,
  barracks: 0,
  smithy: 0,
  academy: 0,
  market: 0,
  wall: 1,
  watchtower: 0,
  workshop: 0,
  harbor: 0,
};

const DEMO_RESOURCES: Resources = {
  wood: 4_320_000,
  stone: 3_985_000,
  food: 4_790_000,
  iron: 1_260_000,
  gold: 2_535_000,
  horses: 1_850,
};
const FRESH_RESOURCES: Resources = { wood: 2_500, stone: 2_500, food: 2_500, iron: 800, gold: 1_000, horses: 0 };

export interface StarterProfile {
  title: string;
  vipLevel: number;
  gems: number;
  xp: number;
  city: Omit<CityState, 'id' | 'playerId' | 'version'>;
}

export function starterProfile(kind: 'demo' | 'fresh', cityName: string, now: number): StarterProfile {
  const levels = kind === 'demo' ? DEMO_LEVELS : FRESH_LEVELS;
  const buildings = Object.fromEntries(
    BUILDING_TYPES.map((t) => [t, newBuilding(t, levels[t], now)]),
  ) as CityState['buildings'];
  return {
    title: 'Lord',
    vipLevel: kind === 'demo' ? 5 : 0,
    gems: kind === 'demo' ? 7_500 : 200,
    xp: kind === 'demo' ? 380_000 : 0,
    city: {
      name: cityName,
      resources: { ...(kind === 'demo' ? DEMO_RESOURCES : FRESH_RESOURCES) },
      resourcesAt: now,
      buildings,
      research:
        kind === 'demo'
          ? { ...emptyResearch(), agriculture: 6, forestry: 6, masonry: 5, mining: 4, taxation: 5, architecture: 4, drills: 3, weaponry: 3, armor: 3, fortification: 4, rationing: 2 }
          : emptyResearch(),
      researchJob: null,
      troops: kind === 'demo' ? { ...emptyTroops(), spearman: 800, swordsman: 300, archer: 500, cavalry: 200, catapult: 20, transport: 15, warship: 10 } : emptyTroops(),
      training: [],
      tools: emptyTools(),
      crafting: [],
    },
  };
}

const PLAYER_COLORS = ['#c0392b', '#2e86c1', '#d4ac0d', '#8e44ad', '#16a085', '#d35400'];
export function playerKingdomColor(seed: string): string {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PLAYER_COLORS[h % PLAYER_COLORS.length]!;
}
