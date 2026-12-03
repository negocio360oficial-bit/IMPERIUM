import { randomUUID } from 'node:crypto';
import type { CityState } from '@imperium/shared';
import {
  DuplicateRequestError,
  NameTakenError,
  VersionConflictError,
  type AllianceRecord,
  type ChatRecord,
  type CommitInput,
  type GameEventRecord,
  type GameRepository,
  type KingdomRecord,
  type NewPlayerInput,
  type PlayerRecord,
} from './repository.js';

/**
 * Persistencia en memoria con la misma semántica que la base de datos
 * (versionado optimista, unicidad de request_id). Se pierde al reiniciar.
 */
export class MemoryRepository implements GameRepository {
  readonly kind = 'memory' as const;
  private players = new Map<string, PlayerRecord>();
  private cities = new Map<string, CityState>();
  private kingdoms = new Map<string, KingdomRecord>();
  private alliances = new Map<string, AllianceRecord>();
  private events: GameEventRecord[] = [];
  private chat: ChatRecord[] = [];
  private requestIds = new Set<string>();
  private seq = 0;

  async getPlayer(id: string) {
    const p = this.players.get(id);
    return p ? { ...p, questsClaimed: [...p.questsClaimed] } : null;
  }

  async isNameTaken(name: string) {
    const n = name.toLowerCase();
    return [...this.players.values()].some((p) => p.name.toLowerCase() === n);
  }

  async createPlayer(input: NewPlayerInput) {
    if (await this.isNameTaken(input.player.name)) throw new NameTakenError();
    const kingdom: KingdomRecord = { ...input.kingdom, id: randomUUID(), ownerId: input.player.id };
    const player: PlayerRecord = { ...input.player, kingdomId: kingdom.id, allianceId: null, questsClaimed: [], createdAt: Date.now() };
    const city: CityState = structuredClone({ ...input.city, id: randomUUID(), playerId: player.id, version: 1 });
    this.kingdoms.set(kingdom.id, kingdom);
    this.players.set(player.id, player);
    this.cities.set(player.id, city);
    return { player: { ...player }, city: structuredClone(city) };
  }

  async getCityByPlayer(playerId: string) {
    const c = this.cities.get(playerId);
    return c ? structuredClone(c) : null;
  }

  async commitCity({ city, expectedVersion, ledger, xpDelta, gemsDelta, questId }: CommitInput) {
    const current = this.cities.get(city.playerId);
    if (!current || current.version !== expectedVersion) throw new VersionConflictError();
    const owner = this.players.get(city.playerId);
    if (questId && owner?.questsClaimed.includes(questId)) throw new DuplicateRequestError();
    for (const l of ledger) {
      if (l.requestId && this.requestIds.has(`${city.playerId}:${l.requestId}`)) throw new DuplicateRequestError();
    }
    for (const l of ledger) if (l.requestId) this.requestIds.add(`${city.playerId}:${l.requestId}`);
    const version = expectedVersion + 1;
    this.cities.set(city.playerId, structuredClone({ ...city, version }));
    if (owner) {
      owner.xp += xpDelta;
      owner.gems += gemsDelta ?? 0;
      if (questId) owner.questsClaimed.push(questId);
    }
    return version;
  }

  async listKingdoms() {
    return [...this.kingdoms.values()].map((k) => ({ ...k }));
  }

  async upsertBotKingdoms(list: Omit<KingdomRecord, 'id' | 'ownerId'>[]) {
    for (const k of list) {
      const existing = [...this.kingdoms.values()].find((x) => x.name === k.name);
      if (!existing) this.kingdoms.set(randomUUID(), { ...k, id: randomUUID(), ownerId: null });
    }
    // Normaliza ids (la clave del mapa debe coincidir con el id).
    this.kingdoms = new Map([...this.kingdoms.values()].map((k) => [k.id, k]));
  }

  async getAlliance(id: string) {
    return this.alliances.get(id) ?? null;
  }

  async listActiveEvents(now: number) {
    return this.events.filter((e) => e.startsAt <= now && e.endsAt > now).map((e) => ({ ...e }));
  }

  async insertEvents(events: Omit<GameEventRecord, 'id'>[]) {
    for (const e of events) this.events.push({ ...e, id: randomUUID() });
  }

  async insertChat(msg: Omit<ChatRecord, 'id' | 'at'>) {
    const rec: ChatRecord = { ...msg, id: String(++this.seq), at: Date.now() };
    this.chat.push(rec);
    if (this.chat.length > 2000) this.chat.splice(0, this.chat.length - 2000);
    return rec;
  }

  async hasRequest(playerId: string, requestId: string) {
    return this.requestIds.has(`${playerId}:${requestId}`);
  }

  async countChatSince(senderId: string, since: number) {
    return this.chat.filter((m) => m.senderId === senderId && m.at >= since).length;
  }

  async recentChat(channel: 'world' | 'alliance', allianceId: string | null, limit: number) {
    return this.chat
      .filter((m) => m.channel === channel && (channel === 'world' || m.allianceId === allianceId))
      .slice(-limit);
  }
}
