import {
  LOOT_KEYS,
  MAP_SIZE,
  MARCH_SLOTS,
  PROTECTION_CASTLE_LEVEL,
  UNITS,
  UNIT_TYPES,
  addTroops,
  campLoot,
  campRespawnMs,
  campTroops,
  campXp,
  carryCapacity,
  cityLootable,
  emptyTroops,
  findIntercept,
  marchTimeSec,
  UNIT_TYPES as UNITS_ORDER,
  resolveBattle,
  settleResources,
  storageCapacity,
  subtractTroops,
  takeLoot,
  tileDistance,
  tileOf,
  totalTroops,
  type BattleReportDTO,
  type CityState,
  type CompletedEvent,
  type IncomingDTO,
  type MapBattleDTO,
  type MapDTO,
  type MarchDTO,
  type WorldMarchDTO,
  type Resources,
  type TargetKind,
  type Tile,
  type TroopCounts,
} from '@imperium/shared';
import {
  VersionConflictError,
  type GameRepository,
  type KingdomRecord,
  type MarchRecord,
  type MarchTransition,
  type ReportRecord,
} from '../persistence/repository.js';
import { GameError, completeDue, type RuleOptions } from './rules.js';

/**
 * Marchas y combate. Igual que las obras, se resuelven de forma perezosa:
 * cada petición de un jugador cierra primero las marchas vencidas en las que
 * participa (las suyas y los ataques contra su ciudad). Cada cambio de estado
 * de una marcha va en la misma transacción que la ciudad afectada y está
 * protegido por su estado anterior, así que nunca se resuelve dos veces.
 */

export interface WarResult {
  /** Avisos para el jugador que hizo la petición. */
  completed: CompletedEvent[];
  /** Jugadores cuya ciudad cambió (para refrescar sesiones en el host Node). */
  touched: Set<string>;
}

/** Ciudad con obras/investigación/entrenamiento vencidos ya cerrados. */
async function settledCity(repo: GameRepository, playerId: string, now: number, opts: RuleOptions, completed?: CompletedEvent[]) {
  const city = await repo.getCityByPlayer(playerId);
  if (!city) throw new GameError('NO_CITY', 'No se encontró la ciudad.');
  const due = completeDue(city, now, opts);
  if (!due) return city;
  const version = await repo.commitCity({ city: due.city, expectedVersion: city.version, ledger: due.ledger, xpDelta: due.xp });
  completed?.push(...due.completed);
  return { ...due.city, version };
}

function report(m: MarchRecord, defenderId: string | null, defenderName: string, data: Omit<ReportRecord['data'], 'attackerName' | 'defenderName' | 'kind'>): ReportRecord {
  return {
    id: crypto.randomUUID(),
    marchId: m.id,
    attackerId: m.playerId,
    defenderId,
    at: m.arriveAt,
    data: { ...data, kind: m.targetKind, attackerName: m.attackerName, defenderName },
  };
}

