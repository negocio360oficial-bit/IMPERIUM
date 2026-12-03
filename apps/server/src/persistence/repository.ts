import type {
  ChatChannel,
  CityState,
  GameEventKind,
  KingdomKind,
  Resources,
} from '@imperium/shared';

/**
 * Contrato de persistencia del servidor de juego.
 *
 * Implementaciones:
 *  - SupabaseRepository: PostgreSQL vía Supabase (producción y desarrollo real).
 *  - MemoryRepository: memoria del proceso (AUTH_MODE=dev, pruebas).
 *
 * Todas las escrituras de ciudad pasan por `commitCity`, que es atómica y usa
 * control de concurrencia optimista mediante `version`.
 */

export interface PlayerRecord {
  id: string;
  name: string;
  title: string;
  xp: number;
  vipLevel: number;
  gems: number;
  kingdomId: string | null;
  allianceId: string | null;
  questsClaimed: string[];
  createdAt: number;
}

export interface KingdomRecord {
  id: string;
  name: string;
  kind: KingdomKind;
  color: string;
  x: number;
  y: number;
  power: number;
  ownerId: string | null;
}

export interface AllianceRecord {
  id: string;
  name: string;
  tag: string;
}

export interface GameEventRecord {
  id: string;
  kind: GameEventKind;
  title: string;
  subtitle: string;
  startsAt: number;
  endsAt: number;
  preview: boolean;
  maxProgress: number | null;
}

export interface ChatRecord {
  id: string;
  channel: ChatChannel;
  allianceId: string | null;
  senderId: string | null;
  senderName: string;
  senderKind: 'player' | 'npc' | 'system';
  text: string;
  at: number;
}

export type LedgerReason =
  | 'starter_grant'
  | 'construction_start'
  | 'construction_complete'
  | 'collect'
  | 'quest_reward'
  | 'research_start'
  | 'research_complete'
  | 'train_start'
  | 'train_complete';

export interface LedgerEntry {
  requestId: string | null;
  reason: LedgerReason;
  delta: Partial<Resources> & { building?: string; level?: number; tech?: string; unit?: string; count?: number };
  balanceAfter: Resources;
}

export interface NewPlayerInput {
  player: Omit<PlayerRecord, 'kingdomId' | 'allianceId' | 'questsClaimed' | 'createdAt'>;
  kingdom: Omit<KingdomRecord, 'id' | 'ownerId'>;
  city: Omit<CityState, 'id' | 'playerId' | 'version'>;
}

export class VersionConflictError extends Error {
  constructor() {
    super('version_conflict');
  }
}
export class DuplicateRequestError extends Error {
  constructor() {
    super('duplicate_request');
  }
}
export class NameTakenError extends Error {
  constructor() {
    super('name_taken');
  }
}

export interface CommitInput {
  city: CityState;
  expectedVersion: number;
  ledger: LedgerEntry[];
  xpDelta: number;
  gemsDelta?: number;
  /** Misión reclamada en esta operación (falla con DuplicateRequestError si ya lo estaba). */
  questId?: string;
}

export interface GameRepository {
  readonly kind: 'supabase' | 'memory';
  getPlayer(id: string): Promise<PlayerRecord | null>;
  isNameTaken(name: string): Promise<boolean>;
  createPlayer(input: NewPlayerInput): Promise<{ player: PlayerRecord; city: CityState }>;
  getCityByPlayer(playerId: string): Promise<CityState | null>;
  /** Persiste la ciudad de forma atómica. Devuelve la nueva versión. */
  commitCity(input: CommitInput): Promise<number>;
  listKingdoms(): Promise<KingdomRecord[]>;
  upsertBotKingdoms(kingdoms: Omit<KingdomRecord, 'id' | 'ownerId'>[]): Promise<void>;
  getAlliance(id: string): Promise<AllianceRecord | null>;
  listActiveEvents(now: number): Promise<GameEventRecord[]>;
  insertEvents(events: Omit<GameEventRecord, 'id'>[]): Promise<void>;
  insertChat(msg: Omit<ChatRecord, 'id' | 'at'>): Promise<ChatRecord>;
  recentChat(channel: 'world' | 'alliance', allianceId: string | null, limit: number): Promise<ChatRecord[]>;
  /** ¿Ya se aplicó esta petición (request_id) para el jugador? */
  hasRequest(playerId: string, requestId: string): Promise<boolean>;
  /** Mensajes enviados por un jugador desde `since` (límite de frecuencia sin estado). */
  countChatSince(senderId: string, since: number): Promise<number>;
}
