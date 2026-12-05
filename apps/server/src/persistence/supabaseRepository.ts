import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BUILDING_TYPES,
  RESOURCE_KEYS,
  isBuildingType,
  type BuildingType,
  isTechId,
  normalizeResearch,
  normalizeTraining,
  newBuilding,
  type BuildingState,
  type CityState,
  type Resources,
  normalizeTroops,
  normalizeTools,
  normalizeCrafting,
  clampAttackTools,
} from '@imperium/shared';
import {
  DuplicateRequestError,
  InsufficientGemsError,
  NameTakenError,
  VersionConflictError,
  type ChatRecord,
  type CommitInput,
  type GameEventRecord,
  type GameRepository,
  type CampRecord,
  type KingdomRecord,
  type MapCityRecord,
  type MarchRecord,
  type MarchTransition,
  type NewPlayerInput,
  type PlayerRecord,
  type RecentBattleRecord,
  type ReportRecord,
  type WarEffects,
  type VillageRecord,
} from './repository.js';

/**
 * Persistencia en Supabase/PostgreSQL usando la clave secreta del servidor.
 *
 * Las escrituras críticas usan funciones SQL (`imperium_commit_city`,
 * `imperium_create_player`) que se ejecutan en una única transacción y solo
 * pueden ser invocadas por el rol `service_role`.
 */

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const ms = (v: unknown) => (v ? new Date(String(v)).getTime() : 0);
const iso = (v: number | null | undefined) => (v ? new Date(v).toISOString() : null);

function fail(context: string, error: { message: string; code?: string } | null): never {
  throw new Error(`[supabase] ${context}: ${error?.message ?? 'error desconocido'}`);
}

function toPlayer(r: Row): PlayerRecord {
  return {
    id: String(r.id),
    name: String(r.display_name),
    title: String(r.title),
    xp: num(r.xp),
    vipLevel: num(r.vip_level),
    gems: num(r.gems),
    kingdomId: (r.kingdom_id as string | null) ?? null,
    allianceId: (r.alliance_id as string | null) ?? null,
    questsClaimed: Array.isArray(r.quests_claimed) ? (r.quests_claimed as unknown[]).map(String) : [],
    createdAt: ms(r.created_at),
  };
}

function toKingdom(r: Row): KingdomRecord {
  return {
    id: String(r.id),
    name: String(r.name),
    kind: r.kind as KingdomRecord['kind'],
    color: String(r.color),
    x: num(r.map_x),
    y: num(r.map_y),
    power: num(r.power),
    ownerId: (r.owner_id as string | null) ?? null,
  };
}

function toCity(r: Row): CityState {
  const resources = Object.fromEntries(RESOURCE_KEYS.map((k) => [k, num(r[k])])) as Resources;
  const buildings = Object.fromEntries(
    BUILDING_TYPES.map((t) => [t, newBuilding(t, 0, ms(r.resources_at))]),
  ) as CityState['buildings'];
  for (const b of (r.city_buildings as Row[] | null) ?? []) {
    if (!isBuildingType(b.building_type)) continue;
    buildings[b.building_type] = {
      type: b.building_type,
      level: num(b.level),
      construction: b.target_level
        ? { targetLevel: num(b.target_level), startedAt: ms(b.construction_started_at), endsAt: ms(b.construction_ends_at) }
        : null,
      collectedAt: ms(b.collected_at) || ms(r.resources_at),
      banked: num(b.banked),
    } satisfies BuildingState;
  }
  return {
    id: String(r.id),
    playerId: String(r.player_id),
    name: String(r.name),
    resources,
    resourcesAt: ms(r.resources_at),
    buildings,
    research: normalizeResearch(r.research),
    researchJob: toResearchJob(r.research_job),
    troops: normalizeTroops(r.troops),
    training: normalizeTraining(r.training),
    tools: normalizeTools(r.tools),
    crafting: normalizeCrafting(r.crafting),
    version: num(r.version),
  };
}

function toResearchJob(raw: unknown): CityState['researchJob'] {
  if (!raw || typeof raw !== 'object') return null;
  const j = raw as Record<string, unknown>;
  if (!isTechId(j.tech)) return null;
  return { tech: j.tech, targetLevel: num(j.targetLevel), startedAt: num(j.startedAt), endsAt: num(j.endsAt) };
}

