import { IsoCanvas, MAT, PALETTE, bil, fillPoly, rng, tone, type Pt } from './iso';

/**
 * Elementos de escenario: murallas, torres, puertas, casas, árboles,
 * montañas, molino, puente, fuente y habitantes. Arte procedural original.
 */

// ── Murallas ────────────────────────────────────────────────────────────
export function wallSegment(axis: 'x' | 'y', height: number, seed: number): IsoCanvas {
  const ic = new IsoCanvas({ w: 1, d: 1, headroom: height + 30, marginRight: 70, seed });
  const W = MAT.wallStone;
  if (axis === 'x') {
    ic.castBox(0, 0.3, 1, 0.4, height);
    ic.flushShadows(0.28);
    ic.box(0, 0.3, 0, 1, 0.4, height, W, { topColor: '#8f8471' });
    ic.crenels(0, 0.3, height, 1, 0.4, W, 0.18, 9);
  } else {
    ic.castBox(0.3, 0, 0.4, 1, height);
    ic.flushShadows(0.28);
    ic.box(0.3, 0, 0, 0.4, 1, height, W, { topColor: '#8f8471' });
    ic.crenels(0.3, 0, height, 0.4, 1, W, 0.18, 9);
  }
  return ic;
}

export function wallTower(height: number, seed: number, roof = true): IsoCanvas {
  const ic = new IsoCanvas({ w: 2, d: 2, headroom: height + 120, marginRight: 130, seed });
  ic.castCyl(1, 1, 0.58, height + (roof ? 60 : 0));
  ic.flushShadows(0.3);
  ic.cylinder(1, 1, 0, 0.58, height, MAT.stone, { crenels: !roof });
  const c = ic.P(1, 1, 0);
  ic.ctx.fillStyle = PALETTE.window;
  ic.ctx.fillRect(c[0] - 20, c[1] - height * 0.55, 4, 11);
  ic.ctx.fillRect(c[0] + 8, c[1] - height * 0.7, 4, 11);
  if (roof) {
    ic.cylinder(1, 1, height, 0.66, 12, MAT.stone);
    ic.cone(1, 1, height + 12, 0.6, 72, PALETTE.roofRed, { flag: PALETTE.banner });
  }
  ic.labelAnchor = ic.P(1, 1, height + 90);
  return ic;
}

