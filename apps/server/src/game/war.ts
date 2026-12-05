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
  BUILDING_TYPES,
  visualTier,
  type MapCityDTO,
  returnLegMs,
  settleResources,
  speedupCost,
  type SpeedupMode,
  siegeLosses,
  siegeRoundMs,
  simulateSiege,
  supportHoldMs,
  type MapSiegeDTO,
  type MarchMission,
  type SiegeArmy,
  type SiegeResult,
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
  type UnitType,
  type VillageDTO,
  ISLANDS,
  TOOL_TYPES,
  TOOLS,
  UNITS as UNIT_DEFS,
  clampAttackTools,
  defenseToolsFor,
  navalNeeds,
  toolsTotal,
  villageGuards,
  villageSlots,
  villageStash,
  villageTribute,
  villageWall,
  villageXp,
  VILLAGE_TRIBUTE_CAP_H,
  type ToolCounts,
} from '@imperium/shared';
import {
  VersionConflictError,
  type CampRecord,
  type GameRepository,
  type KingdomRecord,
  type MarchRecord,
  type MarchTransition,
  type ReportRecord,
  type VillageRecord,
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
    participants: defenderId ? [m.playerId, defenderId] : [m.playerId],
    at: m.arriveAt,
    data: { ...data, kind: m.targetKind, attackerName: m.attackerName, defenderName },
  };
}

// ── Batallas por rondas (campamentos y ciudades) ─────────────────────────
type SiegeKind = 'camp' | 'city' | 'village';

interface SiegePlan {
  kind: SiegeKind;
  targetId: string;
  first: MarchRecord;
  attacks: MarchRecord[];
  supports: MarchRecord[];
  garrison: TroopCounts;
  /** Campamento ocupado (con bandidos) cuando empezó la batalla. */
  occupied: boolean;
  campLevel: number;
  defender: CityState | null;
  village: VillageRecord | null;
  /** Herramientas de defensa que gasta la ciudad atacada. */
  defenseTools: ToolCounts | null;
  result: SiegeResult;
}

type ResearchCache = Map<string, Promise<CityState | null>>;

function cityOfCached(repo: GameRepository, cache: ResearchCache, playerId: string) {
  let p = cache.get(playerId);
  if (!p) {
    p = repo.getCityByPlayer(playerId);
    cache.set(playerId, p);
  }
  return p;
}

/**
 * Calcula la batalla que se libra en un lugar con las marchas que van hacia
 * él: empieza con el primer atacante que llega y se simula ronda a ronda hasta
 * `now`. Devuelve null si todavía no ha llegado ningún atacante.
 */
async function planSiege(
  repo: GameRepository,
  kind: SiegeKind,
  targetId: string,
  marches: MarchRecord[],
  defender: CityState | null,
  camp: CampRecord | null,
  now: number,
  opts: RuleOptions,
  cache: ResearchCache = new Map(),
  village: VillageRecord | null = null,
): Promise<SiegePlan | null> {
  const attacks = marches.filter((m) => m.mission === 'attack').sort((a, b) => a.arriveAt - b.arriveAt);
  const first = attacks[0];
  if (!first || first.arriveAt > now) return null;
  const hold = supportHoldMs(opts.gameSpeed);
  // Refuerzos que siguen esperando en la ciudad cuando empieza (o llegan durante) la batalla.
  const supports = kind === 'city' ? marches.filter((m) => m.mission === 'support' && m.arriveAt + hold >= first.arriveAt) : [];
  const occupied = kind === 'camp' && !!camp && (camp.defeatedUntil === null || camp.defeatedUntil <= first.arriveAt);
  const campLevel = camp?.level ?? 1;
  const garrison =
    kind === 'city'
      ? (defender?.troops ?? emptyTroops())
      : kind === 'village'
        ? villageGuards(village?.level ?? 1, village?.island ?? false)
        : occupied
          ? campTroops(campLevel)
          : emptyTroops();
  const defenseTools = kind === 'city' && defender ? defenseToolsFor(defender.tools) : null;
  const armies: SiegeArmy[] = [];
  for (const m of [...attacks, ...supports]) {
    const c = await cityOfCached(repo, cache, m.playerId);
    armies.push({ id: m.id, side: m.mission === 'attack' ? 'attack' : 'defense', joinAt: m.arriveAt, troops: m.troops, research: c?.research ?? null, tools: m.tools });
  }
  const result = simulateSiege({
    startAt: first.arriveAt,
    roundMs: siegeRoundMs(opts.gameSpeed),
    armies,
    garrison,
    garrisonResearch: defender?.research ?? null,
    wall: kind === 'village' ? villageWall(village?.level ?? 1) : (defender?.buildings.wall.level ?? 0),
    watchtower: defender?.buildings.watchtower.level ?? 0,
    defenseTools,
    until: now,
  });
  return { kind, targetId, first, attacks, supports, garrison, occupied, campLevel, defender, village, defenseTools, result };
}

