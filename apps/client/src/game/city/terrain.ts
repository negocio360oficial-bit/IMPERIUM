import { TH, TW, rng, tone, type Pt } from '../art/iso';
import {
  FIELDS,
  PLAZA,
  RIVER,
  ROADS,
  STREAM,
  insideWalls,
  isMountain,
  type Polyline,
} from './layout';

/**
 * Pintor del terreno: hierba, roca, campos, caminos, plaza y agua se pintan
 * en un único lienzo (a resolución reducida) que sirve de suelo.
 */

export const toWorld = (gx: number, gy: number): Pt => [(gx - gy) * (TW / 2), (gx + gy) * (TH / 2)];
export const toGrid = (wx: number, wy: number): Pt => [(wx / (TW / 2) + wy / (TH / 2)) / 2, (wy / (TH / 2) - wx / (TW / 2)) / 2];

export const VIEW = { minX: -2500, maxX: 2500, minY: -150, maxY: 2900 };

export interface GroundResult {
  canvas: HTMLCanvasElement;
  scale: number;
}

function grassPattern(ctx: CanvasRenderingContext2D, seed: number, colors: string[]) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  const r = rng(seed);
  for (let i = 0; i < 5200; i++) {
    g.strokeStyle = colors[Math.floor(r() * colors.length)]!;
    g.globalAlpha = 0.25 + r() * 0.5;
    g.lineWidth = 1 + r();
    const x = r() * 256;
    const y = r() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 3, y - 2 - r() * 4);
    g.stroke();
  }
  return ctx.createPattern(c, 'repeat')!;
}

