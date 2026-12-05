import { z } from 'zod';
import { BUILDING_TYPES, type BuildingType } from './buildings.js';
import type { CityState } from './economy.js';
import { UNIT_TYPES, type DefenseBreakdown, type UnitType } from './military.js';
import { TECH_IDS, type TechId } from './research.js';
import type { Resources } from './resources.js';
import type { MarchMission, TargetKind } from './war.js';
import type { SiegeSide } from './siege.js';
import { TOOL_TYPES, type ToolType } from './tools.js';

/**
 * Protocolo WebSocket cliente <-> servidor de juego.
 * Todo mensaje entrante se valida con Zod en el servidor antes de procesarse.
 */
export const PROTOCOL_VERSION = 1;
export const MAX_CHAT_LENGTH = 240;
export const MAX_MESSAGE_BYTES = 4096;

const reqId = z.string().uuid();
const troopCount = z.number().int().min(0).max(100_000).default(0);
const troopsInput = z.object(Object.fromEntries(UNIT_TYPES.map((u) => [u, troopCount])) as Record<UnitType, typeof troopCount>);
const toolsInput = z.object(Object.fromEntries(TOOL_TYPES.map((t) => [t, z.number().int().min(0).max(100).default(0)]))).partial().optional();
const marchTarget = {
  targetKind: z.enum(['camp', 'city', 'march', 'village']),
  targetId: z.string().uuid(),
  troops: troopsInput,
  mission: z.enum(['attack', 'support']).optional(),
  tools: toolsInput,
};

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), token: z.string().min(10).max(4096), protocol: z.literal(PROTOCOL_VERSION) }),
  z.object({ type: z.literal('ping'), t: z.number() }),
  z.object({ type: z.literal('sync'), reqId }),
  z.object({ type: z.literal('city.upgrade'), reqId, building: z.enum(BUILDING_TYPES) }),
  z.object({ type: z.literal('city.collect'), reqId, building: z.enum(BUILDING_TYPES).optional() }),
  z.object({ type: z.literal('quest.claim'), reqId, questId: z.string().min(1).max(40) }),
  z.object({ type: z.literal('city.research'), reqId, tech: z.enum(TECH_IDS) }),
  z.object({ type: z.literal('city.train'), reqId, unit: z.enum(UNIT_TYPES), count: z.number().int().min(1).max(1000) }),
  z.object({ type: z.literal('army.march'), reqId, ...marchTarget }),
  z.object({ type: z.literal('city.craft'), reqId, tool: z.enum(TOOL_TYPES), count: z.number().int().min(1).max(100) }),
  z.object({ type: z.literal('village.collect'), reqId }),
  z.object({ type: z.literal('army.speedup'), reqId, marchId: z.string().uuid(), mode: z.enum(['half', 'instant']) }),
  z.object({ type: z.literal('world.map'), reqId }),
  z.object({ type: z.literal('reports.list'), reqId }),
  z.object({
    type: z.literal('chat.send'),
    reqId,
    channel: z.enum(['world', 'alliance']),
    text: z.string().min(1).max(MAX_CHAT_LENGTH),
  }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export type ChatChannel = 'world' | 'alliance' | 'system';

export interface ChatMessageDTO {
  id: string;
  channel: ChatChannel;
  senderName: string;
  senderKind: 'player' | 'npc' | 'system';
  text: string;
  at: number;
}

export interface PlayerDTO {
  id: string;
  name: string;
  title: string;
  level: number;
  xp: number;
  xpLevelStart: number;
  xpNextLevel: number;
  power: number;
  vipLevel: number;
  gems: number;
  kingdom: { id: string; name: string; color: string } | null;
  alliance: { id: string; name: string; tag: string } | null;
  /** Misiones de inicio ya reclamadas. */
  questsClaimed: string[];
  /** Fecha de creación de la cuenta (epoch ms). */
  createdAt: number;
}

export interface CityDTO extends Omit<CityState, 'playerId'> {
  /** Producción automática por hora (castillo), ya con la velocidad del mundo. */
  ratesPerHour: Resources;
  /** Producción por hora de los edificios, que hay que recolectar (con velocidad). */
  harvestPerHour: Resources;
  capacity: number;
  queueSlots: number;
  /** Comida por hora que consume el ejército (con velocidad; ya restada en `ratesPerHour.food`). */
  upkeepPerHour: number;
  /** Defensa de la ciudad (muralla, torre y tropas). */
  defense: DefenseBreakdown;
  /** Ataque total del ejército en casa. */
  attack: number;
  /** Marchas propias en curso. */
  marches: MarchDTO[];
  /** Ataques enemigos en camino (solo atacante y hora de llegada). */
  incoming: IncomingDTO[];
}

export interface MarchDTO {
  id: string;
  targetKind: TargetKind;
  mission: MarchMission;
  originX: number;
  originY: number;
  targetId: string;
  targetName: string;
  targetX: number;
  targetY: number;
  troops: Record<UnitType, number>;
  state: 'outbound' | 'returning';
  departAt: number;
  arriveAt: number;
  returnAt: number;
  loot: Partial<Resources>;
}

export interface IncomingDTO {
  id: string;
  /** support = refuerzo aliado que viene a ayudarte. */
  mission: MarchMission;
  attackerName: string;
  arriveAt: number;
  /** city = ataque a tu ciudad; march = emboscada a uno de tus ejércitos en camino. */
  targetKind: TargetKind;
  /** Tu ciudad (id de jugador) o tu marcha emboscada. */
  targetId: string;
  targetName: string;
}

export interface MapCityDTO {
  playerId: string;
  name: string;
  x: number;
  y: number;
  power: number;
  color: string;
  /** Protección de principiante: no se puede atacar. */
  protected: boolean;
  isOwn: boolean;
  castleLevel: number;
  /** Aspecto de cada edificio visto desde fuera (0..3), para verla por dentro en el visor. */
  look: Record<BuildingType, 0 | 1 | 2 | 3>;
  /** Saqueada hace poco: arde hasta este instante (epoch ms). */
  burningUntil: number | null;
}

/** Cualquier ejército en camino visible en el mapa. */
export interface WorldMarchDTO {
  id: string;
  ownerId: string;
  ownerName: string;
  color: string;
  isOwn: boolean;
  /** Viene contra tu ciudad o contra uno de tus ejércitos. */
  againstMe: boolean;
  targetKind: TargetKind;
  /** Campamento, jugador (ciudad) o marcha (emboscada) objetivo. */
  targetId: string;
  targetName: string;
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  state: 'outbound' | 'returning';
  departAt: number;
  arriveAt: number;
  returnAt: number;
  /** Tamaño: exacto si es tuyo, aproximado (2 cifras) si es de otro. */
  size: number;
  /** Proporción de cada tipo de tropa (0..1, un decimal). */
  mix: Record<UnitType, number>;
  mission: MarchMission;
  /** Vuelve cargado de botín. */
  carrying: boolean;
  /** Su dueño está bajo protección de principiante: no se puede emboscar. */
  protected: boolean;
}

/** Batalla reciente (para efectos en el mapa). */
export interface MapBattleDTO {
  id: string;
  x: number;
  y: number;
  at: number;
  kind: TargetKind;
  attackerWon: boolean;
  attackerName: string;
  defenderName: string;
  involvesMe: boolean;
  /** Marcha atacante (para enlazar el combate con el ejército que se veía llegar). */
  marchId: string;
  attackerColor: string;
  defenderColor: string;
  /** Bajas aproximadas de cada bando (0..1, en décimas): lo que vería un testigo. */
  attackerLoss: number;
  defenderLoss: number;
  /** Batallas por rondas: todos los ejércitos que combatieron, con sus bajas (0..1, en décimas). */
  armies?: { marchId: string; side: SiegeSide; loss: number }[];
  rounds?: number;
  startAt?: number;
  breachRound?: number | null;
}

/** Ejército en una batalla en curso. */
export interface SiegeArmyDTO {
  marchId: string;
  ownerName: string;
  color: string;
  isOwn: boolean;
  side: SiegeSide;
  /** Tamaño al llegar: exacto si es tuyo, aproximado si no. */
  size: number;
  mix: Record<UnitType, number>;
  /** Fracción que sigue en pie (0..1, en centésimas). */
  alive: number;
  joinedRound: number;
}

/**
 * Batalla en curso (o recién terminada y pendiente de cerrar). La calcula el
 * servidor ronda a ronda con los ejércitos que han llegado hasta ahora.
 */
export interface MapSiegeDTO {
  /** Marcha que la empezó. */
  id: string;
  targetKind: 'camp' | 'city' | 'village';
  targetId: string;
  x: number;
  y: number;
  name: string;
  defenderName: string;
  defenderColor: string;
  startAt: number;
  roundMs: number;
  maxRounds: number;
  /** Fuerza restante de cada bando tras cada ronda (0..1 de su máximo, en centésimas). */
  rounds: { at: number; attack: number; defense: number }[];
  armies: SiegeArmyDTO[];
  /** Guarnición propia del lugar que sigue en pie (0..1). */
  garrisonAlive: number;
  /** Murallas y torres que aguantan (0..1). */
  fortAlive: number;
  /** Ronda en la que cayó la muralla (0 = no había; null = sigue en pie). */
  breachRound: number | null;
  winner: SiegeSide | null;
  endAt: number | null;
  involvesMe: boolean;
}

export interface VillageDTO {
  id: string;
  name: string;
  level: number;
  x: number;
  y: number;
  /** En una isla: solo se llega por mar con barcos de transporte. */
  island: boolean;
  ownerId: string | null;
  ownerName: string | null;
  color: string | null;
  isOwn: boolean;
  /** Solo para tus aldeas: tributo acumulado listo para recoger. */
  tribute?: Partial<Resources>;
  /** Solo para tus aldeas: instante en que se llena el tope de tributo. */
  fullAt?: number;
}

export interface CampDTO {
  id: string;
  name: string;
  level: number;
  x: number;
  y: number;
  /** Si fue saqueado, cuándo vuelve a estar ocupado (epoch ms). */
  respawnAt: number | null;
}

export interface MapDTO {
  size: number;
  cities: MapCityDTO[];
  camps: CampDTO[];
  villages: VillageDTO[];
  marches: WorldMarchDTO[];
  battles: MapBattleDTO[];
  sieges: MapSiegeDTO[];
}

export interface BattleReportDTO {
  id: string;
  marchId: string;
  at: number;
  role: 'attacker' | 'defender';
  kind: TargetKind;
  attackerName: string;
  defenderName: string;
  /** Resultado desde el punto de vista del atacante. */
  win: boolean;
  attackPower: number;
  defensePower: number;
  attackerSent: Record<UnitType, number>;
  attackerLost: Record<UnitType, number>;
  defenderTroops: Record<UnitType, number>;
  defenderLost: Record<UnitType, number>;
  wall: number;
  watchtower: number;
  loot: Partial<Resources>;
  /** Aldeas: el atacante se quedó con la aldea. */
  villageCaptured?: boolean;
  /** Herramientas de defensa que gastó la ciudad (aceite, estacas, flechas). */
  defenseTools?: Partial<Record<ToolType, number>>;
  /** Batallas por rondas: duración y cada ejército participante. */
  rounds?: number;
  startAt?: number;
  breachRound?: number | null;
  armies?: ReportArmyDTO[];
}

export interface ReportArmyDTO {
  marchId: string;
  playerId: string;
  name: string;
  side: SiegeSide;
  sent: Record<UnitType, number>;
  lost: Record<UnitType, number>;
  loot: Partial<Resources>;
}

/** Algo que terminó mientras el jugador no miraba (o justo ahora). */
export type CompletedEvent =
  | { kind: 'building'; building: BuildingType; level: number }
  | { kind: 'research'; tech: TechId; level: number }
  | { kind: 'training'; unit: UnitType; count: number }
  | { kind: 'crafting'; tool: ToolType; count: number }
  | { kind: 'village'; target: string; captured: boolean; lost?: boolean }
  | { kind: 'battle'; role: 'attacker' | 'defender'; win: boolean; target: string; opponent: string; ambush?: boolean; support?: boolean }
  | { kind: 'return'; target: string; loot: Partial<Resources> }
  | { kind: 'missed'; target: string };

export type GameEventKind = 'invasion' | 'season' | 'pass' | 'tournament' | 'special';

export interface GameEventDTO {
  id: string;
  kind: GameEventKind;
  title: string;
  subtitle: string;
  startsAt: number;
  endsAt: number;
  /** Progreso del jugador (p. ej. nivel del pase) si aplica. */
  progress?: { current: number; max: number };
  /** `true` cuando el evento es informativo y aún no tiene mecánica implementada. */
  preview: boolean;
}

export type KingdomKind = 'player' | 'neutral' | 'bandits' | 'feudal_lord' | 'merchants' | 'neutral_army';

export interface KingdomDTO {
  id: string;
  name: string;
  kind: KingdomKind;
  color: string;
  /** Centro de la región en coordenadas normalizadas del mapa (0..1). */
  x: number;
  y: number;
  power: number;
  isOwn: boolean;
}

export interface WorldDTO {
  name: string;
  gameSpeed: number;
  kingdoms: KingdomDTO[];
}

export type ServerMessage =
  | {
      type: 'welcome';
      serverTime: number;
      player: PlayerDTO;
      city: CityDTO;
      world: WorldDTO;
      map: MapDTO;
      events: GameEventDTO[];
      chat: ChatMessageDTO[];
    }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'city'; serverTime: number; city: CityDTO }
  | { type: 'player'; player: PlayerDTO }
  | { type: 'chat'; message: ChatMessageDTO }
  | { type: 'completed'; event: CompletedEvent }
  | { type: 'map'; map: MapDTO }
  | { type: 'reports'; reports: BattleReportDTO[] }
  | { type: 'result'; reqId: string; ok: true; gained?: Partial<Resources> }
  | { type: 'result'; reqId: string; ok: false; code: string; message: string }
  | { type: 'error'; code: string; message: string };

