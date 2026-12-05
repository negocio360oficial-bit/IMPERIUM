import { ISLANDS } from '@imperium/shared';
import { MAP_SIZE, type KingdomDTO } from '@imperium/shared';
import { hexToRgb, rng } from '../art/iso';
import { SPRITES } from '../art/sprites';

/**
 * Terreno del mapa del mundo, generado de forma determinista y pintado una sola
 * vez en un lienzo isométrico: océano, costa, praderas, bosques, montañas,
 * ríos, caminos y los territorios de cada reino con sus fronteras.
 *
 * Proyección del mundo: casilla (x, y) → wx = (x - y)·TILE_W/2, wy = (x + y)·TILE_H/2.
 * Solo decorado: la posición de ciudades y campamentos la da el servidor.
 */

export const TILE_W = 96;
export const TILE_H = 48;

/** Centro de la casilla (x, y) en coordenadas del mundo. */
export function tileToWorld(x: number, y: number): [number, number] {
  const cx = x + 0.5;
  const cy = y + 0.5;
  return [(cx - cy) * (TILE_W / 2), (cx + cy) * (TILE_H / 2)];
}

/** Inversa de tileToWorld (casilla con decimales). */
export function worldToTile(wx: number, wy: number): [number, number] {
  const a = wx / (TILE_W / 2);
  const b = wy / (TILE_H / 2);
  return [(a + b) / 2 - 0.5, (b - a) / 2 - 0.5];
}

/** Margen de océano alrededor del mapa, en casillas. */
const PAD = 10;
const SPAN = MAP_SIZE + PAD * 2;
/** Píxeles por casilla del lienzo cenital intermedio. */
const S = 12;
/** Ancho de casilla en el lienzo isométrico (el sprite final se escala ×TILE_W/ISO_TW). */
const ISO_TW = 40;
const ISO_TH = ISO_TW / 2;
export const TERRAIN_SCALE = TILE_W / ISO_TW;

// ── Ruido de valor ──────────────────────────────────────────────────────
function hash(ix: number, iy: number, seed: number) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x: number, y: number, seed: number, oct = 4) {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += noise(x * f, y * f, seed + i * 17) * amp;
    f *= 2;
    amp *= 0.5;
  }
  return v / (1 - Math.pow(0.5, oct));
}

/** Distancia a la costa (negativa en el mar). Misma elipse que usa el servidor para los campamentos. */
export function landness(x: number, y: number) {
  const nx = (x / MAP_SIZE - 0.5) * 2;
  const ny = (y / MAP_SIZE - 0.5) * 2;
  const r = Math.hypot(nx * 0.95, ny * 1.05) + (fbm(x * 0.09, y * 0.09, 11, 4) - 0.5) * 0.16;
  const base = 0.92 - r;
  // Islas de las aldeas (fuera de la costa): solo se llega en barco.
  let isle = -1;
  for (const i of ISLANDS) isle = Math.max(isle, 0.3 - Math.hypot(x - i.x, y - i.y) * (0.29 / i.r) + (fbm(x * 0.3, y * 0.3, 5, 2) - 0.5) * 0.05);
  return Math.max(base, isle);
}
const elevation = (x: number, y: number) => fbm(x * 0.07, y * 0.07, 3, 4);
const forestness = (x: number, y: number) => fbm(x * 0.11 + 40, y * 0.11, 7, 3);

export interface Poi {
  x: number;
  y: number;
}

export interface TerrainInput {
  kingdoms: KingdomDTO[];
  pois: Poi[];
  /** Imagen de un sprite KayKit ya cargado (para montañas, árboles...). */
  image: (name: string) => CanvasImageSource | null;
}

