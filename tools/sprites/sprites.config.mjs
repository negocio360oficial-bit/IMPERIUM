/**
 * Catálogo de sprites de IMPERIUM.
 *
 * Cada sprite es una composición propia de modelos de KayKit Medieval Hexagon
 * Pack (CC0, Kay Lousberg). Coordenadas en casillas de la rejilla de la ciudad:
 * x = eje X de rejilla, z = eje Y de rejilla, origen = esquina trasera de la parcela.
 * `s` es la escala uniforme del modelo (1 casilla = 1 unidad).
 */

export const COLOR = 'red'; // color del reino del jugador

const B = (n, c = COLOR) => `buildings/${c}/building_${n}_${c}`;
const N = (n) => `buildings/neutral/${n}`;
const NAT = (n) => `decoration/nature/${n}`;
const P = (n) => `decoration/props/${n}`;
const T = (n) => `tiles/${n}`;

/** Parcela w×d: centro. */
const mid = (w, d) => ({ x: w / 2, z: d / 2 });

// ── Edificios del juego (3 niveles visuales: nv1-9, nv10-19, nv20+) ─────────
const buildings = {
  castle: (t) => {
    const c = mid(7, 7);
    if (t === 1)
      return [
        { m: B('barracks'), ...c, s: 2.7, rot: 0 },
        { m: P('flag_red'), x: 1.4, z: 5.6, s: 1.6 },
        { m: P('flag_red'), x: 5.6, z: 1.4, s: 1.6 },
      ];
    if (t === 2)
      return [
        { m: B('castle'), ...c, s: 1.85 },
        { m: P('flag_red'), x: 1.3, z: 5.8, s: 1.6 },
        { m: P('flag_red'), x: 5.8, z: 1.3, s: 1.6 },
      ];
    return [
      { m: B('castle'), x: 3.4, z: 3.4, s: 2.0 },
      { m: B('tower_A'), x: 0.9, z: 6.1, s: 1.25 },
      { m: B('tower_A'), x: 6.1, z: 0.9, s: 1.25 },
      { m: B('tower_B'), x: 6.1, z: 6.1, s: 1.15 },
      { m: P('flag_red'), x: 3.6, z: 6.5, s: 1.6 },
    ];
  },
  town_hall: (t) => {
    const c = mid(3, 3);
    if (t === 1) return [{ m: B('home_B'), ...c, s: 2.1, rot: 0 }];
    if (t === 2)
      return [
        { m: B('home_B'), x: 1.3, z: 1.4, s: 2.1 },
        { m: B('well'), x: 2.55, z: 2.55, s: 1.1 },
      ];
    return [
      { m: B('home_B'), x: 1.2, z: 1.5, s: 2.15 },
      { m: B('tower_B'), x: 2.35, z: 0.6, s: 0.95 },
      { m: B('well'), x: 2.55, z: 2.6, s: 1.1 },
    ];
  },
  academy: (t) => {
    const c = mid(3, 3);
    if (t === 1) return [{ m: B('church'), ...c, s: 1.75 }];
    if (t === 2) return [{ m: B('church'), ...c, s: 2.1 }];
    return [
      { m: B('church'), x: 1.4, z: 1.5, s: 2.2 },
      { m: B('home_A'), x: 2.6, z: 2.5, s: 1.0, rot: -90 },
    ];
  },
  sawmill: (t) => {
    const c = mid(3, 3);
    const base = [{ m: B('lumbermill'), ...c, s: 1.75, rot: 0 }];
    if (t >= 2) base.push({ m: P('resource_lumber'), x: 0.5, z: 2.6, s: 1.3, rot: 30 });
    if (t >= 3) base.push({ m: P('resource_lumber'), x: 2.6, z: 0.5, s: 1.3, rot: -20 }, { m: P('wheelbarrow'), x: 2.6, z: 2.6, s: 1.2, rot: 45 });
    return base;
  },
  farm: (t) => {
    const parts = [{ m: N('building_grain'), x: 1.5, z: 1.5, s: 1.45 }];
    parts.push({ m: B('home_A'), x: 2.5, z: 2.5, s: 1.05, rot: -45 });
    if (t >= 2) parts.push({ m: P('sack'), x: 0.4, z: 2.7, s: 1.4 }, { m: P('sack'), x: 0.75, z: 2.85, s: 1.3, rot: 40 });
    if (t >= 3) parts.push({ m: P('crate_A_big'), x: 2.75, z: 1.15, s: 1.3 }, { m: P('bucket_water'), x: 1.6, z: 2.85, s: 1.4 });
    return parts;
  },
  quarry: (t) => {
    const parts = [
      { m: NAT('mountain_C'), x: 1.2, z: 1.2, s: 1.25 },
      { m: P('resource_stone'), x: 2.4, z: 2.3, s: 1.4 },
    ];
    if (t >= 2) parts.push({ m: P('wheelbarrow'), x: 2.6, z: 1.1, s: 1.2, rot: -30 }, { m: NAT('rock_single_B'), x: 1.0, z: 2.6, s: 2.2 });
    if (t >= 3) parts.push({ m: P('resource_stone'), x: 1.5, z: 2.75, s: 1.3, rot: 60 }, { m: P('crate_long_A'), x: 2.75, z: 2.75, s: 1.1, rot: 45 });
    return parts;
  },
  iron_mine: (t) => {
    const parts = [{ m: B('mine'), x: 1.5, z: 1.4, s: 1.7 }];
    if (t >= 2) parts.push({ m: P('crate_A_small'), x: 2.75, z: 2.6, s: 1.3 }, { m: P('barrel'), x: 2.45, z: 2.85, s: 1.3 });
    if (t >= 3) parts.push({ m: P('resource_stone'), x: 0.5, z: 2.7, s: 1.2 }, { m: P('pallet'), x: 2.8, z: 2.0, s: 1.2 });
    return parts;
  },
  warehouse: (t) => {
    const parts = [{ m: B('tavern'), x: 1.4, z: 1.4, s: 1.8 }];
    if (t >= 2) parts.push({ m: P('crate_A_big'), x: 2.7, z: 2.5, s: 1.3 }, { m: P('barrel'), x: 2.35, z: 2.8, s: 1.3 });
    if (t >= 3) parts.push({ m: P('crate_long_B'), x: 0.6, z: 2.75, s: 1.2 }, { m: P('sack'), x: 2.8, z: 1.4, s: 1.4 });
    return parts;
  },
  barracks: (t) => {
    const parts = [{ m: B('archeryrange'), x: 1.4, z: 1.3, s: 1.75 }];
    parts.push({ m: P('weaponrack'), x: 3.4, z: 0.6, s: 1.3, rot: -90 });
    if (t >= 2) parts.push({ m: P('tent'), x: 3.3, z: 2.2, s: 1.4, rot: -45 }, { m: P('target'), x: 3.6, z: 1.3, s: 1.3, rot: -90 });
    if (t >= 3) parts.push({ m: P('tent'), x: 0.6, z: 2.6, s: 1.3 }, { m: P('flag_red'), x: 2.6, z: 0.3, s: 1.5 });
    return parts;
  },
  smithy: (t) => {
    const parts = [{ m: B('blacksmith'), x: 1.5, z: 1.4, s: 1.8 }];
    if (t >= 2) parts.push({ m: P('weaponrack'), x: 2.8, z: 2.3, s: 1.2, rot: -90 });
    if (t >= 3) parts.push({ m: P('resource_stone'), x: 0.5, z: 2.7, s: 1.1 }, { m: P('bucket_water'), x: 2.4, z: 2.85, s: 1.3 });
    return parts;
  },
  market: (t) => {
    const parts = [{ m: B('market'), x: 1.5, z: 1.4, s: 1.6 }];
    if (t >= 2) parts.push({ m: P('crate_open'), x: 2.7, z: 2.6, s: 1.3 }, { m: P('sack'), x: 0.5, z: 2.7, s: 1.3 });
    if (t >= 3) parts.push({ m: P('barrel'), x: 2.85, z: 2.0, s: 1.3 }, { m: P('crate_A_small'), x: 1.4, z: 2.85, s: 1.2 });
    return parts;
  },
  workshop: (t) => {
    // Taller de asedio: torre-catapulta, madera y escaleras de asalto.
    const parts = [{ m: B('lumbermill'), x: 1.3, z: 1.3, s: 1.6 }];
    parts.push({ m: P('ladder'), x: 2.7, z: 0.6, s: 1.3, rot: -90 }, { m: P('resource_lumber'), x: 2.6, z: 2.5, s: 1.3, rot: 20 });
    if (t >= 2) parts.push({ m: B('tower_catapult'), x: 0.6, z: 2.5, s: 0.9 }, { m: P('crate_long_A'), x: 1.6, z: 2.8, s: 1.1 });
    if (t >= 3) parts.push({ m: P('weaponrack'), x: 2.85, z: 1.5, s: 1.2, rot: -90 }, { m: P('flag_red'), x: 2.7, z: 0.2, s: 1.4 });
    return parts;
  },
  harbor: (t) => {
    // Puerto: agua, muelle de madera y molino de agua.
    const parts = [
      { m: T('base/hex_water'), x: 1.9, z: 1.7, s: 1.55, sy: 0.08 },
      { m: B('watermill'), x: 0.95, z: 1.0, s: 1.25, rot: 90 },
      { m: P('pallet'), x: 2.1, z: 2.3, s: 1.3 },
      { m: P('pallet'), x: 2.6, z: 2.3, s: 1.3 },
      { m: N('fence_wood_straight'), x: 2.35, z: 2.75, s: 0.9 },
    ];
    if (t >= 2) parts.push({ m: P('barrel'), x: 0.5, z: 2.6, s: 1.2 }, { m: P('crate_A_big'), x: 1.1, z: 2.7, s: 1.1 });
    if (t >= 3) parts.push({ m: P('sack'), x: 0.4, z: 2.0, s: 1.2 }, { m: P('flag_red'), x: 2.8, z: 2.9, s: 1.4 });
    return parts;
  },
  watchtower: (t) => {
    const c = mid(2, 2);
    if (t === 1) return [{ m: B('tower_base'), ...c, s: 1.55 }];
    if (t === 2) return [{ m: B('tower_A'), ...c, s: 1.55 }];
    return [{ m: B('tower_catapult'), ...c, s: 1.6 }];
  },
};

