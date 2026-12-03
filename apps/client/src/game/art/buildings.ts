import type { BuildingType } from '@imperium/shared';
import { IsoCanvas, MAT, PALETTE, bil, fillPoly, tone, toneHex, type Pt, type Quad } from './iso';

/**
 * Pintores de edificios. Cada uno devuelve un IsoCanvas independiente con su
 * huella, que el escenario registra como textura propia (un edificio = un
 * objeto interactivo). El `tier` (1–3) varía el aspecto según el nivel.
 */

export interface BuildingArt {
  iso: IsoCanvas;
  /** Punto local (px) de la chimenea, si emite humo. */
  smoke?: Pt[];
  /** Punto local (px) de brillo de fragua. */
  fire?: Pt[];
}

export function tierForLevel(level: number): 1 | 2 | 3 {
  if (level >= 20) return 3;
  if (level >= 10) return 2;
  return 1;
}

const red = PALETTE.roofRed;
const blue = PALETTE.roofBlue;

// ── Castillo ────────────────────────────────────────────────────────────
function castle(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 7, d: 7, headroom: 430, marginRight: 260, seed: 11 });
  const S = MAT.stone;
  const W = MAT.wallStone;
  const towerH = 70 + tier * 12;

  // Sombras
  ic.castBox(0.2, 0.2, 6.6, 6.6, 16);
  ic.castBox(2.4, 2.4, 2.4, 2.4, 150 + tier * 20);
  ic.castCyl(5.1, 2.3, 0.5, 200);
  ic.castCyl(6.2, 6.2, 0.5, towerH + 60);
  ic.castCyl(0.8, 6.2, 0.5, towerH + 60);
  ic.castCyl(6.2, 0.8, 0.5, towerH + 60);
  ic.flushShadows(0.32);

  // Plataforma (mota)
  ic.box(0.1, 0.1, 0, 6.8, 6.8, 18, MAT.darkStone, { topColor: '#9a8f7a' });
  ic.groundPatch(0.6, 0.6, 5.8, 5.8, '#a59a83');

  // Lienzos traseros
  ic.box(0.6, 0.6, 18, 5.8, 0.35, 52, W);
  ic.crenels(0.6, 0.6, 70, 5.8, 0.35, W, 0.2, 8);
  ic.box(0.6, 0.6, 18, 0.35, 5.8, 52, W);
  ic.crenels(0.6, 0.6, 70, 0.35, 5.8, W, 0.2, 8);
  // Torre trasera
  ic.cylinder(0.8, 0.8, 18, 0.5, towerH + 40, S);
  ic.cone(0.8, 0.8, 18 + towerH + 40, 0.5, 70, red, { flag: PALETTE.banner });

  // Torre derecha y torre alta
  ic.cylinder(6.2, 0.8, 18, 0.5, towerH + 40, S);
  ic.cone(6.2, 0.8, 18 + towerH + 40, 0.5, 70, red, { flag: PALETTE.banner });

  // Gran salón (izquierda)
  if (tier >= 2) {
    ic.castBox(1.1, 3.6, 1.6, 2.3, 70);
    const hall = ic.box(1.1, 3.6, 18, 1.6, 2.3, 62, S);
    ic.windows(hall.left, [0.25, 0.5, 0.75], 0.35, 0.7, 0.09);
    ic.windows(hall.right, [0.3, 0.7], 0.35, 0.7, 0.12);
    ic.gableRoof(1.1, 3.6, 80, 1.6, 2.3, 48, blue, 'y');
  }

  // Torreón (keep)
  const keepH = 150 + tier * 20;
  const keep = ic.box(2.4, 2.4, 18, 2.4, 2.4, keepH, S);
  ic.windows(keep.left, [0.22, 0.5, 0.78], 0.62, 0.74, 0.08, { glow: true });
  ic.windows(keep.left, [0.22, 0.78], 0.36, 0.48, 0.08);
  ic.windows(keep.right, [0.3, 0.7], 0.5, 0.62, 0.1);
  ic.door(keep.left, 0.5, 0.2, 0.18);
  // Estandartes
  for (const u of [0.32, 0.68]) {
    const a = bil(keep.left, u - 0.05, 0.92);
    const b = bil(keep.left, u + 0.05, 0.92);
    const c = bil(keep.left, u + 0.05, 0.6);
    const d = bil(keep.left, u - 0.05, 0.6);
    const tip = bil(keep.left, u, 0.56);
    ic.ctx.fillStyle = PALETTE.banner;
    ic.ctx.beginPath();
    ic.ctx.moveTo(...a); ic.ctx.lineTo(...b); ic.ctx.lineTo(...c); ic.ctx.lineTo(...tip); ic.ctx.lineTo(...d);
    ic.ctx.closePath();
    ic.ctx.fill();
    ic.ctx.fillStyle = PALETTE.gold;
    const m = bil(keep.left, u, 0.78);
    ic.ctx.beginPath();
    ic.ctx.arc(m[0], m[1], 3, 0, Math.PI * 2);
    ic.ctx.fill();
  }
  ic.crenels(2.4, 2.4, 18 + keepH, 2.4, 2.4, S, 0.22, 10);
  // Cuerpo superior y tejado
  const topZ = 18 + keepH;
  ic.box(3.0, 3.0, topZ, 1.2, 1.2, 46, S);
  ic.hipRoof(3.0, 3.0, topZ + 46, 1.2, 1.2, 90, red);
  // Torrecillas de esquina del torreón
  const tur = (x: number, y: number) => {
    ic.cylinder(x, y, topZ - 20, 0.28, 50, S);
    ic.cone(x, y, topZ + 30, 0.28, 52, red, { flag: PALETTE.banner });
  };
  tur(2.55, 2.55);
  tur(4.65, 2.55);
  tur(2.55, 4.65);
  tur(4.65, 4.65);
  const apex = ic.P(3.6, 3.6, topZ + 136);
  ic.flag(apex[0], apex[1], PALETTE.banner, 26, 24);

  // Torre alta (derecha)
  if (tier >= 2) {
    ic.cylinder(5.1, 2.3, 18, 0.48, 190, S, { crenels: false });
    ic.cone(5.1, 2.3, 208, 0.48, 95, red, { flag: PALETTE.banner });
  }

  // Lienzos frontales (más bajos para dejar ver el patio)
  ic.box(6.05, 0.6, 18, 0.35, 5.8, 42, W);
  ic.crenels(6.05, 0.6, 60, 0.35, 5.8, W, 0.2, 8);
  const front = ic.box(0.6, 6.05, 18, 5.8, 0.35, 42, W);
  ic.crenels(0.6, 6.05, 60, 5.8, 0.35, W, 0.2, 8);
  ic.door(front.left, 0.5, 0.09, 0.6, '#4a3020');

  // Torres frontales
  ic.cylinder(0.8, 6.2, 18, 0.5, towerH + 40, S);
  ic.cone(0.8, 6.2, 18 + towerH + 40, 0.5, 70, red, { flag: PALETTE.banner });
  ic.cylinder(6.2, 6.2, 18, 0.5, towerH + 40, S);
  ic.cone(6.2, 6.2, 18 + towerH + 40, 0.5, 70, red, { flag: PALETTE.banner });

  // Escalinata
  const st = ic.P(3.5, 7.0, 0);
  ic.ctx.fillStyle = '#c8bca4';
  for (let i = 0; i < 5; i++) {
    ic.ctx.fillStyle = tone('#c8bca4', 1 - i * 0.04);
    ic.ctx.fillRect(st[0] - 26 + i * 2, st[1] - 6 - i * 3.5, 52 - i * 4, 4);
  }
  ic.labelAnchor = ic.P(3.6, 3.6, topZ + 170);
  return { iso: ic };
}