/** Llegada de una marcha a su objetivo: batalla, botín e informe. */
async function resolveArrival(repo: GameRepository, m0: MarchRecord, selfId: string, now: number, opts: RuleOptions, out: WarResult) {
  const mine = (id: string | null) => (id === selfId ? out.completed : undefined);
  if (m0.targetKind === 'march') return resolveIntercept(repo, m0, selfId, now, opts, out);
  // Antes de llegar, las emboscadas que le salieron al paso.
  const m = await settleIntercepts(repo, m0, m0.arriveAt, selfId, now, opts, out);
  if (!m) return;

  if (m.targetKind === 'camp') {
    const camp = await repo.getCamp(m.targetId);
    const attacker = await settledCity(repo, m.playerId, now, opts, mine(m.playerId));
    // Un campamento ya saqueado está vacío: no hay combate ni botín.
    const occupied = !!camp && (camp.defeatedUntil === null || camp.defeatedUntil <= m.arriveAt);
    const level = camp?.level ?? 1;
    const defTroops = occupied ? campTroops(level) : emptyTroops();
    const battle = resolveBattle({ troops: m.troops, research: attacker.research }, { troops: defTroops, wall: 0, watchtower: 0, kind: 'camp' });
    const survivors = subtractTroops(m.troops, battle.attackerLost);
    const loot = battle.win && occupied ? takeLoot(campLoot(level), carryCapacity(survivors)) : {};
    await repo.commitCity({
      city: attacker,
      expectedVersion: attacker.version,
      ledger: [],
      xpDelta: battle.win && occupied ? campXp(level) : 0,
      effects: {
        marchTransition: { id: m.id, from: 'outbound', to: totalTroops(survivors) > 0 ? 'returning' : 'done', troops: survivors, loot },
        reports: [
          report(m, null, m.targetName, {
            win: battle.win,
            attackPower: battle.attackPower,
            defensePower: battle.defensePower,
            attackerSent: m.troops,
            attackerLost: battle.attackerLost,
            defenderTroops: defTroops,
            defenderLost: battle.defenderLost,
            wall: 0,
            watchtower: 0,
            loot,
          }),
        ],
        ...(battle.win && occupied ? { campDefeat: { id: m.targetId, until: m.arriveAt + campRespawnMs(opts.gameSpeed), at: m.arriveAt } } : {}),
      },
    });
    out.touched.add(m.playerId);
    mine(m.playerId)?.push({ kind: 'battle', role: 'attacker', win: battle.win, target: m.targetName, opponent: m.targetName });
    return;
  }

  // Ataque a otra ciudad.
  const defenderId = m.targetPlayerId!;
  const defender = await settledCity(repo, defenderId, now, opts, mine(defenderId));
  const attackerCity = await repo.getCityByPlayer(m.playerId);
  const defenderPlayer = await repo.getPlayer(defenderId);
  const battle = resolveBattle(
    { troops: m.troops, research: attackerCity?.research },
    { troops: defender.troops, research: defender.research, wall: defender.buildings.wall.level, watchtower: defender.buildings.watchtower.level, kind: 'city' },
  );
  const survivors = subtractTroops(m.troops, battle.attackerLost);
  const loot = battle.win ? takeLoot(cityLootable(defender.resources, defender.buildings.warehouse.level), carryCapacity(survivors)) : {};
  const next: CityState = { ...defender, resources: { ...defender.resources }, troops: subtractTroops(defender.troops, battle.defenderLost) };
  for (const k of LOOT_KEYS) next.resources[k] -= loot[k] ?? 0;
  const negLoot: Partial<Resources> = {};
  for (const k of LOOT_KEYS) if (loot[k]) negLoot[k] = -loot[k]!;
  await repo.commitCity({
    city: next,
    expectedVersion: defender.version,
    ledger: [{ requestId: null, reason: 'raid_loss', delta: { ...negLoot, troops: battle.defenderLost, march: m.id }, balanceAfter: next.resources }],
    xpDelta: 0,
    effects: {
      marchTransition: { id: m.id, from: 'outbound', to: totalTroops(survivors) > 0 ? 'returning' : 'done', troops: survivors, loot },
      reports: [
        report(m, defenderId, defenderPlayer?.name ?? m.targetName, {
          win: battle.win,
          attackPower: battle.attackPower,
          defensePower: battle.defensePower,
          attackerSent: m.troops,
          attackerLost: battle.attackerLost,
          defenderTroops: defender.troops,
          defenderLost: battle.defenderLost,
          wall: defender.buildings.wall.level,
          watchtower: defender.buildings.watchtower.level,
          loot,
        }),
      ],
    },
  });
  out.touched.add(defenderId);
  const name = defenderPlayer?.name ?? m.targetName;
  mine(m.playerId)?.push({ kind: 'battle', role: 'attacker', win: battle.win, target: m.targetName, opponent: name });
  mine(defenderId)?.push({ kind: 'battle', role: 'defender', win: battle.win, target: m.targetName, opponent: m.attackerName });
}