const SIZES = {
  castle: [7, 7], town_hall: [3, 3], academy: [3, 3], sawmill: [3, 3], farm: [3, 3], quarry: [3, 3],
  iron_mine: [3, 3], warehouse: [3, 3], barracks: [4, 3], smithy: [3, 3], market: [3, 3], watchtower: [2, 2], workshop: [3, 3], harbor: [3, 3],
};

const jobs = [];
for (const [type, fn] of Object.entries(buildings)) {
  for (const t of [1, 2, 3]) jobs.push({ name: `b_${type}_${t}`, parts: fn(t) });
}

// Parcela vacía / cimientos (nivel 0) y andamio de obra, por tamaño de parcela.
for (const [w, d] of [[7, 7], [3, 3], [4, 3], [2, 2]]) {
  const k = `${w}x${d}`;
  const s = Math.min(w, d) / 2;
  jobs.push({
    name: `plot_${k}`,
    shadow: 0.22,
    parts: [
      { m: N('building_stage_A'), x: w / 2, z: d / 2, s: s * 1.5 },
      { m: P('resource_lumber'), x: w - 0.45 * s, z: d - 0.35 * s, s: Math.min(1.4, s * 0.9), rot: 20 },
    ],
  });
  jobs.push({
    name: `scaffold_${k}`,
    shadow: 0,
    parts: [{ m: N('building_scaffolding'), x: w / 2, z: d / 2, s: Math.min(w, d) * 0.52, sy: w >= 7 ? 1.6 : 1.1 }],
  });
}

