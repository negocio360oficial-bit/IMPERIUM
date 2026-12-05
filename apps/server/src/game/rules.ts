import {
  BUILDINGS,
  BUILDING_TYPES,
  RESOURCE_KEYS,
  TECHS,
  addResources,
  armyAttack,
  bankHarvest,
  checkResearch,
  checkTrain,
  checkCraft,
  type ToolType,
  checkUpgrade,
  cityDefense,
  researchXp,
  trainingXp,
  UNITS,
  troopUpkeep,
  cityPower,
  collectHarvest,
  constructionXp,
  currentQuest,
  harvestRates,
  passiveRates,
  questById,
  questDone,
  levelFromXp,
  queueSlots,
  settleResources,
  storageCapacity,
  xpForLevel,
  type BuildingType,
  type ChatMessageDTO,
  type CityDTO,
  type IncomingDTO,
  type MarchDTO,
  type CompletedEvent,
  type TechId,
  type UnitType,
  type CityState,
  type GameEventDTO,
  type KingdomDTO,
  type PlayerDTO,
  type Resources,
} from '@imperium/shared';
import {
  NameTakenError,
  type AllianceRecord,
  type ChatRecord,
  type GameEventRecord,
  type GameRepository,
  type KingdomRecord,
  type LedgerEntry,
  type PlayerRecord,
} from '../persistence/repository.js';
import { playerKingdomColor, starterProfile } from '../world/worldData.js';

/**
 * Reglas de juego sin estado ni E/S de red.
 *
 * Las comparten los dos "hosts" del servidor autoritativo:
 *  - Supabase Edge Function `game` (producción, sin servidor propio).
 *  - Servidor Node + WebSocket (desarrollo local / futuras funciones en tiempo real).
 */

export class GameError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface RuleOptions {
  gameSpeed: number;
}

type DueItem =
  | { at: number; kind: 'building'; type: BuildingType }
  | { at: number; kind: 'research' }
  | { at: number; kind: 'training'; batch: number }
  | { at: number; kind: 'crafting'; job: number };

/**
 * Completa obras, investigaciones y tandas de entrenamiento vencidas, en orden
 * cronológico y liquidando los recursos en el instante exacto de cada una (así
 * el consumo de comida y las bonificaciones cambian justo cuando deben).
 */
export function completeDue(city: CityState, now: number, opts: RuleOptions) {
  const due: DueItem[] = [];
  for (const t of BUILDING_TYPES) {
    const c = city.buildings[t].construction;
    if (c && c.endsAt <= now) due.push({ at: c.endsAt, kind: 'building', type: t });
  }
  if (city.researchJob && city.researchJob.endsAt <= now) due.push({ at: city.researchJob.endsAt, kind: 'research' });
  city.training.forEach((b, i) => {
    if (b.endsAt <= now) due.push({ at: b.endsAt, kind: 'training', batch: i });
  });
  city.crafting.forEach((j, i) => {
    if (j.endsAt <= now) due.push({ at: j.endsAt, kind: 'crafting', job: i });
  });
  if (due.length === 0) return null;
  due.sort((a, b) => a.at - b.at);

  let next = structuredClone(city);
  const ledger: LedgerEntry[] = [];
  const completed: CompletedEvent[] = [];
  const doneBatches = new Set<number>();
  const doneJobs = new Set<number>();
  let xp = 0;
  for (const d of due) {
    next = settleResources(next, Math.max(d.at, next.resourcesAt), opts.gameSpeed);
    if (d.kind === 'building') {
      const c = next.buildings[d.type].construction!;
      // Lo producido al nivel anterior se guarda antes de subir de nivel.
      const banked = bankHarvest(next.buildings[d.type], d.at, opts.gameSpeed, next.research);
      next.buildings[d.type] = { ...banked, level: c.targetLevel, construction: null };
      xp += constructionXp(d.type, c.targetLevel);
      completed.push({ kind: 'building', building: d.type, level: c.targetLevel });
      ledger.push({ requestId: null, reason: 'construction_complete', delta: { building: d.type, level: c.targetLevel }, balanceAfter: next.resources });
    } else if (d.kind === 'research') {
      const job = next.researchJob!;
      const boosts = TECHS[job.tech].boosts;
      // Lo acumulado hasta ahora se guarda al ritmo anterior a la mejora.
      if (boosts) {
        for (const t of BUILDING_TYPES) {
          if (BUILDINGS[t].production?.resource === boosts) {
            next.buildings[t] = bankHarvest(next.buildings[t], d.at, opts.gameSpeed, next.research);
          }
        }
      }
      next.research = { ...next.research, [job.tech]: job.targetLevel };
      next.researchJob = null;
      xp += researchXp(job.targetLevel);
      completed.push({ kind: 'research', tech: job.tech, level: job.targetLevel });
      ledger.push({ requestId: null, reason: 'research_complete', delta: { tech: job.tech, level: job.targetLevel }, balanceAfter: next.resources });
    } else if (d.kind === 'crafting') {
      const j = next.crafting[d.job]!;
      next.tools = { ...next.tools, [j.tool]: next.tools[j.tool] + j.count };
      doneJobs.add(d.job);
      completed.push({ kind: 'crafting', tool: j.tool, count: j.count });
      ledger.push({ requestId: null, reason: 'craft_complete', delta: { tool: j.tool, count: j.count }, balanceAfter: next.resources });
    } else {
      const b = next.training[d.batch]!;
      next.troops = { ...next.troops, [b.unit]: next.troops[b.unit] + b.count };
      doneBatches.add(d.batch);
      xp += trainingXp(b.unit, b.count);
      completed.push({ kind: 'training', unit: b.unit, count: b.count });
      ledger.push({ requestId: null, reason: 'train_complete', delta: { unit: b.unit, count: b.count }, balanceAfter: next.resources });
    }
  }
  next.training = next.training.filter((_, i) => !doneBatches.has(i));
  next.crafting = next.crafting.filter((_, i) => !doneJobs.has(i));
  next = settleResources(next, now, opts.gameSpeed);
  return { city: next, ledger, xp, completed };
}