interface Deco {
  name: string;
  x: number;
  y: number;
  s: number;
  flip?: boolean;
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
const C = {
  deep: [30, 68, 100],
  sea: [44, 100, 130],
  shallow: [64, 132, 150],
  foam: [196, 222, 214],
  sand: [214, 192, 136],
  grass: [104, 146, 64],
  grassLight: [138, 172, 82],
  grassDry: [160, 160, 92],
  forest: [62, 104, 46],
  rock: [130, 122, 104],
};

/** Pinta el terreno completo. Devuelve el lienzo isométrico listo para usar como textura. */
export function paintWorld({ kingdoms, pois, image }: TerrainInput): HTMLCanvasElement {
  const N = SPAN * S;
  const top = document.createElement('canvas');
  top.width = N;
  top.height = N;
  const g = top.getContext('2d')!;
  const img = g.createImageData(N, N);
  const px = img.data;

  const ks = kingdoms.map((k) => ({ x: k.x * MAP_SIZE, y: k.y * MAP_SIZE, rgb: hexToRgb(k.color), own: k.isOwn }));
  const near = (x: number, y: number, r: number) => pois.some((p) => (p.x + 0.5 - x) ** 2 + (p.y + 0.5 - y) ** 2 < r * r);

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = i / S - PAD;
      const y = j / S - PAD;
      const l = landness(x, y);
      let col: number[];
      if (l < 0) {
        const depth = Math.min(1, -l / 0.22);
        col = depth < 0.12 ? mix(C.foam, C.shallow, depth / 0.12) : depth < 0.45 ? mix(C.shallow, C.sea, (depth - 0.12) / 0.33) : mix(C.sea, C.deep, (depth - 0.45) / 0.55);
        const w = noise(x * 0.8, y * 2.2, 91);
        col = col.map((v) => v + (w - 0.5) * 10);
      } else {
        const e = elevation(x, y);
        const f = forestness(x, y);
        const n = fbm(x * 0.5, y * 0.5, 29, 2);
        col = mix(C.grass, C.grassLight, Math.max(0, n - 0.35) * 1.6);
        col = mix(col, C.grassDry, Math.max(0, e - 0.55) * 1.4);
        if (f > 0.58) col = mix(col, C.forest, Math.min(1, (f - 0.58) * 6));
        if (e > 0.6) col = mix(col, C.rock, Math.min(1, (e - 0.6) * 6));
        if (l < 0.025) col = mix(C.sand, col, l / 0.025);
        // Territorio del reino más cercano y su frontera.
        if (ks.length) {
          let b1 = Infinity;
          let b2 = Infinity;
          let k1 = ks[0]!;
          for (const k of ks) {
            const d = Math.hypot(k.x - x, k.y - y);
            if (d < b1) {
              b2 = b1;
              b1 = d;
              k1 = k;
            } else if (d < b2) b2 = d;
          }
          const edge = b2 - b1;
          col = mix(col, k1.rgb, k1.own ? 0.2 : 0.13);
          if (l > 0.01) {
            if (edge < 0.16) col = mix(col, [32, 22, 12], 0.75);
            else if (edge < 1.1) col = mix(col, k1.rgb, (1 - (edge - 0.16) / 0.94) * (k1.own ? 0.55 : 0.4));
          }
        }
        const grain = (hash(i, j, 5) - 0.5) * 9;
        col = col.map((v) => v + grain);
      }
      const o = (j * N + i) * 4;
      px[o] = col[0]!;
      px[o + 1] = col[1]!;
      px[o + 2] = col[2]!;
      px[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  const r = rng(4242);
  const toTop = (x: number, y: number): [number, number] => [(x + PAD) * S, (y + PAD) * S];

  // Ríos: nacen en zonas altas y bajan hacia la costa.
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const sources: Poi[] = [];
  for (let t = 0; t < 400 && sources.length < 4; t++) {
    const x = 8 + r() * (MAP_SIZE - 16);
    const y = 8 + r() * (MAP_SIZE - 16);
    if (elevation(x, y) > 0.6 && landness(x, y) > 0.25 && !sources.some((s) => Math.hypot(s.x - x, s.y - y) < 16)) sources.push({ x, y });
  }
  for (const s0 of sources) {
    const pts: Poi[] = [s0];
    let { x, y } = s0;
    let ang = Math.atan2(y - MAP_SIZE / 2, x - MAP_SIZE / 2);
    for (let k = 0; k < 140 && landness(x, y) > -0.03; k++) {
      ang += (noise(k * 0.3, s0.x, 77) - 0.5) * 0.9;
      const out = Math.atan2(y - MAP_SIZE / 2, x - MAP_SIZE / 2);
      ang += Math.sin(out - ang) * 0.12;
      x += Math.cos(ang) * 0.6;
      y += Math.sin(ang) * 0.6;
      pts.push({ x, y });
    }
    const draw = (w: number, color: string) => {
      g.strokeStyle = color;
      g.beginPath();
      pts.forEach((p, idx) => {
        const width = w * (0.4 + Math.min(1, idx / 60) * 0.6);
        g.lineWidth = width * S;
        const [a, b] = toTop(p.x, p.y);
        if (idx === 0) g.moveTo(a, b);
        else g.lineTo(a, b);
      });
      g.stroke();
    };
    draw(0.62, 'rgba(176,160,110,0.9)');
    draw(0.44, 'rgb(52,112,140)');
    draw(0.2, 'rgba(120,180,200,0.7)');
  }

  // Caminos de tierra entre reinos vecinos.
  const edges = new Set<string>();
  ks.forEach((a, ia) => {
    ks.map((b, ib) => ({ ib, d: Math.hypot(a.x - b.x, a.y - b.y) }))
      .filter((o) => o.ib !== ia)
      .sort((p, q) => p.d - q.d)
      .slice(0, 2)
      .forEach(({ ib }) => edges.add(ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`));
  });
  for (const e of edges) {
    const [ia, ib] = e.split(':').map(Number);
    const a = ks[ia!]!;
    const b = ks[ib!]!;
    const mx = (a.x + b.x) / 2 + (r() - 0.5) * 6;
    const my = (a.y + b.y) / 2 + (r() - 0.5) * 6;
    const [ax, ay] = toTop(a.x, a.y);
    const [bx, by] = toTop(b.x, b.y);
    const [cx, cy] = toTop(mx, my);
    for (const [w, col, dash] of [
      [0.34, 'rgba(90,64,36,0.45)', []],
      [0.22, 'rgba(196,166,112,0.95)', []],
      [0.06, 'rgba(120,92,56,0.6)', [S * 0.4, S * 0.5]],
    ] as const) {
      g.strokeStyle = col;
      g.lineWidth = w * S;
      g.setLineDash([...dash]);
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(cx, cy, bx, by);
      g.stroke();
    }
    g.setLineDash([]);
  }

  // ── Proyección isométrica ──
  const W = SPAN * ISO_TW;
  const H = SPAN * ISO_TH;
  const iso = document.createElement('canvas');
  iso.width = W;
  iso.height = H;
  const ig = iso.getContext('2d')!;
  ig.fillStyle = `rgb(${C.deep.join(',')})`;
  ig.fillRect(0, 0, W, H);
  ig.imageSmoothingQuality = 'high';
  ig.setTransform(ISO_TW / (2 * S), ISO_TH / (2 * S), -ISO_TW / (2 * S), ISO_TH / (2 * S), W / 2, 0);
  ig.drawImage(top, 0, 0);
  ig.setTransform(1, 0, 0, 1, 0, 0);
  const toIso = (x: number, y: number): [number, number] => [W / 2 + (x - y) * (ISO_TW / 2), (x + y + 2 * PAD) * (ISO_TH / 2)];

  // Rejilla muy suave sobre tierra.
  ig.strokeStyle = 'rgba(20,14,6,0.07)';
  ig.lineWidth = 1;
  ig.beginPath();
  for (let i = 0; i <= MAP_SIZE; i += 1) {
    const [a1, b1] = toIso(i, 0);
    const [a2, b2] = toIso(i, MAP_SIZE);
    ig.moveTo(a1, b1);
    ig.lineTo(a2, b2);
    const [c1, d1] = toIso(0, i);
    const [c2, d2] = toIso(MAP_SIZE, i);
    ig.moveTo(c1, d1);
    ig.lineTo(c2, d2);
  }
  ig.stroke();

  // Destellos de oleaje en la costa.
  ig.strokeStyle = 'rgba(230,245,240,0.35)';
  ig.lineWidth = 1.2;
  for (let k = 0; k < 900; k++) {
    const x = -PAD + r() * SPAN;
    const y = -PAD + r() * SPAN;
    const l = landness(x, y);
    if (l > -0.005 || l < -0.12) continue;
    const [a, b] = toIso(x, y);
    ig.beginPath();
    ig.moveTo(a - 4, b);
    ig.quadraticCurveTo(a, b - 2, a + 4, b);
    ig.stroke();
  }

  // ── Decorado: montañas, colinas, bosques, rocas ──
  const decos: Deco[] = [];
  const unit = ISO_TW / 128;
  for (let y = -2; y < MAP_SIZE + 2; y += 1.6) {
    for (let x = -2; x < MAP_SIZE + 2; x += 1.6) {
      const jx = x + (r() - 0.5) * 1.2;
      const jy = y + (r() - 0.5) * 1.2;
      const l = landness(jx, jy);
      if (l < 0.05) continue;
      const e = elevation(jx, jy);
      if (e > 0.63 && !near(jx, jy, 3.2)) {
        const variant = Math.floor(r() * 3);
        decos.push({ name: `mountain_${variant}${r() < 0.45 ? '_g' : ''}`, x: jx, y: jy, s: unit * (0.32 + r() * 0.1), flip: r() < 0.5 });
      } else if (e > 0.57 && r() < 0.5 && !near(jx, jy, 2.4)) {
        decos.push({ name: `hill_${Math.floor(r() * 3)}`, x: jx, y: jy, s: unit * (0.28 + r() * 0.08), flip: r() < 0.5 });
      }
    }
  }
  for (let k = 0; k < 5200; k++) {
    const x = -1 + r() * (MAP_SIZE + 2);
    const y = -1 + r() * (MAP_SIZE + 2);
    const l = landness(x, y);
    if (l < 0.03) continue;
    const f = forestness(x, y);
    const e = elevation(x, y);
    if (e > 0.62) continue;
    if (near(x, y, 1.5)) continue;
    if (f > 0.58) {
      decos.push({ name: r() < 0.3 ? `grove_${Math.floor(r() * 4)}` : `tree_${Math.floor(r() * 2)}${r() < 0.5 ? '_s' : ''}`, x, y, s: unit * (0.5 + r() * 0.25), flip: r() < 0.5 });
    } else if (r() < 0.035) {
      decos.push({ name: r() < 0.6 ? `tree_${Math.floor(r() * 2)}_s` : `rock_${Math.floor(r() * 5)}`, x, y, s: unit * (0.45 + r() * 0.2), flip: r() < 0.5 });
    }
  }
  decos.sort((a, b) => a.x + a.y - (b.x + b.y));
  for (const d of decos) {
    const src = image(d.name);
    const info = SPRITES[d.name];
    if (!src || !info) continue;
    const [a, b] = toIso(d.x + 0.5, d.y + 0.5);
    ig.save();
    ig.translate(a, b);
    if (d.flip) ig.scale(-1, 1);
    ig.drawImage(src, -info.ax * d.s, -info.ay * d.s, info.w * d.s, info.h * d.s);
    ig.restore();
  }

  // Viñeta del océano exterior.
  const vg = ig.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
  vg.addColorStop(0, 'rgba(6,14,24,0)');
  vg.addColorStop(1, 'rgba(6,14,24,0.55)');
  ig.fillStyle = vg;
  ig.fillRect(0, 0, W, H);
  return iso;
}

/** Posición en el mundo de la esquina superior izquierda del lienzo de terreno. */
export function terrainOrigin(): [number, number] {
  const W = SPAN * ISO_TW;
  return [-(W / 2) * TERRAIN_SCALE, -PAD * 2 * (ISO_TH / 2) * TERRAIN_SCALE];
}

export const TERRAIN_SIZE = { w: SPAN * ISO_TW * TERRAIN_SCALE, h: SPAN * ISO_TH * TERRAIN_SCALE };
