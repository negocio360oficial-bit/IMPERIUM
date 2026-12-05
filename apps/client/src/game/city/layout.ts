import type { BuildingType } from '@imperium/shared';

/**
 * Plano de la ciudad del jugador (coordenadas de rejilla isométrica).
 *
 * Cada edificio del catálogo tiene una parcela fija. El plano es común a todas
 * las ciudades en esta etapa; en el futuro podrá personalizarse por jugador.
 */

export const MAP_N = 48;
export const WALL_MIN = 14;
export const WALL_MAX = 34;

export interface Plot {
  x: number;
  y: number;
  w: number;
  d: number;
}

export const BUILDING_PLOTS: Record<Exclude<BuildingType, 'wall'>, Plot> = {
  castle: { x: 16, y: 16, w: 7, d: 7 },
  town_hall: { x: 25, y: 16, w: 3, d: 3 },
  academy: { x: 29, y: 16, w: 3, d: 3 },
  sawmill: { x: 30, y: 20, w: 3, d: 3 },
  farm: { x: 30, y: 25, w: 3, d: 3 },
  barracks: { x: 16, y: 25, w: 4, d: 3 },
  smithy: { x: 26, y: 26, w: 3, d: 3 },
  warehouse: { x: 20, y: 29, w: 3, d: 3 },
  market: { x: 16, y: 30, w: 3, d: 3 },
  watchtower: { x: 26.2, y: 35.1, w: 2, d: 2 },
  quarry: { x: 29, y: 9, w: 3, d: 3 },
  iron_mine: { x: 36, y: 11, w: 3, d: 3 },
  workshop: { x: 20.6, y: 25, w: 3, d: 3 },
  harbor: { x: 29.5, y: 35, w: 3, d: 3 },
};

/** Puertas de la muralla. `axis` indica la orientación del lienzo de muralla. */
export const GATES = [
  { id: 'main', axis: 'x' as const, at: 24, line: WALL_MAX },
  { id: 'east', axis: 'y' as const, at: 24, line: WALL_MAX },
];

export const PLAZA = { x: 24, y: 24, r: 1.9 };
export const FOUNTAIN = { x: 23, y: 23 };
export const WINDMILL = { x: 26, y: 30 };

/** Campos de cultivo (casillas). */
export const FIELDS: Plot[] = [
  { x: 28, y: 29, w: 2.8, d: 2.2 },
  { x: 31, y: 29, w: 2.6, d: 2.2 },
  { x: 28, y: 31.6, w: 2.8, d: 2.0 },
  { x: 31, y: 31.6, w: 2.6, d: 2.0 },
  // Campos exteriores
  { x: 35.5, y: 27, w: 3.5, d: 2.6 },
  { x: 35.5, y: 30, w: 3.5, d: 2.8 },
  { x: 35.5, y: 33.2, w: 3.5, d: 2.6 },
];

export type Polyline = [number, number][];

export const ROADS: { pts: Polyline; width: number }[] = [
  { pts: [[24, 46], [24, 34], [24, 26]], width: 0.95 },
  { pts: [[22, 24], [19.6, 24], [19.6, 23.2]], width: 0.9 },
  { pts: [[26, 24], [28.6, 24], [28.6, 19.5], [25.8, 19.5]], width: 0.8 },
  { pts: [[28.6, 19.5], [30.4, 19.5]], width: 0.7 },
  { pts: [[28.6, 24], [36.5, 24], [36.5, 15]], width: 0.8 },
  { pts: [[36.5, 18], [33, 13], [31, 12.6]], width: 0.65 },
  { pts: [[16, 28.6], [33.6, 28.6]], width: 0.75 },
  { pts: [[24, 28.6], [24, 26]], width: 0.9 },
  { pts: [[21.4, 28.6], [21.4, 29.2]], width: 0.5 },
  { pts: [[17.4, 28.6], [17.4, 30.2]], width: 0.5 },
  // Camino del pueblo exterior
  { pts: [[24, 36], [12, 36], [6, 33]], width: 0.6 },
];

export const RIVER = { y0: 37.4, y1: 39.4 };
export const STREAM = { x0: 40.4, x1: 41.9, yTop: 10.5 };

/** Zonas de montaña (función de rejilla). */
export function isMountain(x: number, y: number): boolean {
  return y < 7 + Math.sin(x * 0.4) * 1.2 || (x > 34 && y < 10) || x + y < 18;
}

export function isWater(x: number, y: number): boolean {
  if (y >= RIVER.y0 && y <= RIVER.y1) return true;
  if (x >= STREAM.x0 && x <= STREAM.x1 && y >= STREAM.yTop && y <= RIVER.y1) return true;
  return false;
}

export function insideWalls(x: number, y: number, margin = 0): boolean {
  return x > WALL_MIN + margin && x < WALL_MAX - margin && y > WALL_MIN + margin && y < WALL_MAX - margin;
}

/** Distancia de un punto a una polilínea. */
function distToPolyline(px: number, py: number, pts: Polyline): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return best;
}

export function onRoad(x: number, y: number, pad = 0): boolean {
  return ROADS.some((r) => distToPolyline(x, y, r.pts) < r.width / 2 + pad);
}

function inPlot(x: number, y: number, p: Plot, pad = 0): boolean {
  return x >= p.x - pad && x < p.x + p.w + pad && y >= p.y - pad && y < p.y + p.d + pad;
}

/** ¿Está ocupada la casilla por algo que impida colocar decoración? */
export function occupied(x: number, y: number, pad = 0.3): boolean {
  if (Object.values(BUILDING_PLOTS).some((p) => inPlot(x, y, p, pad))) return true;
  if (FIELDS.some((p) => inPlot(x, y, p, pad))) return true;
  if (Math.hypot(x - PLAZA.x, y - PLAZA.y) < PLAZA.r + 0.6) return true;
  if (inPlot(x, y, { x: WINDMILL.x, y: WINDMILL.y, w: 2, d: 2 }, pad)) return true;
  if (onRoad(x, y, 0.35)) return true;
  if (isWater(x, y) || isWater(x + 0.5, y + 0.5)) return true;
  // Franja de muralla
  const nearWall = (v: number) => Math.abs(v - WALL_MIN) < 1 || Math.abs(v - WALL_MAX) < 1;
  if ((nearWall(x) && y > WALL_MIN - 1 && y < WALL_MAX + 1) || (nearWall(y) && x > WALL_MIN - 1 && x < WALL_MAX + 1)) return true;
  return false;
}

/** Rutas para los habitantes (ida y vuelta). */
export const WALK_ROUTES: Polyline[] = [
  [[24, 40], [24, 34], [24, 26.2], [22.4, 25.4], [21, 24], [19.6, 24]],
  [[19.6, 24], [22, 24], [24.8, 22.2], [26, 24], [28.6, 24], [28.6, 19.5], [26, 19.5]],
  [[16.5, 28.6], [24, 28.6], [33.4, 28.6]],
  [[28.6, 24], [36.5, 24], [36.5, 16], [37.3, 15]],
  [[36.5, 18], [33, 13], [31.4, 12.8]],
  [[24, 28.6], [24, 26.2], [25.8, 24.6], [28.6, 24], [30.4, 19.6]],
  [[24, 45], [24, 36], [12, 36], [7, 33.5]],
];