// ════════════════════════════════════════════════════════════════════════
// Contrato HTTP de la Supabase Edge Function `game` (host de producción).
// ════════════════════════════════════════════════════════════════════════
export const EdgeRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('bootstrap') }),
  z.object({ action: z.literal('sync') }),
  z.object({ action: z.literal('upgrade'), reqId, building: z.enum(BUILDING_TYPES) }),
  z.object({ action: z.literal('collect'), reqId, building: z.enum(BUILDING_TYPES).optional() }),
  z.object({ action: z.literal('claimQuest'), reqId, questId: z.string().min(1).max(40) }),
  z.object({ action: z.literal('research'), reqId, tech: z.enum(TECH_IDS) }),
  z.object({ action: z.literal('train'), reqId, unit: z.enum(UNIT_TYPES), count: z.number().int().min(1).max(1000) }),
  z.object({ action: z.literal('march'), reqId, ...marchTarget }),
  z.object({ action: z.literal('craft'), reqId, tool: z.enum(TOOL_TYPES), count: z.number().int().min(1).max(100) }),
  z.object({ action: z.literal('collectVillages'), reqId }),
  z.object({ action: z.literal('speedup'), reqId, marchId: z.string().uuid(), mode: z.enum(['half', 'instant']) }),
  z.object({ action: z.literal('map') }),
  z.object({ action: z.literal('reports') }),
  z.object({
    action: z.literal('chat'),
    reqId,
    channel: z.enum(['world', 'alliance']),
    text: z.string().min(1).max(MAX_CHAT_LENGTH),
  }),
]);
export type EdgeRequest = z.infer<typeof EdgeRequestSchema>;

