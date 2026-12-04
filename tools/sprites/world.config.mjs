/**
 * Sprites del mapa del mundo y del visor de batallas (KayKit Medieval
 * Hexagon Pack, CC0). Coordenadas en casillas del mapa, centradas en (0,0):
 * el ancla del sprite es el centro de la composición.
 *
 *  w_castle_<color>_<1|2|3>  ciudad de un jugador según su Castillo (1-9, 10-19, 20+)
 *  w_camp_<1|2|3>, w_camp_ruin  campamentos de bandidos y campamento saqueado
 *  w_cloud_<0|1>              nubes que cruzan el mapa
 *  bt_fort_<color>_<0..3>     fortaleza vista de cerca según su Muralla (0, 1-9, 10-19, 20+)
 *  bt_camp                    campamento de bandidos visto de cerca
 */
const COLORS = ['red', 'blue', 'green', 'yellow'];
const B = (n, c) => `buildings/${c}/building_${n}_${c}`;
const N = (n) => `buildings/neutral/${n}`;
const NAT = (n) => `decoration/nature/${n}`;
const P = (n) => `decoration/props/${n}`;

const jobs = [];

// ── Ciudades en el mapa ──────────────────────────────────────────────────
for (const c of COLORS) {
  jobs.push({
    name: `w_castle_${c}_1`,
    parts: [
      { m: B('tower_A', c), x: 0, z: 0, s: 0.7 },
      { m: B('home_A', c), x: 0.55, z: 0.3, s: 0.4, rot: -90 },
      { m: B('home_B', c), x: -0.35, z: 0.6, s: 0.36 },
      { m: N('building_grain'), x: 0.75, z: -0.55, s: 0.42 },
      { m: N('fence_wood_straight'), x: 0.1, z: 0.95, s: 0.42 },
      { m: P(`flag_${c}`), x: -0.45, z: -0.45, s: 0.55 },
    ],
  });
  jobs.push({
    name: `w_castle_${c}_2`,
    parts: [
      { m: B('castle', c), x: 0, z: 0, s: 0.62 },
      { m: B('home_A', c), x: 0.95, z: 0.35, s: 0.38, rot: -90 },
      { m: B('home_B', c), x: 0.35, z: 1.0, s: 0.36 },
      { m: B('home_A', c), x: -0.7, z: 0.85, s: 0.34, rot: 180 },
      { m: B('windmill', c), x: 1.05, z: -0.75, s: 0.42, rot: 45 },
      { m: N('building_grain'), x: -0.95, z: -0.4, s: 0.45 },
      { m: P(`flag_${c}`), x: -0.6, z: -0.75, s: 0.6 },
    ],
  });
  // Nivel 20+: castillo amurallado con cuatro torres.
  const T = 1.0;
  const wallLen = 2 * T;
  const ws = 0.42;
  const sx = wallLen / 2 / ws / 2;
  jobs.push({
    name: `w_castle_${c}_3`,
    parts: [
      { m: B('castle', c), x: 0, z: 0, s: 0.72 },
      { m: N('wall_straight'), x: 0, z: -T, s: ws, sx },
      { m: N('wall_straight_gate'), x: 0, z: T, s: ws, sx },
      { m: N('wall_straight'), x: -T, z: 0, s: ws, sx, rot: 90 },
      { m: N('wall_straight'), x: T, z: 0, s: ws, sx, rot: 90 },
      ...[[-T, -T], [T, -T], [-T, T], [T, T]].map(([x, z]) => ({ m: B('tower_A', c), x, z, s: 0.36 })),
      { m: B('home_A', c), x: 1.65, z: 0.5, s: 0.36, rot: -90 },
      { m: B('home_B', c), x: 0.6, z: 1.65, s: 0.34 },
      { m: B('windmill', c), x: 1.55, z: -1.0, s: 0.42, rot: 45 },
      { m: N('building_grain'), x: -1.55, z: 0.6, s: 0.45 },
      { m: P(`flag_${c}`), x: 0.0, z: -0.3, s: 0.75 },
    ],
  });
}