// ── Ayuntamiento ────────────────────────────────────────────────────────
function townHall(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 260, seed: 21 });
  const h = 50 + tier * 10;
  ic.castBox(0.3, 0.6, 2.4, 2.0, h + 40);
  ic.castBox(1.9, 0.2, 0.8, 0.8, 150);
  ic.flushShadows();
  ic.groundPatch(0, 0, 3, 3, '#b3a587', 0.85);
  const body = ic.box(0.3, 0.7, 0, 2.4, 2.0, h, MAT.plaster);
  ic.timberFrame(body.left, 6);
  ic.timberFrame(body.right, 5);
  ic.windows(body.left, [0.17, 0.5, 0.83], 0.6, 0.85, 0.08, { arch: false, glow: true });
  ic.windows(body.right, [0.25, 0.75], 0.6, 0.85, 0.1, { arch: false });
  ic.door(body.left, 0.5, 0.14, 0.42);
  ic.hipRoof(0.3, 0.7, h, 2.4, 2.0, 52, blue);
  // Torre del reloj
  const th = 110 + tier * 15;
  const tw = ic.box(1.9, 0.2, 0, 0.8, 0.8, th, MAT.stone);
  ic.windows(tw.left, [0.5], 0.55, 0.7, 0.3);
  const clock = bil(tw.left, 0.5, 0.86);
  ic.ctx.fillStyle = '#efe6cf';
  ic.ctx.beginPath();
  ic.ctx.ellipse(clock[0], clock[1], 8, 9, -0.3, 0, Math.PI * 2);
  ic.ctx.fill();
  ic.ctx.strokeStyle = PALETTE.gold;
  ic.ctx.lineWidth = 2;
  ic.ctx.stroke();
  ic.ctx.strokeStyle = '#222';
  ic.ctx.lineWidth = 1.2;
  ic.ctx.beginPath();
  ic.ctx.moveTo(clock[0], clock[1]);
  ic.ctx.lineTo(clock[0], clock[1] - 6);
  ic.ctx.moveTo(clock[0], clock[1]);
  ic.ctx.lineTo(clock[0] + 4, clock[1] + 1);
  ic.ctx.stroke();
  ic.hipRoof(1.9, 0.2, th, 0.8, 0.8, 60, blue);
  const ap = ic.P(2.3, 0.6, th + 60);
  ic.flag(ap[0], ap[1], PALETTE.banner, 18);
  ic.labelAnchor = ic.P(1.5, 1.5, th + 70);
  return { iso: ic };
}

