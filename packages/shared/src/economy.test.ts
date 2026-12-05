import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDING_TYPES, type BuildingType } from './buildings.js';
import { checkResearch, checkTrain, checkUpgrade, settleResources, storageCapacity, upgradeCost, type CityState } from './economy.js';
import { cityDefense, emptyTroops, troopUpkeep } from './military.js';
import { emptyResearch, harvestMultiplier } from './research.js';
import { emptyTools } from './tools.js';
import { checkCraft } from './economy.js';
import { villageSlots, villageTribute } from './villages.js';

function city(levels: Partial<Record<BuildingType, number>>, res = 1_000_000): CityState {
  const buildings = Object.fromEntries(
    BUILDING_TYPES.map((t) => [t, { type: t, level: levels[t] ?? 0, construction: null, collectedAt: 0, banked: 0 }]),
  ) as CityState['buildings'];
  return {
    id: 'c', playerId: 'p', name: 'Test', version: 1, resourcesAt: 0, buildings,
    research: emptyResearch(), researchJob: null, troops: emptyTroops(), training: [], tools: emptyTools(), crafting: [],
    resources: { wood: res, stone: res, food: res, iron: res, gold: res, horses: 0 },
  };
}

test('cost grows with level', () => {
  assert.ok((upgradeCost('farm', 10).wood ?? 0) > (upgradeCost('farm', 2).wood ?? 0));
});

test('building cannot exceed castle level', () => {
  const c = city({ castle: 3, farm: 3 });
  const r = checkUpgrade(c, 'farm', { gameSpeed: 1, vipLevel: 0 });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'REQUIREMENT');
});

test('insufficient resources are rejected', () => {
  const c = city({ castle: 5, farm: 1 }, 0);
  const r = checkUpgrade(c, 'farm', { gameSpeed: 1, vipLevel: 0 });
  assert.equal(r.code, 'INSUFFICIENT_RESOURCES');
});

test('queue slots are enforced', () => {
  const c = city({ castle: 5, farm: 1, sawmill: 1 });
  c.buildings.farm.construction = { targetLevel: 2, startedAt: 0, endsAt: 1000 };
  assert.equal(checkUpgrade(c, 'sawmill', { gameSpeed: 1, vipLevel: 0 }).code, 'QUEUE_FULL');
  assert.equal(checkUpgrade(c, 'sawmill', { gameSpeed: 1, vipLevel: 3 }).ok, true);
});

test('production accrues and respects capacity', () => {
  const c = city({ castle: 1, farm: 5 }, 0);
  const after = settleResources(c, 3_600_000, 1);
  assert.ok(after.resources.food > 0);
  const full = settleResources(after, 3_600_000 * 10_000, 1);
  assert.equal(full.resources.food, storageCapacity(c));
});

test('resources above capacity are not reduced', () => {
  const c = city({ castle: 1 }, 10_000_000);
  const after = settleResources(c, 3_600_000, 1);
  assert.equal(after.resources.wood, 10_000_000);
});

test('research needs academy and is capped by its level', () => {
  assert.equal(checkResearch(city({ castle: 5 }), 'agriculture', { gameSpeed: 1 }).code, 'NO_ACADEMY');
  const c = city({ castle: 5, academy: 1 });
  assert.equal(checkResearch(c, 'agriculture', { gameSpeed: 1 }).ok, true);
  c.research.agriculture = 1;
  assert.equal(checkResearch(c, 'agriculture', { gameSpeed: 1 }).code, 'REQUIREMENT');
  assert.equal(checkResearch(c, 'weaponry', { gameSpeed: 1 }).code, 'REQUIREMENT');
  assert.ok(harvestMultiplier(c.research, 'food') > 1);
});

test('training validates barracks, unit requirements and batch size', () => {
  assert.equal(checkTrain(city({}), 'spearman', 5, { gameSpeed: 1 }).code, 'NO_BARRACKS');
  const c = city({ barracks: 1 });
  assert.equal(checkTrain(c, 'spearman', 5, { gameSpeed: 1 }).ok, true);
  assert.equal(checkTrain(c, 'archer', 5, { gameSpeed: 1 }).code, 'REQUIREMENT');
  assert.equal(checkTrain(c, 'spearman', 9999, { gameSpeed: 1 }).code, 'BAD_COUNT');
  assert.equal(checkTrain(c, 'spearman', 0, { gameSpeed: 1 }).code, 'BAD_COUNT');
});