function costDelta(cost: Partial<Resources>): LedgerEntry['delta'] {
  const delta: LedgerEntry['delta'] = {};
  for (const k of RESOURCE_KEYS) if (cost[k]) delta[k] = -cost[k]!;
  return delta;
}

/** Valida e inicia una investigación en la Academia. */
export function startResearch(city: CityState, tech: TechId, reqId: string, now: number, opts: RuleOptions) {
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  const check = checkResearch(next, tech, { gameSpeed: opts.gameSpeed });
  if (!check.ok) throw new GameError(check.code ?? 'INVALID', check.message ?? 'Operación no válida.');
  next.resources = addResources(next.resources, check.cost, -1);
  next.researchJob = { tech, targetLevel: check.targetLevel, startedAt: now, endsAt: now + check.timeSec * 1000 };
  const ledger: LedgerEntry[] = [
    { requestId: reqId, reason: 'research_start', delta: { ...costDelta(check.cost), tech, level: check.targetLevel }, balanceAfter: next.resources },
  ];
  return { city: next, ledger, timeSec: check.timeSec };
}

/** Valida y encola una tanda de entrenamiento en el Cuartel. */
export function startTraining(city: CityState, unit: UnitType, count: number, reqId: string, now: number, opts: RuleOptions) {
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  const check = checkTrain(next, unit, count, { gameSpeed: opts.gameSpeed });
  if (!check.ok) throw new GameError(check.code ?? 'INVALID', check.message ?? 'Operación no válida.');
  next.resources = addResources(next.resources, check.cost, -1);
  // Las tandas del mismo edificio (Cuartel, Taller o Puerto) se entrenan una detrás de otra.
  const trainer = UNITS[unit].trainedAt;
  const startedAt = Math.max(now, ...next.training.filter((b) => UNITS[b.unit].trainedAt === trainer).map((b) => b.endsAt));
  next.training = [...next.training, { unit, count, startedAt, endsAt: startedAt + check.timeSec * 1000 }];
  const ledger: LedgerEntry[] = [
    { requestId: reqId, reason: 'train_start', delta: { ...costDelta(check.cost), unit, count }, balanceAfter: next.resources },
  ];
  return { city: next, ledger, timeSec: check.timeSec };
}