/** Puerta principal: dos torres y arco, orientada sobre una muralla del eje x. */
export function gatehouse(height: number, axis: 'x' | 'y'): IsoCanvas {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: height + 150, marginRight: 160, seed: 404 });
  const S = MAT.stone;
  const H = height + 26;
  if (axis === 'x') {
    ic.castBox(0.4, 1.1, 2.2, 0.8, H);
    ic.flushShadows(0.3);
    ic.cylinder(0.55, 1.5, 0, 0.5, H + 10, S);
    ic.cone(0.55, 1.5, H + 10, 0.52, 66, PALETTE.roofRed, { flag: PALETTE.banner });
    const g = ic.box(0.9, 1.15, 0, 1.2, 0.7, H, S);
    // Arco de entrada
    ic.door(g.left, 0.5, 0.46, 0.55, '#3b2618');
    // Rastrillo
    const q0 = bil(g.left, 0.29, 0.05);
    const q1 = bil(g.left, 0.71, 0.55);
    ic.ctx.strokeStyle = 'rgba(30,30,30,0.7)';
    ic.ctx.lineWidth = 1.5;
    for (let i = 0; i <= 6; i++) {
      const a = bil(g.left, 0.29 + i * 0.07, 0.08);
      const b = bil(g.left, 0.29 + i * 0.07, 0.6);
      ic.ctx.beginPath();
      ic.ctx.moveTo(...a);
      ic.ctx.lineTo(...b);
      ic.ctx.stroke();
    }
    void q0; void q1;
    // Estandartes
    for (const u of [0.12, 0.88]) {
      const a = bil(g.left, u - 0.06, 0.9);
      const b = bil(g.left, u + 0.06, 0.9);
      const tip = bil(g.left, u, 0.35);
      fillPoly(ic.ctx, [a, b, bil(g.left, u + 0.06, 0.42), tip, bil(g.left, u - 0.06, 0.42)], PALETTE.banner);
      const m = bil(g.left, u, 0.7);
      ic.ctx.fillStyle = PALETTE.gold;
      ic.ctx.beginPath();
      ic.ctx.arc(m[0], m[1], 3, 0, Math.PI * 2);
      ic.ctx.fill();
    }
    ic.crenels(0.9, 1.15, H, 1.2, 0.7, S, 0.2, 9);
    ic.cylinder(2.45, 1.5, 0, 0.5, H + 10, S);
    ic.cone(2.45, 1.5, H + 10, 0.52, 66, PALETTE.roofRed, { flag: PALETTE.banner });
  } else {
    ic.castBox(1.1, 0.4, 0.8, 2.2, H);
    ic.flushShadows(0.3);
    ic.cylinder(1.5, 0.55, 0, 0.5, H + 10, S);
    ic.cone(1.5, 0.55, H + 10, 0.52, 66, PALETTE.roofRed, { flag: PALETTE.banner });
    const g = ic.box(1.15, 0.9, 0, 0.7, 1.2, H, S);
    ic.door(g.right, 0.5, 0.46, 0.55, '#3b2618');
    ic.crenels(1.15, 0.9, H, 0.7, 1.2, S, 0.2, 9);
    ic.cylinder(1.5, 2.45, 0, 0.5, H + 10, S);
    ic.cone(1.5, 2.45, H + 10, 0.52, 66, PALETTE.roofRed, { flag: PALETTE.banner });
  }
  ic.labelAnchor = ic.P(1.5, 1.5, H + 30);
  return ic;
}

// ── Casas ───────────────────────────────────────────────────────────────
const HOUSE_STYLES = [
  { wall: 'plaster', roof: PALETTE.roofRed, timber: true },
  { wall: 'plaster', roof: '#a9542f', timber: true },
  { wall: 'stone', roof: PALETTE.roofBlue, timber: false },
  { wall: 'plaster', roof: PALETTE.thatch, timber: true },
  { wall: 'stone', roof: PALETTE.roofRed, timber: false },
  { wall: 'plaster', roof: PALETTE.roofSlate, timber: true },
] as const;

export function house(variant: number, big = false): IsoCanvas {
  const st = HOUSE_STYLES[variant % HOUSE_STYLES.length]!;
  const w = big ? 2 : 1;
  const ic = new IsoCanvas({ w, d: 1, headroom: 110, marginRight: 70, seed: 500 + variant * 13 + (big ? 7 : 0) });
  const r = ic.rand;
  const h = 26 + Math.floor(r() * 16) + (big ? 8 : 0);
  const bw = w - 0.3;
  const axis = r() < 0.5 ? 'x' : 'y';
  ic.castBox(0.15, 0.15, bw, 0.7, h + 26);
  ic.flushShadows(0.3);
  const mat = st.wall === 'stone' ? MAT.stone : MAT.plaster;
  const b = ic.box(0.15, 0.15, 0, bw, 0.7, h, mat);
  if (st.timber) {
    ic.timberFrame(b.left, big ? 4 : 2);
    ic.timberFrame(b.right, 2);
  }
  ic.windows(b.left, big ? [0.2, 0.8] : [0.3], 0.5, 0.82, big ? 0.1 : 0.18, { arch: false, glow: r() < 0.4 });
  ic.door(b.left, big ? 0.5 : 0.72, big ? 0.12 : 0.22, 0.55);
  ic.windows(b.right, [0.5], 0.5, 0.8, 0.22, { arch: false });
  const roofH = 22 + r() * 12;
  if (big || axis === 'x') ic.gableRoof(0.15, 0.15, h, bw, 0.7, roofH, st.roof, 'x', 0.08);
  else ic.gableRoof(0.15, 0.15, h, bw, 0.7, roofH, st.roof, 'y', 0.08);
  // Chimenea ocasional
  if (r() < 0.45) ic.box(0.3, 0.3, h + roofH * 0.4, 0.12, 0.12, roofH * 0.8, MAT.darkStone);
  return ic;
}