/** Estado de investigación y ejército tal como se guarda (JSON validado por el servidor). */
function militaryPayload(city: Pick<CityState, 'research' | 'researchJob' | 'troops' | 'training' | 'tools' | 'crafting'>) {
  return {
    tools: city.tools,
    crafting: city.crafting.map((j) => ({ tool: j.tool, count: j.count, startedAt: j.startedAt, endsAt: j.endsAt })),
    research: city.research,
    researchJob: city.researchJob,
    troops: city.troops,
    training: city.training.map((b) => ({ unit: b.unit, count: b.count, startedAt: b.startedAt, endsAt: b.endsAt })),
  };
}

function toMarch(r: Record<string, any>): MarchRecord {
  return {
    id: String(r.id),
    playerId: String(r.player_id),
    cityId: String(r.city_id),
    attackerName: String(r.attacker_name),
    targetKind: r.target_kind === 'city' ? 'city' : r.target_kind === 'march' ? 'march' : r.target_kind === 'village' ? 'village' : 'camp',
    mission: r.mission === 'support' ? 'support' : 'attack',
    targetId: String(r.target_id),
    targetPlayerId: r.target_player_id ?? null,
    targetName: String(r.target_name),
    targetX: num(r.target_x),
    targetY: num(r.target_y),
    originX: num(r.origin_x ?? r.target_x),
    originY: num(r.origin_y ?? r.target_y),
    targetPhase: r.target_phase === 'outbound' || r.target_phase === 'returning' ? r.target_phase : null,
    troops: normalizeTroops(r.troops),
    tools: clampAttackTools(r.tools),
    loot: Object.fromEntries(
      Object.entries((r.loot ?? {}) as Record<string, unknown>)
        .filter(([k, v]) => (RESOURCE_KEYS as readonly string[]).includes(k) && num(v) > 0)
        .map(([k, v]) => [k, Math.floor(num(v))]),
    ) as Partial<Resources>,
    state: r.state,
    departAt: ms(r.depart_at),
    arriveAt: ms(r.arrive_at),
    returnAt: ms(r.return_at),
  };
}

function marchPayload(m: MarchRecord) {
  return { ...m, departAt: iso(m.departAt), arriveAt: iso(m.arriveAt), returnAt: iso(m.returnAt) };
}

function transitionPayload(t: MarchTransition) {
  return {
    ...t,
    returnAt: t.returnAt ? iso(t.returnAt) : null,
    departAt: t.departAt ? iso(t.departAt) : null,
    arriveAt: t.arriveAt ? iso(t.arriveAt) : null,
  };
}

function effectsPayload(e: WarEffects | undefined) {
  if (!e) return null;
  return {
    marchInsert: e.marchInsert ? marchPayload(e.marchInsert) : null,
    marchTransition: e.marchTransition ? transitionPayload(e.marchTransition) : null,
    extraTransitions: (e.extraTransitions ?? []).map(transitionPayload),
    reports: (e.reports ?? []).map((r) => ({ ...r, at: iso(r.at) })),
    xpGrants: e.xpGrants ?? [],
    campDefeat: e.campDefeat ? { id: e.campDefeat.id, until: iso(e.campDefeat.until), at: iso(e.campDefeat.at) } : null,
    villageCapture: e.villageCapture ? { ...e.villageCapture, at: iso(e.villageCapture.at) } : null,
    villageCollect: (e.villageCollect ?? []).map((c) => ({ id: c.id, expectedCollectedAt: iso(c.expectedCollectedAt), at: iso(c.at) })),
  };
}

function buildingsPayload(city: Pick<CityState, 'buildings'>) {
  return BUILDING_TYPES.map((t) => {
    const b = city.buildings[t];
    return {
      type: t,
      level: b.level,
      targetLevel: b.construction?.targetLevel ?? null,
      startedAt: iso(b.construction?.startedAt),
      endsAt: iso(b.construction?.endsAt),
      collectedAt: iso(b.collectedAt),
      banked: Math.max(0, b.banked),
    };
  });
}

function intResources(r: Resources) {
  return Object.fromEntries(RESOURCE_KEYS.map((k) => [k, Math.floor(r[k])]));
}

export class SupabaseRepository implements GameRepository {
  readonly kind = 'supabase' as const;
  constructor(private readonly db: SupabaseClient) {}

  async getPlayer(id: string) {
    const { data, error } = await this.db.from('players').select('*').eq('id', id).maybeSingle();
    if (error) fail('getPlayer', error);
    return data ? toPlayer(data) : null;
  }