/** Vuelta a casa: las tropas supervivientes regresan con el botín (hasta llenar el almacén). */
async function resolveReturn(repo: GameRepository, m0: MarchRecord, selfId: string, now: number, opts: RuleOptions, out: WarResult) {
  const m = await settleIntercepts(repo, m0, m0.returnAt, selfId, now, opts, out);
  if (!m) return;
  const city = await settledCity(repo, m.playerId, now, opts, m.playerId === selfId ? out.completed : undefined);
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  next.troops = addTroops(next.troops, m.troops);
  const cap = storageCapacity(next);
  const added: Partial<Resources> = {};
  for (const k of LOOT_KEYS) {
    const before = next.resources[k];
    // Entero exacto: el botín cabe hasta el hueco que deja el Almacén (sin errores de coma flotante).
    const take = Math.min(m.loot[k] ?? 0, Math.max(0, Math.floor(cap - before)));
    if (take > 0) added[k] = take;
    next.resources[k] = before + take;
  }
  await repo.commitCity({
    city: next,
    expectedVersion: city.version,
    ledger: [{ requestId: null, reason: 'march_return', delta: { ...added, troops: m.troops, march: m.id }, balanceAfter: next.resources }],
    xpDelta: 0,
    effects: { marchTransition: { id: m.id, from: 'returning', to: 'done', troops: m.troops, loot: m.loot } },
  });
  out.touched.add(m.playerId);
  if (m.playerId === selfId) out.completed.push({ kind: 'return', target: m.targetName, loot: added });
}

/**
 * Resuelve las emboscadas contra `m` que llegan antes de `until` y devuelve
 * la marcha actualizada, o null si ya no sigue en el mismo tramo (destruida).
 */
async function settleIntercepts(repo: GameRepository, m: MarchRecord, until: number, selfId: string, now: number, opts: RuleOptions, out: WarResult) {
  const ints = await repo.listInterceptsOf(m.id, until);
  if (ints.length === 0) return m;
  ints.sort((a, b) => a.arriveAt - b.arriveAt);
  for (const i of ints) await resolveIntercept(repo, i, selfId, now, opts, out);
  const fresh = await repo.getMarch(m.id);
  return fresh && fresh.state === m.state ? fresh : null;
}

/**
 * Emboscada: combate en campo abierto contra un ejército en camino (sin
 * murallas). Si gana el emboscador, el ejército enemigo cae entero y su botín
 * pasa a quien lo emboscó (hasta su capacidad de carga). Si pierde, cae entero
 * el emboscador y el otro sigue su camino con las bajas.
 */