// ── Academia ────────────────────────────────────────────────────────────
function academy(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 280, seed: 31 });
  const h = 60 + tier * 12;
  ic.castBox(0.3, 0.9, 2.4, 1.8, h + 50);
  ic.castCyl(0.7, 0.7, 0.45, 170);
  ic.flushShadows();
  ic.groundPatch(0, 0, 3, 3, '#b8ab8e', 0.85);
  ic.cylinder(0.7, 0.7, 0, 0.45, 120 + tier * 15, MAT.stone);
  ic.cone(0.7, 0.7, 120 + tier * 15, 0.45, 75, blue, { flag: '#2c4f8f' });
  const body = ic.box(0.3, 0.9, 0, 2.4, 1.8, h, MAT.stone);
  ic.windows(body.left, [0.15, 0.38, 0.62, 0.85], 0.35, 0.75, 0.08, { glow: true });
  ic.windows(body.right, [0.3, 0.7], 0.35, 0.75, 0.12);
  ic.door(body.left, 0.5, 0.12, 0.3);
  ic.gableRoof(0.3, 0.9, h, 2.4, 1.8, 58, blue, 'x');
  // Lucernarios
  for (const x of [0.9, 1.6, 2.3]) {
    const b = ic.box(x - 0.15, 2.0, h + 12, 0.3, 0.35, 16, MAT.plaster, { top: false });
    ic.windows(b.left, [0.5], 0.2, 0.8, 0.5, { glow: true });
    ic.hipRoof(x - 0.15, 2.0, h + 28, 0.3, 0.35, 12, blue, 0.04);
  }
  // Cúpula/linterna central
  const c = ic.P(1.5, 1.8, h + 58);
  ic.ctx.fillStyle = PALETTE.gold;
  ic.ctx.beginPath();
  ic.ctx.arc(c[0], c[1] - 4, 5, 0, Math.PI * 2);
  ic.ctx.fill();
  ic.labelAnchor = ic.P(1.5, 1.5, h + 140);
  return { iso: ic };
}

// ── Cuartel ─────────────────────────────────────────────────────────────
function barracks(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 4, d: 3, headroom: 200, seed: 41 });
  const h = 46 + tier * 10;
  ic.castBox(0.2, 0.2, 3.6, 1.3, h + 40);
  ic.castCyl(3.6, 0.5, 0.35, h + 80);
  ic.flushShadows();
  ic.groundPatch(0, 0, 4, 3, '#b49a6c');
  // Patio de armas
  ic.groundPatch(0.2, 1.7, 3.6, 1.2, '#c2a777');
  const body = ic.box(0.2, 0.2, 0, 3.6, 1.3, h, MAT.stone);
  ic.windows(body.left, [0.12, 0.3, 0.7, 0.88], 0.4, 0.72, 0.05);
  ic.door(body.left, 0.5, 0.1, 0.55, '#4b2e1c');
  // Estandartes rojos
  for (const u of [0.38, 0.62]) {
    const q: Quad = [bil(body.left, u - 0.03, 0.25), bil(body.left, u + 0.03, 0.25), bil(body.left, u + 0.03, 0.95), bil(body.left, u - 0.03, 0.95)];
    fillPoly(ic.ctx, q, PALETTE.banner);
  }
  ic.gableRoof(0.2, 0.2, h, 3.6, 1.3, 42, red, 'x');
  if (tier >= 2) {
    ic.cylinder(3.6, 0.5, 0, 0.35, h + 50, MAT.stone, { crenels: true });
    const tt = ic.P(3.6, 0.5, h + 50);
    ic.flag(tt[0], tt[1] - 8, PALETTE.banner, 22);
  }
  // Armeros y dianas
  const r = ic.rand;
  for (let i = 0; i < 3; i++) {
    const p = ic.P(0.6 + i * 1.2, 2.75);
    ic.ctx.fillStyle = '#5a3d26';
    ic.ctx.fillRect(p[0] - 10, p[1] - 12, 20, 3);
    for (let k = 0; k < 5; k++) {
      ic.ctx.strokeStyle = '#9aa0a8';
      ic.ctx.beginPath();
      ic.ctx.moveTo(p[0] - 8 + k * 4, p[1]);
      ic.ctx.lineTo(p[0] - 8 + k * 4 + r(), p[1] - 22);
      ic.ctx.stroke();
    }
  }
  for (const [x, y] of [[3.6, 2.2], [3.3, 2.7]] as const) {
    const p = ic.P(x, y);
    ic.ctx.fillStyle = '#d9c38a';
    ic.ctx.beginPath();
    ic.ctx.ellipse(p[0], p[1] - 14, 7, 9, 0, 0, Math.PI * 2);
    ic.ctx.fill();
    ic.ctx.strokeStyle = '#a3262a';
    ic.ctx.lineWidth = 2;
    ic.ctx.beginPath();
    ic.ctx.ellipse(p[0], p[1] - 14, 4, 5, 0, 0, Math.PI * 2);
    ic.ctx.stroke();
  }
  ic.labelAnchor = ic.P(2, 0.9, h + 90);
  return { iso: ic };
}