  async isNameTaken(name: string) {
    const { count, error } = await this.db
      .from('players')
      .select('id', { count: 'exact', head: true })
      .ilike('display_name', name.replace(/[%_\\]/g, (c) => `\\${c}`));
    if (error) fail('isNameTaken', error);
    return (count ?? 0) > 0;
  }

  async createPlayer(input: NewPlayerInput) {
    const { error } = await this.db.rpc('imperium_create_player', {
      p_player: {
        id: input.player.id,
        display_name: input.player.name,
        title: input.player.title,
        xp: input.player.xp,
        vip_level: input.player.vipLevel,
        gems: input.player.gems,
      },
      p_kingdom: {
        name: input.kingdom.name,
        kind: input.kingdom.kind,
        color: input.kingdom.color,
        map_x: input.kingdom.x,
        map_y: input.kingdom.y,
        power: input.kingdom.power,
      },
      p_city: {
        name: input.city.name,
        resources: intResources(input.city.resources),
        resources_at: iso(input.city.resourcesAt),
        research: input.city.research,
        troops: input.city.troops,
      },
      p_buildings: buildingsPayload(input.city),
    });
    if (error) {
      if (error.code === '23505') throw new NameTakenError();
      fail('createPlayer', error);
    }
    const player = await this.getPlayer(input.player.id);
    const city = await this.getCityByPlayer(input.player.id);
    if (!player || !city) throw new Error('[supabase] jugador creado pero no encontrado');
    return { player, city };
  }

  async getCityByPlayer(playerId: string) {
    const { data, error } = await this.db
      .from('cities')
      .select('*, city_buildings(*)')
      .eq('player_id', playerId)
      .maybeSingle();
    if (error) fail('getCityByPlayer', error);
    return data ? toCity(data) : null;
  }

  async commitCity({ city, expectedVersion, ledger, xpDelta, gemsDelta, questId, effects }: CommitInput) {
    const { data, error } = await this.db.rpc('imperium_commit_city', {
      p_city_id: city.id,
      p_expected_version: expectedVersion,
      p_resources: intResources(city.resources),
      p_resources_at: iso(city.resourcesAt),
      p_buildings: buildingsPayload(city),
      p_ledger: ledger.map((l) => ({
        requestId: l.requestId,
        reason: l.reason,
        delta: l.delta,
        balanceAfter: intResources(l.balanceAfter),
      })),
      p_xp_delta: xpDelta,
      p_gems_delta: gemsDelta ?? 0,
      p_quest: questId ?? null,
      p_military: militaryPayload(city),
      p_effects: effectsPayload(effects),
    });
    if (error) {
      if (error.message.includes('version_conflict')) throw new VersionConflictError();
      if (error.message.includes('insufficient_gems')) throw new InsufficientGemsError();
      if (error.code === '23505') throw new DuplicateRequestError();
      fail('commitCity', error);
    }
    return Number(data);
  }

  async listKingdoms() {
    const { data, error } = await this.db.from('kingdoms').select('*').limit(500);
    if (error) fail('listKingdoms', error);
    return (data ?? []).map(toKingdom);
  }

  async upsertBotKingdoms(list: Omit<KingdomRecord, 'id' | 'ownerId'>[]) {
    const rows = list.map((k) => ({ name: k.name, kind: k.kind, color: k.color, map_x: k.x, map_y: k.y, power: k.power }));
    const { error } = await this.db.from('kingdoms').upsert(rows, { onConflict: 'name', ignoreDuplicates: true });
    if (error) fail('upsertBotKingdoms', error);
  }

  async getAlliance(id: string) {
    const { data, error } = await this.db.from('alliances').select('id,name,tag').eq('id', id).maybeSingle();
    if (error) fail('getAlliance', error);
    return data ? { id: String(data.id), name: String(data.name), tag: String(data.tag) } : null;
  }

  async listActiveEvents(now: number) {
    const nowIso = new Date(now).toISOString();
    const { data, error } = await this.db
      .from('game_events')
      .select('*')
      .lte('starts_at', nowIso)
      .gt('ends_at', nowIso)
      .order('ends_at');
    if (error) fail('listActiveEvents', error);
    return (data ?? []).map(
      (r): GameEventRecord => ({
        id: String(r.id),
        kind: r.kind,
        title: String(r.title),
        subtitle: String(r.subtitle),
        startsAt: ms(r.starts_at),
        endsAt: ms(r.ends_at),
        preview: Boolean(r.preview),
        maxProgress: r.max_progress == null ? null : num(r.max_progress),
      }),
    );
  }