async function resolveIntercept(repo: GameRepository, i: MarchRecord, selfId: string, now: number, opts: RuleOptions, out: WarResult) {
  const mine = (id: string | null) => (id === selfId ? out.completed : undefined);
  const city = await settledCity(repo, i.playerId, now, opts, mine(i.playerId));
  const tm = await repo.getMarch(i.targetId);
  if (!tm || tm.state !== i.targetPhase) {
    // El objetivo ya no estaba (llegó, cayó o volvió): las tropas regresan sin combatir.
    await repo.commitCity({
      city,
      expectedVersion: city.version,
      ledger: [],
      xpDelta: 0,
      effects: { marchTransition: { id: i.id, from: 'outbound', to: 'returning', troops: i.troops, loot: {} } },
    });
    out.touched.add(i.playerId);
    mine(i.playerId)?.push({ kind: 'missed', target: i.targetName });
    return;
  }
  const ownerCity = await repo.getCityByPlayer(tm.playerId);
  const battle = resolveBattle({ troops: i.troops, research: city.research }, { troops: tm.troops, research: ownerCity?.research, wall: 0, watchtower: 0, kind: 'march' });
  const survivors = subtractTroops(i.troops, battle.attackerLost);
  const left = subtractTroops(tm.troops, battle.defenderLost);
  const loot = battle.win ? takeLoot(tm.loot, carryCapacity(survivors)) : {};
  const alive = totalTroops(left) > 0;
  const targetTr: MarchTransition = {
    id: tm.id,
    from: tm.state as 'outbound' | 'returning',
    to: alive ? (tm.state as 'outbound' | 'returning') : 'done',
    troops: left,
    loot: alive ? takeLoot(tm.loot, carryCapacity(left)) : {},
  };
  const ownerName = (await repo.getPlayer(tm.playerId))?.name ?? tm.attackerName;
  await repo.commitCity({
    city,
    expectedVersion: city.version,
    ledger: [],
    xpDelta: 0,
    effects: {
      marchTransition: { id: i.id, from: 'outbound', to: totalTroops(survivors) > 0 ? 'returning' : 'done', troops: survivors, loot },
      extraTransitions: [targetTr],
      reports: [
        report(i, tm.playerId, ownerName, {
          win: battle.win,
          attackPower: battle.attackPower,
          defensePower: battle.defensePower,
          attackerSent: i.troops,
          attackerLost: battle.attackerLost,
          defenderTroops: tm.troops,
          defenderLost: battle.defenderLost,
          wall: 0,
          watchtower: 0,
          loot,
        }),
      ],
    },
  });
  out.touched.add(i.playerId);
  out.touched.add(tm.playerId);
  mine(i.playerId)?.push({ kind: 'battle', role: 'attacker', win: battle.win, target: i.targetName, opponent: ownerName, ambush: true });
  mine(tm.playerId)?.push({ kind: 'battle', role: 'defender', win: battle.win, target: `tu ejército hacia ${tm.targetName}`, opponent: i.attackerName, ambush: true });
}

/** Cierra, en orden cronológico, todas las marchas vencidas que afectan al jugador. */
export async function processWar(repo: GameRepository, playerId: string, now: number, opts: RuleOptions): Promise<WarResult> {
  const out: WarResult = { completed: [], touched: new Set() };
  for (let attempt = 0; attempt < 4; attempt++) {
    const due = await repo.listDueMarches(playerId, now);
    if (due.length === 0) return out;
    const at = (m: MarchRecord) => (m.state === 'outbound' ? m.arriveAt : m.returnAt);
    due.sort((a, b) => at(a) - at(b));
    try {
      for (const m of due) {
        if (m.state === 'outbound') await resolveArrival(repo, m, playerId, now, opts, out);
        else if (m.state === 'returning') await resolveReturn(repo, m, playerId, now, opts, out);
      }
      // Se vuelve a consultar: una marcha que acaba de pasar a «volviendo»
      // puede haber vencido ya (p. ej. si el jugador estuvo desconectado).
    } catch (e) {
      if (!(e instanceof VersionConflictError)) throw e;
      // Otra petición resolvió algo a la vez: se vuelve a leer y se sigue.
    }
  }
  return out;
}

/**
 * Resuelve combates vencidos de OTROS jugadores que se ven en el mapa, para que
 * cualquiera pueda presenciarlos aunque los implicados estén desconectados.
 * Es la misma resolución perezosa y protegida (transacciones con guardas):
 * da igual quién la dispare, el resultado es el mismo y solo ocurre una vez.
 */
export async function settleWorld(repo: GameRepository, selfId: string, now: number, opts: RuleOptions, maxPlayers = 3): Promise<void> {
  const marches = await repo.listWorldMarches(300);
  const owners: string[] = [];
  for (const m of marches) {
    const end = m.state === 'outbound' ? m.arriveAt : m.returnAt;
    if (end <= now && m.playerId !== selfId && !owners.includes(m.playerId)) owners.push(m.playerId);
  }
  for (const id of owners.slice(0, maxPlayers)) {
    try {
      await processWar(repo, id, now, opts);
    } catch {
      // Si falla (p. ej. conflicto persistente), lo resolverá la siguiente petición.
    }
  }
}

