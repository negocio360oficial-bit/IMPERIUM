import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { emptyTroops } from '@imperium/shared';
import { MemoryRepository } from '../persistence/memoryRepository.js';
import { BOT_KINGDOMS, seasonEvents } from '../world/worldData.js';
import { AccountExistsError, handleGameRequest, type EdgeDeps } from './handler.js';

async function setup() {
  const accounts = new Set<string>();
  const repo = new MemoryRepository();
  await repo.upsertBotKingdoms(BOT_KINGDOMS);
  await repo.insertEvents(seasonEvents(Date.now()));
  let clock = Date.now();
  const deps: EdgeDeps = {
    repo,
    gameSpeed: 1,
    starter: 'demo',
    allowedOrigins: ['http://localhost:5173'],
    now: () => clock,
    createAccount: async (email) => {
      if (accounts.has(email)) throw new AccountExistsError();
      accounts.add(email);
    },
    verify: async (t) => {
      if (!t.startsWith('user:')) throw new Error('bad');
      return { userId: t.slice(5), suggestedName: 'Lord Prueba' };
    },
  };
  const call = async (token: string, body: unknown, origin = 'http://localhost:5173') => {
    const res = await handleGameRequest(
      new Request('http://x/game', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, origin, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      deps,
    );
    return { status: res.status, body: (await res.json()) as any, headers: res.headers };
  };
  return { repo, call, accounts, advance: (ms: number) => (clock += ms) };
}

test('bootstrap crea jugador y ciudad', async () => {
  const { call } = await setup();
  const uid = randomUUID();
  const r = await call(`user:${uid}`, { action: 'bootstrap' });
  assert.equal(r.status, 200);
  assert.equal(r.body.player.name, 'Lord Prueba');
  assert.equal(r.body.city.buildings.castle.level, 22);
  assert.ok(r.body.world.kingdoms.length >= 8);
  assert.equal(r.headers.get('access-control-allow-origin'), 'http://localhost:5173');
});

test('rechaza sin sesión y orígenes no permitidos', async () => {
  const { call } = await setup();
  assert.equal((await call('nope', { action: 'bootstrap' })).status, 401);
  assert.equal((await call(`user:${randomUUID()}`, { action: 'bootstrap' }, 'https://evil.example')).status, 403);
});

test('mejora, idempotencia y finalización', async () => {
  const { call, advance } = await setup();
  const t = `user:${randomUUID()}`;
  await call(t, { action: 'bootstrap' });
  const reqId = randomUUID();
  const a = await call(t, { action: 'upgrade', reqId, building: 'farm' });
  assert.equal(a.status, 200);
  const food = a.body.city.resources.food;
  assert.ok(a.body.city.buildings.farm.construction);
  const b = await call(t, { action: 'upgrade', reqId, building: 'farm' });
  assert.equal(b.status, 200, 'reenvío idempotente');
  assert.equal(b.body.city.resources.food >= food - 1, true, 'no se cobra dos veces');
  const c = await call(t, { action: 'upgrade', reqId: randomUUID(), building: 'farm' });
  assert.equal(c.body.code, 'ALREADY_UPGRADING');
  advance(10 * 24 * 3600 * 1000);
  const d = await call(t, { action: 'sync' });
  assert.equal(d.body.city.buildings.farm.level, 18);
  assert.deepEqual(d.body.completed, [{ kind: 'building', building: 'farm', level: 18 }]);
});

test('valida requisitos y entradas', async () => {
  const { call } = await setup();
  const t = `user:${randomUUID()}`;
  await call(t, { action: 'bootstrap' });
  assert.equal((await call(t, { action: 'upgrade', reqId: randomUUID(), building: 'castle' })).body.code, 'REQUIREMENT');
  assert.equal((await call(t, { action: 'upgrade', reqId: 'x', building: 'farm' })).status, 400);
  assert.equal((await call(t, { action: 'upgrade', reqId: randomUUID(), building: 'hack' })).status, 400);
});

test('chat con limpieza y límite de frecuencia', async () => {
  const { call } = await setup();
  const t = `user:${randomUUID()}`;
  await call(t, { action: 'bootstrap' });
  const m = await call(t, { action: 'chat', reqId: randomUUID(), channel: 'world', text: 'Hola‮  mundo' });
  assert.equal(m.body.message.text, 'Hola mundo');
  for (let i = 0; i < 4; i++) await call(t, { action: 'chat', reqId: randomUUID(), channel: 'world', text: 'x' });
  const lim = await call(t, { action: 'chat', reqId: randomUUID(), channel: 'world', text: 'x' });
  assert.equal(lim.status, 429);
  const ally = await call(t, { action: 'chat', reqId: randomUUID(), channel: 'alliance', text: 'x' });
  assert.equal(ally.body.code, 'NO_ALLIANCE');
});

test('registro con usuario: sin sesión, valida datos y rechaza duplicados', async () => {
  const { call, accounts } = await setup();
  const ok = await call('', { action: 'register', username: 'Aldric_7', password: 'segura1234' });
  assert.equal(ok.status, 200);
  assert.ok(accounts.has('aldric_7@jugadores.imperium.game'));
  const dup = await call('', { action: 'register', username: 'ALDRIC_7', password: 'otraclave99' });
  assert.equal(dup.status, 409);
  const bad = await call('', { action: 'register', username: 'a b', password: '123' });
  assert.equal(bad.status, 400);
  // El resto de acciones sigue exigiendo sesión.
  const noAuth = await call('', { action: 'sync' });
  assert.equal(noAuth.status, 401);
});

test('recolección: acumula con el tiempo, con tope, e idempotente', async () => {
  const { call, advance } = await setup();
  const u = `user:${randomUUID()}`;
  const boot = await call(u, { action: 'bootstrap' });
  const food0 = boot.body.city.resources.food;
  // Recién creada no hay nada que recoger
  const empty = await call(u, { action: 'collect', reqId: randomUUID() });
  assert.equal(empty.status, 422);
  assert.equal(empty.body.code, 'NOTHING_TO_COLLECT');
  // 10 horas: la granja (nivel 17 en demo) solo acumula 4 h
  advance(10 * 3_600_000);
  const reqId = randomUUID();
  const r = await call(u, { action: 'collect', reqId, building: 'farm' });
  assert.equal(r.status, 200);
  const perHour = r.body.city.harvestPerHour.food;
  assert.ok(r.body.gained.food > 0);
  assert.ok(r.body.gained.food <= perHour * 4 + 1, 'respeta el tope de 4 h');
  // Repetir la misma petición no vuelve a sumar
  const again = await call(u, { action: 'collect', reqId, building: 'farm' });
  assert.equal(again.status, 200);
  assert.equal(again.body.city.resources.food, r.body.city.resources.food - 0);
  // (el ejército del perfil demo consume comida mientras tanto)
  assert.ok(food0 > 0);
  // Ya recogida: nada pendiente en la granja
  const none = await call(u, { action: 'collect', reqId: randomUUID(), building: 'farm' });
  assert.equal(none.body.code, 'NOTHING_TO_COLLECT');
});

test('misiones: en orden, solo cumplidas y una sola vez', async () => {
  const { call } = await setup();
  const u = `user:${randomUUID()}`;
  await call(u, { action: 'bootstrap' });
  // En el perfil demo la cantera ya está construida → q01 cumplida
  const locked = await call(u, { action: 'claimQuest', reqId: randomUUID(), questId: 'q03_farm2' });
  assert.equal(locked.body.code, 'QUEST_LOCKED');
  const ok = await call(u, { action: 'claimQuest', reqId: randomUUID(), questId: 'q01_quarry' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.player.questsClaimed, ['q01_quarry']);
  assert.equal(ok.body.gained.wood, 300);
  const twice = await call(u, { action: 'claimQuest', reqId: randomUUID(), questId: 'q01_quarry' });
  assert.equal(twice.body.code, 'ALREADY_CLAIMED');
});

test('investigación: una a la vez, idempotente y con efecto al terminar', async () => {
  const { call, advance } = await setup();
  const tok = `user:${randomUUID()}`;
  const boot = await call(tok, { action: 'bootstrap' });
  const before = boot.body.city;
  const harvestBefore = before.harvestPerHour.food;
  const reqId = randomUUID();
  const r = await call(tok, { action: 'research', reqId, tech: 'agriculture' });
  assert.equal(r.status, 200);
  assert.equal(r.body.city.researchJob.tech, 'agriculture');
  assert.ok(r.body.city.resources.wood < before.resources.wood);
  const again = await call(tok, { action: 'research', reqId, tech: 'agriculture' });
  assert.equal(again.status, 200);
  assert.equal(again.body.city.resources.wood, r.body.city.resources.wood);
  const busy = await call(tok, { action: 'research', reqId: randomUUID(), tech: 'masonry' });
  assert.equal(busy.body.code, 'RESEARCH_BUSY');
  advance((r.body.city.researchJob.endsAt - r.body.serverTime) + 1000);
  const done = await call(tok, { action: 'sync' });
  assert.equal(done.body.city.researchJob, null);
  assert.equal(done.body.city.research.agriculture, before.research.agriculture + 1);
  assert.ok(done.body.city.harvestPerHour.food > harvestBefore);
  assert.ok(done.body.completed.some((c: any) => c.kind === 'research' && c.tech === 'agriculture'));
});

test('entrenamiento: cola secuencial, coste, tropas y consumo de comida', async () => {
  const { call, advance } = await setup();
  const tok = `user:${randomUUID()}`;
  const boot = await call(tok, { action: 'bootstrap' });
  const c0 = boot.body.city;
  const a = await call(tok, { action: 'train', reqId: randomUUID(), unit: 'spearman', count: 10 });
  assert.equal(a.status, 200);
  assert.equal(a.body.city.resources.iron, c0.resources.iron - 200);
  const b = await call(tok, { action: 'train', reqId: randomUUID(), unit: 'cavalry', count: 5 });
  assert.equal(b.body.city.training.length, 2);
  assert.equal(b.body.city.training[1].startedAt, b.body.city.training[0].endsAt);
  const full = await call(tok, { action: 'train', reqId: randomUUID(), unit: 'archer', count: 5 });
  assert.equal(full.body.code, 'QUEUE_FULL');
  const bad = await call(tok, { action: 'train', reqId: randomUUID(), unit: 'spearman', count: 0 });
  assert.equal(bad.status, 400);
  advance(b.body.city.training[1].endsAt - b.body.serverTime + 1000);
  const done = await call(tok, { action: 'sync' });
  assert.equal(done.body.city.troops.spearman, c0.troops.spearman + 10);
  assert.equal(done.body.city.troops.cavalry, c0.troops.cavalry + 5);
  assert.equal(done.body.city.training.length, 0);
  assert.ok(done.body.city.upkeepPerHour > c0.upkeepPerHour);
  assert.equal(done.body.city.ratesPerHour.food, 40 - done.body.city.upkeepPerHour);
  assert.ok(done.body.city.defense.troops > c0.defense.troops);
  assert.ok(done.body.player.power > boot.body.player.power);
});

test('jugador nuevo: sin cuartel ni academia no puede entrenar ni investigar', async () => {
  const { call } = await setupFresh();
  const tok = `user:${randomUUID()}`;
  await call(tok, { action: 'bootstrap' });
  assert.equal((await call(tok, { action: 'train', reqId: randomUUID(), unit: 'spearman', count: 1 })).body.code, 'NO_BARRACKS');
  assert.equal((await call(tok, { action: 'research', reqId: randomUUID(), tech: 'agriculture' })).body.code, 'NO_ACADEMY');
});

async function setupFresh() {
  const repo = new MemoryRepository();
  const deps: EdgeDeps = {
    repo,
    gameSpeed: 1,
    starter: 'fresh',
    allowedOrigins: [],
    createAccount: async () => {},
    verify: async (t) => ({ userId: t.slice(5), suggestedName: null }),
  };
  const call = async (token: string, body: unknown) => {
    const res = await handleGameRequest(
      new Request('http://x/game', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
      deps,
    );
    return { status: res.status, body: (await res.json()) as any };
  };
  return { call };
}

// ── Fase 3: mapa, marchas y combate ─────────────────────────────────────
test('marcha a un campamento: idempotente, batalla, informe, botín y regreso', async () => {
  const { call, advance } = await setup();
  const t = `user:${randomUUID()}`;
  const boot = await call(t, { action: 'bootstrap' });
  assert.ok(boot.body.map.camps.length > 10, 'el mapa trae campamentos');
  const camp = boot.body.map.camps.find((c: any) => c.level === 1);
  const cav = boot.body.city.troops.cavalry;

  const reqId = randomUUID();
  const send = { action: 'march', reqId, targetKind: 'camp', targetId: camp.id, troops: { ...emptyTroops(), spearman: 0, archer: 0, cavalry: 200 } };
  const a = await call(t, send);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const b = await call(t, send);
  assert.equal(b.status, 200);
  assert.equal(b.body.city.marches.length, 1, 'reenvío idempotente: una sola marcha');
  assert.equal(b.body.city.troops.cavalry, cav - 200, 'las tropas salen una sola vez');
  const m = b.body.city.marches[0];
  assert.ok(m.arriveAt > m.departAt && m.returnAt - m.arriveAt === m.arriveAt - m.departAt);

  // La batalla dura: al llegar no se gana ni se pierde al instante.
  advance(m.arriveAt - advance(0) + 31_000);
  const mid = await call(t, { action: 'sync' });
  assert.equal(mid.body.city.marches[0].state, 'outbound', 'sigue combatiendo');
  assert.equal(mid.body.completed.length, 0);
  const live = await call(t, { action: 'map' });
  const siege = live.body.map.sieges.find((x: any) => x.targetId === camp.id);
  assert.ok(siege && siege.rounds.length === 1 && siege.armies[0].isOwn && siege.winner === null, 'el mapa muestra la batalla en curso ronda a ronda');
  assert.equal(siege.winner === null || siege.winner === 'attack', true);

  advance(9 * 60_000);
  const c = await call(t, { action: 'sync' });
  const battle = c.body.completed.find((e: any) => e.kind === 'battle');
  assert.ok(battle?.win, 'gana contra un campamento de nivel 1');
  assert.equal(c.body.city.marches[0].state, 'returning');
  assert.ok((c.body.city.marches[0].loot.wood ?? 0) > 0, 'lleva botín');

  const rep = await call(t, { action: 'reports' });
  assert.equal(rep.body.reports.length, 1);
  assert.equal(rep.body.reports[0].role, 'attacker');
  assert.equal(rep.body.reports[0].defenderTroops.spearman > 0, true);

  // El campamento saqueado está vacío hasta que se rearma.
  const map = await call(t, { action: 'map' });
  assert.ok(map.body.map.camps.find((x: any) => x.id === camp.id).respawnAt > 0);

  const back = c.body.city.marches[0];
  assert.ok(back.returnAt > m.returnAt, 'la vuelta empieza al terminar la batalla');
  assert.equal(back.returnAt - (back.arriveAt - back.departAt) > back.arriveAt, true);
  advance(back.returnAt - advance(0) + 1000);
  const d = await call(t, { action: 'sync' });
  const ret = d.body.completed.find((e: any) => e.kind === 'return');
  assert.ok(ret && ret.loot.wood > 0, 'vuelve con el botín');
  assert.equal(d.body.city.marches.length, 0);
  assert.ok(d.body.city.troops.cavalry > cav - 200, 'las tropas vuelven a casa');
  assert.ok(d.body.city.troops.cavalry <= cav, 'sin duplicar tropas');
});

test('marchas: valida tropas, huecos y protección de principiante', async () => {
  const { call } = await setup();
  const t = `user:${randomUUID()}`;
  const boot = await call(t, { action: 'bootstrap' });
  const camp = boot.body.map.camps[0];
  const go = (troops: any, target: any = { targetKind: 'camp', targetId: camp.id }) =>
    call(t, { action: 'march', reqId: randomUUID(), ...target, troops });
  assert.equal((await go({ ...emptyTroops(), spearman: 0, archer: 0, cavalry: 0 })).body.code, 'NO_TROOPS');
  assert.equal((await go({ spearman: 0, archer: 0, cavalry: 99_999 })).body.code, 'NOT_ENOUGH_TROOPS');
  assert.equal((await go({ ...emptyTroops(), spearman: 10, archer: 0, cavalry: 0 })).status, 200);
  assert.equal((await go({ ...emptyTroops(), spearman: 10, archer: 0, cavalry: 0 })).status, 200);
  assert.equal((await go({ ...emptyTroops(), spearman: 10, archer: 0, cavalry: 0 })).body.code, 'MARCH_SLOTS');
  assert.equal((await go({ ...emptyTroops(), spearman: 1, archer: 0, cavalry: 0 }, { targetKind: 'city', targetId: t.slice(5) })).body.code, 'SELF');
});

test('ataque a otra ciudad: el defensor ve el ataque, pierde tropas y recursos una sola vez', async () => {
  const { call, advance, repo } = await setup();
  const att = `user:${randomUUID()}`;
  const def = `user:${randomUUID()}`;
  await call(att, { action: 'bootstrap' });
  const d0 = await call(def, { action: 'bootstrap' });
  // El defensor se queda con pocas tropas en casa.
  const defId = def.slice(5);
  const city = (await repo.getCityByPlayer(defId))!;
  await repo.commitCity({ city: { ...city, troops: { ...emptyTroops(), spearman: 50, archer: 0, cavalry: 0 } }, expectedVersion: city.version, ledger: [], xpDelta: 0 });

  const a = await call(att, {
    action: 'march',
    reqId: randomUUID(),
    targetKind: 'city',
    targetId: defId,
    troops: { ...emptyTroops(), spearman: 800, archer: 500, cavalry: 200 },
  });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const m = a.body.city.marches[0];
  const seen = await call(def, { action: 'sync' });
  assert.equal(seen.body.city.incoming.length, 1, 'el defensor ve el ataque entrante');
  assert.equal(seen.body.city.incoming[0].arriveAt, m.arriveAt);

  advance(m.arriveAt - advance(0) + 9 * 60_000);
  // Lo resuelve la petición del defensor (antes que cualquier acción suya).
  const d1 = await call(def, { action: 'sync' });
  const ev = d1.body.completed.find((e: any) => e.kind === 'battle');
  assert.equal(ev.role, 'defender');
  assert.equal(ev.win, true, 'gana el atacante');
  assert.ok(d1.body.city.troops.spearman < 50);
  assert.ok(d1.body.city.resources.wood < d0.body.city.resources.wood, 'pierde recursos');
  // Una segunda petición no vuelve a resolver la batalla.
  const d2 = await call(def, { action: 'sync' });
  assert.equal(d2.body.completed.length, 0);
  const a2 = await call(att, { action: 'reports' });
  assert.equal(a2.body.reports.length, 1);
  assert.equal(a2.body.city.marches[0].state, 'returning');
  const lootWood = a2.body.city.marches[0].loot.wood;
  assert.ok(lootWood > 0);
  const dr = await call(def, { action: 'reports' });
  assert.equal(dr.body.reports[0].role, 'defender');
  assert.equal(dr.body.reports[0].loot.wood, lootWood, 'el informe coincide con lo robado');
});

test('protección de principiante: no se puede atacar a un castillo bajo', async () => {
  const { call, repo } = await setup();
  const att = `user:${randomUUID()}`;
  const newbie = randomUUID();
  await call(att, { action: 'bootstrap' });
  await call(`user:${newbie}`, { action: 'bootstrap' });
  const c = (await repo.getCityByPlayer(newbie))!;
  const b = structuredClone(c.buildings);
  b.castle.level = 3;
  await repo.commitCity({ city: { ...c, buildings: b }, expectedVersion: c.version, ledger: [], xpDelta: 0 });
  const r = await call(att, { action: 'march', reqId: randomUUID(), targetKind: 'city', targetId: newbie, troops: { ...emptyTroops(), spearman: 10, archer: 0, cavalry: 0 } });
  assert.equal(r.body.code, 'PROTECTED');
  const map = await call(att, { action: 'map' });
  assert.equal(map.body.map.cities.find((x: any) => x.playerId === newbie).protected, true);
});

test('emboscada: alcanza a un ejército que vuelve con botín, lo destruye y se queda el botín una sola vez', async () => {
  const { call, advance, repo } = await setup();
  const A = `user:${randomUUID()}`;
  await call(A, { action: 'bootstrap' });
  // Varios candidatos a emboscador: el que mejor le corta el paso a A (la geografía es aleatoria).
  const cands = [0, 1, 2, 3, 4, 5].map(() => `user:${randomUUID()}`);
  for (const t of cands) await call(t, { action: 'bootstrap' });
  const map0 = (await call(A, { action: 'map' })).body.map;
  const me = (map: any, t: string) => map.cities.find((c: any) => c.playerId === t.slice(5));
  const cityA = me(map0, A);
  const d = (p: any, q: any) => Math.hypot(p.x - q.x, p.y - q.y);
  // Campamento lejano para A y cercano al emboscador: llega a tiempo de salirle al paso.
  const best = cands
    .flatMap((t) => map0.camps.map((c: any) => ({ t, c, gain: d(cityA, c) - d(me(map0, t), c) })))
    .sort((x: any, y: any) => y.gain - x.gain)[0]!;
  const B = best.t;
  const cityB = me(map0, B);
  const camp = best.c;
  // El emboscador va a caballo (el doble de rápido) para que la persecución sea posible.
  const cb = (await repo.getCityByPlayer(B.slice(5)))!;
  await repo.commitCity({ city: { ...cb, troops: { ...emptyTroops(), spearman: 0, archer: 0, cavalry: 3000 } }, expectedVersion: cb.version, ledger: [], xpDelta: 0 });
  assert.ok(d(cityA, camp) > d(cityB, camp) + 1, 'escenario válido');

  const army = { ...emptyTroops(), spearman: 800, archer: 500, cavalry: 0 };
  const go = await call(A, { action: 'march', reqId: randomUUID(), targetKind: 'camp', targetId: camp.id, troops: army });
  assert.equal(go.status, 200, JSON.stringify(go.body));
  const m = go.body.city.marches[0];
  // Justo al terminar la batalla en el campamento (empieza a volver).
  advance(m.arriveAt - advance(0));
  let r1 = await call(A, { action: 'sync' });
  for (let i = 0; i < 20 && r1.body.city.marches[0].state === 'outbound'; i++) {
    advance(30_000);
    r1 = await call(A, { action: 'sync' });
  }
  assert.equal(r1.body.city.marches[0].state, 'returning');
  const lootA = r1.body.city.marches[0].loot;
  const mBack = r1.body.city.marches[0];
  assert.ok(lootA.wood > 0);

  // B ve el ejército en el mapa y lo embosca.
  const mapB = await call(B, { action: 'map' });
  const seen = mapB.body.map.marches.find((x: any) => x.id === m.id);
  assert.ok(seen && seen.carrying && !seen.isOwn, 'el ejército cargado se ve en el mapa');
  assert.equal((await call(A, { action: 'march', reqId: randomUUID(), targetKind: 'march', targetId: m.id, troops: { ...emptyTroops(), spearman: 0, archer: 0, cavalry: 1 } })).body.code, 'SELF');
  const amb = await call(B, { action: 'march', reqId: randomUUID(), targetKind: 'march', targetId: m.id, troops: { ...emptyTroops(), spearman: 0, archer: 0, cavalry: 3000 } });
  assert.equal(amb.status, 200, JSON.stringify(amb.body.code + ' ' + amb.body.message));
  const im = amb.body.city.marches[0];
  assert.equal(im.targetKind, 'march');
  assert.ok(im.arriveAt < mBack.returnAt, 'llega antes de que el otro vuelva a casa');

  const warned = await call(A, { action: 'sync' });
  assert.equal(warned.body.city.incoming[0].targetKind, 'march', 'A ve la emboscada que se le viene encima');

  // Lo resuelve la petición de A (el emboscado), sin que B haga nada.
  advance(im.arriveAt - advance(0) + 500);
  const r2 = await call(A, { action: 'sync' });
  const ev = r2.body.completed.find((e: any) => e.kind === 'battle');
  assert.equal(ev?.role, 'defender');
  assert.equal(ev?.win, true, 'gana el emboscador');
  assert.equal(r2.body.city.marches.length, 0, 'el ejército de A cae entero');

  const r3 = await call(B, { action: 'sync' });
  assert.equal(r3.body.completed.length, 0, 'no se resuelve dos veces');
  const back = r3.body.city.marches[0];
  assert.equal(back.state, 'returning');
  assert.equal(back.loot.wood, lootA.wood, 'el botín cambia de manos');

  // A nunca recibe sus tropas ni el botín.
  const troopsA = r2.body.city.troops;
  advance(mBack.returnAt - advance(0) + 1000);
  const r4 = await call(A, { action: 'sync' });
  assert.deepEqual(r4.body.city.troops, troopsA);
  assert.equal(r4.body.completed.filter((e: any) => e.kind === 'return').length, 0);
  const reps = await call(A, { action: 'reports' });
  assert.equal(reps.body.reports.filter((r: any) => r.kind === 'march').length, 1);
});

test('emboscada: no se puede si ya no llegas a tiempo', async () => {
  const { call, advance } = await setup();
  const A = `user:${randomUUID()}`;
  const B = `user:${randomUUID()}`;
  const a0 = await call(A, { action: 'bootstrap' });
  await call(B, { action: 'bootstrap' });
  const go = await call(A, { action: 'march', reqId: randomUUID(), targetKind: 'camp', targetId: a0.body.map.camps[0].id, troops: { ...emptyTroops(), spearman: 0, archer: 0, cavalry: 50 } });
  const m = go.body.city.marches[0];
  advance(m.arriveAt - advance(0) - 2000);
  const r = await call(B, { action: 'march', reqId: randomUUID(), targetKind: 'march', targetId: m.id, troops: { ...emptyTroops(), spearman: 0, archer: 0, cavalry: 50 } });
  assert.equal(r.body.code, 'TOO_LATE');
  assert.equal(r.body.city.marches.length, 0, 'no salen tropas');
});

const fast = (call: any, t: string, marchId: string) => call(t, { action: 'speedup', reqId: randomUUID(), marchId, mode: 'instant' });

test('batalla con varios ejércitos: se unen atacantes y refuerzos, un informe para todos', async () => {
  const { call, advance, repo } = await setup();
  const ids = [0, 1, 2, 3].map(() => `user:${randomUUID()}`);
  const [A, B, C, D] = ids as [string, string, string, string];
  for (const t of ids) await call(t, { action: 'bootstrap' });
  const dId = D.slice(5);
  const city = (await repo.getCityByPlayer(dId))!;
  await repo.commitCity({ city: { ...city, troops: { ...emptyTroops(), spearman: 300, archer: 100, cavalry: 0 } }, expectedVersion: city.version, ledger: [], xpDelta: 0 });
  const camp0 = (await repo.listCamps())[0]!.id;

  // C refuerza a D (llegada inmediata con acelerador) y espera allí.
  const sup = await call(C, { action: 'march', reqId: randomUUID(), mission: 'support', targetKind: 'city', targetId: dId, troops: { ...emptyTroops(), spearman: 400, archer: 0, cavalry: 0 } });
  assert.equal(sup.status, 200, JSON.stringify(sup.body));
  assert.equal(sup.body.city.marches[0].mission, 'support');
  assert.equal((await call(C, { action: 'march', reqId: randomUUID(), mission: 'support', targetKind: 'camp', targetId: camp0, troops: { ...emptyTroops(), spearman: 1, archer: 0, cavalry: 0 } })).body.code, 'BAD_MISSION');
  const g0 = sup.body.player.gems;
  const sp = await fast(call, C, sup.body.city.marches[0].id);
  assert.equal(sp.status, 200, JSON.stringify(sp.body));
  assert.ok(sp.body.player.gems < g0, 'el acelerador cuesta gemas');
  assert.ok(sp.body.city.marches[0].arriveAt <= advance(0), 'llega ya');

  // A ataca y llega ya: empieza la batalla.
  const a = await call(A, { action: 'march', reqId: randomUUID(), targetKind: 'city', targetId: dId, troops: { ...emptyTroops(), spearman: 0, archer: 300, cavalry: 100 } });
  await fast(call, A, a.body.city.marches[0].id);
  advance(2 * 30_000 + 1000);
  const siege = (await call(B, { action: 'map' })).body.map.sieges.find((x: any) => x.targetId === dId);
  assert.ok(siege && siege.winner === null, 'B ve la batalla en curso');
  assert.equal(siege.rounds.length, 2);
  assert.equal(siege.armies.filter((x: any) => x.side === 'defense').length, 1, 'el refuerzo combate del lado del defensor');
  // D no puede sacar tropas mientras le asedian.
  assert.equal((await call(D, { action: 'march', reqId: randomUUID(), targetKind: 'camp', targetId: camp0, troops: { ...emptyTroops(), spearman: 1, archer: 0, cavalry: 0 } })).body.code, 'UNDER_SIEGE');
  assert.equal((await fast(call, A, a.body.city.marches[0].id)).body.code, 'ALREADY_THERE');
  const incoming = (await call(D, { action: 'sync' })).body.city.incoming;
  assert.ok(incoming.some((x: any) => x.mission === 'support'), 'D ve el refuerzo como tal');

  // B se suma a mitad de batalla.
  const b = await call(B, { action: 'march', reqId: randomUUID(), targetKind: 'city', targetId: dId, troops: { ...emptyTroops(), spearman: 800, archer: 500, cavalry: 200 } });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  await fast(call, B, b.body.city.marches[0].id);
  advance(30 * 60_000);
  const dr = await call(D, { action: 'reports' });
  const rep = dr.body.reports[0];
  assert.equal(dr.body.reports.length, 1, 'un solo informe por batalla');
  assert.equal(rep.role, 'defender');
  assert.deepEqual(rep.armies.map((x: any) => x.side).sort(), ['attack', 'attack', 'defense']);
  assert.ok(rep.rounds >= 3);
  for (const t of [A, B, C]) {
    const r = await call(t, { action: 'reports' });
    assert.equal(r.body.reports[0].id, rep.id, 'todos ven el mismo informe');
  }
  assert.equal((await call(C, { action: 'reports' })).body.reports[0].role, 'defender');
  const lootSum = rep.armies.reduce((s: number, x: any) => s + (x.loot.wood ?? 0), 0);
  assert.equal(lootSum, rep.loot.wood ?? 0, 'el botín repartido cuadra con lo robado');
  // Las tropas del refuerzo vuelven a casa una sola vez.
  advance(48 * 60 * 60_000); // la vuelta no se acelera y la distancia es aleatoria
  const c1 = await call(C, { action: 'sync' });
  const c2 = await call(C, { action: 'sync' });
  assert.deepEqual(c1.body.city.troops, c2.body.city.troops);
  assert.equal(c2.body.city.marches.length, 0);
  const lost = rep.armies.find((x: any) => x.side === 'defense').lost.spearman;
  assert.equal(c2.body.city.troops.spearman, 800 - lost);
});

test('aceleradores: mitad o inmediato, solo propios, con gemas y sin duplicar', async () => {
  const { call, repo } = await setup();
  const A = `user:${randomUUID()}`;
  const B = `user:${randomUUID()}`;
  await call(A, { action: 'bootstrap' });
  await call(B, { action: 'bootstrap' });
  const camp = (await repo.listCamps())[0]!.id;
  const go = await call(A, { action: 'march', reqId: randomUUID(), targetKind: 'camp', targetId: camp, troops: { ...emptyTroops(), spearman: 100, archer: 0, cavalry: 0 } });
  const m = go.body.city.marches[0];
  const now = go.body.serverTime;
  assert.equal((await fast(call, B, m.id)).body.code, 'NO_MARCH', 'no se pueden acelerar marchas ajenas');
  const reqId = randomUUID();
  const half = { action: 'speedup', reqId, marchId: m.id, mode: 'half' };
  const h1 = await call(A, half);
  assert.equal(h1.status, 200, JSON.stringify(h1.body));
  const h2 = await call(A, half);
  assert.equal(h2.body.player.gems, h1.body.player.gems, 'reenviar no cobra dos veces');
  const left = h1.body.city.marches[0].arriveAt - now;
  assert.ok(Math.abs(left - (m.arriveAt - now) / 2) < 2000, 'queda la mitad');
  // Sin gemas no hay acelerador.
  const p = (await repo.getPlayer(A.slice(5)))!;
  const c = (await repo.getCityByPlayer(A.slice(5)))!;
  await repo.commitCity({ city: c, expectedVersion: c.version, ledger: [], xpDelta: 0, gemsDelta: -p.gems });
  assert.equal((await fast(call, A, m.id)).body.code, 'NO_GEMS');
});

test('refuerzo sin batalla: espera y vuelve con todas sus tropas', async () => {
  const { call, advance } = await setup();
  const [C, D] = [0, 1].map(() => `user:${randomUUID()}`) as [string, string];
  await call(C, { action: 'bootstrap' });
  await call(D, { action: 'bootstrap' });
  const s0 = await call(C, { action: 'march', reqId: randomUUID(), mission: 'support', targetKind: 'city', targetId: D.slice(5), troops: { ...emptyTroops(), spearman: 100, archer: 0, cavalry: 0 } });
  const m = s0.body.city.marches[0];
  advance(m.arriveAt - advance(0) + 10 * 60_000);
  assert.equal((await call(C, { action: 'sync' })).body.city.marches[0].state, 'outbound', 'espera en la ciudad aliada');
  advance(30 * 60_000);
  const r = await call(C, { action: 'sync' });
  assert.equal(r.body.city.marches[0].state, 'returning');
  advance(r.body.city.marches[0].returnAt - advance(0) + 1000);
  const end = await call(C, { action: 'sync' });
  assert.equal(end.body.city.marches.length, 0);
  assert.equal(end.body.city.troops.spearman, 800);
  assert.equal((await call(C, { action: 'reports' })).body.reports.length, 0);
});

// ── Fase 4: taller, aldeas, islas y barcos ─────────────────────────────
async function richCity(repo: MemoryRepository, playerToken: string, levels: Record<string, number>, troops: Record<string, number> = {}, tools: Record<string, number> = {}) {
  const id = playerToken.slice(5);
  const c = (await repo.getCityByPlayer(id))!;
  for (const [k, v] of Object.entries(levels)) (c.buildings as any)[k].level = v;
  c.troops = { ...c.troops, ...troops };
  c.tools = { ...c.tools, ...tools };
  await repo.commitCity({ city: c, expectedVersion: c.version, ledger: [], xpDelta: 0 });
}

test('taller: fabricar herramientas, llevarlas en la marcha y gastarlas', async () => {
  const { call, advance, repo } = await setup();
  const t = `user:${randomUUID()}`;
  const boot = await call(t, { action: 'bootstrap' });
  await richCity(repo, t, { workshop: 0 });
  assert.equal((await call(t, { action: 'craft', reqId: randomUUID(), tool: 'ladder', count: 3 })).body.code, 'NO_WORKSHOP');
  await richCity(repo, t, { workshop: 3 });
  const reqId = randomUUID();
  const a = await call(t, { action: 'craft', reqId, tool: 'ram', count: 2 });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  await call(t, { action: 'craft', reqId, tool: 'ram', count: 2 });
  assert.equal(a.body.city.crafting.length, 1);
  advance(60 * 60_000);
  const b = await call(t, { action: 'sync' });
  assert.equal(b.body.city.tools.ram, 2, 'se fabrican una sola vez');
  assert.ok(b.body.completed.some((e: any) => e.kind === 'crafting' && e.count === 2));

  const camp = boot.body.map.camps.find((c: any) => c.level === 1);
  const go = (tools: any) => call(t, { action: 'march', reqId: randomUUID(), targetKind: 'camp', targetId: camp.id, troops: { cavalry: 50 }, tools });
  assert.equal((await go({ ram: 3 })).body.code, 'NOT_ENOUGH_TOOLS');
  assert.equal((await go({ oil: 1 })).status, 200, 'las de defensa se ignoran en un ataque');
  const c = await go({ ram: 2 });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.city.tools.ram, 0, 'las herramientas salen con el ejército');
});

test('aldeas: conquistar, cobrar tributo una vez y perderla', async () => {
  const { call, advance, repo } = await setup();
  const t = `user:${randomUUID()}`;
  const boot = await call(t, { action: 'bootstrap' });
  const land = boot.body.map.villages.filter((v: any) => !v.island);
  assert.ok(land.length >= 10 && boot.body.map.villages.some((v: any) => v.island));
  const v = land.find((x: any) => x.level === 1);
  const send = await call(t, { action: 'march', reqId: randomUUID(), targetKind: 'village', targetId: v.id, troops: { cavalry: 200 } });
  assert.equal(send.status, 200, JSON.stringify(send.body));
  advance(send.body.city.marches[0].arriveAt - advance(0) + 15 * 60_000);
  const s1 = await call(t, { action: 'sync' });
  assert.ok(s1.body.completed.some((e: any) => e.kind === 'village' && e.captured), JSON.stringify(s1.body.completed));
  const m1 = await call(t, { action: 'map' });
  const mine = m1.body.map.villages.find((x: any) => x.id === v.id);
  assert.equal(mine.isOwn, true);

  advance(2 * 3600_000);
  const reqId = randomUUID();
  const col = await call(t, { action: 'collectVillages', reqId });
  assert.equal(col.status, 200, JSON.stringify(col.body));
  assert.ok((col.body.gained.wood ?? 0) >= 100, 'cobra unas 2 h de tributo');
  const again = await call(t, { action: 'collectVillages', reqId });
  assert.equal(again.body.gained, undefined, 'el reenvío no cobra dos veces');
  assert.equal((await call(t, { action: 'collectVillages', reqId: randomUUID() })).body.code, 'NOTHING_TO_COLLECT');

  // Otro señor la ataca y se la queda.
  const t2 = `user:${randomUUID()}`;
  await call(t2, { action: 'bootstrap' });
  advance(3600_000);
  const atk = await call(t2, { action: 'march', reqId: randomUUID(), targetKind: 'village', targetId: v.id, troops: { cavalry: 200 } });
  assert.equal(atk.status, 200, JSON.stringify(atk.body));
  advance(atk.body.city.marches[0].arriveAt - advance(0) + 15 * 60_000);
  const s2 = await call(t2, { action: 'sync' });
  assert.ok(s2.body.completed.some((e: any) => e.kind === 'village' && e.captured));
  const back = s2.body.city.marches[0];
  assert.ok((back.loot.wood ?? 0) > 0, 'se lleva el tributo pendiente');
  const m2 = await call(t, { action: 'map' });
  assert.equal(m2.body.map.villages.find((x: any) => x.id === v.id).isOwn, false);
});

test('islas: hacen falta barcos con plazas; los barcos solo van a islas', async () => {
  const { call, repo } = await setup();
  const t = `user:${randomUUID()}`;
  const boot = await call(t, { action: 'bootstrap' });
  const island = boot.body.map.villages.find((v: any) => v.island);
  const land = boot.body.map.villages.find((v: any) => !v.island);
  const go = (id: string, troops: any) => call(t, { action: 'march', reqId: randomUUID(), targetKind: 'village', targetId: id, troops });
  assert.equal((await go(island.id, { spearman: 50 })).body.code, 'NEED_SHIPS');
  await richCity(repo, t, { harbor: 5 }, { transport: 1, warship: 2 });
  assert.equal((await go(island.id, { spearman: 100, transport: 1, warship: 2 })).body.code, 'NEED_SHIPS', '40 + 20 plazas < 100');
  assert.equal((await go(land.id, { spearman: 10, warship: 1 })).body.code, 'SHIPS_AT_SEA');
  const ok = await go(island.id, { spearman: 60, transport: 1, warship: 2 });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
});