function sumTroops(list: TroopCounts[]): TroopCounts {
  return list.reduce((a, t) => addTroops(a, t), emptyTroops());
}

function armyNames(list: MarchRecord[]): string {
  const names = [...new Set(list.map((m) => m.attackerName))];
  if (names.length <= 2) return names.join(' y ');
  return `${names[0]} y ${names.length - 1} más`;
}

/** Reparte el botín entre los ejércitos vencedores según su capacidad de carga. */
function splitLoot(pool: Partial<Resources>, caps: number[]): Partial<Resources>[] {
  const total = caps.reduce((a, c) => a + c, 0);
  const taken = takeLoot(pool, total);
  return caps.map((c) => {
    const out: Partial<Resources> = {};
    for (const k of LOOT_KEYS) {
      const v = total > 0 ? Math.floor(((taken[k] ?? 0) * c) / total) : 0;
      if (v > 0) out[k] = v;
    }
    return out;
  });
}

/** Cierra una batalla terminada: bajas, botín, vuelta a casa e informe, en UNA transacción. */
async function settleSiege(repo: GameRepository, plan: SiegePlan, selfId: string, now: number, opts: RuleOptions, out: WarResult) {
  const r = plan.result;
  const endAt = r.endAt!;
  const win = r.winner === 'attack';
  const atts = plan.attacks.filter((m) => r.joined[m.id] !== undefined);
  const sups = plan.supports.filter((m) => r.joined[m.id] !== undefined);
  const lostOf = (m: MarchRecord) => siegeLosses(m.troops, r.alive[m.id] ?? 0);
  const survivorsOf = (m: MarchRecord) => subtractTroops(m.troops, lostOf(m));
  // Los bandidos derrotados no se rinden; una guarnición derrotada se refugia con lo que le queda.
  const garrisonLost = plan.kind === 'camp' && win ? plan.garrison : siegeLosses(plan.garrison, r.alive.garrison ?? 0);

  let pool: Partial<Resources> = {};
  if (win && plan.kind === 'camp' && plan.occupied) pool = campLoot(plan.campLevel);
  if (win && plan.kind === 'city' && plan.defender) pool = cityLootable(plan.defender.resources, plan.defender.buildings.warehouse.level);
  const vil = plan.village;
  if (win && plan.kind === 'village' && vil) {
    // Aldea con dueño: se saquea el tributo pendiente; aldea libre: sus reservas.
    pool = vil.ownerId ? villageTribute(vil.level, vil.island, vil.collectedAt, endAt, opts.gameSpeed) : villageStash(vil.level, vil.island);
  }
  const loots: Partial<Resources>[] = win ? splitLoot(pool, atts.map((m) => carryCapacity(survivorsOf(m)))) : atts.map(() => ({}));
  const lootTotal: Partial<Resources> = {};
  for (const l of loots) for (const k of LOOT_KEYS) if (l[k]) lootTotal[k] = (lootTotal[k] ?? 0) + l[k]!;

  const transitions: MarchTransition[] = [...atts, ...sups].map((m) => {
    const alive = survivorsOf(m);
    const i = atts.indexOf(m);
    return {
      id: m.id,
      from: 'outbound',
      to: totalTroops(alive) > 0 ? 'returning' : 'done',
      troops: alive,
      loot: i >= 0 ? loots[i]! : {},
      departAt: endAt,
      returnAt: endAt + returnLegMs({ ...m, troops: alive }, opts.gameSpeed),
    };
  });

  // Dueño que defiende: el de la ciudad o el de la aldea (si tiene).
  const defenderId = plan.kind === 'city' ? plan.targetId : plan.kind === 'village' ? (vil?.ownerId ?? null) : null;
  const defenderPlayer = defenderId ? await repo.getPlayer(defenderId) : null;
  const defenderName = plan.kind === 'city' ? (defenderPlayer?.name ?? plan.first.targetName) : plan.first.targetName;
  const attackerName = armyNames(atts);
  const participants = [...new Set([...atts.map((m) => m.playerId), ...sups.map((m) => m.playerId), ...(defenderId ? [defenderId] : [])])];
  const rep: ReportRecord = {
    id: crypto.randomUUID(),
    marchId: plan.first.id,
    attackerId: plan.first.playerId,
    defenderId,
    participants,
    at: endAt,
    data: {
      kind: plan.kind,
      attackerName,
      defenderName,
      win,
      attackPower: Math.round(r.attackPeak),
      defensePower: Math.round(r.defensePeak),
      attackerSent: sumTroops(atts.map((m) => m.troops)),
      attackerLost: sumTroops(atts.map(lostOf)),
      defenderTroops: plan.garrison,
      defenderLost: garrisonLost,
      wall: plan.kind === 'village' ? villageWall(vil?.level ?? 1) : (plan.defender?.buildings.wall.level ?? 0),
      watchtower: plan.defender?.buildings.watchtower.level ?? 0,
      loot: lootTotal,
      ...(plan.defenseTools && toolsTotal(plan.defenseTools) > 0 ? { defenseTools: plan.defenseTools } : {}),
      rounds: r.rounds.length,
      breachRound: r.breachRound,
      startAt: plan.first.arriveAt,
      armies: [...atts, ...sups].map((m) => ({
        marchId: m.id,
        playerId: m.playerId,
        name: m.attackerName,
        side: m.mission === 'attack' ? ('attack' as const) : ('defense' as const),
        sent: m.troops,
        lost: lostOf(m),
        loot: atts.includes(m) ? loots[atts.indexOf(m)]! : {},
      })),
    },
  };
  const mine = (id: string) => (id === selfId ? out.completed : undefined);

  let captured = false;
  if (plan.kind === 'village') {
    const lead = await settledCity(repo, plan.first.playerId, now, opts, mine(plan.first.playerId));
    const xp = win ? villageXp(vil!.level, vil!.island) : 0;
    const others = [...new Set(atts.map((m) => m.playerId))].filter((id) => id !== plan.first.playerId);
    let owner = vil!.ownerId;
    if (win) {
      const villages = await repo.listVillages();
      const owned = villages.filter((v) => v.ownerId === plan.first.playerId).length;
      if (owner !== plan.first.playerId && owned < villageSlots(lead.buildings.castle.level)) {
        owner = plan.first.playerId;
        captured = true;
      }
    }
    rep.data.villageCaptured = captured;
    await repo.commitCity({
      city: lead,
      expectedVersion: lead.version,
      ledger: [],
      xpDelta: xp,
      effects: {
        extraTransitions: transitions,
        reports: [rep],
        ...(xp ? { xpGrants: others.map((playerId) => ({ playerId, xp })) } : {}),
        // Ganar reinicia el tributo (se lo llevan los atacantes) y, si hay hueco, cambia el dueño.
        ...(win ? { villageCapture: { id: vil!.id, expectedOwner: vil!.ownerId, owner, at: endAt } } : {}),
      },
    });
  } else if (plan.kind === 'camp') {
    // Se confirma en la ciudad del primer atacante; los demás reciben su experiencia en la misma transacción.
    const lead = await settledCity(repo, plan.first.playerId, now, opts, mine(plan.first.playerId));
    const xp = win && plan.occupied ? campXp(plan.campLevel) : 0;
    const others = [...new Set(atts.map((m) => m.playerId))].filter((id) => id !== plan.first.playerId);
    await repo.commitCity({
      city: lead,
      expectedVersion: lead.version,
      ledger: [],
      xpDelta: xp,
      effects: {
        extraTransitions: transitions,
        reports: [rep],
        ...(xp ? { xpGrants: others.map((playerId) => ({ playerId, xp })) } : {}),
        ...(win && plan.occupied ? { campDefeat: { id: plan.targetId, until: endAt + campRespawnMs(opts.gameSpeed), at: plan.first.arriveAt } } : {}),
      },
    });
  } else {
    const def = plan.defender!;
    const next: CityState = { ...def, resources: { ...def.resources }, troops: subtractTroops(def.troops, garrisonLost), tools: { ...def.tools } };
    // Las herramientas de defensa se gastan en la batalla, se gane o se pierda.
    for (const k of TOOL_TYPES) next.tools[k] = Math.max(0, next.tools[k] - (plan.defenseTools?.[k] ?? 0));
    for (const k of LOOT_KEYS) next.resources[k] -= lootTotal[k] ?? 0;
    const negLoot: Partial<Resources> = {};
    for (const k of LOOT_KEYS) if (lootTotal[k]) negLoot[k] = -lootTotal[k]!;
    await repo.commitCity({
      city: next,
      expectedVersion: def.version,
      ledger: [{ requestId: null, reason: 'raid_loss', delta: { ...negLoot, troops: garrisonLost, march: plan.first.id, ...(plan.defenseTools ? { tools: plan.defenseTools } : {}) }, balanceAfter: next.resources }],
      xpDelta: 0,
      effects: { extraTransitions: transitions, reports: [rep] },
    });
  }

  for (const id of participants) out.touched.add(id);
  const target = plan.first.targetName;
  for (const id of new Set(atts.map((m) => m.playerId))) mine(id)?.push({ kind: 'battle', role: 'attacker', win, target, opponent: defenderName });
  if (plan.kind === 'city') mine(plan.targetId)?.push({ kind: 'battle', role: 'defender', win, target, opponent: attackerName });
  if (plan.kind === 'village') {
    if (captured) mine(plan.first.playerId)?.push({ kind: 'village', target: vil!.name, captured: true });
    if (captured && vil!.ownerId) mine(vil!.ownerId)?.push({ kind: 'village', target: vil!.name, captured: false, lost: true });
  }
  for (const id of new Set(sups.map((m) => m.playerId))) {
    if (id !== plan.targetId) mine(id)?.push({ kind: 'battle', role: 'defender', win, target, opponent: attackerName, support: true });
  }
}