/** Valida y encola una tanda de herramientas en el Taller de asedio. */
export function startCraft(city: CityState, tool: ToolType, count: number, reqId: string, now: number, opts: RuleOptions) {
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  const check = checkCraft(next, tool, count, { gameSpeed: opts.gameSpeed });
  if (!check.ok) throw new GameError(check.code ?? 'INVALID', check.message ?? 'Operación no válida.');
  next.resources = addResources(next.resources, check.cost, -1);
  const startedAt = Math.max(now, ...next.crafting.map((j) => j.endsAt));
  next.crafting = [...next.crafting, { tool, count, startedAt, endsAt: startedAt + check.timeSec * 1000 }];
  const ledger: LedgerEntry[] = [
    { requestId: reqId, reason: 'craft_start', delta: { ...costDelta(check.cost), tool, count }, balanceAfter: next.resources },
  ];
  return { city: next, ledger, timeSec: check.timeSec };
}

/** Valida e inicia la mejora de un edificio. Lanza GameError si no es válida. */
export function startUpgrade(
  city: CityState,
  type: BuildingType,
  reqId: string,
  now: number,
  opts: RuleOptions & { vipLevel: number },
) {
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  const check = checkUpgrade(next, type, { gameSpeed: opts.gameSpeed, vipLevel: opts.vipLevel });
  if (!check.ok) throw new GameError(check.code ?? 'INVALID', check.message ?? 'Operación no válida.');
  next.resources = addResources(next.resources, check.cost, -1);
  next.buildings[type] = {
    ...next.buildings[type],
    construction: { targetLevel: check.targetLevel, startedAt: now, endsAt: now + check.timeSec * 1000 },
  };
  const delta: LedgerEntry['delta'] = { ...costDelta(check.cost), building: type, level: check.targetLevel };
  const ledger: LedgerEntry[] = [{ requestId: reqId, reason: 'construction_start', delta, balanceAfter: next.resources }];
  return { city: next, ledger, targetLevel: check.targetLevel, timeSec: check.timeSec };
}

/** Recolecta la producción acumulada (de un edificio o de todos). */
export function collect(city: CityState, building: BuildingType | undefined, reqId: string, now: number, opts: RuleOptions) {
  const r = collectHarvest(city, now, opts.gameSpeed, building);
  if (r.from.length === 0) {
    throw new GameError(
      r.storageFull ? 'STORAGE_FULL' : 'NOTHING_TO_COLLECT',
      r.storageFull ? 'El almacén está lleno: mejora el Almacén o gasta recursos.' : 'Todavía no hay nada que recolectar.',
    );
  }
  const ledger: LedgerEntry[] = [{ requestId: reqId, reason: 'collect', delta: { ...r.gained }, balanceAfter: r.city.resources }];
  return { city: r.city, ledger, gained: r.gained, storageFull: r.storageFull };
}

/** Reclama la recompensa de la misión actual si está cumplida. */
export function claimQuest(city: CityState, claimed: readonly string[], questId: string, reqId: string, now: number, opts: RuleOptions) {
  const quest = questById(questId);
  if (!quest) throw new GameError('UNKNOWN_QUEST', 'Misión desconocida.');
  if (claimed.includes(questId)) throw new GameError('ALREADY_CLAIMED', 'Ya reclamaste esta misión.');
  if (currentQuest(claimed)?.id !== questId) throw new GameError('QUEST_LOCKED', 'Completa antes las misiones anteriores.');
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  if (!questDone(quest, next)) throw new GameError('QUEST_NOT_DONE', 'Todavía no has cumplido el objetivo.');
  const gained: Partial<Resources> = {};
  for (const k of RESOURCE_KEYS) if (quest.reward[k]) gained[k] = quest.reward[k];
  // Las recompensas pueden superar la capacidad del almacén (como un cofre).
  next.resources = addResources(next.resources, gained);
  const ledger: LedgerEntry[] = [
    { requestId: reqId, reason: 'quest_reward', delta: { ...gained, building: quest.id }, balanceAfter: next.resources },
  ];
  return { city: next, ledger, gained, xp: quest.reward.xp ?? 0, gems: quest.reward.gems ?? 0, questId: quest.id };
}

