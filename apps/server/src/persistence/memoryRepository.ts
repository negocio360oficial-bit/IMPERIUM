import { randomUUID } from 'node:crypto';
import type { CityState } from '@imperium/shared';
import {
  DuplicateRequestError,
  InsufficientGemsError,
  NameTakenError,
  VersionConflictError,
  type AllianceRecord,
  type CampRecord,
  type ChatRecord,
  type CommitInput,
  type GameEventRecord,
  type GameRepository,
  type KingdomRecord,
  type MapCityRecord,
  type MarchRecord,
  type NewPlayerInput,
  type PlayerRecord,
  type ReportRecord,
  type VillageRecord,
} from './repository.js';
import { generateCamps } from '../world/camps.js';
import { generateVillages } from '../world/villages.js';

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
  private marches = new Map<string, MarchRecord>();
  private camps = new Map<string, CampRecord>(generateCamps().map((c) => [c.id, { ...c, defeatedUntil: null }]));
  private villages = new Map<string, VillageRecord>(generateVillages().map((v) => [v.id, { ...v, ownerId: null, collectedAt: 0 }]));
  private reports: ReportRecord[] = [];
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

  async commitCity({ city, expectedVersion, ledger, xpDelta, gemsDelta, questId, effects }: CommitInput) {
    const current = this.cities.get(city.playerId);
    if (!current || current.version !== expectedVersion) throw new VersionConflictError();
    const owner = this.players.get(city.playerId);
    if (questId && owner?.questsClaimed.includes(questId)) throw new DuplicateRequestError();
    if (owner && owner.gems + (gemsDelta ?? 0) < 0) throw new InsufficientGemsError();
    for (const l of ledger) {
      if (l.requestId && this.requestIds.has(`${city.playerId}:${l.requestId}`)) throw new DuplicateRequestError();
    }
    // Comprobaciones de guerra antes de escribir nada (todo o nada).
    const tr = effects?.marchTransition;
    const trs = [...(tr ? [tr] : []), ...(effects?.extraTransitions ?? [])];
    for (const t of trs) if (this.marches.get(t.id)?.state !== t.from) throw new VersionConflictError();
    if (new Set(trs.map((t) => t.id)).size !== trs.length) throw new VersionConflictError();
    const cd = effects?.campDefeat;
    if (cd) {
      const camp = this.camps.get(cd.id);
      if (!camp || (camp.defeatedUntil !== null && camp.defeatedUntil > cd.at)) throw new VersionConflictError();
    }
    const vc = effects?.villageCapture;
    if (vc && (!this.villages.has(vc.id) || this.villages.get(vc.id)!.ownerId !== vc.expectedOwner)) throw new VersionConflictError();
    for (const c of effects?.villageCollect ?? []) {
      const v = this.villages.get(c.id);
      if (!v || v.ownerId !== city.playerId || v.collectedAt !== c.expectedCollectedAt) throw new VersionConflictError();
    }
    if (effects?.marchInsert) this.marches.set(effects.marchInsert.id, structuredClone(effects.marchInsert));
    for (const t of trs) {
      const m = this.marches.get(t.id)!;
      this.marches.set(t.id, { ...m, state: t.to, troops: { ...t.troops }, loot: { ...t.loot }, returnAt: t.returnAt ?? m.returnAt, departAt: t.departAt ?? m.departAt, arriveAt: t.arriveAt ?? m.arriveAt });
    }
    for (const g of effects?.xpGrants ?? []) {
      const p = this.players.get(g.playerId);
      if (p) p.xp += g.xp;
    }
    if (cd) this.camps.get(cd.id)!.defeatedUntil = cd.until;
    if (vc) Object.assign(this.villages.get(vc.id)!, { ownerId: vc.owner, collectedAt: vc.at });
    for (const c of effects?.villageCollect ?? []) this.villages.get(c.id)!.collectedAt = c.at;
    for (const r of effects?.reports ?? []) this.reports.push(structuredClone(r));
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

  // ── Guerra ───────────────────────────────────────────────────────────
  async listDueMarches(playerId: string, now: number) {
    return [...this.marches.values()]
      .filter(
        (m) =>
          (m.playerId === playerId && ((m.state === 'outbound' && m.arriveAt <= now) || (m.state === 'returning' && m.returnAt <= now))) ||
          (m.targetPlayerId === playerId && m.state === 'outbound' && m.arriveAt <= now),
      )
      .map((m) => structuredClone(m));
  }

  async listActiveMarches(playerId: string) {
    const all = [...this.marches.values()];
    return {
      own: all.filter((m) => m.playerId === playerId && m.state !== 'done').map((m) => structuredClone(m)),
      incoming: all.filter((m) => m.targetPlayerId === playerId && m.state === 'outbound').map((m) => structuredClone(m)),
    };
  }

  async listCamps() {
    return [...this.camps.values()].map((c) => ({ ...c }));
  }

  async getCamp(id: string) {
    const c = this.camps.get(id);
    return c ? { ...c } : null;
  }

  async listVillages() {
    return [...this.villages.values()].map((v) => ({ ...v }));
  }

  async getVillage(id: string) {
    const v = this.villages.get(id);
    return v ? { ...v } : null;
  }

  async listMapCities(): Promise<MapCityRecord[]> {
    return [...this.players.values()].map((p) => ({
      playerId: p.id,
      name: p.name,
      kingdomId: p.kingdomId,
      castleLevel: this.cities.get(p.id)?.buildings.castle.level ?? 0,
      levels: Object.fromEntries(Object.values(this.cities.get(p.id)?.buildings ?? {}).map((b) => [b.type, b.level])),
    }));
  }

  async getMarch(id: string) {
    const m = this.marches.get(id);
    return m ? structuredClone(m) : null;
  }

  async listWorldMarches(limit: number) {
    return [...this.marches.values()]
      .filter((m) => m.state !== 'done')
      .slice(0, limit)
      .map((m) => structuredClone(m));
  }

  async listTargetMarches(kind: 'camp' | 'city' | 'village', targetId: string) {
    return [...this.marches.values()]
      .filter((m) => m.targetKind === kind && m.targetId === targetId && m.state === 'outbound')
      .sort((a, b) => a.arriveAt - b.arriveAt)
      .map((m) => structuredClone(m));
  }

  async listInterceptsOf(marchId: string, until: number) {
    return [...this.marches.values()]
      .filter((m) => m.targetKind === 'march' && m.targetId === marchId && m.state === 'outbound' && m.arriveAt <= until)
      .map((m) => structuredClone(m));
  }

  async listRecentBattles(since: number, limit: number) {
    return this.reports
      .filter((r) => r.at >= since)
      .slice(-limit)
      .reverse()
      .map((r) => {
        const m = this.marches.get(r.marchId);
        return { ...structuredClone(r), x: m?.targetX ?? 0, y: m?.targetY ?? 0 };
      });
  }

  async listReports(playerId: string, limit: number) {
    return this.reports
      .filter((r) => r.attackerId === playerId || r.defenderId === playerId || r.participants.includes(playerId))
      .slice(-limit)
      .reverse()
      .map((r) => structuredClone(r));
  }
}