export interface EdgeState {
  serverTime: number;
  player: PlayerDTO;
  city: CityDTO;
  /** Obras, investigaciones y tandas completadas durante esta petición. */
  completed: CompletedEvent[];
}

export type EdgeResponse =
  | ({ ok: true; action: 'bootstrap'; world: WorldDTO; map: MapDTO; events: GameEventDTO[]; chat: ChatMessageDTO[] } & EdgeState)
  | ({ ok: true; action: 'sync' | 'upgrade' | 'collect' | 'claimQuest' | 'research' | 'train' | 'march' | 'speedup' | 'craft' | 'collectVillages'; gained?: Partial<Resources> } & EdgeState)
  | ({ ok: true; action: 'map'; map: MapDTO } & EdgeState)
  | ({ ok: true; action: 'reports'; reports: BattleReportDTO[] } & EdgeState)
  | { ok: true; action: 'chat'; message: ChatMessageDTO }
  | ({ ok: false; code: string; message: string } & Partial<EdgeState>);

// ── Registro con usuario + contraseña (sin correo) ──────────────────────
/** 3–16 caracteres: letras sin acentos, números y guion bajo. */
export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
/**
 * Supabase Auth necesita un correo: se deriva uno interno del usuario.
 * Nunca se envía correo a esta dirección (la cuenta se crea ya confirmada).
 */
export const USERNAME_EMAIL_DOMAIN = 'jugadores.imperium.game';
export function usernameToEmail(username: string): string {
  return `${username.toLowerCase()}@${USERNAME_EMAIL_DOMAIN}`;
}
export const RegisterRequestSchema = z.object({
  action: z.literal('register'),
  username: z.string().regex(USERNAME_RE),
  password: z.string().min(8).max(72),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type RegisterResponse = { ok: true; action: 'register' } | { ok: false; code: string; message: string };