// ── Herrería ────────────────────────────────────────────────────────────
function smithy(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 200, seed: 51 });
  const h = 44 + tier * 8;
  ic.castBox(0.3, 0.3, 2.0, 1.6, h + 40);
  ic.castBox(2.3, 0.5, 0.25, 0.25, h + 70);
  ic.flushShadows();
  ic.groundPatch(0, 0, 3, 3, '#9d8a6a');
  // Chimenea
  ic.box(2.0, 0.55, 0, 0.3, 0.3, h + 62, MAT.darkStone);
  const body = ic.box(0.3, 0.3, 0, 1.8, 1.6, h, MAT.plaster);
  ic.timberFrame(body.left, 4);
  ic.timberFrame(body.right, 3);
  ic.windows(body.left, [0.3, 0.7], 0.55, 0.85, 0.12, { arch: false, glow: true });
  ic.door(body.right, 0.5, 0.22, 0.6);
  ic.gableRoof(0.3, 0.3, h, 1.8, 1.6, 40, PALETTE.roofRedDark, 'y');
  const chimneyTop = ic.P(2.15, 0.7, h + 62);
  // Cobertizo de la fragua
  ic.box(2.2, 1.9, 0, 0.12, 0.12, 40, MAT.wood);
  ic.box(0.9, 2.7, 0, 0.12, 0.12, 40, MAT.wood);
  ic.box(2.2, 2.7, 0, 0.12, 0.12, 40, MAT.wood);
  const forge = ic.box(1.2, 2.0, 0, 0.7, 0.5, 18, MAT.darkStone);
  const fc = bil(forge.left, 0.5, 0.6);
  const g = ic.ctx.createRadialGradient(fc[0], fc[1], 1, fc[0], fc[1], 26);
  g.addColorStop(0, 'rgba(255,220,120,1)');
  g.addColorStop(0.4, 'rgba(255,120,30,0.8)');
  g.addColorStop(1, 'rgba(255,80,0,0)');
  ic.ctx.fillStyle = g;
  ic.ctx.fillRect(fc[0] - 30, fc[1] - 30, 60, 60);
  ic.gableRoof(0.9, 1.9, 40, 1.42, 0.92, 22, '#6b4a2c', 'x', 0.05);
  // Yunque
  const an = ic.P(1.0, 2.95);
  ic.ctx.fillStyle = '#3c3f46';
  ic.ctx.fillRect(an[0] - 7, an[1] - 10, 14, 4);
  ic.ctx.fillRect(an[0] - 3, an[1] - 6, 6, 6);
  ic.labelAnchor = ic.P(1.3, 1.3, h + 80);
  return { iso: ic, smoke: [chimneyTop], fire: [fc] };
}

// ── Almacén ─────────────────────────────────────────────────────────────
function warehouse(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 190, seed: 61 });
  const h = 44 + tier * 10;
  ic.castBox(0.3, 0.3, 2.4, 1.9, h + 46);
  ic.flushShadows();
  ic.groundPatch(0, 0, 3, 3, '#a8916a');
  ic.box(0.3, 0.3, 0, 2.4, 1.9, 12, MAT.stone);
  const body = ic.box(0.3, 0.3, 12, 2.4, 1.9, h, MAT.timberWall);
  ic.door(body.left, 0.5, 0.26, 0.7, '#4a2f1c');
  ic.windows(body.right, [0.5], 0.6, 0.85, 0.15, { arch: false });
  ic.gableRoof(0.3, 0.3, h + 12, 2.4, 1.9, 46, '#9a4a2a', 'x');
  // Cajas y barriles
  const crate = (x: number, y: number, s = 0.22) => ic.box(x, y, 0, s, s, s * 70, { color: '#a8763e', planks: true });
  crate(2.75, 0.6); crate(2.75, 0.9); crate(2.75, 0.75, 0.2);
  const barrel = (x: number, y: number) => {
    ic.cylinder(x, y, 0, 0.12, 18, { color: '#7c5030' });
    const c = ic.P(x, y, 18);
    ic.ctx.strokeStyle = '#3a2a1a';
    ic.ctx.beginPath();
    ic.ctx.ellipse(c[0], c[1] + 9, 11, 5, 0, 0, Math.PI);
    ic.ctx.stroke();
  };
  barrel(0.5, 2.5); barrel(0.8, 2.6); barrel(0.6, 2.85);
  crate(2.3, 2.5); crate(2.0, 2.6); crate(2.15, 2.55, 0.18);
  ic.labelAnchor = ic.P(1.5, 1.2, h + 70);
  return { iso: ic };
}

