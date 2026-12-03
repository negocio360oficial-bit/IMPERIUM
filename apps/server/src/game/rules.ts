import {
  BUILDING_TYPES,
  RESOURCE_KEYS,
  addResources,
  bankHarvest,
  checkUpgrade,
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

/** Completa las obras vencidas, liquidando la producción en el instante exacto de cada una. */
export function completeDue(city: CityState, now: number, opts: RuleOptions) {
  const due = BUILDING_TYPES.map((t) => city.buildings[t])
    .filter((b) => b.construction && b.construction.endsAt <= now)
    .sort((a, b) => a.construction!.endsAt - b.construction!.endsAt);
  if (due.length === 0) return null;
  let next = structuredClone(city);
  const ledger: LedgerEntry[] = [];
  const completed: { building: BuildingType; level: number }[] = [];
  let xp = 0;
  for (const b of due) {
    const c = b.construction!;
    next = settleResources(next, Math.max(c.endsAt, next.resourcesAt), opts.gameSpeed);
    // Lo producido al nivel anterior se guarda antes de subir de nivel.
    const banked = bankHarvest(next.buildings[b.type], c.endsAt, opts.gameSpeed);
    next.buildings[b.type] = { ...banked, level: c.targetLevel, construction: null };
    xp += constructionXp(b.type, c.targetLevel);
    completed.push({ building: b.type, level: c.targetLevel });
    ledger.push({
      requestId: null,
      reason: 'construction_complete',
      delta: { building: b.type, level: c.targetLevel },
      balanceAfter: next.resources,
    });
  }
  next = settleResources(next, now, opts.gameSpeed);
  return { city: next, ledger, xp, completed };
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
  const delta: LedgerEntry['delta'] = { building: type, level: check.targetLevel };
  for (const k of RESOURCE_KEYS) if (check.cost[k]) delta[k] = -check.cost[k]!;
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

export function toCityDTO(city: CityState, now: number, opts: RuleOptions & { vipLevel: number }): CityDTO {
  const view = settleResources(city, now, opts.gameSpeed);
  const perHour = (r: Resources) => Object.fromEntries(RESOURCE_KEYS.map((k) => [k, Math.round(r[k] * opts.gameSpeed)])) as Resources;
  const { playerId: _omit, ...rest } = view;
  return {
    ...rest,
    resources: Object.fromEntries(RESOURCE_KEYS.map((k) => [k, Math.floor(view.resources[k])])) as Resources,
    ratesPerHour: perHour(passiveRates()),
    harvestPerHour: perHour(harvestRates(view)),
    capacity: storageCapacity(view),
    queueSlots: queueSlots(opts.vipLevel),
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
