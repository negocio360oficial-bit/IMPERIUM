import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDING_TYPES, type BuildingType } from './buildings.js';
import { checkUpgrade, settleResources, storageCapacity, upgradeCost, type CityState } from './economy.js';

function city(levels: Partial<Record<BuildingType, number>>, res = 1_000_000): CityState {
  const buildings = Object.fromEntries(
    BUILDING_TYPES.map((t) => [t, { type: t, level: levels[t] ?? 0, construction: null }]),
  ) as CityState['buildings'];
  return {
    id: 'c', playerId: 'p', name: 'Test', version: 1, resourcesAt: 0, buildings,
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