// ── Mercado ─────────────────────────────────────────────────────────────
function market(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 170, seed: 71 });
  ic.castBox(0.2, 0.2, 1.6, 1.0, 90);
  ic.flushShadows();
  ic.groundPatch(0, 0, 3, 3, '#c2b08c');
  const hall = ic.box(0.2, 0.2, 0, 1.6, 1.0, 44, MAT.plaster);
  ic.timberFrame(hall.left, 4);
  ic.windows(hall.left, [0.3, 0.7], 0.55, 0.85, 0.12, { arch: false });
  ic.gableRoof(0.2, 0.2, 44, 1.6, 1.0, 34, red, 'x');
  const stall = (x: number, y: number, c1: string, c2: string) => {
    ic.castBox(x, y, 0.6, 0.5, 30);
    for (const [px, py] of [[x, y + 0.5], [x + 0.6, y + 0.5], [x + 0.6, y]] as const) ic.box(px - 0.03, py - 0.03, 0, 0.05, 0.05, 26, MAT.wood);
    ic.box(x, y + 0.1, 0, 0.6, 0.3, 12, { color: '#8a5a33', planks: true });
    // Mercancía
    for (let i = 0; i < 4; i++) {
      const p = ic.P(x + 0.1 + i * 0.13, y + 0.25, 12);
      ic.ctx.fillStyle = ['#d9a03a', '#9b3b2b', '#6c8f3a', '#e0d4b0'][i]!;
      ic.ctx.beginPath();
      ic.ctx.arc(p[0], p[1] - 2, 3.5, 0, Math.PI * 2);
      ic.ctx.fill();
    }
    // Toldo a rayas
    const P = ic.P.bind(ic);
    const q: Quad = [P(x - 0.05, y + 0.6, 24), P(x + 0.65, y + 0.6, 24), P(x + 0.65, y, 36), P(x - 0.05, y, 36)];
    for (let i = 0; i < 6; i++) {
      const s: Quad = [bil(q, i / 6, 0), bil(q, (i + 1) / 6, 0), bil(q, (i + 1) / 6, 1), bil(q, i / 6, 1)];
      fillPoly(ic.ctx, s, i % 2 ? c1 : c2);
    }
    const r: Quad = [P(x + 0.65, y + 0.6, 24), P(x + 0.65, y - 0.05, 24), P(x + 0.65, y - 0.05, 36), P(x + 0.65, y, 36)];
    fillPoly(ic.ctx, r, tone(c1, 0.7));
  };
  stall(0.3, 1.6, '#b33a2e', '#efe6d2');
  stall(1.3, 1.9, '#2f5f9e', '#efe6d2');
  stall(2.2, 1.0, '#4d7f36', '#efe6d2');
  if (tier >= 2) stall(2.2, 2.2, '#c08a2a', '#efe6d2');
  ic.labelAnchor = ic.P(1.5, 1.5, 110);
  return { iso: ic };
}

// ── Granja ──────────────────────────────────────────────────────────────
function farm(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 170, seed: 81 });
  ic.castBox(0.3, 0.4, 1.4, 1.1, 80);
  ic.castBox(1.9, 0.3, 0.9, 1.4, 80);
  ic.flushShadows();
  ic.groundPatch(0, 0, 3, 3, '#9c8a5c');
  const house = ic.box(0.3, 0.4, 0, 1.4, 1.1, 40, MAT.plaster);
  ic.timberFrame(house.left, 3);
  ic.windows(house.left, [0.25, 0.75], 0.5, 0.8, 0.14, { arch: false, glow: true });
  ic.door(house.right, 0.5, 0.25, 0.6);
  ic.gableRoof(0.3, 0.4, 40, 1.4, 1.1, 38, PALETTE.thatch, 'x');
  const barn = ic.box(1.9, 0.3, 0, 0.9, 1.4, 44 + tier * 6, { color: '#9c3d2b', planks: true });
  ic.door(barn.left, 0.5, 0.45, 0.65, '#6e2a1d');
  ic.gableRoof(1.9, 0.3, 44 + tier * 6, 0.9, 1.4, 36, '#5c4a3a', 'y');
  // Almiares
  for (const [x, y] of [[0.5, 2.3], [0.9, 2.6], [1.5, 2.5]] as const) {
    ic.castBlob(x, y, 14, 7);
    const p = ic.P(x, y);
    const g = ic.ctx.createRadialGradient(p[0] - 4, p[1] - 14, 2, p[0], p[1] - 8, 16);
    g.addColorStop(0, '#f1d27a');
    g.addColorStop(1, '#b38a36');
    ic.ctx.fillStyle = g;
    ic.ctx.beginPath();
    ic.ctx.ellipse(p[0], p[1] - 9, 12, 13, 0, Math.PI, 0);
    ic.ctx.lineTo(p[0] + 12, p[1]);
    ic.ctx.ellipse(p[0], p[1], 12, 5, 0, 0, Math.PI);
    ic.ctx.fill();
  }
  // Cerca
  ic.ctx.strokeStyle = '#6b4a2c';
  ic.ctx.lineWidth = 1.5;
  const f0 = ic.P(0.1, 2.95);
  const f1 = ic.P(2.9, 2.95);
  ic.ctx.beginPath();
  ic.ctx.moveTo(f0[0], f0[1] - 8);
  ic.ctx.lineTo(f1[0], f1[1] - 8);
  ic.ctx.moveTo(f0[0], f0[1] - 4);
  ic.ctx.lineTo(f1[0], f1[1] - 4);
  ic.ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const p = ic.P(0.1 + i * 0.28, 2.95);
    ic.ctx.beginPath();
    ic.ctx.moveTo(p[0], p[1]);
    ic.ctx.lineTo(p[0], p[1] - 11);
    ic.ctx.stroke();
  }
  ic.labelAnchor = ic.P(1.5, 1.2, 110);
  return { iso: ic };
}