test('troops eat food, and food never goes below zero', () => {
  const c = city({ castle: 1 }, 100);
  c.troops.spearman = 1000;
  assert.equal(troopUpkeep(c.troops), 1000);
  const after = settleResources(c, 3_600_000, 1);
  assert.equal(after.resources.food, 0);
  assert.ok(after.resources.wood > 100);
});

test('wall, tower and troops add to city defense', () => {
  const none = cityDefense({ wall: 0, watchtower: 0 }, emptyTroops());
  assert.equal(none.total, 0);
  const t = emptyTroops();
  t.spearman = 10;
  const d = cityDefense({ wall: 3, watchtower: 1 }, t, { ...emptyResearch(), fortification: 2 });
  assert.ok(d.wall > 0 && d.tower > 0 && d.troops === 180);
});

test('entrenamiento por edificio: catapultas en el Taller, barcos en el Puerto', () => {
  const c = city({ castle: 10, barracks: 5, smithy: 3 });
  assert.equal(checkTrain(c, 'catapult', 1, { gameSpeed: 1 }).code, 'NO_BARRACKS');
  assert.equal(checkTrain(c, 'transport', 1, { gameSpeed: 1 }).code, 'NO_BARRACKS');
  assert.equal(checkTrain(c, 'swordsman', 5, { gameSpeed: 1 }).ok, true);
  const w = city({ castle: 10, barracks: 5, smithy: 3, workshop: 2, harbor: 1 });
  assert.equal(checkTrain(w, 'catapult', 3, { gameSpeed: 1 }).ok, true);
  assert.equal(checkTrain(w, 'catapult', 5, { gameSpeed: 1 }).code, 'BAD_COUNT');
  assert.equal(checkTrain(w, 'transport', 1, { gameSpeed: 1 }).ok, true);
  assert.equal(checkTrain(w, 'warship', 1, { gameSpeed: 1 }).code, 'REQUIREMENT');
  // Colas separadas: el Cuartel lleno no bloquea el Taller.
  w.training = [0, 1].map(() => ({ unit: 'spearman' as const, count: 1, startedAt: 0, endsAt: 1 }));
  assert.equal(checkTrain(w, 'spearman', 1, { gameSpeed: 1 }).code, 'QUEUE_FULL');
  assert.equal(checkTrain(w, 'catapult', 1, { gameSpeed: 1 }).ok, true);
});

test('taller: fabricar herramientas con nivel, tanda y tope de almacén', () => {
  const c = city({ castle: 10, barracks: 5, smithy: 3, workshop: 1 });
  assert.equal(checkCraft(c, 'ladder', 5, { gameSpeed: 1 }).ok, true);
  assert.equal(checkCraft(c, 'ram', 1, { gameSpeed: 1 }).code, 'REQUIREMENT');
  assert.equal(checkCraft(c, 'ladder', 7, { gameSpeed: 1 }).code, 'BAD_COUNT');
  c.tools.ladder = 48;
  assert.equal(checkCraft(c, 'ladder', 3, { gameSpeed: 1 }).code, 'STOCK_FULL');
  assert.equal(checkCraft(city({ castle: 10 }), 'ladder', 1, { gameSpeed: 1 }).code, 'NO_WORKSHOP');
});

test('aldeas: huecos por Castillo y tributo con tope', () => {
  assert.equal(villageSlots(1), 1);
  assert.equal(villageSlots(10), 3);
  assert.equal(villageSlots(30), 6);
  const h = 3_600_000;
  assert.equal(villageTribute(2, false, 0, h, 1).wood, 120);
  assert.deepEqual(villageTribute(2, false, 0, 100 * h, 1), villageTribute(2, false, 0, 8 * h, 1));
  assert.equal(villageTribute(2, true, 0, h, 1).wood, 180);
});