/** Un refuerzo que esperó sin que llegara ninguna batalla vuelve a casa. */
async function releaseSupport(repo: GameRepository, m: MarchRecord, selfId: string, now: number, opts: RuleOptions, out: WarResult) {
  const city = await settledCity(repo, m.playerId, now, opts, m.playerId === selfId ? out.completed : undefined);
  const leaveAt = m.arriveAt + supportHoldMs(opts.gameSpeed);
  await repo.commitCity({
    city,
    expectedVersion: city.version,
    ledger: [],
    xpDelta: 0,
    effects: { marchTransition: { id: m.id, from: 'outbound', to: 'returning', troops: m.troops, loot: {}, departAt: leaveAt, returnAt: leaveAt + returnLegMs(m, opts.gameSpeed) } },
  });
  out.touched.add(m.playerId);
}

/**
 * Resuelve lo que esté vencido en un campamento o una ciudad: emboscadas a
 * quienes iban hacia allí, refuerzos que se cansaron de esperar y la batalla,
 * si ya terminó. Devuelve true si cambió algo.
 */
async function resolveTarget(repo: GameRepository, kind: SiegeKind, targetId: string, selfId: string, now: number, opts: RuleOptions, out: WarResult): Promise<boolean> {
  let marches = await repo.listTargetMarches(kind, targetId);
  let changed = false;
  for (const m of marches) {
    if (m.arriveAt > now) continue;
    const after = await settleIntercepts(repo, m, m.arriveAt, selfId, now, opts, out);
    if (after !== m) changed = true;
  }
  if (changed) marches = await repo.listTargetMarches(kind, targetId);

  const hold = supportHoldMs(opts.gameSpeed);
  const firstAttack = marches.filter((m) => m.mission === 'attack').sort((a, b) => a.arriveAt - b.arriveAt)[0];
  const expired = marches.filter((m) => m.mission === 'support' && m.arriveAt + hold <= now && (!firstAttack || m.arriveAt + hold < firstAttack.arriveAt));
  for (const m of expired) await releaseSupport(repo, m, selfId, now, opts, out);
  if (expired.length) return true;
  if (!firstAttack || firstAttack.arriveAt > now) return changed;

  const mine = (id: string) => (id === selfId ? out.completed : undefined);
  const defender = kind === 'city' ? await settledCity(repo, targetId, now, opts, mine(targetId)) : null;
  const camp = kind === 'camp' ? await repo.getCamp(targetId) : null;
  const village = kind === 'village' ? await repo.getVillage(targetId) : null;
  const plan = await planSiege(repo, kind, targetId, marches, defender, camp, now, opts, new Map(), village);
  if (!plan || !plan.result.winner || plan.result.endAt! > now) return changed;
  await settleSiege(repo, plan, selfId, now, opts, out);
  return true;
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
  // Si el objetivo terminó su tramo antes de que llegaras (p. ej. con un acelerador), ya no está en el camino.
  const gone = !tm || tm.state !== i.targetPhase || (tm.state === 'outbound' ? tm.arriveAt : tm.returnAt) < i.arriveAt;
  if (gone) {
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

/**
 * Cierra, en orden cronológico, todo lo vencido que afecta al jugador: sus
 * regresos, sus emboscadas y las batallas en las que participa (como atacante,
 * refuerzo o defensor) que ya terminaron. Las que siguen en curso se dejan.
 */
export async function processWar(repo: GameRepository, playerId: string, now: number, opts: RuleOptions): Promise<WarResult> {
  const out: WarResult = { completed: [], touched: new Set() };
  for (let attempt = 0; attempt < 4; attempt++) {
    const due = await repo.listDueMarches(playerId, now);
    if (due.length === 0) return out;
    const at = (m: MarchRecord) => (m.state === 'outbound' ? m.arriveAt : m.returnAt);
    due.sort((a, b) => at(a) - at(b));
    let progressed = false;
    const seen = new Set<string>();
    try {
      for (const m of due) {
        if (m.state === 'returning') {
          await resolveReturn(repo, m, playerId, now, opts, out);
          progressed = true;
        } else if (m.state === 'outbound') {
          if (m.targetKind === 'march') {
            await resolveIntercept(repo, m, playerId, now, opts, out);
            progressed = true;
            continue;
          }
          const key = `${m.targetKind}:${m.targetId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (await resolveTarget(repo, m.targetKind, m.targetId, playerId, now, opts, out)) progressed = true;
        }
      }
    } catch (e) {
      if (!(e instanceof VersionConflictError)) throw e;
      // Otra petición resolvió algo a la vez: se vuelve a leer y se sigue.
      progressed = true;
    }
    // Nada más que cerrar (solo batallas en curso): listo.
    if (!progressed) return out;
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
  mission: MarchMission = 'attack',
  toolsIn: unknown = null,
) {
  const sent = emptyTroops();
  for (const u of UNIT_TYPES) sent[u] = Math.max(0, Math.floor(troops[u] ?? 0));
  if (totalTroops(sent) <= 0) throw new GameError('NO_TROOPS', 'Elige al menos una tropa.');
  for (const u of UNIT_TYPES) {
    if (sent[u] > city.troops[u]) throw new GameError('NOT_ENOUGH_TROOPS', `No tienes tantos ${UNITS[u].plural.toLowerCase()} en casa.`);
  }

  if (mission === 'support' && target.kind !== 'city') throw new GameError('BAD_MISSION', 'Solo se pueden enviar refuerzos a la ciudad de otro jugador.');
  // Herramientas de asalto: solo en ataques a ciudades, aldeas o campamentos, y sin pasar de lo que hay en el almacén.
  const tools = clampAttackTools(toolsIn);
  if (toolsTotal(tools) > 0) {
    if (mission !== 'attack' || target.kind === 'march') throw new GameError('BAD_TOOLS', 'Las herramientas de asedio solo sirven para atacar un lugar.');
    for (const k of TOOL_TYPES) {
      if (tools[k] > city.tools[k]) throw new GameError('NOT_ENOUGH_TOOLS', `No tienes tantas unidades de ${TOOLS[k].name.toLowerCase()}.`);
    }
  }
  const naval = navalNeeds(sent);
  // Con la ciudad bajo asedio, nadie sale por la puerta.
  const active = await repo.listActiveMarches(attacker.id);
  if (active.incoming.some((m) => m.mission === 'attack' && m.targetKind === 'city' && m.arriveAt <= now)) {
    throw new GameError('UNDER_SIEGE', 'Tu ciudad está bajo asedio: las tropas no pueden salir hasta que termine la batalla.');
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
  } else if (target.kind === 'village') {
    const v = await repo.getVillage(target.id);
    if (!v) throw new GameError('NO_TARGET', 'Esa aldea no existe.');
    if (v.ownerId === attacker.id) throw new GameError('SELF', 'Esa aldea ya es tuya.');
    to = { x: v.x, y: v.y };
    targetName = `${v.name} (Nv. ${v.level})`;
    targetPlayerId = v.ownerId;
    if (v.island) {
      if (naval.ships === 0) throw new GameError('NEED_SHIPS', 'Esa aldea está en una isla: necesitas barcos del Puerto para llegar.');
      if (naval.seats > naval.capacity) {
        throw new GameError('NEED_SHIPS', `Tus barcos llevan ${naval.capacity} plazas y el ejército necesita ${naval.seats}. Añade barcos de transporte.`);
      }
    }
  } else {
    if (target.id === attacker.id) {
      throw new GameError('SELF', mission === 'support' ? 'Tus tropas ya defienden tu ciudad.' : 'No puedes atacar tu propia ciudad.');
    }
    const defender = await repo.getPlayer(target.id);
    const defCity = defender ? await repo.getCityByPlayer(defender.id) : null;
    if (!defender || !defCity) throw new GameError('NO_TARGET', 'Esa ciudad no existe.');
    // Reforzar a un principiante está permitido: solo se le protege de los ataques.
    if (mission === 'attack' && defCity.buildings.castle.level < PROTECTION_CASTLE_LEVEL) {
      throw new GameError('PROTECTED', `${defender.name} está bajo protección de principiante (Castillo < ${PROTECTION_CASTLE_LEVEL}).`);
    }
    to = kingdomTile(kingdoms.find((k) => k.id === defender.kingdomId));
    targetName = defCity.name;
    targetPlayerId = defender.id;
  }

  const toIsland = target.kind === 'village' && ISLANDS.some((i) => Math.hypot(i.x - to.x, i.y - to.y) <= i.r);
  if (naval.ships > 0 && !toIsland) throw new GameError('SHIPS_AT_SEA', 'Los barcos solo pueden navegar hasta las aldeas de las islas.');
  if (active.own.length >= MARCH_SLOTS) throw new GameError('MARCH_SLOTS', `Solo puedes tener ${MARCH_SLOTS} marchas fuera a la vez.`);

  // Por mar manda la velocidad de los barcos (las tropas van a bordo).
  const pace = toIsland ? onlyShips(sent) : sent;
  const sec = arriveAt ? Math.ceil((arriveAt - now) / 1000) : marchTimeSec(pace, tileDistance(from, to), opts.gameSpeed);
  if (!arriveAt) arriveAt = now + sec * 1000;
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  next.troops = subtractTroops(next.troops, sent);
  next.tools = { ...next.tools };
  for (const k of TOOL_TYPES) next.tools[k] -= tools[k];
  const march: MarchRecord = {
    id: crypto.randomUUID(),
    playerId: attacker.id,
    cityId: city.id,
    attackerName: attacker.name,
    targetKind: target.kind,
    mission,
    targetId: target.id,
    targetPlayerId,
    targetName,
    targetX: to.x,
    targetY: to.y,
    originX: from.x,
    originY: from.y,
    targetPhase,
    troops: sent,
    tools: toolsTotal(tools) > 0 ? tools : {},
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
    ledger: [{ requestId: reqId, reason: 'march_start' as const, delta: { troops: sent, march: march.id, ...(toolsTotal(tools) > 0 ? { tools } : {}) }, balanceAfter: next.resources }],
  };
}

function onlyShips(t: TroopCounts): TroopCounts {
  const out = emptyTroops();
  for (const u of UNIT_TYPES) if (UNIT_DEFS[u].naval) out[u] = t[u];
  return out;
}

// ── Aceleradores ───────────────────────────────────────────────────────
/**
 * Acelera lo que le queda a una marcha propia (ida o vuelta) pagando gemas.
 * Recalcula sus horarios para que siga por el mismo punto del camino: solo
 * cambia el futuro, nunca lo que ya pasó (batallas y emboscadas siguen siendo
 * causales).
 */
export async function speedupMarch(repo: GameRepository, city: CityState, player: { id: string; gems: number }, marchId: string, mode: SpeedupMode, reqId: string, now: number, opts: RuleOptions) {
  const m = await repo.getMarch(marchId);
  if (!m || m.playerId !== player.id || (m.state !== 'outbound' && m.state !== 'returning')) throw new GameError('NO_MARCH', 'Ese ejército no es tuyo o ya no está en camino.');
  if (m.state === 'outbound' && m.targetKind === 'march') {
    throw new GameError('NO_SPEEDUP', 'Una emboscada no se puede acelerar: el punto de encuentro ya está calculado.');
  }
  const back = m.state === 'returning';
  const end = back ? m.returnAt : m.arriveAt;
  if (end <= now) throw new GameError('ALREADY_THERE', back ? 'Ese ejército ya está en casa.' : 'Ese ejército ya ha llegado: está combatiendo.');
  const { gems, saveMs } = speedupCost(end - now, mode, opts.gameSpeed);
  if (player.gems < gems) throw new GameError('NO_GEMS', `Necesitas ${gems} gemas.`);
  const newEnd = end - saveMs;
  // Mismo punto del camino ahora; el resto del tramo se recorre más rápido.
  const t0 = back ? Math.max(m.departAt, m.arriveAt) : m.departAt;
  const p = Math.min(0.999, Math.max(0, (now - t0) / Math.max(1, end - t0)));
  const leg = (newEnd - now) / (1 - p);
  const departAt = Math.round(newEnd - leg);
  const tr: MarchTransition = back
    ? { id: m.id, from: 'returning', to: 'returning', troops: m.troops, loot: m.loot, departAt, returnAt: newEnd }
    : { id: m.id, from: 'outbound', to: 'outbound', troops: m.troops, loot: m.loot, departAt, arriveAt: newEnd, returnAt: newEnd + returnLegMs(m, opts.gameSpeed) };
  return {
    gems,
    transition: tr,
    ledger: [{ requestId: reqId, reason: 'speedup' as const, delta: { march: m.id, gems: -gems }, balanceAfter: city.resources }],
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
        mission: m.mission,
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
      .map((m) => ({ id: m.id, mission: m.mission, attackerName: m.attackerName, arriveAt: m.arriveAt, targetKind: m.targetKind, targetId: m.targetId, targetName: m.targetName })),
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

export async function buildMap(repo: GameRepository, playerId: string, now: number, opts: RuleOptions): Promise<MapDTO> {
  const [kingdoms, cities, camps, marches, battles, villages] = await Promise.all([
    repo.listKingdoms(),
    repo.listMapCities(),
    repo.listCamps(),
    repo.listWorldMarches(300),
    repo.listRecentBattles(now - BATTLE_WINDOW_MS, 60),
    repo.listVillages(),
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
      const mix = Object.fromEntries(UNITS_ORDER.map((u) => [u, total > 0 && m.troops[u] > 0 ? Math.max(0.1, Math.round((m.troops[u] / total) * 10) / 10) : 0])) as WorldMarchDTO['mix'];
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
        mission: m.mission,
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
    involvesMe: b.attackerId === playerId || b.defenderId === playerId || b.participants.includes(playerId),
    marchId: b.marchId,
    attackerColor: colorOf(b.attackerId),
    defenderColor: b.defenderId ? colorOf(b.defenderId) : BANDIT_COLOR,
    attackerLoss: lossShare(b.data.attackerLost, b.data.attackerSent),
    defenderLoss: lossShare(b.data.defenderLost, b.data.defenderTroops),
    ...(b.data.armies
      ? {
          armies: b.data.armies.map((a) => ({ marchId: a.marchId, side: a.side, loss: lossShare(a.lost, a.sent) })),
          rounds: b.data.rounds,
          startAt: b.data.startAt,
          breachRound: b.data.breachRound ?? null,
        }
      : {}),
  }));

  // Batallas en curso: se simulan ronda a ronda con lo que ha llegado hasta ahora.
  const sieges: MapSiegeDTO[] = [];
  const groups = new Map<string, MarchRecord[]>();
  for (const m of marches) {
    if (m.state !== 'outbound' || m.targetKind === 'march') continue;
    const key = `${m.targetKind}:${m.targetId}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const cache: ResearchCache = new Map();
  const r2 = (v: number) => Math.round(v * 100) / 100;
  for (const list of groups.values()) {
    const kind = list[0]!.targetKind as SiegeKind;
    const targetId = list[0]!.targetId;
    if (!list.some((m) => m.mission === 'attack' && m.arriveAt <= now)) continue;
    const defender = kind === 'city' ? await cityOfCached(repo, cache, targetId) : null;
    const camp = kind === 'camp' ? (camps.find((c) => c.id === targetId) ?? null) : null;
    const village = kind === 'village' ? (villages.find((v) => v.id === targetId) ?? null) : null;
    const plan = await planSiege(repo, kind, targetId, list, defender, camp, now, opts, cache, village);
    if (!plan) continue;
    const r = plan.result;
    const fought = [...plan.attacks, ...plan.supports].filter((m) => r.joined[m.id] !== undefined);
    sieges.push({
      id: plan.first.id,
      targetKind: kind,
      targetId,
      x: plan.first.targetX,
      y: plan.first.targetY,
      name: plan.first.targetName,
      defenderName: kind === 'city' ? (cityOf.get(targetId)?.name ?? plan.first.targetName) : kind === 'village' ? 'Milicia de la aldea' : 'Bandidos',
      defenderColor: kind === 'city' ? colorOf(targetId) : kind === 'village' && village?.ownerId ? colorOf(village.ownerId) : BANDIT_COLOR,
      startAt: plan.first.arriveAt,
      roundMs: siegeRoundMs(opts.gameSpeed),
      maxRounds: r.maxRounds,
      rounds: r.rounds.map((x) => ({ at: x.at, attack: r2(x.attack / Math.max(1, r.attackPeak)), defense: r2(x.defense / Math.max(1, r.defensePeak)) })),
      armies: fought.map((m) => {
        const total = totalTroops(m.troops);
        const own = m.playerId === playerId;
        return {
          marchId: m.id,
          ownerName: m.attackerName,
          color: colorOf(m.playerId),
          isOwn: own,
          side: m.mission === 'attack' ? ('attack' as const) : ('defense' as const),
          size: own ? total : approx(total),
          mix: Object.fromEntries(UNITS_ORDER.map((u) => [u, total > 0 && m.troops[u] > 0 ? Math.max(0.1, Math.round((m.troops[u] / total) * 10) / 10) : 0])) as Record<UnitType, number>,
          alive: r2(r.alive[m.id] ?? 0),
          joinedRound: r.joined[m.id]!,
        };
      }),
      garrisonAlive: r2(r.alive.garrison ?? 1),
      fortAlive: r2(r.alive.fort ?? 1),
      breachRound: r.breachRound,
      winner: r.winner,
      endAt: r.endAt,
      involvesMe: targetId === playerId || village?.ownerId === playerId || fought.some((m) => m.playerId === playerId),
    });
  }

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
        look: Object.fromEntries(BUILDING_TYPES.map((t) => [t, visualTier(c.levels[t] ?? 0)])) as MapCityDTO['look'],
        burningUntil: burn && burn > now ? burn : null,
      };
    }),
    camps: camps.map((c) => ({ id: c.id, name: c.name, level: c.level, x: c.x, y: c.y, respawnAt: c.defeatedUntil })),
    villages: villages.map((v): VillageDTO => {
      const own = v.ownerId === playerId;
      const owner = v.ownerId ? cityOf.get(v.ownerId) : undefined;
      return {
        id: v.id,
        name: v.name,
        level: v.level,
        x: v.x,
        y: v.y,
        island: v.island,
        ownerId: v.ownerId,
        ownerName: owner?.name ?? null,
        color: v.ownerId ? colorOf(v.ownerId) : null,
        isOwn: own,
        ...(own ? { tribute: villageTribute(v.level, v.island, v.collectedAt, now, opts.gameSpeed), fullAt: v.collectedAt + (VILLAGE_TRIBUTE_CAP_H * 3_600_000) / opts.gameSpeed } : {}),
      };
    }),
    marches: worldMarches,
    battles: mapBattles,
    sieges,
  };
}

export async function listReports(repo: GameRepository, playerId: string): Promise<BattleReportDTO[]> {
  const rows = await repo.listReports(playerId, 30);
  return rows.map((r) => {
    const mine = r.data.armies?.find((a) => a.playerId === playerId);
    const role = r.attackerId === playerId || mine?.side === 'attack' ? 'attacker' : 'defender';
    return { ...r.data, id: r.id, marchId: r.marchId, at: r.at, role };
  });
}

// ── Aldeas: recoger tributo ───────────────────────────────────────────
/** Recoge el tributo de todas tus aldeas (hasta llenar el almacén). */
export async function collectVillages(repo: GameRepository, city: CityState, reqId: string, now: number, opts: RuleOptions) {
  const mine = (await repo.listVillages()).filter((v) => v.ownerId === city.playerId);
  if (mine.length === 0) throw new GameError('NO_VILLAGES', 'Todavía no tienes aldeas. Conquista una desde el mapa.');
  const next = settleResources(structuredClone(city), now, opts.gameSpeed);
  const cap = storageCapacity(next);
  const gained: Partial<Resources> = {};
  for (const v of mine) {
    const t = villageTribute(v.level, v.island, v.collectedAt, now, opts.gameSpeed);
    for (const k of LOOT_KEYS) {
      const take = Math.min(t[k] ?? 0, Math.max(0, Math.floor(cap - next.resources[k])));
      if (take > 0) {
        next.resources[k] += take;
        gained[k] = (gained[k] ?? 0) + take;
      }
    }
  }
  if (!LOOT_KEYS.some((k) => (gained[k] ?? 0) > 0)) throw new GameError('NOTHING_TO_COLLECT', 'Tus aldeas aún no han reunido tributo (o tu almacén está lleno).');
  return {
    city: next,
    gained,
    ledger: [{ requestId: reqId, reason: 'village_tribute' as const, delta: { ...gained, villages: mine.map((v) => v.id) }, balanceAfter: next.resources }],
    effects: { villageCollect: mine.map((v) => ({ id: v.id, expectedCollectedAt: v.collectedAt, at: now })) },
  };
}