// ── Aserradero ──────────────────────────────────────────────────────────
function logPile(ic: IsoCanvas, x: number, y: number, rows: number) {
  const ctx = ic.ctx;
  ic.castBox(x, y, 0.8, 0.45, rows * 8);
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < rows - r + 2; i++) {
      const p = ic.P(x + 0.08 + i * 0.17 + r * 0.08, y + 0.45, r * 8);
      const len = 22;
      // Tronco (lateral)
      ctx.fillStyle = tone('#7a5232', 0.9 + ic.rand() * 0.2);
      ctx.beginPath();
      ctx.moveTo(p[0] - 5, p[1] - 9);
      ctx.lineTo(p[0] - 5 + len, p[1] - 9 - len / 2);
      ctx.lineTo(p[0] + 5 + len, p[1] - 1 - len / 2);
      ctx.lineTo(p[0] + 5, p[1] - 1);
      ctx.closePath();
      ctx.fill();
      // Testa
      ctx.fillStyle = '#d8b27a';
      ctx.beginPath();
      ctx.ellipse(p[0], p[1] - 5, 5, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8a6238';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(p[0], p[1] - 5, 2, 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function sawmill(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 180, seed: 91 });
  ic.castBox(0.3, 0.3, 1.8, 1.3, 85);
  ic.flushShadows();
  ic.groundPatch(0, 0, 3, 3, '#9b8155');
  const body = ic.box(0.3, 0.3, 0, 1.8, 1.3, 46 + tier * 6, MAT.timberWall);
  ic.windows(body.left, [0.25, 0.75], 0.5, 0.8, 0.12, { arch: false });
  ic.door(body.right, 0.5, 0.3, 0.7, '#3f2a1a');
  ic.gableRoof(0.3, 0.3, 46 + tier * 6, 1.8, 1.3, 40, '#7d3f25', 'x');
  // Banco de sierra
  const bench = ic.box(1.0, 2.0, 0, 1.2, 0.3, 14, MAT.wood);
  const sc = bil(bench.top, 0.5, 0.5);
  ic.ctx.fillStyle = '#b8bec6';
  ic.ctx.beginPath();
  ic.ctx.arc(sc[0], sc[1] - 6, 8, Math.PI, 0);
  ic.ctx.fill();
  logPile(ic, 2.1, 0.6, 3);
  logPile(ic, 0.2, 2.2, tier >= 2 ? 3 : 2);
  // Tablones apilados
  for (let i = 0; i < 4; i++) ic.box(2.2, 2.0 + i * 0.02, i * 4, 0.6, 0.5, 4, { color: '#c89a5c', planks: true });
  ic.labelAnchor = ic.P(1.5, 1.3, 120);
  return { iso: ic };
}

// ── Cantera ─────────────────────────────────────────────────────────────
function quarry(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 170, seed: 101 });
  ic.groundPatch(0, 0, 3, 3, '#8d8676');
  // Terrazas excavadas
  const steps = 2 + tier;
  for (let i = 0; i < steps; i++) {
    const inset = 0.25 + i * 0.28;
    ic.box(inset, inset, 0, 3 - inset * 2, 3 - inset * 2, 5, { color: toneHex('#a39a88', 1 - i * 0.07), masonry: true, course: 5 });
  }
  // Bloques cortados
  ic.castBox(2.2, 2.4, 0.4, 0.3, 18);
  ic.castBox(0.3, 2.5, 0.35, 0.3, 14);
  ic.flushShadows();
  ic.box(2.2, 2.4, 0, 0.4, 0.3, 18, MAT.stone);
  ic.box(0.3, 2.5, 0, 0.35, 0.3, 14, MAT.stone);
  ic.box(0.7, 2.6, 0, 0.3, 0.25, 12, MAT.stone);
  // Grúa de madera
  const base = ic.P(2.4, 0.8);
  const top: Pt = [base[0] - 10, base[1] - 110];
  ic.ctx.strokeStyle = '#5a3d26';
  ic.ctx.lineWidth = 4;
  ic.ctx.beginPath();
  ic.ctx.moveTo(base[0] - 18, base[1]);
  ic.ctx.lineTo(top[0], top[1]);
  ic.ctx.lineTo(base[0] + 14, base[1] + 4);
  ic.ctx.moveTo(top[0], top[1]);
  ic.ctx.lineTo(top[0] - 70, top[1] + 30);
  ic.ctx.stroke();
  ic.ctx.lineWidth = 1;
  ic.ctx.strokeStyle = '#2b2116';
  ic.ctx.beginPath();
  ic.ctx.moveTo(top[0] - 66, top[1] + 30);
  ic.ctx.lineTo(top[0] - 66, top[1] + 80);
  ic.ctx.stroke();
  ic.ctx.fillStyle = '#b3aa96';
  ic.ctx.fillRect(top[0] - 74, top[1] + 80, 16, 10);
  ic.labelAnchor = ic.P(1.5, 1.5, 120);
  return { iso: ic };
}

