import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIEGE_BASE_ROUNDS, simulateSiege, siegeLosses, type SiegeInput } from './siege.js';
import { emptyTroops } from './military.js';

const T0 = 1_000_000;
const R = 30_000;
const troops = (spearman: number, archer = 0, cavalry = 0, catapult = 0) => ({ ...emptyTroops(), spearman, archer, cavalry, catapult });

function input(over: Partial<SiegeInput>): SiegeInput {
  return { startAt: T0, roundMs: R, armies: [], garrison: troops(0), wall: 0, watchtower: 0, until: Infinity, ...over };
}

test('asedio: el más fuerte gana en varias rondas y pierde menos', () => {
  const r = simulateSiege(input({ armies: [{ id: 'a', side: 'attack', joinAt: T0, troops: troops(0, 0, 200) }], garrison: troops(100) }));
  assert.equal(r.winner, 'attack');
  assert.ok(r.rounds.length >= 2, 'dura más de una ronda');
  assert.ok(r.alive.a! > 0.7, 'el ganador conserva la mayoría');
  assert.ok(r.alive.garrison! < 0.2);
  assert.equal(r.endAt, T0 + r.rounds.length * R);
});

test("asedio: fuerzas igualadas → resiste el defensor (empate o rondas agotadas)", () => {
  // 10 lanceros atacan (ataque 100) contra muralla sin tropas de defensa 100 aprox.: misma fuerza.
  const r = simulateSiege(input({ armies: [{ id: 'a', side: 'attack', joinAt: T0, troops: troops(18) }], garrison: troops(10) }));
  assert.equal(r.winner, 'defense');
  assert.ok(r.rounds.length >= 8 && r.rounds.length <= SIEGE_BASE_ROUNDS);
});

test('asedio: es causal (lo que llega después no cambia el pasado) y se alarga con refuerzos', () => {
  const base = input({ armies: [{ id: 'a', side: 'attack', joinAt: T0, troops: troops(18) }], garrison: troops(10) });
  const withLate = { ...base, armies: [...base.armies, { id: 'b', side: 'attack' as const, joinAt: T0 + 6.5 * R, troops: troops(400) }] };
  const until = T0 + 6 * R;
  assert.deepEqual(simulateSiege({ ...base, until }).rounds, simulateSiege({ ...withLate, until }).rounds);
  const full = simulateSiege(withLate);
  assert.equal(full.joined.b, 7);
  assert.equal(full.winner, 'attack', 'el refuerzo decide la batalla');
  assert.equal(simulateSiege({ ...base, until }).winner, null, 'en curso a mitad');
});

test('asedio: refuerzos del defensor y lugar vacío', () => {
  const att = { id: 'a', side: 'attack' as const, joinAt: T0, troops: troops(0, 0, 60) };
  const alone = simulateSiege(input({ armies: [att], garrison: troops(40) }));
  const helped = simulateSiege(input({ armies: [att, { id: 's', side: 'defense', joinAt: T0 - 1000, troops: troops(600) }], garrison: troops(40) }));
  assert.equal(alone.winner, 'attack');
  assert.equal(helped.winner, 'defense');
  const empty = simulateSiege(input({ armies: [att] }));
  assert.equal(empty.winner, 'attack');
  assert.equal(empty.rounds.length, 1);
  assert.equal(empty.alive.a, 1, 'sin defensores no hay bajas');
});

test('bajas enteras y nunca más de las enviadas', () => {
  assert.deepEqual(siegeLosses(troops(10, 3, 1), 0.5), troops(5, 2, 1));
  assert.deepEqual(siegeLosses(troops(10, 3, 1), 0), troops(10, 3, 1));
  assert.deepEqual(siegeLosses(troops(10, 3, 1), 1), troops(0, 0, 0));
});

test('etapas: primero cae la muralla (la guarnición sufre poco), luego se lucha dentro', () => {
  const r = simulateSiege({
    startAt: 0,
    roundMs: 1000,
    armies: [{ id: 'a', side: 'attack', joinAt: 0, troops: troops(0, 3000, 2000) }],
    garrison: troops(2000, 500, 0),
    wall: 12,
    watchtower: 8,
    until: Infinity,
  });
  assert.ok(r.breachRound !== null && r.breachRound >= 1, 'la muralla cae');
  const atBreach = simulateSiege({
    startAt: 0,
    roundMs: 1000,
    armies: [{ id: 'a', side: 'attack', joinAt: 0, troops: troops(0, 3000, 2000) }],
    garrison: troops(2000, 500, 0),
    wall: 12,
    watchtower: 8,
    until: r.breachRound! * 1000,
  });
  assert.ok(atBreach.alive.garrison! > 0.5, `la guarnición resiste el asalto a la muralla (${atBreach.alive.garrison})`);
  assert.ok(atBreach.alive.fort! <= 0.35);
  assert.equal(r.winner, 'attack');
  assert.ok(r.rounds.length > r.breachRound!, 'tras la brecha se sigue luchando dentro');
});

test('sin muralla la brecha es inmediata (campamentos)', () => {
  const r = simulateSiege({ startAt: 0, roundMs: 1000, armies: [{ id: 'a', side: 'attack', joinAt: 0, troops: troops(100, 0, 0) }], garrison: troops(50, 0, 0), wall: 0, watchtower: 0, until: Infinity });
  assert.equal(r.breachRound, 0);
});

test('asedio: catapultas y herramientas rompen antes la muralla; las defensas la refuerzan', () => {
  const g = troops(30);
  const w = { wall: 10, watchtower: 5 };
  const plain = simulateSiege(input({ ...w, armies: [{ id: 'a', side: 'attack', joinAt: T0, troops: troops(600) }], garrison: g }));
  const cats = simulateSiege(input({ ...w, armies: [{ id: 'a', side: 'attack', joinAt: T0, troops: troops(600, 0, 0, 10) }], garrison: g }));
  const tools = simulateSiege(input({ ...w, armies: [{ id: 'a', side: 'attack', joinAt: T0, troops: troops(600), tools: { ladder: 10, ram: 5 } }], garrison: g }));
  const stakes = simulateSiege(input({ ...w, armies: [{ id: 'a', side: 'attack', joinAt: T0, troops: troops(600) }], garrison: g, defenseTools: { stakes: 10, oil: 10 } }));
  assert.ok(plain.breachRound !== null);
  assert.ok(cats.breachRound! < plain.breachRound!, `catapultas ${cats.breachRound} < ${plain.breachRound}`);
  assert.ok(tools.breachRound! < plain.breachRound!, `herramientas ${tools.breachRound} < ${plain.breachRound}`);
  assert.ok(stakes.breachRound === null || stakes.breachRound > plain.breachRound!, 'estacas retrasan la brecha');
  assert.ok(stakes.alive.a! < plain.alive.a!, 'el aceite causa más bajas');
});