// ── Vegetación ──────────────────────────────────────────────────────────
export function pine(seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const h = 58 + r() * 34;
  const wdt = 30 + r() * 10;
  const c = document.createElement('canvas');
  c.width = Math.ceil(wdt * 2 + 30);
  c.height = Math.ceil(h + 20);
  const ctx = c.getContext('2d')!;
  const cx = wdt + 6;
  const by = c.height - 8;
  // Sombra
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx + 12, by, wdt * 0.75, wdt * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4a3220';
  ctx.fillRect(cx - 2.5, by - 14, 5, 14);
  const layers = 4;
  const base = ['#2f5a2a', '#356530', '#3d7035'][Math.floor(r() * 3)]!;
  for (let i = 0; i < layers; i++) {
    const t = i / layers;
    const lw = wdt * (1 - t * 0.68);
    const ly = by - 10 - t * (h - 22);
    const top = ly - (h / layers) * 1.5;
    const g = ctx.createLinearGradient(cx - lw, 0, cx + lw, 0);
    g.addColorStop(0, tone(base, 1.12));
    g.addColorStop(0.45, tone(base, 1.0));
    g.addColorStop(1, tone(base, 0.62));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - lw, ly);
    for (let k = 0; k <= 6; k++) {
      const x = cx - lw + (2 * lw * k) / 6;
      ctx.lineTo(x, ly + (k % 2 ? 4 : 0));
    }
    ctx.lineTo(cx, top);
    ctx.closePath();
    ctx.fill();
  }
  // Puntos de luz
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = `rgba(160,200,110,${0.15 + r() * 0.2})`;
    ctx.fillRect(cx - wdt * 0.6 + r() * wdt * 0.8, by - 16 - r() * (h - 30), 2, 2);
  }
  return c;
}

export function oak(seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const rad = 24 + r() * 12;
  const c = document.createElement('canvas');
  c.width = Math.ceil(rad * 2 + 40);
  c.height = Math.ceil(rad * 2 + 40);
  const ctx = c.getContext('2d')!;
  const cx = rad + 10;
  const by = c.height - 6;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx + 14, by - 2, rad * 0.95, rad * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4b3423';
  ctx.fillRect(cx - 3, by - 22, 6, 20);
  const base = ['#4d7a2f', '#5a8632', '#46702c', '#6a8a34'][Math.floor(r() * 4)]!;
  const cy = by - 18 - rad * 0.8;
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * rad * 0.45;
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d * 0.7;
    const rr = rad * (0.5 + r() * 0.3);
    const g = ctx.createRadialGradient(x - rr * 0.4, y - rr * 0.5, rr * 0.1, x, y, rr);
    g.addColorStop(0, tone(base, 1.25));
    g.addColorStop(0.6, base);
    g.addColorStop(1, tone(base, 0.6));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

export function bush(seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const c = document.createElement('canvas');
  c.width = 44;
  c.height = 30;
  const ctx = c.getContext('2d')!;
  const base = r() < 0.5 ? '#4f7d31' : '#5d8a37';
  for (let i = 0; i < 5; i++) {
    const x = 12 + r() * 20;
    const y = 16 + r() * 6;
    const g = ctx.createRadialGradient(x - 3, y - 4, 1, x, y, 10);
    g.addColorStop(0, tone(base, 1.2));
    g.addColorStop(1, tone(base, 0.65));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 7 + r() * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  if (r() < 0.4) {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = ['#e7d36a', '#e98aa0', '#f0f0f0'][Math.floor(r() * 3)]!;
      ctx.fillRect(10 + r() * 24, 10 + r() * 12, 2, 2);
    }
  }
  return c;
}

export function rock(seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const c = document.createElement('canvas');
  c.width = 60;
  c.height = 44;
  const ctx = c.getContext('2d')!;
  const pts: Pt[] = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI + (Math.PI * i) / 7;
    pts.push([30 + Math.cos(a) * (18 + r() * 8), 36 + Math.sin(a) * (16 + r() * 12)]);
  }
  const g = ctx.createLinearGradient(8, 0, 52, 0);
  g.addColorStop(0, '#b3ab9b');
  g.addColorStop(0.5, '#8d8576');
  g.addColorStop(1, '#5f584d');
  fillPoly(ctx, pts, g);
  return c;
}