// ── Mina de hierro ──────────────────────────────────────────────────────
function ironMine(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 3, d: 3, headroom: 200, seed: 111 });
  const ctx = ic.ctx;
  ic.groundPatch(0, 0, 3, 3, '#857a68');
  // Peñasco
  const P = ic.P.bind(ic);
  const rock: Pt[] = [P(0, 2.2), P(0, 0.3, 60), P(0.4, 0, 120), P(1.6, 0, 150), P(2.6, 0, 110), P(3, 0.3, 50), P(3, 1.0), P(1.5, 1.4)];
  const g = ctx.createLinearGradient(rock[0]![0], 0, rock[5]![0], 0);
  g.addColorStop(0, '#9c917f');
  g.addColorStop(0.5, '#7f7565');
  g.addColorStop(1, '#5b5347');
  fillPoly(ctx, rock, g);
  const r = ic.rand;
  for (let i = 0; i < 40; i++) {
    const p = P(0.2 + r() * 2.6, 0.2 + r() * 0.9, 20 + r() * 100);
    ctx.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(p[0] + 10 + r() * 16, p[1] + (r() - 0.5) * 8);
    ctx.stroke();
  }
  // Entrada con entibado
  const e = P(1.3, 1.25);
  ctx.fillStyle = '#17110c';
  ctx.beginPath();
  ctx.moveTo(e[0] - 18, e[1]);
  ctx.lineTo(e[0] - 18, e[1] - 34);
  ctx.quadraticCurveTo(e[0], e[1] - 46, e[0] + 18, e[1] - 38);
  ctx.lineTo(e[0] + 18, e[1] - 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#6b4a2c';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(e[0] - 20, e[1] + 1);
  ctx.lineTo(e[0] - 20, e[1] - 38);
  ctx.lineTo(e[0] + 20, e[1] - 42);
  ctx.lineTo(e[0] + 20, e[1] - 3);
  ctx.stroke();
  // Raíles y vagoneta
  ctx.strokeStyle = '#4a4038';
  ctx.lineWidth = 1.5;
  for (const off of [-5, 5]) {
    const a = P(1.3, 1.3);
    const b = P(1.3, 2.9);
    ctx.beginPath();
    ctx.moveTo(a[0] + off, a[1]);
    ctx.lineTo(b[0] + off, b[1]);
    ctx.stroke();
  }
  ic.castBox(1.15, 2.0, 0.3, 0.35, 16);
  ic.flushShadows();
  ic.box(1.15, 2.0, 2, 0.3, 0.35, 14, { color: '#5d5a58', planks: true });
  for (let i = 0; i < 6; i++) {
    const p = P(1.22 + r() * 0.2, 2.05 + r() * 0.25, 18);
    ctx.fillStyle = r() < 0.5 ? '#4a3a33' : '#7a4c3a';
    ctx.beginPath();
    ctx.arc(p[0], p[1], 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Montón de mineral
  const op = P(2.3, 2.2);
  const og = ctx.createRadialGradient(op[0] - 5, op[1] - 12, 2, op[0], op[1] - 6, 22);
  og.addColorStop(0, '#8b5a44');
  og.addColorStop(1, '#3e2c26');
  ctx.fillStyle = og;
  ctx.beginPath();
  ctx.ellipse(op[0], op[1] - 4, 22, 14, 0, Math.PI, 0);
  ctx.lineTo(op[0] + 22, op[1]);
  ctx.ellipse(op[0], op[1], 22, 8, 0, 0, Math.PI);
  ctx.fill();
  // Caseta
  const hut = ic.box(0.2, 2.1, 0, 0.7, 0.6, 28 + tier * 4, MAT.timberWall);
  ic.windows(hut.left, [0.5], 0.5, 0.8, 0.25, { glow: true, arch: false });
  ic.gableRoof(0.2, 2.1, 28 + tier * 4, 0.7, 0.6, 20, '#5c4a3a', 'x', 0.06);
  ic.labelAnchor = P(1.5, 1.0, 170);
  return { iso: ic };
}

// ── Torre defensiva ─────────────────────────────────────────────────────
function watchtower(tier: number): BuildingArt {
  const ic = new IsoCanvas({ w: 2, d: 2, headroom: 300, seed: 121 });
  const h = 150 + tier * 20;
  ic.castBox(0.4, 0.4, 1.2, 1.2, 20);
  ic.castCyl(1, 1, 0.5, h + 60);
  ic.flushShadows();
  ic.groundPatch(0.1, 0.1, 1.8, 1.8, '#a49a85');
  ic.box(0.35, 0.35, 0, 1.3, 1.3, 20, MAT.darkStone);
  ic.cylinder(1, 1, 20, 0.5, h, MAT.stone);
  const c = ic.P(1, 1, 20);
  ic.ctx.fillStyle = PALETTE.window;
  for (const f of [0.35, 0.6, 0.82]) ic.ctx.fillRect(c[0] - 14, c[1] - h * f, 4, 12);
  for (const f of [0.45, 0.72]) ic.ctx.fillRect(c[0] + 12, c[1] - h * f, 4, 12);
  // Plataforma volada
  ic.cylinder(1, 1, 20 + h, 0.62, 14, MAT.stone, { crenels: true });
  ic.cone(1, 1, 20 + h + 22, 0.55, 70, red, { flag: PALETTE.banner });
  ic.labelAnchor = ic.P(1, 1, h + 120);
  return { iso: ic };
}

// ── Solar de obra (edificio nivel 0) ────────────────────────────────────
export function constructionPlot(w: number, d: number): IsoCanvas {
  const ic = new IsoCanvas({ w, d, headroom: 70, seed: 131 + w * 7 + d });
  ic.groundPatch(0.15, 0.15, w - 0.3, d - 0.3, '#a2875c');
  const ctx = ic.ctx;
  const corners: Pt[] = [ic.P(0.2, 0.2), ic.P(w - 0.2, 0.2), ic.P(w - 0.2, d - 0.2), ic.P(0.2, d - 0.2)];
  ctx.strokeStyle = '#e8dcc0';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  corners.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1] - 8) : ctx.moveTo(p[0], p[1] - 8)));
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  for (const p of corners) {
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(p[0] - 1.5, p[1] - 14, 3, 14);
  }
  for (let i = 0; i < 3; i++) ic.box(0.4, d - 0.9 + i * 0.01, i * 4, 0.9, 0.35, 4, { color: '#c89a5c', planks: true });
  ic.box(w - 1.0, 0.5, 0, 0.35, 0.35, 14, MAT.stone);
  ic.box(w - 0.9, 0.95, 0, 0.3, 0.3, 11, MAT.stone);
  ic.labelAnchor = ic.P(w / 2, d / 2, 60);
  return ic;
}

