import {
  BUILDING_TYPES,
  type BuildingType,
  type CityState,
  type IncomingDTO,
  type MarchDTO,
  type MarchMission,
  type SpeedupMode,
  type TroopCounts,
  type Resources,
  type ServerMessage,
  type TechId,
  type UnitType,
  type ToolType,
} from '@imperium/shared';
import type { Config } from '../config.js';
import { logger } from '../logger.js';
import {
  DuplicateRequestError,
  InsufficientGemsError,
  VersionConflictError,
  type AllianceRecord,
  type GameRepository,
  type LedgerEntry,
  type PlayerRecord,
  type WarEffects,
} from '../persistence/repository.js';
import { buildMap, collectVillages, listReports, processWar, settleWorld, speedupMarch, startMarch, warView, type MarchTarget } from './war.js';
import {
  GameError,
  claimQuest,
  collect,
  completeDue,
  createPlayer,
  startResearch,
  startTraining,
  startCraft,
  startUpgrade,
  toCityDTO,
  toPlayerDTO,
} from './rules.js';

export { GameError };

/**
 * Host Node del servidor autoritativo (desarrollo local y base para futuros
 * sistemas en tiempo real). Mantiene en memoria a los jugadores conectados y
 * serializa sus comandos; cada escritura se confirma en la base de datos con
 * versionado optimista antes de publicarse.
 */

interface PlayerSession {
  player: PlayerRecord;
  city: CityState;
  alliance: AllianceRecord | null;
  kingdom: { id: string; name: string; color: string } | null;
  queue: Promise<unknown>;
  recent: Map<string, { ok: true; gained?: Partial<Resources> } | { ok: false; code: string; message: string }>;
  connections: number;
  /** Marchas propias y ataques entrantes (se refresca tras cada cambio de guerra). */
  war: { marches: MarchDTO[]; incoming: IncomingDTO[] };
}

export type Emit = (playerId: string, msg: ServerMessage) => void;

const RECENT_LIMIT = 64;