// ── Enviar tropas ───────────────────────────────────────────────────────
export function kingdomTile(k: Pick<KingdomRecord, 'x' | 'y'> | undefined): Tile {
  return k ? tileOf(k.x, k.y) : { x: MAP_SIZE >> 1, y: MAP_SIZE >> 1 };
}

export interface MarchTarget {
  kind: TargetKind;
  id: string;
}

/** Valida y crea una marcha. Devuelve la ciudad sin las tropas enviadas. */
export async function startMarch(
  repo: GameRepository,
  city: CityState,
  attacker: { id: string; name: string; kingdomId: string | null },
  target: MarchTarget,
  troops: TroopCounts,
  reqId: string,
  now: number,
  opts: RuleOptions,
) {
  const sent = emptyTroops();
  for (const u of UNIT_TYPES) sent[u] = Math.max(0, Math.floor(troops[u] ?? 0));
  if (totalTroops(sent) <= 0) throw new GameError('NO_TROOPS', 'Elige al menos una tropa.');
  for (const u of UNIT_TYPES) {
    if (sent[u] > city.troops[u]) throw new GameError('NOT_ENOUGH_TROOPS', `No tienes tantos ${UNITS[u].plural.toLowerCase()} en casa.`);
  }

  const kingdoms = await repo.listKingdoms();
  const from = kingdomTile(kingdoms.find((k) => k.id === attacker.kingdomId));
  let to: Tile;
  let targetName: string;
  let targetPlayerId: string | null = null;
  let targetPhase: MarchRecord['targetPhase'] = null;
  let arriveAt = 0;
  if (target.kind === 'march') {
    const tm = await repo.getMarch(target.id);
    if (!tm || (tm.state !== 'outbound' && tm.state !== 'returning')) throw new GameError('NO_TARGET', 'Ese ejército ya no está en camino.');
    if (tm.playerId === attacker.id) throw new GameError('SELF', 'No puedes emboscar a tus propias tropas.');
    if (tm.targetKind === 'march') throw new GameError('NO_TARGET', 'No se puede emboscar a una emboscada.');
    const owner = await repo.getCityByPlayer(tm.playerId);
    if (owner && owner.buildings.castle.level < PROTECTION_CASTLE_LEVEL) {
      throw new GameError('PROTECTED', `${tm.attackerName} está bajo protección de principiante (Castillo < ${PROTECTION_CASTLE_LEVEL}).`);
    }
    const ic = findIntercept(from, sent, opts.gameSpeed, { ...tm, state: tm.state }, now);
    if (!ic) throw new GameError('TOO_LATE', 'No llegas a tiempo: ese ejército alcanzará su destino antes que tus tropas.');
    to = { x: Math.round(ic.x), y: Math.round(ic.y) };
    arriveAt = ic.at;
    targetName = `Ejército de ${tm.attackerName}`;
    targetPlayerId = tm.playerId;
    targetPhase = tm.state;
  } else if (target.kind === 'camp') {
    const camp = await repo.getCamp(target.id);
    if (!camp) throw new GameError('NO_TARGET', 'Ese campamento no existe.');
    to = { x: camp.x, y: camp.y };
    targetName = `${camp.name} (Nv. ${camp.level})`;
  } else {
    if (target.id === attacker.id) throw new GameError('SELF', 'No puedes atacar tu propia ciudad.');
    const defender = await repo.getPlayer(target.id);
    const defCity = defender ? await repo.getCityByPlayer(defender.id) : null;
    if (!defender || !defCity) throw new GameError('NO_TARGET', 'Esa ciudad no existe.');
    if (defCity.buildings.castle.level < PROTECTION_CASTLE_LEVEL) {
      throw new GameError('PROTECTED', `${defender.name} está bajo protección de principiante (Castillo < ${PROTECTION_CASTLE_LEVEL}).`);
    }
    to = kingdomTile(kingdoms.find((k) => k.id === defender.kingdomId));
    targetName = defCity.name;
    targetPlayerId = defender.id;
  }

  const active = await repo.listActiveMarches(attacker.id);
  if (active.own.length >= MARCH_SLOTS) throw new GameError('MARCH_SLOTS', `Solo puedes tener ${MARCH_SLOTS} marchas fuera a la vez.`);

  const sec = arriveAt ? Math.ceil((arriveAt - now) / 1000) : marchTimeSec(sent, tileDistance(from, to), opts.gameSpeed);
  if (!arriveAt) arriveAt = now + sec * 1000;
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  next.troops = subtractTroops(next.troops, sent);
  const march: MarchRecord = {
    id: crypto.randomUUID(),
    playerId: attacker.id,
    cityId: city.id,
    attackerName: attacker.name,
    targetKind: target.kind,
    targetId: target.id,
    targetPlayerId,
    targetName,
    targetX: to.x,
    targetY: to.y,
    originX: from.x,
    originY: from.y,
    targetPhase,
    troops: sent,
    loot: {},
    state: 'outbound',
    departAt: now,
    arriveAt,
    returnAt: arriveAt + (arriveAt - now),
  };
  return {
    city: next,
    march,
    timeSec: sec,
    ledger: [{ requestId: reqId, reason: 'march_start' as const, delta: { troops: sent, march: march.id }, balanceAfter: next.resources }],
  };
}