// ── Montañas ────────────────────────────────────────────────────────────
export function mountain(seed: number, width: number, height: number, snow = true): HTMLCanvasElement {
  const r = rng(seed);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  // Perfil por desplazamiento de punto medio
  const n = 64;
  const prof: number[] = new Array(n + 1).fill(0);
  const peakX = 0.35 + r() * 0.3;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const d = Math.abs(t - peakX) / Math.max(peakX, 1 - peakX);
    prof[i] = Math.pow(1 - d, 1.4);
  }
  let amp = 0.18;
  for (let step = n / 2; step >= 1; step /= 2) {
    for (let i = step; i < n; i += step * 2) prof[i]! += (r() - 0.5) * amp;
    amp *= 0.55;
  }
  const base = height - 4;
  const pts: Pt[] = prof.map((v, i) => [(i / n) * width, base - Math.max(0.02, v) * (height * 0.92)]);
  // Relleno base
  const g = ctx.createLinearGradient(0, base - height, 0, base);
  g.addColorStop(0, '#9a958c');
  g.addColorStop(0.6, '#7c776b');
  g.addColorStop(1, '#5d6148');
  fillPoly(ctx, [[0, base], ...pts, [width, base]], g);
  ctx.save();
  fillPoly(ctx, [[0, base], ...pts, [width, base]], 'rgba(0,0,0,0)');
  ctx.clip();
  // Facetas: luz a la izquierda de cada cresta, sombra a la derecha
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const descending = y1 > y0;
    ctx.fillStyle = descending ? 'rgba(20,20,30,0.28)' : 'rgba(255,250,235,0.1)';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 + (descending ? 30 : -10), base);
    ctx.lineTo(x0 + (descending ? 30 : -10), base);
    ctx.closePath();
    ctx.fill();
  }
  // Estratos
  for (let i = 0; i < 70; i++) {
    const x = r() * width;
    const y = base - r() * height * 0.8;
    ctx.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.15)';
    ctx.lineWidth = 1 + r() * 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 20 + r() * 40, y + 6 + r() * 14);
    ctx.stroke();
  }
  // Nieve
  if (snow) {
    const snowLine = base - height * 0.62;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = pts[i]!;
      const [x1, y1] = pts[i + 1]!;
      if (y0 > snowLine && y1 > snowLine) continue;
      const depth = 10 + r() * 26;
      ctx.fillStyle = y1 > y0 ? 'rgba(214,222,232,0.92)' : 'rgba(246,249,252,0.96)';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1 + 4, Math.min(snowLine + 10, y1 + depth));
      ctx.lineTo(x0 - 3, Math.min(snowLine + 10, y0 + depth * (0.6 + r() * 0.6)));
      ctx.closePath();
      ctx.fill();
    }
  }
  // Base boscosa
  const fg = ctx.createLinearGradient(0, base - height * 0.25, 0, base);
  fg.addColorStop(0, 'rgba(60,90,45,0)');
  fg.addColorStop(1, 'rgba(60,90,45,0.85)');
  ctx.fillStyle = fg;
  ctx.fillRect(0, base - height * 0.25, width, height * 0.25);
  ctx.restore();
  return c;
}

/** Acantilado rocoso (para el borde de la montaña junto a minas y cascada). */
export function cliff(seed: number, width: number, height: number): HTMLCanvasElement {
  return mountain(seed, width, height, false);
}