// ── Muralla ──────────────────────────────────────────────────────────────
// Tramos de 4.25 casillas (dos módulos) entre torres; tramos de 3 donde la
// muralla trasera no tiene puerta; puerta de 3 casillas.
const WS = 1.2; // escala de alto/grosor de la muralla
const wall = (name, len, axis) => {
  const mods = Math.max(1, Math.round(len / 2));
  const parts = [];
  for (let i = 0; i < mods; i++) {
    const c = ((i + 0.5) * len) / mods;
    const sx = len / mods / 2 / WS;
    parts.push(axis === 'x' ? { m: N('wall_straight'), x: c, z: 0, s: WS, sx } : { m: N('wall_straight'), x: 0, z: c, s: WS, sx, rot: 90 });
  }
  jobs.push({ name, parts });
};
wall('wall_x', 4.25, 'x');
wall('wall_y', 4.25, 'y');
wall('wall_x3', 3, 'x');
wall('wall_y3', 3, 'y');
jobs.push({ name: 'wall_tower', parts: [{ m: B('tower_base'), x: 0, z: 0, s: 1.3 }] });
jobs.push({ name: 'wall_tower_flag', parts: [{ m: B('tower_A'), x: 0, z: 0, s: 1.35 }] });
jobs.push({ name: 'gate_x', parts: [{ m: N('wall_straight_gate'), x: 1.5, z: 0, s: 1.5 }] });
jobs.push({ name: 'gate_y', parts: [{ m: N('wall_straight_gate'), x: 0, z: 1.5, s: 1.5, rot: 90 }] });
jobs.push({ name: 'bridge_rail', parts: [{ m: N('fence_wood_straight'), x: 1.9, z: 1.1, s: 1.9 }] });

