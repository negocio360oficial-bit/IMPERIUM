/**
 * Primitivas de dibujo isométrico sobre Canvas 2D.
 *
 * Todo el arte de IMPERIUM se genera de forma procedural en tiempo de carga:
 * no se usan imágenes de terceros. Cada edificio se pinta en su propio canvas
 * (IsoCanvas) y después se registra como textura independiente en Phaser.
 *
 * Convenciones:
 *  - Rejilla (x, y) en casillas; z en píxeles verticales de pantalla.
 *  - Proyección 2:1: sx = (x - y) * TW/2, sy = (x + y) * TH/2 - z.
 *  - Luz desde arriba-izquierda: cara izquierda (+y) iluminada, cara derecha (+x) en sombra.
 */

export const TW = 128;
export const TH = 64;

export type Pt = [number, number];

// ── RNG determinista ────────────────────────────────────────────────────
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export type Rand = ReturnType<typeof rng>;

// ── Color ───────────────────────────────────────────────────────────────
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
/** Multiplica el brillo (f<1 oscurece, f>1 aclara hacia blanco). */
export function tone(hex: string, f: number, alpha = 1): string {
  const [r, g, b] = hexToRgb(hex);
  const ch = (c: number) => (f <= 1 ? c * f : c + (255 - c) * (f - 1));
  return `rgba(${Math.round(Math.min(255, ch(r)))},${Math.round(Math.min(255, ch(g)))},${Math.round(Math.min(255, ch(b)))},${alpha})`;
}
/** Variante de `tone` que devuelve hexadecimal (para materiales). */
export function toneHex(hex: string, f: number): string {
  const [r, g, b] = hexToRgb(hex);
  const ch = (c: number) => Math.round(Math.min(255, f <= 1 ? c * f : c + (255 - c) * (f - 1)));
  return '#' + [ch(r), ch(g), ch(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const c = A.map((v, i) => Math.round(v + (B[i]! - v) * t));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
export function jitter(hex: string, r: Rand, amount = 0.08): string {
  return tone(hex, 1 + (r() - 0.5) * 2 * amount);
}

// ── Geometría ───────────────────────────────────────────────────────────
export function lerp(a: Pt, b: Pt, t: number): Pt {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
/** Punto bilineal en un cuadrilátero (a=abajo-izq, b=abajo-der, c=arriba-der, d=arriba-izq). */
export function bil(q: Quad, u: number, v: number): Pt {
  return lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v);
}
export type Quad = [Pt, Pt, Pt, Pt];

export function poly(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
}
export function fillPoly(ctx: CanvasRenderingContext2D, pts: Pt[], fill: string | CanvasGradient | CanvasPattern) {
  poly(ctx, pts);
  ctx.fillStyle = fill;
  ctx.fill();
}

function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Desplazamiento en pantalla de la sombra por píxel de altura. */
const SHADOW_DX = 0.62;
const SHADOW_DY = 0.12;

// ── Materiales ──────────────────────────────────────────────────────────
export const PALETTE = {
  stone: '#b9ad97',
  stoneLight: '#cfc4ae',
  stoneDark: '#8e8473',
  wallStone: '#a99d88',
  plaster: '#e6d8b8',
  timber: '#5a3d26',
  wood: '#8a5a33',
  woodLight: '#a8743f',
  roofRed: '#b4462e',
  roofRedDark: '#8e3322',
  roofBlue: '#3f5f99',
  roofSlate: '#56606e',
  thatch: '#c49a52',
  gold: '#e2b84c',
  banner: '#a31f24',
  window: '#2a1f17',
  glow: '#ffcf6b',
  grass: '#6f9a3c',
  dirt: '#a98b5f',
  water: '#3f8fb8',
} as const;

export interface IsoCanvasOptions {
  /** Huella en casillas. */
  w: number;
  d: number;
  /** Píxeles por encima del vértice superior de la huella. */
  headroom: number;
  /** Margen derecho para sombras. */
  marginRight?: number;
  marginLeft?: number;
  marginBottom?: number;
  seed?: number;
}

/**
 * Lienzo isométrico local de un objeto. El píxel (ox, oy) corresponde a la
 * esquina (0,0,0) de su huella, que se alinea con la casilla de origen en el mundo.
 */
export class IsoCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly ox: number;
  readonly oy: number;
  readonly rand: Rand;
  private shadowCanvas: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  /** Punto (local) donde anclar el rótulo del edificio. */
  labelAnchor: Pt;

  constructor(readonly opt: IsoCanvasOptions) {
    const ml = opt.marginLeft ?? 16;
    const mr = opt.marginRight ?? 120;
    const mb = opt.marginBottom ?? 24;
    const width = Math.ceil((opt.w + opt.d) * (TW / 2) + ml + mr);
    const height = Math.ceil(opt.headroom + (opt.w + opt.d) * (TH / 2) + mb);
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d')!;
    this.shadowCanvas = document.createElement('canvas');
    this.shadowCanvas.width = width;
    this.shadowCanvas.height = height;
    this.sctx = this.shadowCanvas.getContext('2d')!;
    this.ox = ml + opt.d * (TW / 2);
    this.oy = opt.headroom;
    this.rand = rng(opt.seed ?? 1);
    this.labelAnchor = [this.ox + ((opt.w - opt.d) * TW) / 4, opt.headroom * 0.35];
  }

  P(x: number, y: number, z = 0): Pt {
    return [this.ox + (x - y) * (TW / 2), this.oy + (x + y) * (TH / 2) - z];
  }

  // ── Sombras ──────────────────────────────────────────────────────────
  castBox(x: number, y: number, w: number, d: number, h: number, z = 0) {
    const base: Pt[] = [this.P(x, y, z), this.P(x + w, y, z), this.P(x + w, y + d, z), this.P(x, y + d, z)];
    const top = base.map((p): Pt => [p[0] + (h + z) * SHADOW_DX, p[1] + (h + z) * SHADOW_DY + z]);
    const ground = base.map((p): Pt => [p[0], p[1] + z]);
    fillPoly(this.sctx, convexHull([...ground, ...top]), '#000');
  }
  castCyl(cx: number, cy: number, r: number, h: number) {
    const c = this.P(cx, cy, 0);
    const rx = r * (TW / 2) * Math.SQRT2;
    const ry = rx / 2;
    const s = this.sctx;
    s.fillStyle = '#000';
    s.beginPath();
    s.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI * 2);
    s.fill();
    s.beginPath();
    s.ellipse(c[0] + h * SHADOW_DX, c[1] + h * SHADOW_DY, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
    s.fill();
    // Banda que une base y proyección.
    const ang = Math.atan2(h * SHADOW_DY, h * SHADOW_DX) + Math.PI / 2;
    const ox = Math.cos(ang) * rx;
    const oy = Math.sin(ang) * ry;
    fillPoly(s, [
      [c[0] - ox, c[1] - oy],
      [c[0] + ox, c[1] + oy],
      [c[0] + h * SHADOW_DX + ox * 0.8, c[1] + h * SHADOW_DY + oy * 0.8],
      [c[0] + h * SHADOW_DX - ox * 0.8, c[1] + h * SHADOW_DY - oy * 0.8],
    ], '#000');
  }
  castBlob(x: number, y: number, rx: number, ry: number) {
    const c = this.P(x, y, 0);
    this.sctx.fillStyle = '#000';
    this.sctx.beginPath();
    this.sctx.ellipse(c[0] + rx * 0.25, c[1] + ry * 0.2, rx, ry, 0, 0, Math.PI * 2);
    this.sctx.fill();
  }
  flushShadows(alpha = 0.3) {
    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.filter = 'blur(2px)';
    this.ctx.drawImage(this.shadowCanvas, 0, 0);
    this.ctx.restore();
    this.sctx.clearRect(0, 0, this.shadowCanvas.width, this.shadowCanvas.height);
  }

  // ── Suelo ────────────────────────────────────────────────────────────
  groundPatch(x: number, y: number, w: number, d: number, color: string, alpha = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    fillPoly(ctx, [this.P(x, y), this.P(x + w, y), this.P(x + w, y + d), this.P(x, y + d)], color);
    // Moteado
    const r = this.rand;
    for (let i = 0; i < w * d * 40; i++) {
      const p = this.P(x + r() * w, y + r() * d);
      ctx.fillStyle = tone(color, 0.8 + r() * 0.35, 0.5);
      ctx.fillRect(p[0], p[1], 2 + r() * 3, 1 + r() * 2);
    }
    ctx.restore();
  }

  // ── Volúmenes ────────────────────────────────────────────────────────
  /** Caras visibles de un prisma: izquierda (+y), derecha (+x) y superior. */
  boxFaces(x: number, y: number, z: number, w: number, d: number, h: number) {
    const P = this.P.bind(this);
    const left: Quad = [P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)];
    const right: Quad = [P(x + w, y + d, z), P(x + w, y, z), P(x + w, y, z + h), P(x + w, y + d, z + h)];
    const top: Quad = [P(x, y + d, z + h), P(x + w, y + d, z + h), P(x + w, y, z + h), P(x, y, z + h)];
    return { left, right, top };
  }

  box(
    x: number, y: number, z: number, w: number, d: number, h: number,
    mat: Material, opts: { top?: boolean; topColor?: string } = {},
  ) {
    const f = this.boxFaces(x, y, z, w, d, h);
    paintFace(this.ctx, f.left, mat, 1.0, this.rand, w * TW * 0.7, h);
    paintFace(this.ctx, f.right, mat, 0.68, this.rand, d * TW * 0.7, h);
    if (opts.top !== false) {
      fillPoly(this.ctx, f.top, opts.topColor ?? tone(mat.color, 1.08));
    }
    // Arista vertical frontal
    this.ctx.strokeStyle = tone(mat.color, 1.25, 0.5);
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(...f.left[1]);
    this.ctx.lineTo(...f.left[2]);
    this.ctx.stroke();
    return f;
  }

  /** Almenas sobre el borde superior frontal de un prisma. */
  crenels(x: number, y: number, z: number, w: number, d: number, mat: Material, size = 0.22, h = 9) {
    const step = size * 2;
    // Borde trasero primero (visibles por detrás), luego frontales.
    const merlon = (mx: number, my: number) => this.box(mx, my, z, size, size, h, mat);
    for (let i = 0; i + size <= w + 0.001; i += step) merlon(x + i, y);
    for (let j = step; j + size <= d + 0.001; j += step) merlon(x, y + j);
    for (let j = step; j + size <= d + 0.001; j += step) merlon(x + w - size, y + j);
    for (let i = 0; i + size <= w + 0.001; i += step) merlon(x + i, y + d - size);
  }

  /** Tejado a dos aguas. `axis`='x': cumbrera paralela al eje x. */
  gableRoof(x: number, y: number, z: number, w: number, d: number, h: number, color: string, axis: 'x' | 'y' = 'x', over = 0.12) {
    const P = this.P.bind(this);
    const ctx = this.ctx;
    x -= over; y -= over; w += over * 2; d += over * 2;
    if (axis === 'x') {
      const ym = y + d / 2;
      const back: Quad = [P(x, y, z), P(x + w, y, z), P(x + w, ym, z + h), P(x, ym, z + h)];
      const front: Quad = [P(x, y + d, z), P(x + w, y + d, z), P(x + w, ym, z + h), P(x, ym, z + h)];
      roofSlope(ctx, back, tone(color, 0.75), this.rand, 6);
      // Hastial derecho
      const gable: Pt[] = [P(x + w - over, y + d - over, z), P(x + w - over, y + over, z), P(x + w - over, ym, z + h - over * 20)];
      fillPoly(ctx, gable, tone(PALETTE.plaster, 0.72));
      roofSlope(ctx, front, color, this.rand, Math.max(5, Math.round(h / 7)));
      ridge(ctx, P(x, ym, z + h), P(x + w, ym, z + h), color);
    } else {
      const xm = x + w / 2;
      const back: Quad = [P(x, y + d, z), P(x, y, z), P(xm, y, z + h), P(xm, y + d, z + h)];
      const front: Quad = [P(x + w, y + d, z), P(x + w, y, z), P(xm, y, z + h), P(xm, y + d, z + h)];
      roofSlope(ctx, back, tone(color, 1.0), this.rand, Math.max(5, Math.round(h / 7)));
      const gable: Pt[] = [P(x + over, y + d - over, z), P(x + w - over, y + d - over, z), P(xm, y + d - over, z + h - over * 20)];
      fillPoly(ctx, gable, tone(PALETTE.plaster, 0.95));
      roofSlope(ctx, front, tone(color, 0.7), this.rand, Math.max(5, Math.round(h / 7)));
      ridge(ctx, P(xm, y, z + h), P(xm, y + d, z + h), color);
    }
  }

  /** Tejado a cuatro aguas / piramidal. */
  hipRoof(x: number, y: number, z: number, w: number, d: number, h: number, color: string, over = 0.12) {
    const P = this.P.bind(this);
    const ctx = this.ctx;
    x -= over; y -= over; w += over * 2; d += over * 2;
    const inset = Math.min(w, d) / 2;
    const r1: Pt = w >= d ? P(x + inset, y + d / 2, z + h) : P(x + w / 2, y + inset, z + h);
    const r2: Pt = w >= d ? P(x + w - inset, y + d / 2, z + h) : P(x + w / 2, y + d - inset, z + h);
    const c00 = P(x, y, z), c10 = P(x + w, y, z), c11 = P(x + w, y + d, z), c01 = P(x, y + d, z);
    const rows = Math.max(5, Math.round(h / 7));
    if (w >= d) {
      fillPoly(ctx, [c00, c10, r2, r1], tone(color, 0.8));
      roofSlope(ctx, [c01, c11, r2, r1], color, this.rand, rows); // frente-izq
      roofTri(ctx, c11, c10, r2, tone(color, 0.68), this.rand, rows); // derecha
    } else {
      fillPoly(ctx, [c00, c01, r2, r1], tone(color, 0.85));
      roofTri(ctx, c01, c11, r2, color, this.rand, rows);
      roofSlope(ctx, [c11, c10, r1, r2], tone(color, 0.68), this.rand, rows);
    }
    ridge(ctx, r1, r2, color);
  }

  /** Torre cilíndrica con mampostería, opcionalmente con almenas. */
  cylinder(cx: number, cy: number, z: number, r: number, h: number, mat: Material, opts: { crenels?: boolean } = {}) {
    const ctx = this.ctx;
    const c = this.P(cx, cy, z);
    const rx = r * (TW / 2) * Math.SQRT2;
    const ry = rx / 2;
    const top = c[1] - h;
    const g = ctx.createLinearGradient(c[0] - rx, 0, c[0] + rx, 0);
    g.addColorStop(0, tone(mat.color, 0.82));
    g.addColorStop(0.28, tone(mat.color, 1.08));
    g.addColorStop(0.62, tone(mat.color, 0.78));
    g.addColorStop(1, tone(mat.color, 0.52));
    ctx.beginPath();
    ctx.moveTo(c[0] - rx, top);
    ctx.lineTo(c[0] - rx, c[1]);
    ctx.ellipse(c[0], c[1], rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(c[0] + rx, top);
    ctx.ellipse(c[0], top, rx, ry, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    if (mat.masonry) {
      ctx.save();
      ctx.clip();
      const course = mat.course ?? 7;
      const rows = Math.floor(h / course);
      for (let i = 0; i <= rows; i++) {
        const yy = c[1] - i * course;
        ctx.strokeStyle = 'rgba(40,30,20,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(c[0], yy, rx, ry, 0, 0, Math.PI);
        ctx.stroke();
        const n = Math.max(6, Math.round(rx / 5));
        for (let k = 0; k < n; k++) {
          const t = (k + (i % 2) * 0.5) / n;
          const ang = Math.PI * t;
          const px = c[0] + Math.cos(ang) * rx;
          const py = yy + Math.sin(ang) * ry;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px, py - course);
          ctx.stroke();
          // Variación de piedras
          if (this.rand() < 0.35) {
            ctx.fillStyle = this.rand() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
            ctx.fillRect(px - 3, py - course + 1, 6, course - 2);
          }
        }
      }
      ctx.restore();
    }
    // Tapa
    ctx.beginPath();
    ctx.ellipse(c[0], top, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = tone(mat.color, 0.9);
    ctx.fill();
    if (opts.crenels) {
      const n = Math.max(6, Math.round(rx / 5.5));
      ctx.beginPath();
      ctx.ellipse(c[0], top, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
      ctx.fillStyle = tone(mat.color, 0.6);
      ctx.fill();
      for (let k = 0; k < n * 2; k++) {
        const ang = Math.PI * 2 * (k / (n * 2));
        const front = Math.sin(ang) > -0.2;
        if (k % 2) continue;
        const px = c[0] + Math.cos(ang) * rx * 0.92;
        const py = top + Math.sin(ang) * ry * 0.92;
        const shade = 0.75 + 0.35 * Math.cos(ang + 0.6);
        ctx.fillStyle = tone(mat.color, front ? shade : shade * 0.8);
        ctx.fillRect(px - 3.5, py - 9, 7, 9);
        ctx.fillStyle = tone(mat.color, 1.15);
        ctx.fillRect(px - 3.5, py - 10, 7, 2);
      }
    }
    return { cx: c[0], baseY: c[1], topY: top, rx, ry };
  }

  /** Tejado cónico sobre un cilindro. */
  cone(cx: number, cy: number, z: number, r: number, h: number, color: string, opts: { flag?: string } = {}) {
    const ctx = this.ctx;
    const c = this.P(cx, cy, z);
    const rx = r * (TW / 2) * Math.SQRT2 * 1.12;
    const ry = rx / 2;
    const apex: Pt = [c[0], c[1] - h];
    const g = ctx.createLinearGradient(c[0] - rx, 0, c[0] + rx, 0);
    g.addColorStop(0, tone(color, 0.95));
    g.addColorStop(0.3, tone(color, 1.15));
    g.addColorStop(0.65, tone(color, 0.78));
    g.addColorStop(1, tone(color, 0.5));
    ctx.beginPath();
    ctx.moveTo(c[0] - rx, c[1]);
    ctx.lineTo(apex[0], apex[1]);
    ctx.lineTo(c[0] + rx, c[1]);
    ctx.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Hileras de tejas
    const rows = Math.max(4, Math.round(h / 6));
    for (let i = 1; i < rows; i++) {
      const t = i / rows;
      ctx.strokeStyle = 'rgba(30,10,5,0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(c[0], c[1] - h * (1 - t), rx * t, ry * t, 0, 0, Math.PI);
      ctx.stroke();
    }
    for (let k = 1; k < 12; k++) {
      const ang = (Math.PI * k) / 12;
      ctx.strokeStyle = 'rgba(30,10,5,0.18)';
      ctx.beginPath();
      ctx.moveTo(apex[0], apex[1]);
      ctx.lineTo(c[0] + Math.cos(ang) * rx, c[1] + Math.sin(ang) * ry);
      ctx.stroke();
    }
    ctx.restore();
    // Alero
    ctx.strokeStyle = tone(color, 0.45);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI);
    ctx.stroke();
    if (opts.flag) this.flag(apex[0], apex[1], opts.flag, 16);
    return apex;
  }

  /** Mástil con banderola (coordenadas de pantalla locales). */
  flag(x: number, y: number, color: string, pole = 18, len = 16) {
    const ctx = this.ctx;
    ctx.strokeStyle = '#3a2a1a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x, y - pole);
    ctx.stroke();
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.arc(x, y - pole, 1.8, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createLinearGradient(x, 0, x + len, 0);
    g.addColorStop(0, tone(color, 1.1));
    g.addColorStop(1, tone(color, 0.7));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x + 1, y - pole + 1);
    ctx.quadraticCurveTo(x + len * 0.5, y - pole - 1, x + len, y - pole + 4);
    ctx.quadraticCurveTo(x + len * 0.5, y - pole + 6, x + 1, y - pole + 9);
    ctx.closePath();
    ctx.fill();
  }

  /** Ventanas sobre una cara. Posiciones u en [0,1] a lo largo de la cara. */
  windows(face: Quad, us: number[], v0: number, v1: number, width: number, opts: { glow?: boolean; arch?: boolean } = {}) {
    for (const u of us) windowAt(this.ctx, face, u - width / 2, u + width / 2, v0, v1, opts.glow ?? false, opts.arch ?? true);
  }

  door(face: Quad, u: number, width: number, height: number, color: string = PALETTE.wood) {
    const ctx = this.ctx;
    const q: Quad = [bil(face, u - width / 2, 0), bil(face, u + width / 2, 0), bil(face, u + width / 2, height), bil(face, u - width / 2, height)];
    const archTop = bil(face, u, height + width * 0.5);
    ctx.beginPath();
    ctx.moveTo(...q[0]);
    ctx.lineTo(...q[1]);
    ctx.lineTo(...q[2]);
    ctx.quadraticCurveTo(archTop[0], archTop[1] - 4, q[3][0], q[3][1]);
    ctx.closePath();
    ctx.fillStyle = tone(color, 0.7);
    ctx.fill();
    ctx.strokeStyle = tone(PALETTE.stoneLight, 1.0, 0.8);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const a = bil(q, i / 4, 0);
      const b = bil(q, i / 4, 1);
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
    }
  }

  /** Entramado de madera sobre una cara de yeso (estilo casa medieval). */
  timberFrame(face: Quad, cols: number, color: string = PALETTE.timber) {
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    const line = (u0: number, v0: number, u1: number, v1: number) => {
      ctx.beginPath();
      ctx.moveTo(...bil(face, u0, v0));
      ctx.lineTo(...bil(face, u1, v1));
      ctx.stroke();
    };
    line(0, 0.02, 1, 0.02);
    line(0, 0.5, 1, 0.5);
    line(0, 0.98, 1, 0.98);
    for (let i = 0; i <= cols; i++) line(i / cols, 0, i / cols, 1);
    for (let i = 0; i < cols; i++) {
      if (i % 2 === 0) line(i / cols, 0.5, (i + 1) / cols, 0.98);
      else line(i / cols, 0.98, (i + 1) / cols, 0.5);
    }
  }
}

export interface Material {
  color: string;
  masonry?: boolean;
  /** Altura de hilada en píxeles. */
  course?: number;
  planks?: boolean;
}

export const MAT = {
  stone: { color: PALETTE.stone, masonry: true, course: 7 } as Material,
  wallStone: { color: PALETTE.wallStone, masonry: true, course: 8 } as Material,
  darkStone: { color: PALETTE.stoneDark, masonry: true, course: 7 } as Material,
  plaster: { color: PALETTE.plaster } as Material,
  wood: { color: PALETTE.wood, planks: true } as Material,
  timberWall: { color: PALETTE.woodLight, planks: true } as Material,
};

/** Pinta una cara con material (mampostería, tablones o liso) y oclusión en la base. */
export function paintFace(ctx: CanvasRenderingContext2D, q: Quad, mat: Material, light: number, r: Rand, lenPx: number, h: number) {
  const base = tone(mat.color, light);
  fillPoly(ctx, q, base);
  ctx.save();
  poly(ctx, q);
  ctx.clip();
  if (mat.masonry) {
    const course = mat.course ?? 7;
    const rows = Math.max(1, Math.round(h / course));
    const cols = Math.max(1, Math.round(lenPx / 18));
    for (let i = 0; i < rows; i++) {
      const v0 = i / rows;
      const v1 = (i + 1) / rows;
      const off = (i % 2) * 0.5;
      for (let j = -1; j < cols + 1; j++) {
        const u0 = (j + off) / cols;
        const u1 = (j + off + 1) / cols;
        const qq: Quad = [bil(q, u0, v0), bil(q, u1, v0), bil(q, u1, v1), bil(q, u0, v1)];
        fillPoly(ctx, qq, tone(mat.color, light * (0.9 + r() * 0.2)));
        ctx.strokeStyle = 'rgba(45,35,25,0.33)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    // Brillo superior de cada hilada
  } else if (mat.planks) {
    const n = Math.max(2, Math.round(lenPx / 9));
    for (let j = 0; j < n; j++) {
      const qq: Quad = [bil(q, j / n, 0), bil(q, (j + 1) / n, 0), bil(q, (j + 1) / n, 1), bil(q, j / n, 1)];
      fillPoly(ctx, qq, tone(mat.color, light * (0.88 + r() * 0.2)));
      ctx.strokeStyle = 'rgba(30,18,8,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else {
    // Revoque con ligeras manchas
    for (let i = 0; i < lenPx * h * 0.01; i++) {
      const p = bil(q, r(), r());
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(90,70,40,0.08)';
      ctx.fillRect(p[0], p[1], 3 + r() * 5, 2 + r() * 3);
    }
  }
  // Oclusión ambiental en la base
  const b0 = bil(q, 0.5, 0);
  const b1 = bil(q, 0.5, Math.min(1, 14 / Math.max(h, 1)));
  const g = ctx.createLinearGradient(b0[0], b0[1], b1[0], b1[1]);
  g.addColorStop(0, 'rgba(0,0,0,0.3)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  poly(ctx, q);
  ctx.fill();
  ctx.restore();
}

function roofSlope(ctx: CanvasRenderingContext2D, q: Quad, color: string, r: Rand, rows: number) {
  const baseHex = color.startsWith('#') ? color : null;
  fillPoly(ctx, q, color);
  ctx.save();
  poly(ctx, q);
  ctx.clip();
  const len = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
  const cols = Math.max(3, Math.round(len / 7));
  for (let i = 0; i < rows; i++) {
    const v0 = i / rows;
    const v1 = (i + 1) / rows;
    // Sombra bajo cada hilada
    const a = bil(q, 0, v0);
    const b = bil(q, 1, v0);
    ctx.strokeStyle = 'rgba(25,8,4,0.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
    for (let j = 0; j < cols; j++) {
      const u = (j + (i % 2) * 0.5) / cols;
      const p0 = bil(q, u, v0);
      const p1 = bil(q, u, v1);
      ctx.strokeStyle = 'rgba(25,8,4,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(...p0);
      ctx.lineTo(...p1);
      ctx.stroke();
      if (baseHex && r() < 0.25) {
        const p2 = bil(q, u + 0.5 / cols, (v0 + v1) / 2);
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,230,200,0.08)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(p2[0] - 3, p2[1] - 2, 6, 4);
      }
    }
  }
  // Luz rasante hacia la cumbrera
  const g = ctx.createLinearGradient(...bil(q, 0.5, 0), ...bil(q, 0.5, 1));
  g.addColorStop(0, 'rgba(0,0,0,0.12)');
  g.addColorStop(1, 'rgba(255,240,220,0.1)');
  ctx.fillStyle = g;
  poly(ctx, q);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(30,10,5,0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(...q[0]);
  ctx.lineTo(...q[1]);
  ctx.stroke();
}

function roofTri(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, apex: Pt, color: string, r: Rand, rows: number) {
  roofSlope(ctx, [a, b, apex, apex], color, r, rows);
}

function ridge(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, color: string) {
  ctx.strokeStyle = tone(color.startsWith('#') ? color : '#8e3322', 0.55);
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function windowAt(ctx: CanvasRenderingContext2D, face: Quad, u0: number, u1: number, v0: number, v1: number, glow: boolean, arch: boolean) {
  const a = bil(face, u0, v0);
  const b = bil(face, u1, v0);
  const c = bil(face, u1, v1);
  const d = bil(face, u0, v1);
  const top = bil(face, (u0 + u1) / 2, v1);
  const archH = arch ? Math.abs(c[0] - d[0]) * 0.55 + 1 : 0;
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.lineTo(...c);
  if (arch) ctx.quadraticCurveTo(top[0], top[1] - archH * 1.6, d[0], d[1]);
  else ctx.lineTo(...d);
  ctx.closePath();
  ctx.fillStyle = glow ? '#e7a43e' : PALETTE.window;
  ctx.fill();
  if (glow) {
    ctx.fillStyle = 'rgba(80,30,0,0.35)';
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(235,225,200,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
}