// ── Molino ──────────────────────────────────────────────────────────────
export function windmillBody(): IsoCanvas {
  const ic = new IsoCanvas({ w: 2, d: 2, headroom: 160, seed: 606 });
  ic.castCyl(1, 1, 0.45, 120);
  ic.flushShadows(0.3);
  ic.cylinder(1, 1, 0, 0.5, 30, MAT.stone);
  ic.cylinder(1, 1, 30, 0.42, 70, MAT.plaster);
  const c = ic.P(1, 1, 30);
  ic.ctx.fillStyle = PALETTE.window;
  ic.ctx.fillRect(c[0] - 4, c[1] - 40, 7, 10);
  ic.cone(1, 1, 100, 0.48, 46, '#7b4a2b');
  ic.labelAnchor = ic.P(1, 1, 150);
  return ic;
}

export function windmillSails(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 150;
  c.height = 150;
  const ctx = c.getContext('2d')!;
  ctx.translate(75, 75);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((Math.PI / 2) * i);
    ctx.fillStyle = '#5a3d26';
    ctx.fillRect(-2, -72, 4, 72);
    ctx.fillStyle = 'rgba(236,226,200,0.92)';
    ctx.fillRect(2, -70, 15, 52);
    ctx.strokeStyle = '#6b4a2c';
    ctx.lineWidth = 1;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.moveTo(2, -70 + k * 9);
      ctx.lineTo(17, -70 + k * 9);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.fillStyle = '#3a2a1a';
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

// ── Fuente ──────────────────────────────────────────────────────────────
export function fountain(): IsoCanvas {
  const ic = new IsoCanvas({ w: 2, d: 2, headroom: 80, seed: 707 });
  const c = ic.P(1, 1, 0);
  const ctx = ic.ctx;
  const ring = (rx: number, h: number, color: string) => {
    ctx.fillStyle = tone(color, 0.75);
    ctx.beginPath();
    ctx.ellipse(c[0], c[1], rx, rx / 2, 0, 0, Math.PI);
    ctx.lineTo(c[0] - rx, c[1] - h);
    ctx.ellipse(c[0], c[1] - h, rx, rx / 2, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tone(color, 1.05);
    ctx.beginPath();
    ctx.ellipse(c[0], c[1] - h, rx, rx / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  ring(62, 12, PALETTE.stoneLight);
  const wg = ctx.createRadialGradient(c[0] - 10, c[1] - 16, 4, c[0], c[1] - 12, 56);
  wg.addColorStop(0, '#9fd6ea');
  wg.addColorStop(1, '#3c86ad');
  ctx.fillStyle = wg;
  ctx.beginPath();
  ctx.ellipse(c[0], c[1] - 12, 54, 27, 0, 0, Math.PI * 2);
  ctx.fill();
  ic.cylinder(1, 1, 12, 0.1, 30, MAT.stone);
  ctx.fillStyle = tone(PALETTE.stoneLight, 1);
  ctx.beginPath();
  ctx.ellipse(c[0], c[1] - 42, 20, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7cc3e0';
  ctx.beginPath();
  ctx.ellipse(c[0], c[1] - 43, 16, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ic.cylinder(1, 1, 42, 0.05, 18, MAT.stone);
  return ic;
}

// ── Puente ──────────────────────────────────────────────────────────────
export function bridge(length: number): IsoCanvas {
  const ic = new IsoCanvas({ w: 1.6, d: length, headroom: 60, seed: 808 });
  ic.castBox(0, 0, 1.6, length, 18);
  ic.flushShadows(0.25);
  const b = ic.box(0, 0, 0, 1.6, length, 22, MAT.stone, { topColor: '#b9ab90' });
  // Arcos sobre la cara derecha (+x)
  const ctx = ic.ctx;
  const arches = Math.max(2, Math.round(length / 1.3));
  for (let i = 0; i < arches; i++) {
    const u0 = (i + 0.15) / arches;
    const u1 = (i + 0.85) / arches;
    const a = bil(b.right, u0, 0);
    const bb = bil(b.right, u1, 0);
    const top = bil(b.right, (u0 + u1) / 2, 0.75);
    ctx.fillStyle = '#2a3b40';
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.quadraticCurveTo(top[0], top[1] - 8, bb[0], bb[1]);
    ctx.closePath();
    ctx.fill();
  }
  // Pretiles
  ic.box(0, 0, 22, 0.15, length, 8, MAT.stone);
  ic.box(1.45, 0, 22, 0.15, length, 8, MAT.stone);
  return ic;
}

// ── Habitantes ──────────────────────────────────────────────────────────
export type PersonKind = 'peasant' | 'soldierRed' | 'soldierBlue' | 'merchant' | 'noble';

export function person(kind: PersonKind, seed: number): HTMLCanvasElement {
  const r = rng(seed);
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 30;
  const ctx = c.getContext('2d')!;
  const tunics: Record<PersonKind, string[]> = {
    peasant: ['#8a6b45', '#6f7f4a', '#9a8a6a', '#7b5a3a', '#a27a4a'],
    soldierRed: ['#a3262a'],
    soldierBlue: ['#2c4f8f'],
    merchant: ['#4f6f9f', '#7a3b6a', '#3d7d5a'],
    noble: ['#6a1f2a', '#2a2f6a'],
  };
  const tunic = tunics[kind][Math.floor(r() * tunics[kind].length)]!;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(8, 27, 6, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Piernas
  ctx.fillStyle = '#3a2c20';
  ctx.fillRect(5, 20, 2.5, 7);
  ctx.fillRect(8.5, 20, 2.5, 7);
  // Cuerpo
  ctx.fillStyle = tunic;
  ctx.fillRect(4, 11, 8, 11);
  ctx.fillStyle = tone(tunic, 0.7);
  ctx.fillRect(9, 11, 3, 11);
  const soldier = kind === 'soldierRed' || kind === 'soldierBlue';
  if (soldier) {
    ctx.fillStyle = '#9aa0a8';
    ctx.fillRect(4, 11, 8, 3);
  }
  // Cabeza
  ctx.fillStyle = soldier ? '#8d939b' : '#e0b48c';
  ctx.beginPath();
  ctx.arc(8, 7.5, 3.6, 0, Math.PI * 2);
  ctx.fill();
  if (!soldier && r() < 0.5) {
    ctx.fillStyle = '#5a3d26';
    ctx.fillRect(4.5, 3.5, 7, 2.5);
  }
  if (soldier) {
    ctx.strokeStyle = '#6b5a45';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(13.5, 26);
    ctx.lineTo(13.5, 0);
    ctx.stroke();
    ctx.fillStyle = '#c9ced6';
    ctx.beginPath();
    ctx.moveTo(13.5, 0);
    ctx.lineTo(12, 3);
    ctx.lineTo(15, 3);
    ctx.fill();
    ctx.fillStyle = tone(tunic, 0.85);
    ctx.beginPath();
    ctx.ellipse(3.5, 16, 3, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(3, 15, 1.5, 2);
  }
  if (kind === 'merchant') {
    ctx.fillStyle = '#c8a46a';
    ctx.fillRect(10, 14, 5, 5);
  }
  return c;
}

/** Textura vertical repetible para la cascada. */
export function waterfallTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(150,200,225,0.85)');
  g.addColorStop(0.5, 'rgba(225,242,250,0.95)');
  g.addColorStop(1, 'rgba(120,175,205,0.85)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const r = rng(909);
  for (let i = 0; i < 60; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.2 + r() * 0.5})`;
    ctx.lineWidth = 1 + r() * 2;
    const x = r() * 64;
    const y = r() * 128;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (r() - 0.5) * 2, y + 12 + r() * 30);
    ctx.stroke();
  }
  return c;
}

export function smokePuff(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
  g.addColorStop(0, 'rgba(210,210,210,0.7)');
  g.addColorStop(1, 'rgba(210,210,210,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return c;
}

export function sparkle(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 6;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 24, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 2, 24, 2);
  return c;
}
