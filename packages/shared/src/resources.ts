/**
 * Recursos económicos de IMPERIUM.
 *
 * Los recursos básicos se producen en la ciudad y están limitados por la
 * capacidad de almacenamiento. Las gemas son moneda premium de la cuenta del
 * jugador y nunca se producen pasivamente.
 */
export const RESOURCE_KEYS = ['wood', 'stone', 'food', 'iron', 'gold', 'horses'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export type Resources = Record<ResourceKey, number>;

export const RESOURCE_LABELS: Record<ResourceKey, string> = {
  wood: 'Madera',
  stone: 'Piedra',
  food: 'Alimentos',
  iron: 'Hierro',
  gold: 'Oro',
  horses: 'Caballos',
};

export function emptyResources(): Resources {
  return { wood: 0, stone: 0, food: 0, iron: 0, gold: 0, horses: 0 };
}

export function addResources(a: Resources, b: Partial<Resources>, factor = 1): Resources {
  const out = { ...a };
  for (const k of RESOURCE_KEYS) out[k] = a[k] + (b[k] ?? 0) * factor;
  return out;
}

export function hasEnough(have: Resources, cost: Partial<Resources>): boolean {
  return RESOURCE_KEYS.every((k) => have[k] >= (cost[k] ?? 0));
}

export function missingResources(have: Resources, cost: Partial<Resources>): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const k of RESOURCE_KEYS) {
    const need = (cost[k] ?? 0) - have[k];
    if (need > 0) out[k] = Math.ceil(need);
  }
  return out;
}

/** Redondeo hacia abajo de todos los recursos (los saldos persistidos son enteros). */
export function floorResources(r: Resources): Resources {
  const out = { ...r };
  for (const k of RESOURCE_KEYS) out[k] = Math.floor(r[k]);
  return out;
}

export function isValidResources(r: unknown): r is Resources {
  if (!r || typeof r !== 'object') return false;
  return RESOURCE_KEYS.every((k) => {
    const v = (r as Record<string, unknown>)[k];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  });
}