/** Andamiaje superpuesto durante una obra. */
export function scaffold(w: number, d: number, h: number): IsoCanvas {
  const ic = new IsoCanvas({ w, d, headroom: h + 20, seed: 141 });
  const ctx = ic.ctx;
  const P = ic.P.bind(ic);
  ctx.strokeStyle = '#8a5a2e';
  ctx.lineWidth = 2.5;
  const pole = (x: number, y: number) => {
    const a = P(x, y, 0);
    const b = P(x, y, h);
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
  };
  const n = Math.max(2, Math.round(w * 1.5));
  const m = Math.max(2, Math.round(d * 1.5));
  for (let i = 0; i <= n; i++) pole(0.1 + (i / n) * (w - 0.2), d - 0.1);
  for (let j = 0; j < m; j++) pole(w - 0.1, 0.1 + (j / m) * (d - 0.2));
  ctx.lineWidth = 2;
  for (let z = 30; z < h; z += 32) {
    ctx.beginPath();
    ctx.moveTo(...P(0.1, d - 0.1, z));
    ctx.lineTo(...P(w - 0.1, d - 0.1, z));
    ctx.lineTo(...P(w - 0.1, 0.1, z));
    ctx.stroke();
    // Tablones
    ctx.fillStyle = 'rgba(200,150,90,0.9)';
    const a = P(0.1, d - 0.1, z);
    const b = P(w - 0.1, d - 0.1, z);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(b[0] - 6, b[1] + 3);
    ctx.lineTo(a[0] - 6, a[1] + 3);
    ctx.fill();
  }
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#6b4424';
  for (let i = 0; i < n; i++) {
    const x0 = 0.1 + (i / n) * (w - 0.2);
    const x1 = 0.1 + ((i + 1) / n) * (w - 0.2);
    for (let z = 0; z + 32 < h; z += 32) {
      ctx.beginPath();
      ctx.moveTo(...P(x0, d - 0.1, z));
      ctx.lineTo(...P(x1, d - 0.1, z + 32));
      ctx.stroke();
    }
  }
  return ic;
}

export const BUILDING_PAINTERS: Partial<Record<BuildingType, (tier: number) => BuildingArt>> = {
  castle,
  town_hall: townHall,
  academy,
  barracks,
  smithy,
  warehouse,
  market,
  farm,
  sawmill,
  quarry,
  iron_mine: ironMine,
  watchtower,
};