// ── Molino (aspas animadas en 6 fotogramas) ──────────────────────────────
jobs.push({ name: 'windmill', parts: [{ m: B('windmill'), x: 1, z: 1, s: 2.0, rot: 45, hide: ['fan'] }] });
for (let f = 0; f < 6; f++) {
  jobs.push({ name: `windmill_fan_${f}`, shadow: 0, parts: [{ m: B('windmill'), x: 1, z: 1, s: 2.0, rot: 45, only: ['fan'], spin: { node: 'fan', deg: f * 15 } }] });
}
jobs.push({ name: 'fountain', parts: [{ m: B('well'), x: 1, z: 1, s: 1.5 }] });

// ── Aldea y decoración ───────────────────────────────────────────────────
const homes = [
  ['home_A', 'red'], ['home_B', 'red'], ['home_A', 'red'], ['home_A', 'yellow'], ['home_B', 'yellow'], ['home_A', 'blue'],
];
homes.forEach(([h, c], i) => jobs.push({ name: `house_${i}`, parts: [{ m: B(h, c), x: 0.5, z: 0.5, s: h === 'home_B' ? 1.05 : 1.2, rot: [0, -90, 180, 90, -90, 0][i] }] }));
jobs.push({ name: 'house_big_0', parts: [{ m: B('tavern', 'red'), x: 1, z: 0.5, s: 1.15, rot: -90 }] });
jobs.push({ name: 'house_big_1', parts: [{ m: B('home_B', 'red'), x: 0.6, z: 0.5, s: 1.1 }, { m: B('home_A', 'red'), x: 1.5, z: 0.5, s: 1.0, rot: -90 }] });

['tree_single_A', 'tree_single_B'].forEach((t, i) => {
  jobs.push({ name: `tree_${i}`, parts: [{ m: NAT(t), x: 0, z: 0, s: 1.35 }] });
  jobs.push({ name: `tree_${i}_s`, parts: [{ m: NAT(t), x: 0, z: 0, s: 1.05, rot: 120 }] });
});
['trees_A_small', 'trees_B_small', 'trees_A_medium', 'trees_B_medium'].forEach((t, i) =>
  jobs.push({ name: `grove_${i}`, parts: [{ m: NAT(t), x: 0, z: 0, s: 0.9, rot: i * 50 }] }),
);
['A', 'B', 'C', 'D', 'E'].forEach((r, i) => jobs.push({ name: `rock_${i}`, parts: [{ m: NAT(`rock_single_${r}`), x: 0, z: 0, s: 2.6 }] }));
['A', 'B', 'C'].forEach((m, i) => {
  jobs.push({ name: `mountain_${i}`, parts: [{ m: NAT(`mountain_${m}`), x: 0, z: 0, s: 6.5, rot: i * 70 }] });
  jobs.push({ name: `mountain_${i}_g`, parts: [{ m: NAT(`mountain_${m}_grass_trees`), x: 0, z: 0, s: 5, rot: i * 50 + 20 }] });
  jobs.push({ name: `hill_${i}`, parts: [{ m: NAT(`hills_${m}_trees`), x: 0, z: 0, s: 3.2, rot: i * 40 }] });
});
['barrel', 'crate_A_big', 'crate_B_small', 'sack', 'wheelbarrow', 'resource_lumber'].forEach((p, i) =>
  jobs.push({ name: `prop_${i}`, parts: [{ m: P(p), x: 0, z: 0, s: 1.3, rot: i * 35 }] }),
);

import worldJobs from './world.config.mjs';
jobs.push(...worldJobs);

export default jobs;