export function toCityDTO(
  city: CityState,
  now: number,
  opts: RuleOptions & { vipLevel: number },
  war: { marches: MarchDTO[]; incoming: IncomingDTO[] } = { marches: [], incoming: [] },
): CityDTO {
  const view = settleResources(city, now, opts.gameSpeed);
  const perHour = (r: Resources) => Object.fromEntries(RESOURCE_KEYS.map((k) => [k, Math.round(r[k] * opts.gameSpeed)])) as Resources;
  const { playerId: _omit, ...rest } = view;
  return {
    ...rest,
    resources: Object.fromEntries(RESOURCE_KEYS.map((k) => [k, Math.floor(view.resources[k])])) as Resources,
    ratesPerHour: perHour(passiveRates(view)),
    harvestPerHour: perHour(harvestRates(view)),
    capacity: storageCapacity(view),
    queueSlots: queueSlots(opts.vipLevel),
    upkeepPerHour: Math.round(troopUpkeep(view.troops, view.research) * opts.gameSpeed),
    defense: cityDefense({ wall: view.buildings.wall.level, watchtower: view.buildings.watchtower.level }, view.troops, view.research),
    attack: armyAttack(view.troops, view.research),
    marches: war.marches,
    incoming: war.incoming,
  };
}

export function toPlayerDTO(
  player: PlayerRecord,
  city: CityState,
  kingdom: { id: string; name: string; color: string } | null,
  alliance: AllianceRecord | null,
): PlayerDTO {
  const level = levelFromXp(player.xp);
  return {
    id: player.id,
    name: player.name,
    title: player.title,
    level,
    xp: player.xp,
    xpLevelStart: xpForLevel(level),
    xpNextLevel: xpForLevel(level + 1),
    power: cityPower(city),
    vipLevel: player.vipLevel,
    gems: player.gems,
    kingdom,
    alliance,
    questsClaimed: [...player.questsClaimed],
    createdAt: player.createdAt,
  };
}

export function toKingdomDTO(k: KingdomRecord, playerId: string): KingdomDTO {
  return { id: k.id, name: k.name, kind: k.kind, color: k.color, x: k.x, y: k.y, power: k.power, isOwn: k.ownerId === playerId };
}

export function toEventDTO(e: GameEventRecord): GameEventDTO {
  return {
    id: e.id,
    kind: e.kind,
    title: e.title,
    subtitle: e.subtitle,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    preview: e.preview,
    // El progreso del pase aún no se registra: se muestra 0 hasta implementar el sistema.
    progress: e.maxProgress ? { current: 0, max: e.maxProgress } : undefined,
  };
}

export function toChatDTO(r: ChatRecord): ChatMessageDTO {
  return { id: r.id, channel: r.channel, senderName: r.senderName, senderKind: r.senderKind, text: r.text, at: r.at };
}

const NAME_RE = /^[\p{L}\p{N} _'-]{3,24}$/u;

export function validName(name: string): boolean {
  return NAME_RE.test(name);
}

function mapPosition(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return { x: 0.15 + ((h & 0xffff) / 0xffff) * 0.7, y: 0.2 + ((h >>> 16) / 0xffff) * 0.6 };
}

/** Crea jugador + reino + ciudad inicial. Si el nombre está ocupado, usa uno generado. */
export async function createPlayer(
  repo: GameRepository,
  userId: string,
  suggested: string | null,
  starter: 'demo' | 'fresh',
): Promise<{ player: PlayerRecord; city: CityState }> {
  let name = suggested?.trim() ?? '';
  if (!validName(name) || (await repo.isNameTaken(name))) name = `Señor ${userId.slice(0, 4).toUpperCase()}`;
  const profile = starterProfile(starter, `Fortaleza de ${name}`.slice(0, 48), Date.now());
  const pos = mapPosition(userId);
  try {
    return await repo.createPlayer({
      player: { id: userId, name, title: profile.title, xp: profile.xp, vipLevel: profile.vipLevel, gems: profile.gems },
      kingdom: {
        name: `Reino de ${name}`.slice(0, 40),
        kind: 'player',
        color: playerKingdomColor(userId),
        x: pos.x,
        y: pos.y,
        power: cityPower(profile.city),
      },
      city: profile.city,
    });
  } catch (e) {
    if (e instanceof NameTakenError && suggested) return createPlayer(repo, userId, null, starter);
    throw e;
  }
}

/** Limpia el texto de chat: sin caracteres de control/invisibles, espacios normalizados. */
export function sanitizeChat(text: string, max: number): string {
  return text
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