// ── Campamentos de bandidos ──────────────────────────────────────────────
jobs.push({
  name: 'w_camp_1',
  parts: [
    { m: P('tent'), x: 0, z: 0, s: 1.32, rot: 20 },
    { m: P('tent'), x: 0.55, z: 0.35, s: 1.08, rot: -60 },
    { m: P('crate_A_small'), x: -0.45, z: 0.4, s: 1.2 },
    { m: P('barrel'), x: -0.25, z: 0.6, s: 1.2 },
    { m: P('weaponrack'), x: 0.25, z: -0.45, s: 1.2 },
  ],
});
jobs.push({
  name: 'w_camp_2',
  parts: [
    { m: P('tent'), x: 0, z: 0, s: 1.44, rot: 10 },
    { m: P('tent'), x: 0.7, z: 0.3, s: 1.2, rot: -70 },
    { m: P('tent'), x: -0.55, z: 0.5, s: 1.2, rot: 80 },
    { m: P('target'), x: 0.5, z: -0.55, s: 1.2, rot: -30 },
    { m: P('weaponrack'), x: -0.4, z: -0.45, s: 1.2 },
    { m: P('crate_A_big'), x: 0.2, z: 0.8, s: 1.08 },
    { m: N('fence_wood_straight'), x: 1.0, z: -0.2, s: 0.81, sx: 1.6, rot: 90 },
    { m: N('fence_wood_straight'), x: -0.2, z: 1.1, s: 0.81, sx: 1.6 },
  ],
});
jobs.push({
  name: 'w_camp_3',
  parts: [
    { m: B('tower_base', 'red'), x: -0.2, z: -0.3, s: 0.48 },
    { m: P('tent'), x: 0.55, z: 0.2, s: 1.44, rot: -40 },
    { m: P('tent'), x: -0.6, z: 0.6, s: 1.32, rot: 60 },
    { m: P('tent'), x: 0.3, z: 0.85, s: 1.2, rot: 10 },
    { m: P('weaponrack'), x: 0.8, z: -0.55, s: 1.2 },
    { m: P('flag_red'), x: -0.25, z: -0.3, s: 1.68 },
    { m: N('fence_wood_straight'), x: 1.15, z: 0.3, s: 0.86, sx: 1.6, rot: 90 },
    { m: N('fence_wood_straight'), x: -0.2, z: 1.3, s: 0.86, sx: 1.6 },
    { m: N('fence_wood_straight'), x: -1.15, z: -0.1, s: 0.86, sx: 1.6, rot: 90 },
  ],
});
jobs.push({
  name: 'w_camp_ruin',
  parts: [
    { m: N('building_destroyed'), x: 0, z: 0, s: 0.55 },
    { m: P('crate_open'), x: 0.55, z: 0.45, s: 1.08 },
    { m: P('barrel'), x: -0.5, z: 0.5, s: 1.08, rot: 40 },
    { m: P('crate_long_empty'), x: 0.4, z: -0.5, s: 1.08, rot: 30 },
  ],
});
jobs.push({ name: 'w_cloud_0', shadow: 0, parts: [{ m: NAT('cloud_big'), x: 0, z: 0, s: 2.2 }] });
jobs.push({ name: 'w_cloud_1', shadow: 0, parts: [{ m: NAT('cloud_small'), x: 0, z: 0, s: 2.0, rot: 40 }] });