function strokePolyline(ctx: CanvasRenderingContext2D, pts: Polyline) {
  ctx.beginPath();
  pts.forEach(([gx, gy], i) => {
    const [x, y] = toWorld(gx, gy);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.stroke();
}

export function paintGround(scale = 0.6): GroundResult {
  const W = VIEW.maxX - VIEW.minX;
  const H = VIEW.maxY - VIEW.minY;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(W * scale);
  canvas.height = Math.ceil(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.translate(-VIEW.minX, -VIEW.minY);
  const r = rng(4242);

  // 1. Hierba base
  ctx.fillStyle = '#74a147';
  ctx.fillRect(VIEW.minX, VIEW.minY, W, H);
  // 2. Manchas grandes de variación
  for (let i = 0; i < 520; i++) {
    const x = VIEW.minX + r() * W;
    const y = VIEW.minY + r() * H;
    const rad = 60 + r() * 220;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const col = r() < 0.5 ? 'rgba(160,195,80,0.16)' : 'rgba(60,110,40,0.14)';
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, rad, rad * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Textura muy suave: estilo plano, a juego con los modelos low-poly.
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = grassPattern(ctx, 7, ['#86b552', '#68973f']);
  ctx.fillRect(VIEW.minX, VIEW.minY, W, H);
  ctx.globalAlpha = 1;

  // 3. Zonas por muestreo (roca, suelo urbano)
  const STEP = 22;
  for (let wy = VIEW.minY; wy < VIEW.maxY; wy += STEP) {
    for (let wx = VIEW.minX; wx < VIEW.maxX; wx += STEP) {
      const jx = wx + (r() - 0.5) * STEP;
      const jy = wy + (r() - 0.5) * STEP;
      const [gx, gy] = toGrid(jx, jy);
      if (isMountain(gx, gy)) {
        ctx.fillStyle = tone(r() < 0.5 ? '#8d9474' : '#7f8868', 0.96 + r() * 0.08, 0.9);
        ctx.beginPath();
        ctx.ellipse(jx, jy, 18 + r() * 10, 10 + r() * 6, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (insideWalls(gx, gy, 0.2)) {
        if (r() < 0.55) {
          ctx.fillStyle = tone(r() < 0.5 ? '#a4b05f' : '#8fae4f', 0.95 + r() * 0.1, 0.3);
          ctx.beginPath();
          ctx.ellipse(jx, jy, 16 + r() * 14, 9 + r() * 7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  // Grava/roca con detalle
  for (let i = 0; i < 2600; i++) {
    const x = VIEW.minX + r() * W;
    const y = VIEW.minY + r() * H;
    const [gx, gy] = toGrid(x, y);
    if (!isMountain(gx, gy)) continue;
    ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(30,25,20,0.1)';
    ctx.fillRect(x, y, 3 + r() * 8, 2 + r() * 3);
  }

  // 4. Campos de cultivo
  for (const f of FIELDS) {
    const corners: Pt[] = [toWorld(f.x, f.y), toWorld(f.x + f.w, f.y), toWorld(f.x + f.w, f.y + f.d), toWorld(f.x, f.y + f.d)];
    const golden = r() < 0.7;
    ctx.save();
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.closePath();
    ctx.fillStyle = golden ? '#eab64c' : '#9cc04f';
    ctx.fill();
    ctx.clip();
    const rows = Math.round(f.d * 7);
    for (let k = 0; k <= rows; k++) {
      const t = k / rows;
      const a = toWorld(f.x, f.y + t * f.d);
      const b = toWorld(f.x + f.w, f.y + t * f.d);
      ctx.strokeStyle = golden ? (k % 2 ? 'rgba(190,130,40,0.45)' : 'rgba(255,220,120,0.45)') : k % 2 ? 'rgba(80,120,40,0.4)' : 'rgba(190,220,110,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
    }
    for (let i = 0; i < f.w * f.d * 12; i++) {
      const p = toWorld(f.x + r() * f.w, f.y + r() * f.d);
      ctx.fillStyle = golden ? (r() < 0.5 ? 'rgba(255,235,150,0.5)' : 'rgba(140,100,30,0.4)') : 'rgba(40,70,20,0.35)';
      ctx.fillRect(p[0], p[1] - 3, 1.5, 4);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(150,95,50,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.closePath();
    ctx.stroke();
  }

  // 5. Agua (antes que los caminos, que la cruzan por el puente)
  paintWater(ctx, r);

  // 6. Caminos
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const road of ROADS) {
    ctx.strokeStyle = 'rgba(120,80,45,0.5)';
    ctx.lineWidth = road.width * 62 + 8;
    strokePolyline(ctx, road.pts);
  }
  for (const road of ROADS) {
    ctx.strokeStyle = '#d4a46c';
    ctx.lineWidth = road.width * 62;
    strokePolyline(ctx, road.pts);
  }
  // Adoquinado
  for (const road of ROADS) {
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i]!;
      const b = road.pts[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.round(len * 14 * road.width);
      for (let k = 0; k < n; k++) {
        const t = r();
        const off = (r() - 0.5) * road.width * 0.9;
        const nx = -(b[1] - a[1]) / len;
        const ny = (b[0] - a[0]) / len;
        const p = toWorld(a[0] + (b[0] - a[0]) * t + nx * off, a[1] + (b[1] - a[1]) * t + ny * off);
        ctx.fillStyle = r() < 0.5 ? 'rgba(240,205,150,0.6)' : 'rgba(160,110,65,0.45)';
        ctx.beginPath();
        ctx.ellipse(p[0], p[1], 3 + r() * 3, 1.6 + r() * 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Puente de tablones sobre el río (las barandillas son sprites).
  {
    const x0 = 23.35;
    const x1 = 24.65;
    const y0 = RIVER.y0 - 0.5;
    const y1 = RIVER.y1 + 0.5;
    const deck: Pt[] = [toWorld(x0, y0), toWorld(x1, y0), toWorld(x1, y1), toWorld(x0, y1)];
    ctx.fillStyle = 'rgba(40,30,20,0.35)';
    ctx.beginPath();
    deck.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1] + 10) : ctx.moveTo(p[0], p[1] + 10)));
    ctx.fill();
    ctx.fillStyle = '#a8693c';
    ctx.beginPath();
    deck.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.fill();
    for (let y = y0 + 0.18; y < y1; y += 0.22) {
      const a = toWorld(x0, y);
      const b = toWorld(x1, y);
      ctx.strokeStyle = 'rgba(70,40,20,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
    }
  }

  // 7. Plaza
  const pc = toWorld(PLAZA.x, PLAZA.y);
  const prx = PLAZA.r * (TW / 2) * Math.SQRT2;
  ctx.fillStyle = 'rgba(90,85,75,0.5)';
  ctx.beginPath();
  ctx.ellipse(pc[0], pc[1], prx + 8, prx / 2 + 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#b9b6aa';
  ctx.beginPath();
  ctx.ellipse(pc[0], pc[1], prx, prx / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let ring = 0.2; ring < 1; ring += 0.12) {
    ctx.strokeStyle = 'rgba(120,115,100,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(pc[0], pc[1], prx * ring, (prx / 2) * ring, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  return { canvas, scale };
}

function bandPolygon(r: () => number, a: (t: number) => Pt, b: (t: number) => Pt, n: number): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const w1 = (r() - 0.5) * 0.25;
    const w2 = (r() - 0.5) * 0.25;
    const pa = a(t);
    const pb = b(t);
    left.push(toWorld(pa[0] + w1, pa[1] + w1));
    right.push(toWorld(pb[0] + w2, pb[1] + w2));
  }
  return [...left, ...right.reverse()];
}

function paintWater(ctx: CanvasRenderingContext2D, r: () => number) {
  const river = bandPolygon(
    r,
    (t) => [-14 + t * 74, RIVER.y0],
    (t) => [-14 + t * 74, RIVER.y1],
    60,
  );
  const stream = bandPolygon(
    r,
    (t) => [STREAM.x0, STREAM.yTop + t * (RIVER.y1 - STREAM.yTop)],
    (t) => [STREAM.x1, STREAM.yTop + t * (RIVER.y1 - STREAM.yTop)],
    30,
  );
  const fill = (pts: Pt[], style: string | CanvasGradient, grow = 0) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    if (grow) {
      ctx.lineWidth = grow;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = style;
      ctx.stroke();
    }
    ctx.fillStyle = style;
    ctx.fill();
  };
  // Orilla arenosa y verde húmedo
  fill(river, '#5f9440', 46);
  fill(stream, '#5f9440', 40);
  fill(river, '#e2c88c', 22);
  fill(stream, '#e2c88c', 18);
  const g = ctx.createLinearGradient(0, toWorld(0, RIVER.y0)[1] - 400, 0, toWorld(0, RIVER.y1)[1] + 400);
  g.addColorStop(0, '#5cc0d4');
  g.addColorStop(1, '#3fa3c2');
  fill(river, g);
  fill(stream, '#56b8cf');
  // Brillos y ondas
  ctx.save();
  ctx.beginPath();
  [river, stream].forEach((pts) => {
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  });
  ctx.clip();
  for (let i = 0; i < 500; i++) {
    const gx = -14 + r() * 74;
    const gy = r() < 0.75 ? RIVER.y0 + r() * (RIVER.y1 - RIVER.y0) : STREAM.yTop + r() * (RIVER.y1 - STREAM.yTop);
    const p = toWorld(r() < 0.75 ? gx : STREAM.x0 + r() * (STREAM.x1 - STREAM.x0), gy);
    ctx.strokeStyle = `rgba(220,240,250,${0.12 + r() * 0.3})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(p[0] + 8 + r() * 14, p[1] + 4 + r() * 6);
    ctx.stroke();
  }
  ctx.restore();
}