export class GameService {
  private sessions = new Map<string, PlayerSession>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly repo: GameRepository,
    private readonly config: Config,
    private readonly emit: Emit,
  ) {}

  start() {
    this.timer = setInterval(() => this.tick(), 1000);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  async attach(userId: string, suggestedName: string | null): Promise<PlayerSession> {
    const existing = this.sessions.get(userId);
    if (existing) {
      existing.connections++;
      return existing;
    }
    let player = await this.repo.getPlayer(userId);
    let city: CityState | null;
    if (!player) {
      const created = await createPlayer(this.repo, userId, suggestedName, this.config.starterProfile);
      player = created.player;
      city = created.city;
      logger.info('jugador creado', { userId, name: player.name });
    } else {
      city = await this.repo.getCityByPlayer(userId);
    }
    if (!city) throw new GameError('NO_CITY', 'No se encontró la ciudad del jugador.');
    const p = player;
    const k = (await this.repo.listKingdoms()).find((x) => x.id === p.kingdomId);
    const session: PlayerSession = {
      player: p,
      city,
      alliance: p.allianceId ? await this.repo.getAlliance(p.allianceId) : null,
      kingdom: k ? { id: k.id, name: k.name, color: k.color } : null,
      queue: Promise.resolve(),
      recent: new Map(),
      connections: 1,
      war: await warView(this.repo, p.id),
    };
    const raced = this.sessions.get(userId);
    if (raced) {
      raced.connections++;
      return raced;
    }
    this.sessions.set(userId, session);
    await this.enqueue(session, async () => {
      await this.processWar(session, Date.now());
      await this.completeDue(session, Date.now());
    });
    return session;
  }

  detach(userId: string) {
    const s = this.sessions.get(userId);
    if (!s) return;
    s.connections--;
    if (s.connections <= 0) this.sessions.delete(userId);
  }

  getSession(userId: string) {
    return this.sessions.get(userId);
  }

  onlinePlayers() {
    return [...this.sessions.values()].map((s) => ({ id: s.player.id, allianceId: s.player.allianceId }));
  }

  private enqueue<T>(s: PlayerSession, fn: () => Promise<T>): Promise<T> {
    const run = s.queue.then(fn, fn);
    s.queue = run.catch(() => undefined);
    return run;
  }

  async upgrade(userId: string, reqId: string, type: BuildingType): Promise<void> {
    const s = this.requireSession(userId);
    const cached = s.recent.get(reqId);
    if (cached) {
      if (!cached.ok) throw new GameError(cached.code, cached.message);
      return;
    }
    await this.enqueue(s, async () => {
      try {
        const now = Date.now();
        await this.processWar(s, now);
        await this.completeDue(s, now);
        const r = startUpgrade(s.city, type, reqId, now, { gameSpeed: this.config.gameSpeed, vipLevel: s.player.vipLevel });
        await this.commit(s, r.city, r.ledger);
        this.remember(s, reqId, { ok: true });
        logger.info('construcción iniciada', { userId, building: type, level: r.targetLevel, sec: r.timeSec });
      } catch (e) {
        if (e instanceof GameError) this.remember(s, reqId, { ok: false, code: e.code, message: e.message });
        throw e;
      }
    });
  }

  /** Ejecuta una operación idempotente por reqId y devuelve los recursos ganados. */
  private async run(
    userId: string,
    reqId: string,
    op: (s: PlayerSession, now: number) => Promise<Partial<Resources> | undefined>,
  ): Promise<Partial<Resources> | undefined> {
    const s = this.requireSession(userId);
    const cached = s.recent.get(reqId);
    if (cached) {
      if (!cached.ok) throw new GameError(cached.code, cached.message);
      return cached.gained;
    }
    return this.enqueue(s, async () => {
      try {
        const now = Date.now();
        await this.processWar(s, now);
        await this.completeDue(s, now);
        const gained = await op(s, now);
        this.remember(s, reqId, { ok: true, gained });
        return gained;
      } catch (e) {
        if (e instanceof GameError) this.remember(s, reqId, { ok: false, code: e.code, message: e.message });
        throw e;
      }
    });
  }

  collect(userId: string, reqId: string, building?: BuildingType) {
    return this.run(userId, reqId, async (s, now) => {
      const r = collect(s.city, building, reqId, now, { gameSpeed: this.config.gameSpeed });
      await this.commit(s, r.city, r.ledger);
      return r.gained;
    });
  }

  claimQuest(userId: string, reqId: string, questId: string) {
    return this.run(userId, reqId, async (s, now) => {
      const r = claimQuest(s.city, s.player.questsClaimed, questId, reqId, now, { gameSpeed: this.config.gameSpeed });
      await this.commit(s, r.city, r.ledger, r.xp, { gems: r.gems, questId: r.questId });
      return r.gained;
    });
  }

  research(userId: string, reqId: string, tech: TechId) {
    return this.run(userId, reqId, async (s, now) => {
      const r = startResearch(s.city, tech, reqId, now, { gameSpeed: this.config.gameSpeed });
      await this.commit(s, r.city, r.ledger);
      logger.info('investigación iniciada', { userId, tech, sec: r.timeSec });
      return undefined;
    });
  }

  train(userId: string, reqId: string, unit: UnitType, count: number) {
    return this.run(userId, reqId, async (s, now) => {
      const r = startTraining(s.city, unit, count, reqId, now, { gameSpeed: this.config.gameSpeed });
      await this.commit(s, r.city, r.ledger);
      logger.info('entrenamiento iniciado', { userId, unit, count, sec: r.timeSec });
      return undefined;
    });
  }

  craft(userId: string, reqId: string, tool: ToolType, count: number) {
    return this.run(userId, reqId, async (s, now) => {
      const r = startCraft(s.city, tool, count, reqId, now, { gameSpeed: this.config.gameSpeed });
      await this.commit(s, r.city, r.ledger);
      return undefined;
    });
  }

  collectVillages(userId: string, reqId: string) {
    return this.run(userId, reqId, async (s, now) => {
      const r = await collectVillages(this.repo, s.city, reqId, now, { gameSpeed: this.config.gameSpeed });
      await this.commit(s, r.city, r.ledger, 0, { effects: r.effects });
      return r.gained;
    });
  }

  march(userId: string, reqId: string, target: MarchTarget, troops: TroopCounts, mission: MarchMission = 'attack', tools: unknown = null) {
    return this.run(userId, reqId, async (s, now) => {
      const r = await startMarch(this.repo, s.city, s.player, target, troops, reqId, now, { gameSpeed: this.config.gameSpeed }, mission, tools);
      await this.commit(s, r.city, r.ledger, 0, { effects: { marchInsert: r.march } });
      await this.refreshWar(s);
      // El defensor (si está conectado) ve el ataque entrante.
      const def = r.march.targetPlayerId ? this.sessions.get(r.march.targetPlayerId) : undefined;
      if (def) await this.refreshWar(def);
      logger.info('marcha enviada', { userId, target: r.march.targetName, sec: r.timeSec });
      return undefined;
    });
  }

  speedup(userId: string, reqId: string, marchId: string, mode: SpeedupMode) {
    return this.run(userId, reqId, async (s, now) => {
      const r = await speedupMarch(this.repo, s.city, s.player, marchId, mode, reqId, now, { gameSpeed: this.config.gameSpeed });
      try {
        await this.commit(s, s.city, r.ledger, 0, { gems: -r.gems, effects: { marchTransition: r.transition } });
      } catch (e) {
        if (e instanceof InsufficientGemsError) throw new GameError('NO_GEMS', 'No tienes gemas suficientes.');
        throw e;
      }
      this.emit(s.player.id, { type: 'player', player: this.playerDTO(s) });
      // Con «inmediato» llega (o vuelve) ya.
      await this.processWar(s, Date.now());
      await this.refreshWar(s);
      return undefined;
    });
  }

  async map(userId: string) {
    await settleWorld(this.repo, userId, Date.now(), { gameSpeed: this.config.gameSpeed });
    return buildMap(this.repo, userId, Date.now(), { gameSpeed: this.config.gameSpeed });
  }

  async reports(userId: string) {
    return listReports(this.repo, userId);
  }

  /** Resuelve marchas vencidas y refresca las sesiones afectadas. */
  private async processWar(s: PlayerSession, now: number) {
    const r = await processWar(this.repo, s.player.id, now, { gameSpeed: this.config.gameSpeed });
    if (r.touched.size === 0) return;
    for (const id of r.touched) {
      const other = this.sessions.get(id);
      if (!other) continue;
      const [city, player] = await Promise.all([this.repo.getCityByPlayer(id), this.repo.getPlayer(id)]);
      if (city) other.city = city;
      if (player) other.player = player;
      await this.refreshWar(other);
      this.emit(id, { type: 'player', player: this.playerDTO(other) });
    }
    await this.refreshWar(s);
    for (const event of r.completed) this.emit(s.player.id, { type: 'completed', event });
  }

  private async refreshWar(s: PlayerSession) {
    s.war = await warView(this.repo, s.player.id);
    this.emit(s.player.id, { type: 'city', serverTime: Date.now(), city: this.cityDTO(s) });
  }

  async sync(userId: string) {
    const s = this.requireSession(userId);
    await this.enqueue(s, async () => {
      await this.processWar(s, Date.now());
      await this.completeDue(s, Date.now());
    });
    this.emit(userId, { type: 'city', serverTime: Date.now(), city: this.cityDTO(s) });
  }

  private remember(s: PlayerSession, reqId: string, r: { ok: true; gained?: Partial<Resources> } | { ok: false; code: string; message: string }) {
    s.recent.set(reqId, r);
    if (s.recent.size > RECENT_LIMIT) s.recent.delete(s.recent.keys().next().value!);
  }

  private requireSession(userId: string) {
    const s = this.sessions.get(userId);
    if (!s) throw new GameError('NO_SESSION', 'Sesión de juego no iniciada.');
    return s;
  }

  private async commit(
    s: PlayerSession,
    next: CityState,
    ledger: LedgerEntry[],
    xpDelta = 0,
    extra: { gems?: number; questId?: string; effects?: WarEffects } = {},
  ) {
    try {
      const version = await this.repo.commitCity({
        city: next,
        expectedVersion: s.city.version,
        ledger,
        xpDelta,
        gemsDelta: extra.gems,
        questId: extra.questId,
        effects: extra.effects,
      });
      s.city = { ...next, version };
      const playerChanged = xpDelta || extra.gems || extra.questId;
      if (playerChanged) {
        s.player = {
          ...s.player,
          xp: s.player.xp + xpDelta,
          gems: s.player.gems + (extra.gems ?? 0),
          questsClaimed: extra.questId ? [...s.player.questsClaimed, extra.questId] : s.player.questsClaimed,
        };
      }
      this.emit(s.player.id, { type: 'city', serverTime: Date.now(), city: this.cityDTO(s) });
      if (playerChanged) this.emit(s.player.id, { type: 'player', player: this.playerDTO(s) });
    } catch (e) {
      if (e instanceof VersionConflictError) {
        const fresh = await this.repo.getCityByPlayer(s.player.id);
        if (fresh) s.city = fresh;
        this.emit(s.player.id, { type: 'city', serverTime: Date.now(), city: this.cityDTO(s) });
        throw new GameError('CONFLICT', 'El estado cambió. Inténtalo de nuevo.');
      }
      if (e instanceof DuplicateRequestError) throw new GameError('DUPLICATE', 'Solicitud ya procesada.');
      throw e;
    }
  }

  private async completeDue(s: PlayerSession, now: number) {
    const r = completeDue(s.city, now, { gameSpeed: this.config.gameSpeed });
    if (!r) return;
    await this.commit(s, r.city, r.ledger, r.xp);
    for (const event of r.completed) this.emit(s.player.id, { type: 'completed', event });
  }

  private tick() {
    const now = Date.now();
    for (const s of this.sessions.values()) {
      const due =
        BUILDING_TYPES.some((t) => {
          const c = s.city.buildings[t].construction;
          return c !== null && c.endsAt <= now;
        }) ||
        (s.city.researchJob !== null && s.city.researchJob.endsAt <= now) ||
        s.city.training.some((b) => b.endsAt <= now) ||
        s.city.crafting.some((j) => j.endsAt <= now) ||
        s.war.marches.some((m) => (m.state === 'outbound' ? m.arriveAt : m.returnAt) <= now) ||
        s.war.incoming.some((m) => m.arriveAt <= now);
      if (due) {
        this.enqueue(s, async () => {
          await this.processWar(s, now);
          await this.completeDue(s, now);
        }).catch((e) =>
          logger.error('error completando construcción', { player: s.player.id, err: String(e) }),
        );
      }
    }
  }

  cityDTO(s: PlayerSession) {
    return toCityDTO(s.city, Date.now(), { gameSpeed: this.config.gameSpeed, vipLevel: s.player.vipLevel }, s.war);
  }

  playerDTO(s: PlayerSession) {
    return toPlayerDTO(s.player, s.city, s.kingdom, s.alliance);
  }
}
