import { BUILDINGS, type BuildingType } from './buildings.js';
import type { CityState } from './economy.js';
import type { Resources } from './resources.js';

/**
 * Misiones de inicio: una cadena guiada que enseña el bucle básico
 * (recolectar → mejorar → crecer). Se completan en orden y la recompensa la
 * entrega el servidor una sola vez por jugador.
 */

export interface QuestReward extends Partial<Resources> {
  gems?: number;
  xp?: number;
}

export interface QuestDef {
  id: string;
  title: string;
  hint: string;
  goal: { building: BuildingType; level: number };
  reward: QuestReward;
}

const q = (id: string, building: BuildingType, level: number, hint: string, reward: QuestReward): QuestDef => ({
  id,
  title: level === 1 ? `Construye: ${BUILDINGS[building].name}` : `${BUILDINGS[building].name} al nivel ${level}`,
  hint,
  goal: { building, level },
  reward,
});

export const QUESTS: QuestDef[] = [
  q('q01_quarry', 'quarry', 1, 'La piedra sostiene todo reino. Levanta una cantera junto a la montaña.', { wood: 300, food: 300, xp: 40 }),
  q('q02_castle2', 'castle', 2, 'El castillo marca el nivel máximo del resto de edificios.', { wood: 500, stone: 500, gold: 200, gems: 20, xp: 80 }),
  q('q03_farm2', 'farm', 2, 'Más comida para tu gente. Recuerda recolectar la granja.', { wood: 400, stone: 300, xp: 60 }),
  q('q04_saw2', 'sawmill', 2, 'La madera es la base de cualquier obra.', { food: 400, stone: 400, xp: 60 }),
  q('q05_th2', 'town_hall', 2, 'El ayuntamiento recauda oro de tus súbditos.', { wood: 500, stone: 500, food: 300, xp: 80 }),
  q('q06_mine1', 'iron_mine', 1, 'El hierro será clave para armas y armaduras.', { wood: 600, food: 400, gems: 20, xp: 80 }),
  q('q07_wall2', 'wall', 2, 'Una muralla más alta mantiene lejos a los bandidos.', { stone: 700, gold: 300, xp: 100 }),
  q('q08_castle3', 'castle', 3, 'Tu castillo crece y con él, tu reino.', { wood: 900, stone: 900, food: 600, iron: 300, gems: 30, xp: 150 }),
  q('q09_wh3', 'warehouse', 3, 'Sin almacén, la producción se desperdicia.', { wood: 800, stone: 800, gold: 400, xp: 120 }),
  q('q10_barracks1', 'barracks', 1, 'Prepara el cuartel: pronto necesitarás un ejército.', { food: 1000, iron: 500, gold: 500, gems: 50, xp: 200 }),
];

export function questById(id: string): QuestDef | undefined {
  return QUESTS.find((x) => x.id === id);
}

/** Primera misión sin reclamar (las misiones se reclaman en orden). */
export function currentQuest(claimed: readonly string[]): QuestDef | null {
  return QUESTS.find((x) => !claimed.includes(x.id)) ?? null;
}

export function questDone(quest: QuestDef, city: Pick<CityState, 'buildings'>): boolean {
  return city.buildings[quest.goal.building].level >= quest.goal.level;
}