// ── Visor de batallas: fortaleza de cerca ────────────────────────────────
// Cuadrado de lado 2L; la puerta está en el lado +Z (abajo a la izquierda en
// pantalla), por donde llega el atacante.
const L = 3;
for (const c of COLORS) {
  for (const tier of [0, 1, 2, 3]) {
    const parts = [];
    const keep = tier <= 1 ? { m: B('barracks', c), s: 1.5 } : { m: B('castle', c), s: tier === 2 ? 1.55 : 1.8 };
    parts.push({ ...keep, x: 0, z: -0.3 });
    parts.push({ m: B('home_A', c), x: -1.6, z: -1.5, s: 0.8, rot: 90 });
    parts.push({ m: B('home_B', c), x: 1.6, z: -1.6, s: 0.75 });
    parts.push({ m: P(`flag_${c}`), x: 0.9, z: 1.0, s: 1.1 });
    if (tier === 0) {
      // Empalizada de madera.
      for (const v of [-2, 0, 2]) {
        // El modelo de valla mide 1,16 en Z y está desplazado a x = -1 (borde de su hexágono):
        // se centra y, en los lados ±Z, se gira 90°.
        const fs = 1.5;
        const fz = 2 / (1.16 * fs);
        parts.push({ m: N(v === 0 ? 'fence_wood_straight_gate' : 'fence_wood_straight'), x: v, z: L - fs, s: fs, sz: fz, rot: 90 });
        parts.push({ m: N('fence_wood_straight'), x: v, z: -L - fs, s: fs, sz: fz, rot: 90 });
        parts.push({ m: N('fence_wood_straight'), x: L + fs, z: v, s: fs, sz: fz });
        parts.push({ m: N('fence_wood_straight'), x: -L + fs, z: v, s: fs, sz: fz });
      }
    } else {
      const ws = tier === 1 ? 0.9 : tier === 2 ? 1.05 : 1.2;
      const sx = 1 / ws;
      for (const v of [-2, 0, 2]) {
        parts.push({ m: N(v === 0 ? 'wall_straight_gate' : 'wall_straight'), x: v, z: L, s: ws, sx });
        parts.push({ m: N('wall_straight'), x: v, z: -L, s: ws, sx });
        parts.push({ m: N('wall_straight'), x: L, z: v, s: ws, sx, rot: 90 });
        parts.push({ m: N('wall_straight'), x: -L, z: v, s: ws, sx, rot: 90 });
      }
      if (tier >= 2) {
        const tw = tier === 2 ? B('tower_base', c) : B('tower_A', c);
        for (const [x, z] of [[-L, -L], [L, -L], [-L, L], [L, L]]) parts.push({ m: tw, x, z, s: tier === 2 ? 0.95 : 1.05 });
      }
      if (tier === 3) parts.push({ m: B('tower_catapult', c), x: 1.6, z: 1.3, s: 0.85 });
    }
    jobs.push({ name: `bt_fort_${c}_${tier}`, parts });
  }
}
jobs.push({
  name: 'bt_camp',
  parts: [
    { m: P('tent'), x: 0, z: -0.6, s: 3.0, rot: 10 },
    { m: P('tent'), x: 1.6, z: 0.3, s: 2.6, rot: -60 },
    { m: P('tent'), x: -1.6, z: 0.4, s: 2.6, rot: 70 },
    { m: P('tent'), x: -0.4, z: -2.2, s: 2.4, rot: 30 },
    { m: P('weaponrack'), x: 0.9, z: 1.5, s: 2.2 },
    { m: P('target'), x: -1.3, z: 1.6, s: 2.2, rot: 20 },
    { m: P('crate_A_big'), x: 1.8, z: -1.5, s: 2.0 },
    { m: P('barrel'), x: 2.2, z: -0.9, s: 2.0 },
    { m: P('crate_open'), x: -2.2, z: -1.3, s: 2.0 },
    { m: P('flag_red'), x: 0.2, z: 0.9, s: 2.4 },
    ...[-2, 0, 2].map((v) => ({ m: N('fence_wood_straight'), x: v, z: -3, s: 1.6, sx: 1.6 })),
    ...[-2, 0, 2].map((v) => ({ m: N('fence_wood_straight'), x: 3, z: v, s: 1.6, sx: 1.6, rot: 90 })),
    ...[-2, 0, 2].map((v) => ({ m: N('fence_wood_straight'), x: -3, z: v, s: 1.6, sx: 1.6, rot: 90 })),
  ],
});

export default jobs;