// ── DTO ─────────────────────────────────────────────────────────────────
export async function warView(repo: GameRepository, playerId: string): Promise<{ marches: MarchDTO[]; incoming: IncomingDTO[] }> {
  const { own, incoming } = await repo.listActiveMarches(playerId);
  return {
    marches: own
      .filter((m) => m.state === 'outbound' || m.state === 'returning')
      .sort((a, b) => a.arriveAt - b.arriveAt)
      .map((m) => ({
        id: m.id,
        targetKind: m.targetKind,
        targetId: m.targetId,
        targetName: m.targetName,
        targetX: m.targetX,
        targetY: m.targetY,
        originX: m.originX,
        originY: m.originY,
        troops: m.troops,
        state: m.state as 'outbound' | 'returning',
        departAt: m.departAt,
        arriveAt: m.arriveAt,
        returnAt: m.returnAt,
        loot: m.loot,
      })),
    incoming: incoming
      .sort((a, b) => a.arriveAt - b.arriveAt)
      .map((m) => ({ id: m.id, attackerName: m.attackerName, arriveAt: m.arriveAt, targetKind: m.targetKind, targetId: m.targetId, targetName: m.targetName })),
  };
}

/** Una ciudad saqueada arde durante este tiempo en el mapa (solo visual). */
const BURN_MS = 10 * 60_000;
/** Batallas recientes que se muestran en el mapa. */
const BATTLE_WINDOW_MS = 15 * 60_000;

/** Dos cifras significativas: el tamaño de un ejército ajeno es aproximado. */
function approx(n: number): number {
  if (n < 100) return n;
  const p = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / p) * p;
}

const BANDIT_COLOR = '#5b4636';
/** Proporción de bajas redondeada a décimas. */
function lossShare(lost: TroopCounts, had: TroopCounts): number {
  const h = totalTroops(had);
  return h > 0 ? Math.round((totalTroops(lost) / h) * 10) / 10 : 0;
}

