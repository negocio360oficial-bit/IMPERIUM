import { z } from 'zod';
import { BUILDING_TYPES, type BuildingType } from './buildings.js';
import type { CityState } from './economy.js';
import { UNIT_TYPES, type DefenseBreakdown, type UnitType } from './military.js';
import { TECH_IDS, type TechId } from './research.js';
import type { Resources } from './resources.js';

/**
 * Protocolo WebSocket cliente <-> servidor de juego.
 * Todo mensaje entrante se valida con Zod en el servidor antes de procesarse.
 */
export const PROTOCOL_VERSION = 1;
export const MAX_CHAT_LENGTH = 240;
export const MAX_MESSAGE_BYTES = 4096;

const reqId = z.string().uuid();

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), token: z.string().min(10).max(4096), protocol: z.literal(PROTOCOL_VERSION) }),
  z.object({ type: z.literal('ping'), t: z.number() }),
  z.object({ type: z.literal('sync'), reqId }),
  z.object({ type: z.literal('city.upgrade'), reqId, building: z.enum(BUILDING_TYPES) }),
  z.object({ type: z.literal('city.collect'), reqId, building: z.enum(BUILDING_TYPES).optional() }),
  z.object({ type: z.literal('quest.claim'), reqId, questId: z.string().min(1).max(40) }),
  z.object({ type: z.literal('city.research'), reqId, tech: z.enum(TECH_IDS) }),
  z.object({ type: z.literal('city.train'), reqId, unit: z.enum(UNIT_TYPES), count: z.number().int().min(1).max(1000) }),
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
}

/** Algo que terminó mientras el jugador no miraba (o justo ahora). */
export type CompletedEvent =
  | { kind: 'building'; building: BuildingType; level: number }
  | { kind: 'research'; tech: TechId; level: number }
  | { kind: 'training'; unit: UnitType; count: number };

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
      events: GameEventDTO[];
      chat: ChatMessageDTO[];
    }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'city'; serverTime: number; city: CityDTO }
  | { type: 'player'; player: PlayerDTO }
  | { type: 'chat'; message: ChatMessageDTO }
  | { type: 'completed'; event: CompletedEvent }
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
  | ({ ok: true; action: 'bootstrap'; world: WorldDTO; events: GameEventDTO[]; chat: ChatMessageDTO[] } & EdgeState)
  | ({ ok: true; action: 'sync' | 'upgrade' | 'collect' | 'claimQuest' | 'research' | 'train'; gained?: Partial<Resources> } & EdgeState)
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