  async insertEvents(events: Omit<GameEventRecord, 'id'>[]) {
    const rows = events.map((e) => ({
      kind: e.kind,
      title: e.title,
      subtitle: e.subtitle,
      starts_at: iso(e.startsAt),
      ends_at: iso(e.endsAt),
      preview: e.preview,
      max_progress: e.maxProgress,
    }));
    const { error } = await this.db.from('game_events').insert(rows);
    if (error) fail('insertEvents', error);
  }

  async insertChat(msg: Omit<ChatRecord, 'id' | 'at'>) {
    const { data, error } = await this.db
      .from('chat_messages')
      .insert({
        channel: msg.channel,
        alliance_id: msg.allianceId,
        sender_id: msg.senderId,
        sender_name: msg.senderName,
        sender_kind: msg.senderKind,
        body: msg.text,
      })
      .select('id, created_at')
      .single();
    if (error) fail('insertChat', error);
    return { ...msg, id: String(data.id), at: ms(data.created_at) };
  }

  async hasRequest(playerId: string, requestId: string) {
    const { count, error } = await this.db
      .from('resource_ledger')
      .select('id', { count: 'exact', head: true })
      .eq('player_id', playerId)
      .eq('request_id', requestId);
    if (error) fail('hasRequest', error);
    return (count ?? 0) > 0;
  }

  async countChatSince(senderId: string, since: number) {
    const { count, error } = await this.db
      .from('chat_messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_id', senderId)
      .gte('created_at', new Date(since).toISOString());
    if (error) fail('countChatSince', error);
    return count ?? 0;
  }

  async recentChat(channel: 'world' | 'alliance', allianceId: string | null, limit: number) {
    let q = this.db.from('chat_messages').select('*').eq('channel', channel);
    q = allianceId ? q.eq('alliance_id', allianceId) : q.is('alliance_id', null);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
    if (error) fail('recentChat', error);
    return (data ?? []).reverse().map(
      (r): ChatRecord => ({
        id: String(r.id),
        channel: r.channel,
        allianceId: r.alliance_id ?? null,
        senderId: r.sender_id ?? null,
        senderName: String(r.sender_name),
        senderKind: r.sender_kind,
        text: String(r.body),
        at: ms(r.created_at),
      }),
    );
  }

  // ── Guerra ───────────────────────────────────────────────────────────
  async listDueMarches(playerId: string, now: number) {
    const t = new Date(now).toISOString();
    const [own, incoming] = await Promise.all([
      this.db
        .from('marches')
        .select('*')
        .eq('player_id', playerId)
        .or(`and(state.eq.outbound,arrive_at.lte.${t}),and(state.eq.returning,return_at.lte.${t})`)
        .limit(50),
      this.db.from('marches').select('*').eq('target_player_id', playerId).eq('state', 'outbound').lte('arrive_at', t).limit(50),
    ]);
    if (own.error) fail('listDueMarches', own.error);
    if (incoming.error) fail('listDueMarches', incoming.error);
    const all = [...(own.data ?? []), ...(incoming.data ?? [])].map(toMarch);
    return [...new Map(all.map((m) => [m.id, m])).values()];
  }

  async listActiveMarches(playerId: string) {
    const [own, incoming] = await Promise.all([
      this.db.from('marches').select('*').eq('player_id', playerId).neq('state', 'done').limit(20),
      this.db.from('marches').select('*').eq('target_player_id', playerId).eq('state', 'outbound').limit(50),
    ]);
    if (own.error) fail('listActiveMarches', own.error);
    if (incoming.error) fail('listActiveMarches', incoming.error);
    return { own: (own.data ?? []).map(toMarch), incoming: (incoming.data ?? []).map(toMarch) };
  }

  async listCamps(): Promise<CampRecord[]> {
    const { data, error } = await this.db.from('npc_camps').select('*').limit(500);
    if (error) fail('listCamps', error);
    return (data ?? []).map(toCamp);
  }

  async getCamp(id: string) {
    const { data, error } = await this.db.from('npc_camps').select('*').eq('id', id).maybeSingle();
    if (error) fail('getCamp', error);
    return data ? toCamp(data) : null;
  }

  async listVillages(): Promise<VillageRecord[]> {
    const { data, error } = await this.db.from('villages').select('*').limit(500);
    if (error) fail('listVillages', error);
    return (data ?? []).map(toVillage);
  }

  async getVillage(id: string) {
    const { data, error } = await this.db.from('villages').select('*').eq('id', id).maybeSingle();
    if (error) fail('getVillage', error);
    return data ? toVillage(data) : null;
  }

