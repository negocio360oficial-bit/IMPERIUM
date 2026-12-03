import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
