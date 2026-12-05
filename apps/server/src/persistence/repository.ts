import type {
  BattleReportDTO,
  BuildingType,
  MarchMission,
  ChatChannel,
  CityState,
  GameEventKind,
  KingdomKind,
  Resources,
  TargetKind,
  ToolCounts,
  TroopCounts,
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
  | 'train_complete'
  | 'march_start'
  | 'march_return'
  | 'raid_loss'
  | 'speedup'
  | 'craft_start'
  | 'craft_complete'
  | 'village_tribute';

export interface LedgerEntry {
  requestId: string | null;
  reason: LedgerReason;
  delta: Partial<Resources> & {
    building?: string;
    level?: number;
    tech?: string;
    unit?: string;
    count?: number;
    troops?: TroopCounts;
    march?: string;
    gems?: number;
    tool?: string;
    tools?: Partial<ToolCounts>;
    villages?: string[];
  };
  balanceAfter: Resources;
}

export type MarchState = 'outbound' | 'returning' | 'done';

export interface MarchRecord {
  id: string;
  playerId: string;
  cityId: string;
  attackerName: string;
  targetKind: TargetKind;
  /** attack = combatir; support = reforzar la defensa de otra ciudad. */
  mission: MarchMission;
  targetId: string;
  /** Dueño de la ciudad atacada (null para campamentos). */
  targetPlayerId: string | null;
  targetName: string;
  targetX: number;
  targetY: number;
  /** Casilla de salida (la ciudad del atacante). */
  originX: number;
  originY: number;
  /** Solo emboscadas: tramo en el que estaba el ejército objetivo al salir. */
  targetPhase: 'outbound' | 'returning' | null;
  troops: TroopCounts;
  /** Herramientas de asalto que lleva (se gastan en la batalla). */
  tools: Partial<ToolCounts>;
  loot: Partial<Resources>;
  state: MarchState;
  departAt: number;
  arriveAt: number;
  returnAt: number;
}

export interface CampRecord {
  id: string;
  name: string;
  level: number;
  x: number;
  y: number;
  defeatedUntil: number | null;
}

export interface VillageRecord {
  id: string;
  name: string;
  level: number;
  x: number;
  y: number;
  island: boolean;
  ownerId: string | null;
  /** Desde cuándo se acumula el tributo del dueño actual. */
  collectedAt: number;
}

export interface ReportRecord {
  id: string;
  marchId: string;
  attackerId: string;
  defenderId: string | null;
  /** Todos los jugadores implicados (atacantes, refuerzos y defensor): todos ven el informe. */
  participants: string[];
  at: number;
  data: Omit<BattleReportDTO, 'id' | 'role' | 'at' | 'marchId'>;
}

export interface MarchTransition {
  id: string;
  from: 'outbound' | 'returning';
  to: MarchState;
  troops: TroopCounts;
  loot: Partial<Resources>;
  /** Nueva hora de regreso (la vuelta empieza al terminar la batalla). */
  returnAt?: number;
  /** Inicio del tramo actual (vuelta tras la batalla, o acelerador). */
  departAt?: number;
  /** Nueva hora de llegada (acelerador). */
  arriveAt?: number;
}

/** Batalla reciente con la casilla donde ocurrió. */
export interface RecentBattleRecord extends ReportRecord {
  x: number;
  y: number;
}

export interface MapCityRecord {
  playerId: string;
  name: string;
  kingdomId: string | null;
  castleLevel: number;
  /** Nivel de cada edificio (para su aspecto visible desde fuera). */
  levels: Partial<Record<BuildingType, number>>;
}

/**
 * Cambios de guerra que se aplican en la MISMA transacción que la ciudad:
 * así una marcha no puede resolverse dos veces ni un campamento saquearse
 * por duplicado. Si una condición no se cumple, el commit falla con
 * VersionConflictError y el servidor vuelve a leer el estado.
 */
export interface WarEffects {
  marchInsert?: MarchRecord;
  /** Cambio de estado protegido: solo se aplica si la marcha sigue en `from`. */
  marchTransition?: MarchTransition;
  /** Emboscadas: cambio del ejército emboscado, en la misma transacción. */
  extraTransitions?: MarchTransition[];
  reports?: ReportRecord[];
  /** Experiencia para otros jugadores que participaron (batallas con varios ejércitos). */
  xpGrants?: { playerId: string; xp: number }[];
  /** Solo se aplica si el campamento no estaba ya saqueado en `at`. */
  campDefeat?: { id: string; until: number; at: number };
  /** Cambio de dueño de una aldea (o reinicio del tributo): solo si sigue siendo de `expectedOwner`. */
  villageCapture?: { id: string; expectedOwner: string | null; owner: string | null; at: number };
  /** Tributo recogido: solo si la aldea sigue siendo del jugador y nadie lo recogió antes. */
  villageCollect?: { id: string; expectedCollectedAt: number; at: number }[];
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
export class InsufficientGemsError extends Error {
  constructor() {
    super('insufficient_gems');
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
  effects?: WarEffects;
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

  // ── Guerra ───────────────────────────────────────────────────────────
  /** Marchas vencidas en las que participa el jugador (propias o contra su ciudad). */
  listDueMarches(playerId: string, now: number): Promise<MarchRecord[]>;
  /** Marchas propias activas y ataques en camino contra el jugador. */
  listActiveMarches(playerId: string): Promise<{ own: MarchRecord[]; incoming: MarchRecord[] }>;
  listCamps(): Promise<CampRecord[]>;
  getCamp(id: string): Promise<CampRecord | null>;
  listMapCities(): Promise<MapCityRecord[]>;
  listReports(playerId: string, limit: number): Promise<ReportRecord[]>;
  getMarch(id: string): Promise<MarchRecord | null>;
  /** Todas las marchas en camino (para el mapa). */
  listWorldMarches(limit: number): Promise<MarchRecord[]>;
  /** Marchas que siguen yendo (o están combatiendo) contra un campamento o una ciudad. */
  listVillages(): Promise<VillageRecord[]>;
  getVillage(id: string): Promise<VillageRecord | null>;
  listTargetMarches(kind: 'camp' | 'city' | 'village', targetId: string): Promise<MarchRecord[]>;
  /** Emboscadas en camino contra una marcha que llegan como muy tarde en `until`. */
  listInterceptsOf(marchId: string, until: number): Promise<MarchRecord[]>;
  listRecentBattles(since: number, limit: number): Promise<RecentBattleRecord[]>;
}