export async function buildMap(repo: GameRepository, playerId: string, now: number = Date.now()): Promise<MapDTO> {
  const [kingdoms, cities, camps, marches, battles] = await Promise.all([
    repo.listKingdoms(),
    repo.listMapCities(),
    repo.listCamps(),
    repo.listWorldMarches(300),
    repo.listRecentBattles(now - BATTLE_WINDOW_MS, 60),
  ]);
  const byId = new Map(kingdoms.map((k) => [k.id, k]));
  const cityOf = new Map(cities.map((c) => [c.playerId, c]));
  const colorOf = (pid: string) => {
    const c = cityOf.get(pid);
    return (c?.kingdomId ? byId.get(c.kingdomId)?.color : undefined) ?? '#999999';
  };
  const burning = new Map<string, number>();
  for (const b of battles) {
    if (b.data.kind === 'city' && b.data.win && b.defenderId) burning.set(b.defenderId, Math.max(burning.get(b.defenderId) ?? 0, b.at + BURN_MS));
  }

  const worldMarches: WorldMarchDTO[] = marches
    .filter((m) => m.state === 'outbound' || m.state === 'returning')
    .map((m) => {
      const total = totalTroops(m.troops);
      const mix = Object.fromEntries(UNITS_ORDER.map((u) => [u, total > 0 ? Math.round((m.troops[u] / total) * 10) / 10 : 0])) as WorldMarchDTO['mix'];
      const own = m.playerId === playerId;
      return {
        id: m.id,
        ownerId: m.playerId,
        ownerName: m.attackerName,
        color: colorOf(m.playerId),
        isOwn: own,
        againstMe: m.targetPlayerId === playerId,
        targetKind: m.targetKind,
        targetId: m.targetId,
        targetName: m.targetName,
        originX: m.originX,
        originY: m.originY,
        targetX: m.targetX,
        targetY: m.targetY,
        state: m.state as 'outbound' | 'returning',
        departAt: m.departAt,
        arriveAt: m.arriveAt,
        returnAt: m.returnAt,
        size: own ? total : approx(total),
        mix,
        carrying: m.state === 'returning' && LOOT_KEYS.some((k) => (m.loot[k] ?? 0) > 0),
        protected: (cityOf.get(m.playerId)?.castleLevel ?? 0) < PROTECTION_CASTLE_LEVEL,
      };
    });

  const mapBattles: MapBattleDTO[] = battles.map((b) => ({
    id: b.id,
    x: b.x,
    y: b.y,
    at: b.at,
    kind: b.data.kind,
    attackerWon: b.data.win,
    attackerName: b.data.attackerName,
    defenderName: b.data.defenderName,
    involvesMe: b.attackerId === playerId || b.defenderId === playerId,
    marchId: b.marchId,
    attackerColor: colorOf(b.attackerId),
    defenderColor: b.defenderId ? colorOf(b.defenderId) : BANDIT_COLOR,
    attackerLoss: lossShare(b.data.attackerLost, b.data.attackerSent),
    defenderLoss: lossShare(b.data.defenderLost, b.data.defenderTroops),
  }));

  return {
    size: MAP_SIZE,
    cities: cities.map((c) => {
      const k = c.kingdomId ? byId.get(c.kingdomId) : undefined;
      const t = kingdomTile(k);
      const burn = burning.get(c.playerId);
      return {
        playerId: c.playerId,
        name: c.name,
        x: t.x,
        y: t.y,
        power: k?.power ?? 0,
        color: k?.color ?? '#999999',
        protected: c.castleLevel < PROTECTION_CASTLE_LEVEL,
        isOwn: c.playerId === playerId,
        castleLevel: c.castleLevel,
        burningUntil: burn && burn > now ? burn : null,
      };
    }),
    camps: camps.map((c) => ({ id: c.id, name: c.name, level: c.level, x: c.x, y: c.y, respawnAt: c.defeatedUntil })),
    marches: worldMarches,
    battles: mapBattles,
  };
}

export async function listReports(repo: GameRepository, playerId: string): Promise<BattleReportDTO[]> {
  const rows = await repo.listReports(playerId, 30);
  return rows.map((r) => ({ ...r.data, id: r.id, marchId: r.marchId, at: r.at, role: r.attackerId === playerId ? 'attacker' : 'defender' }));
}