  async listMapCities(): Promise<MapCityRecord[]> {
    const { data, error } = await this.db
      .from('cities')
      .select('player_id, players!inner(display_name, kingdom_id), city_buildings(level, building_type)')
      .limit(1000);
    if (error) fail('listMapCities', error);
    return (data ?? []).map((r: Record<string, any>) => {
      const p = Array.isArray(r.players) ? r.players[0] : r.players;
      const levels: Partial<Record<BuildingType, number>> = {};
      for (const b of (r.city_buildings ?? []) as { building_type: unknown; level: unknown }[]) if (isBuildingType(b.building_type)) levels[b.building_type] = num(b.level);
      return { playerId: String(r.player_id), name: String(p?.display_name ?? ''), kingdomId: p?.kingdom_id ?? null, castleLevel: levels.castle ?? 0, levels };
    });
  }

  async getMarch(id: string): Promise<MarchRecord | null> {
    const { data, error } = await this.db.from('marches').select('*').eq('id', id).maybeSingle();
    if (error) fail('getMarch', error);
    return data ? toMarch(data) : null;
  }

  async listWorldMarches(limit: number): Promise<MarchRecord[]> {
    const { data, error } = await this.db.from('marches').select('*').neq('state', 'done').order('arrive_at').limit(limit);
    if (error) fail('listWorldMarches', error);
    return (data ?? []).map(toMarch);
  }

  async listTargetMarches(kind: 'camp' | 'city' | 'village', targetId: string): Promise<MarchRecord[]> {
    const { data, error } = await this.db
      .from('marches')
      .select('*')
      .eq('target_kind', kind)
      .eq('target_id', targetId)
      .eq('state', 'outbound')
      .order('arrive_at')
      .limit(100);
    if (error) fail('listTargetMarches', error);
    return (data ?? []).map(toMarch);
  }

  async listInterceptsOf(marchId: string, until: number): Promise<MarchRecord[]> {
    const { data, error } = await this.db
      .from('marches')
      .select('*')
      .eq('target_kind', 'march')
      .eq('target_id', marchId)
      .eq('state', 'outbound')
      .lte('arrive_at', new Date(until).toISOString())
      .limit(50);
    if (error) fail('listInterceptsOf', error);
    return (data ?? []).map(toMarch);
  }

  async listRecentBattles(since: number, limit: number): Promise<RecentBattleRecord[]> {
    const { data, error } = await this.db
      .from('battle_reports')
      .select('*, marches(target_x, target_y)')
      .gte('at', new Date(since).toISOString())
      .order('at', { ascending: false })
      .limit(limit);
    if (error) fail('listRecentBattles', error);
    return (data ?? []).map((r: Record<string, any>) => {
      const m = Array.isArray(r.marches) ? r.marches[0] : r.marches;
      return {
        id: String(r.id),
        marchId: String(r.march_id),
        attackerId: String(r.attacker_id),
        defenderId: r.defender_id ?? null,
        participants: toIds(r.participants),
        at: ms(r.at),
        data: r.data,
        x: num(m?.target_x),
        y: num(m?.target_y),
      };
    });
  }

  async listReports(playerId: string, limit: number): Promise<ReportRecord[]> {
    const { data, error } = await this.db
      .from('battle_reports')
      .select('*')
      .or(`attacker_id.eq.${playerId},defender_id.eq.${playerId},participants.cs.{${playerId}}`)
      .order('at', { ascending: false })
      .limit(limit);
    if (error) fail('listReports', error);
    return (data ?? []).map((r: Record<string, any>) => ({
      id: String(r.id),
      marchId: String(r.march_id),
      attackerId: String(r.attacker_id),
      defenderId: r.defender_id ?? null,
      participants: toIds(r.participants),
      at: ms(r.at),
      data: r.data,
    }));
  }
}

function toIds(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String) : [];
}

function toCamp(r: Record<string, any>): CampRecord {
  return { id: String(r.id), name: String(r.name), level: num(r.level), x: num(r.x), y: num(r.y), defeatedUntil: r.defeated_until ? ms(r.defeated_until) : null };
}

function toVillage(r: Record<string, any>): VillageRecord {
  return {
    id: String(r.id),
    name: String(r.name),
    level: num(r.level),
    x: num(r.x),
    y: num(r.y),
    island: Boolean(r.island),
    ownerId: r.owner_id ?? null,
    collectedAt: ms(r.collected_at),
  };
}
