import Phaser from 'phaser';
import type { UnitType } from '@imperium/shared';
import { GOLD, tone } from '../art/iso';
import unitSheets from '../art/units.json';

/**
 * Arte procedural de tropas y efectos, compartido por el mapa del mundo y el
 * visor de batallas. Todo se dibuja en canvas al vuelo (sin recursos externos)
 * con la identidad visual propia del juego, mirando a la derecha; para ir a la
 * izquierda se usa flipX.
 *
 * Cada textura se genera una sola vez por escena y color (clave estable).
 */

/** Resolución interna: las figuras se diseñan en unidades y se pintan a ×R. */
const R = 2;
export const WALK_FRAMES = 4;

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * R);
  c.height = Math.ceil(h * R);
  const g = c.getContext('2d')!;
  g.scale(R, R);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  draw(g);
  return c;
}

function ensure(scene: Phaser.Scene, key: string, make: () => HTMLCanvasElement) {
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, make());
  return key;
}

const SKIN = '#e2b48a';
const STEEL = '#b9c0c9';
const STEEL_D = '#6f7882';
const LEATHER = '#6b4a2b';
const WOOD = '#7a5531';

function ellipse(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string) {
  g.fillStyle = fill;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
}

/** Desplazamiento de piernas para cada fotograma de la caminata. */
function stride(frame: number) {
  return Math.sin((frame / WALK_FRAMES) * Math.PI * 2);
}

// ── Infantería ──────────────────────────────────────────────────────────
// Lienzo 22×30 unidades; los pies en (11, 28).
export const FOOT_W = 22;
export const FOOT_H = 30;

function legs(g: CanvasRenderingContext2D, frame: number, color: string) {
  const s = stride(frame) * 2.6;
  g.strokeStyle = color;
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(10, 19);
  g.lineTo(10 + s, 27);
  g.moveTo(12, 19);
  g.lineTo(12 - s, 27);
  g.stroke();
  g.fillStyle = '#2a1d12';
  g.fillRect(9 + s - 0.5, 26.4, 3.2, 1.8);
  g.fillRect(11 - s - 0.5, 26.4, 3.2, 1.8);
}

function spearman(g: CanvasRenderingContext2D, color: string, frame: number) {
  ellipse(g, 11, 28, 6.5, 1.8, 'rgba(0,0,0,0.28)');
  legs(g, frame, '#3b2e22');
  const bob = Math.abs(stride(frame)) * 0.6;
  g.translate(0, -bob);
  // Lanza (detrás del cuerpo, inclinada hacia delante).
  g.strokeStyle = WOOD;
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(7, 25);
  g.lineTo(17, 1.5);
  g.stroke();
  g.fillStyle = STEEL;
  g.beginPath();
  g.moveTo(17.8, -0.5);
  g.lineTo(15.8, 3.6);
  g.lineTo(18.6, 4.2);
  g.closePath();
  g.fill();
  // Torso: cota de malla y sobreveste del color del reino.
  g.fillStyle = STEEL_D;
  g.fillRect(7, 10, 8, 10);
  g.fillStyle = color;
  g.fillRect(7.5, 11.5, 7, 8.5);
  g.fillStyle = tone(color, 0.7);
  g.fillRect(12, 11.5, 2.5, 8.5);
  g.fillStyle = GOLD;
  g.fillRect(7.5, 17, 7, 1.2);
  // Cabeza con yelmo.
  ellipse(g, 11, 7.6, 3.3, 3.3, SKIN);
  g.fillStyle = STEEL;
  g.beginPath();
  g.arc(11, 7, 3.8, Math.PI, 0);
  g.fill();
  g.fillRect(6.6, 6.6, 8.8, 1.3);
  g.fillStyle = STEEL_D;
  g.fillRect(11.7, 7, 0.9, 3.4);
  // Escudo redondo delante.
  g.fillStyle = tone(color, 0.85);
  g.beginPath();
  g.arc(15.2, 15.5, 4.4, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#d8c79a';
  g.lineWidth = 1;
  g.stroke();
  ellipse(g, 15.2, 15.5, 1.3, 1.3, GOLD);
}

function archer(g: CanvasRenderingContext2D, color: string, frame: number) {
  ellipse(g, 11, 28, 6, 1.8, 'rgba(0,0,0,0.28)');
  legs(g, frame, '#4a3a26');
  const bob = Math.abs(stride(frame)) * 0.6;
  g.translate(0, -bob);
  // Carcaj a la espalda.
  g.fillStyle = LEATHER;
  g.save();
  g.translate(6.5, 13);
  g.rotate(-0.35);
  g.fillRect(-1.6, -5, 3.2, 9);
  g.fillStyle = '#e8e0c8';
  g.fillRect(-1.4, -7, 0.8, 2.4);
  g.fillRect(0.2, -7.4, 0.8, 2.6);
  g.restore();
  // Túnica verde bosque con franja del reino.
  g.fillStyle = '#4b5d33';
  g.fillRect(7.5, 10.5, 7, 10);
  g.fillStyle = color;
  g.fillRect(7.5, 14, 7, 2.6);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(12, 10.5, 2.5, 10);
  // Capucha.
  ellipse(g, 11, 7.8, 3.2, 3.2, SKIN);
  g.fillStyle = '#3f4f2a';
  g.beginPath();
  g.moveTo(7, 9.5);
  g.quadraticCurveTo(7.4, 2.6, 11, 3);
  g.quadraticCurveTo(15, 3.2, 13.6, 7);
  g.lineTo(12.8, 7.2);
  g.quadraticCurveTo(12, 5, 9.8, 6.4);
  g.lineTo(9, 10);
  g.closePath();
  g.fill();
  // Arco delante.
  g.strokeStyle = '#8a5a2a';
  g.lineWidth = 1.4;
  g.beginPath();
  g.arc(13.5, 14, 7.2, -1.15, 1.15);
  g.stroke();
  g.strokeStyle = 'rgba(240,235,220,0.9)';
  g.lineWidth = 0.5;
  g.beginPath();
  g.moveTo(13.5 + 7.2 * Math.cos(-1.15), 14 + 7.2 * Math.sin(-1.15));
  g.lineTo(13.5 + 7.2 * Math.cos(1.15), 14 + 7.2 * Math.sin(1.15));
  g.stroke();
}

// ── Caballería ──────────────────────────────────────────────────────────
// Lienzo 34×32 unidades; pezuñas en (17, 30).
export const HORSE_W = 34;
export const HORSE_H = 32;

function cavalry(g: CanvasRenderingContext2D, color: string, frame: number) {
  ellipse(g, 17, 30, 12, 2.2, 'rgba(0,0,0,0.28)');
  const s = stride(frame);
  const hide = '#6e4526';
  const hideD = '#4f2f18';
  // Patas: galope (pares opuestos).
  g.strokeStyle = hideD;
  g.lineWidth = 2.2;
  const leg = (x: number, a: number) => {
    g.beginPath();
    g.moveTo(x, 20);
    g.lineTo(x + a * 3, 25);
    g.lineTo(x + a * 2, 29.4);
    g.stroke();
  };
  leg(10, -s);
  leg(12.5, s * 0.8);
  leg(22, s);
  leg(24.5, -s * 0.8);
  const bob = Math.abs(s) * 0.8;
  g.translate(0, -bob);
  // Cola.
  g.strokeStyle = '#2b1a0e';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(7, 15);
  g.quadraticCurveTo(3, 18 + s, 4.5, 23);
  g.stroke();
  // Cuerpo.
  ellipse(g, 17, 17, 10.5, 5.2, hide);
  ellipse(g, 17, 18.6, 9.5, 3, hideD);
  ellipse(g, 17, 16.4, 9.8, 4.4, hide);
  // Gualdrapa del color del reino.
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(11, 12.5);
  g.lineTo(22, 12.5);
  g.lineTo(23, 20.5);
  g.lineTo(10, 20.5);
  g.closePath();
  g.fill();
  g.fillStyle = GOLD;
  g.fillRect(10, 19.6, 13, 1);
  // Cuello y cabeza.
  g.fillStyle = hide;
  g.beginPath();
  g.moveTo(24, 16);
  g.lineTo(28.5, 7.5);
  g.lineTo(31.8, 9.6);
  g.lineTo(32.2, 12);
  g.lineTo(28.6, 12.6);
  g.lineTo(27, 18);
  g.closePath();
  g.fill();
  g.fillStyle = '#2b1a0e';
  g.beginPath();
  g.moveTo(24, 14);
  g.lineTo(28, 6.6);
  g.lineTo(26.6, 6.4);
  g.lineTo(23, 13);
  g.closePath();
  g.fill();
  ellipse(g, 30, 9.4, 0.5, 0.5, '#111');
  // Jinete.
  g.fillStyle = STEEL_D;
  g.fillRect(14, 3.6, 6.2, 9);
  g.fillStyle = color;
  g.fillRect(14.4, 5, 5.4, 7.4);
  g.fillStyle = tone(color, 0.7);
  g.fillRect(18, 5, 1.8, 7.4);
  g.fillStyle = '#3b2e22';
  g.fillRect(16, 11.4, 2.6, 6);
  ellipse(g, 17, 1.6, 2.8, 2.8, SKIN);
  g.fillStyle = STEEL;
  g.beginPath();
  g.arc(17, 1.2, 3.2, Math.PI, 0);
  g.fill();
  g.fillRect(13.8, 0.8, 6.4, 1.1);
  // Penacho.
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(16, -1.6);
  g.quadraticCurveTo(12, -3.5, 11.2, 0.4);
  g.quadraticCurveTo(13.5, -0.8, 16, -0.2);
  g.fill();
  // Lanza de caballería con banderola.
  g.strokeStyle = WOOD;
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(13, 12);
  g.lineTo(33.5, -1);
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(30.5, 1);
  g.lineTo(26.5, 0.4 - s * 0.6);
  g.lineTo(28.4, 3.6);
  g.closePath();
  g.fill();
}

// ── Carro de botín ──────────────────────────────────────────────────────
// Lienzo 46×30; ruedas sobre y=28.
export const CART_W = 46;
export const CART_H = 30;

function cart(g: CanvasRenderingContext2D, color: string, frame: number) {
  ellipse(g, 21, 28, 19, 2.4, 'rgba(0,0,0,0.28)');
  const s = stride(frame);
  // Buey tirando (delante, a la derecha).
  g.strokeStyle = '#3b2a1a';
  g.lineWidth = 2;
  for (const [x, a] of [[33, s], [35.5, -s], [41, -s], [43.5, s]] as const) {
    g.beginPath();
    g.moveTo(x, 20);
    g.lineTo(x + a * 1.6, 27.6);
    g.stroke();
  }
  ellipse(g, 38.5, 17, 6.4, 4.2, '#8c7a62');
  ellipse(g, 38.5, 18.6, 5.6, 2.4, '#6b5c48');
  g.fillStyle = '#8c7a62';
  g.beginPath();
  g.ellipse(44.4, 14.4, 2.6, 2.2, 0.3, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#efe6d2';
  g.lineWidth = 0.9;
  g.beginPath();
  g.moveTo(43.4, 12.6);
  g.quadraticCurveTo(42.8, 10, 44.6, 9.6);
  g.moveTo(45.4, 12.6);
  g.quadraticCurveTo(46.6, 10.6, 45.6, 9.4);
  g.stroke();
  // Varas.
  g.strokeStyle = WOOD;
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(26, 19);
  g.lineTo(36, 16.5);
  g.stroke();
  // Caja del carro.
  g.fillStyle = '#7b5430';
  g.fillRect(4, 13, 23, 9);
  g.fillStyle = '#5c3d22';
  g.fillRect(4, 19.5, 23, 2.5);
  g.strokeStyle = '#4a3019';
  g.lineWidth = 0.6;
  for (let x = 8; x < 27; x += 4.6) {
    g.beginPath();
    g.moveTo(x, 13);
    g.lineTo(x, 22);
    g.stroke();
  }
  // Carga: sacos, cofre de oro, troncos.
  ellipse(g, 9, 11.4, 4, 3.2, '#cdb588');
  ellipse(g, 14.5, 10.4, 4, 3.6, '#bea474');
  g.fillStyle = '#8a5a2a';
  g.fillRect(17.6, 6.8, 8, 6.4);
  g.fillStyle = GOLD;
  g.fillRect(17.6, 8.6, 8, 1);
  g.fillRect(21, 6.8, 1.2, 6.4);
  ellipse(g, 21.6, 6.6, 3.2, 1.2, '#f2d36b');
  ellipse(g, 20.4, 6, 0.9, 0.6, '#fff4c4');
  // Paño con el color del reino.
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(4, 13);
  g.lineTo(12, 13);
  g.lineTo(10.5, 17.6);
  g.lineTo(4, 17.2);
  g.closePath();
  g.fill();
  // Ruedas con radios que giran.
  for (const cx of [9, 22]) {
    g.fillStyle = '#4a3019';
    g.beginPath();
    g.arc(cx, 23.6, 4.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#9a7244';
    g.beginPath();
    g.arc(cx, 23.6, 3.2, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#4a3019';
    g.lineWidth = 0.8;
    const rot = (frame / WALK_FRAMES) * (Math.PI / 2);
    for (let k = 0; k < 4; k++) {
      const a = rot + (k * Math.PI) / 4;
      g.beginPath();
      g.moveTo(cx - Math.cos(a) * 3.2, 23.6 - Math.sin(a) * 3.2);
      g.lineTo(cx + Math.cos(a) * 3.2, 23.6 + Math.sin(a) * 3.2);
      g.stroke();
    }
    ellipse(g, cx, 23.6, 1, 1, '#2a1a0e');
  }
}

// ── Estandarte ──────────────────────────────────────────────────────────
export const BANNER_W = 20;
export const BANNER_H = 34;

function banner(g: CanvasRenderingContext2D, color: string, frame: number) {
  ellipse(g, 3, 33, 3, 1, 'rgba(0,0,0,0.3)');
  g.strokeStyle = '#5b3d22';
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(3, 33);
  g.lineTo(3, 1);
  g.stroke();
  ellipse(g, 3, 1, 1.3, 1.3, GOLD);
  const w = (k: number) => Math.sin((frame / WALK_FRAMES) * Math.PI * 2 + k) * 1.4;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(3.6, 3);
  g.quadraticCurveTo(10, 3 + w(0), 18.5, 4 + w(1));
  g.lineTo(14.5, 9 + w(1.5));
  g.lineTo(18.5, 14 + w(2));
  g.quadraticCurveTo(10, 13 + w(0.5), 3.6, 14);
  g.closePath();
  g.fill();
  g.strokeStyle = GOLD;
  g.lineWidth = 0.8;
  g.stroke();
  g.fillStyle = 'rgba(255,240,200,0.85)';
  g.beginPath();
  g.arc(9, 8.6 + w(0.6) * 0.5, 2, 0, Math.PI * 2);
  g.fill();
}

// Barco sencillo (mientras carga el sprite real).
const BOAT_W = 48;
const BOAT_H = 34;
function boat(g: CanvasRenderingContext2D, color: string, frame: number, war = false) {
  const y = 22 + Math.sin((frame / WALK_FRAMES) * Math.PI * 2);
  // Casco con proa y popa curvas, en dos tonos de madera.
  g.fillStyle = '#5a3a20';
  g.beginPath();
  g.moveTo(1, y - 4);
  g.quadraticCurveTo(6, y + 9, 14, y + 9);
  g.lineTo(36, y + 9);
  g.quadraticCurveTo(44, y + 9, 47, y - 5);
  g.closePath();
  g.fill();
  g.fillStyle = '#8a5a32';
  g.fillRect(5, y - 1, 38, 3);
  if (war) {
    // Escudos en la borda y remos.
    g.strokeStyle = '#3d2716';
    g.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(11 + i * 8, y + 4);
      g.lineTo(8 + i * 8 + Math.sin(frame + i) * 2, y + 12);
      g.stroke();
    }
    for (let i = 0; i < 5; i++) {
      g.fillStyle = i % 2 ? '#d8c08a' : color;
      g.beginPath();
      g.arc(9 + i * 7.5, y, 2.6, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    g.fillStyle = '#a0763e';
    g.fillRect(9, y - 6, 7, 5);
    g.fillRect(32, y - 6, 7, 5);
  }
  // Mástil y vela del color del dueño, con una franja.
  g.fillStyle = '#3d2716';
  g.fillRect(23, y - 21, 2, 21);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(13, y - 19);
  g.quadraticCurveTo(24, y - 15, 35, y - 19);
  g.lineTo(35, y - 6);
  g.quadraticCurveTo(24, y - 3, 13, y - 6);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(13, y - 14, 22, 3);
}

// ── API ─────────────────────────────────────────────────────────────────
export type FigureKind = UnitType | 'cart' | 'banner';

export const FIGURE_SIZE: Record<FigureKind, { w: number; h: number; footX: number; footY: number }> = {
  spearman: { w: FOOT_W, h: FOOT_H, footX: 11, footY: 28 },
  archer: { w: FOOT_W, h: FOOT_H, footX: 11, footY: 28 },
  cavalry: { w: HORSE_W, h: HORSE_H + 4, footX: 17, footY: 34 },
  swordsman: { w: FOOT_W, h: FOOT_H, footX: 11, footY: 28 },
  catapult: { w: CART_W, h: CART_H, footX: 21, footY: 28 },
  transport: { w: BOAT_W, h: BOAT_H, footX: 24, footY: 26 },
  warship: { w: BOAT_W, h: BOAT_H, footX: 24, footY: 26 },
  cart: { w: CART_W, h: CART_H, footX: 21, footY: 28 },
  banner: { w: BANNER_W, h: BANNER_H, footX: 3, footY: 33 },
};

const DRAW: Record<FigureKind, (g: CanvasRenderingContext2D, color: string, frame: number) => void> = {
  spearman,
  archer,
  cavalry: (g, c, f) => {
    g.translate(0, 4);
    cavalry(g, c, f);
  },
  swordsman: spearman,
  catapult: cart,
  transport: boat,
  warship: (g, c, f) => boat(g, c, f, true),
  cart,
  banner,
};

/** Clave de textura de una figura (se crea si no existe). */
export function figure(scene: Phaser.Scene, kind: FigureKind, color: string, frame: number): string {
  const f = ((frame % WALK_FRAMES) + WALK_FRAMES) % WALK_FRAMES;
  const size = FIGURE_SIZE[kind];
  return ensure(scene, `fig:${kind}:${color}:${f}`, () => canvas(size.w, size.h, (g) => DRAW[kind](g, color, f)));
}

/** Origen (0..1) para que la figura se apoye por los pies. */
export function figureOrigin(kind: FigureKind): [number, number] {
  const s = FIGURE_SIZE[kind];
  return [s.footX / s.w, s.footY / s.h];
}

export function figureResolution() {
  return R;
}

// ── Efectos ─────────────────────────────────────────────────────────────
function radial(size: number, stops: [number, string][]) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

/** Registra las texturas de efectos (fuego, humo, chispas, flecha, espadas...). */
export function ensureFx(scene: Phaser.Scene) {
  ensure(scene, 'fx:flame', () =>
    radial(64, [
      [0, 'rgba(255,250,210,1)'],
      [0.25, 'rgba(255,200,80,0.95)'],
      [0.55, 'rgba(240,96,24,0.7)'],
      [1, 'rgba(160,30,10,0)'],
    ]),
  );
  ensure(scene, 'fx:glow', () =>
    radial(64, [
      [0, 'rgba(255,220,150,0.9)'],
      [0.4, 'rgba(255,150,60,0.35)'],
      [1, 'rgba(255,120,40,0)'],
    ]),
  );
  ensure(scene, 'fx:smoke', () =>
    radial(64, [
      [0, 'rgba(70,64,60,0.75)'],
      [0.6, 'rgba(60,56,52,0.35)'],
      [1, 'rgba(50,46,44,0)'],
    ]),
  );
  ensure(scene, 'fx:dust', () =>
    radial(48, [
      [0, 'rgba(196,170,120,0.6)'],
      [1, 'rgba(196,170,120,0)'],
    ]),
  );
  ensure(scene, 'fx:ember', () =>
    radial(12, [
      [0, 'rgba(255,255,220,1)'],
      [0.5, 'rgba(255,170,60,0.9)'],
      [1, 'rgba(255,90,20,0)'],
    ]),
  );
  ensure(scene, 'fx:spark', () => {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff6d0';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 ? 3 : 11;
      g.lineTo(12 + Math.cos(a) * r, 12 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    return c;
  });
  ensure(scene, 'fx:arrow', () =>
    canvas(16, 3, (g) => {
      g.strokeStyle = '#5b3d22';
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(1, 1.5);
      g.lineTo(13, 1.5);
      g.stroke();
      g.fillStyle = '#d9dde2';
      g.beginPath();
      g.moveTo(16, 1.5);
      g.lineTo(12.5, 0);
      g.lineTo(12.5, 3);
      g.closePath();
      g.fill();
      g.fillStyle = '#eee';
      g.fillRect(0, 0.4, 2.4, 0.7);
      g.fillRect(0, 1.9, 2.4, 0.7);
    }),
  );
  ensure(scene, 'fx:swords', () =>
    canvas(40, 40, (g) => {
      g.fillStyle = 'rgba(40,12,6,0.85)';
      g.beginPath();
      g.arc(20, 20, 18, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = GOLD;
      g.lineWidth = 2;
      g.stroke();
      const sword = (a: number) => {
        g.save();
        g.translate(20, 20);
        g.rotate(a);
        g.fillStyle = '#e8ecf0';
        g.beginPath();
        g.moveTo(0, -14);
        g.lineTo(2, -11);
        g.lineTo(2, 7);
        g.lineTo(-2, 7);
        g.lineTo(-2, -11);
        g.closePath();
        g.fill();
        g.fillStyle = GOLD;
        g.fillRect(-5.5, 6.5, 11, 2.2);
        g.fillStyle = '#6b4a2b';
        g.fillRect(-1.3, 8.7, 2.6, 5);
        g.restore();
      };
      sword(-Math.PI / 4);
      sword(Math.PI / 4);
    }),
  );
  ensure(scene, 'fx:ring', () => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.strokeStyle = 'rgba(255,226,122,0.95)';
    g.lineWidth = 6;
    g.setLineDash([22, 12]);
    g.beginPath();
    g.ellipse(128, 64, 120, 56, 0, 0, Math.PI * 2);
    g.stroke();
    return c;
  });
  ensure(scene, 'fx:shield', () => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 200;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(128, 150, 20, 128, 130, 130);
    grd.addColorStop(0, 'rgba(150,210,255,0.02)');
    grd.addColorStop(0.75, 'rgba(150,210,255,0.16)');
    grd.addColorStop(0.97, 'rgba(190,230,255,0.55)');
    grd.addColorStop(1, 'rgba(190,230,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(128, 150, 124, 150, 0, Math.PI, 0);
    g.ellipse(128, 150, 124, 46, 0, 0, Math.PI);
    g.fill();
    return c;
  });
  ensure(scene, 'fx:dot', () => radial(16, [[0, 'rgba(255,255,255,1)'], [0.6, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]));
}

/** Fuego con humo y brasas sobre un punto. Devuelve los emisores para destruirlos. */
export function addFire(scene: Phaser.Scene, x: number, y: number, scale: number, depth: number) {
  ensureFx(scene);
  const glow = scene.add.image(x, y - 6 * scale, 'fx:glow').setScale(3.2 * scale).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth - 1);
  scene.tweens.add({ targets: glow, alpha: { from: 0.65, to: 1 }, scale: 3.5 * scale, duration: 180, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  const smoke = scene.add.particles(x, y - 22 * scale, 'fx:smoke', {
    lifespan: 3200,
    frequency: 140,
    speedY: { min: -38 * scale, max: -22 * scale },
    speedX: { min: 2 * scale, max: 16 * scale },
    scale: { start: 0.5 * scale, end: 2.4 * scale },
    alpha: { start: 0.7, end: 0 },
    rotate: { min: 0, max: 360 },
  });
  const flames = scene.add.particles(x, y, 'fx:flame', {
    lifespan: { min: 420, max: 800 },
    frequency: 26,
    speedY: { min: -70 * scale, max: -36 * scale },
    speedX: { min: -10 * scale, max: 10 * scale },
    x: { min: -22 * scale, max: 22 * scale },
    y: { min: -6 * scale, max: 6 * scale },
    scale: { start: 0.7 * scale, end: 0.05 },
    alpha: { start: 1, end: 0 },
    blendMode: Phaser.BlendModes.ADD,
  });
  const embers = scene.add.particles(x, y - 10 * scale, 'fx:ember', {
    lifespan: 1600,
    frequency: 90,
    speedY: { min: -90 * scale, max: -40 * scale },
    speedX: { min: -24 * scale, max: 24 * scale },
    scale: { start: 0.9 * scale, end: 0.2 },
    alpha: { start: 1, end: 0 },
    blendMode: Phaser.BlendModes.ADD,
  });
  smoke.setDepth(depth + 1);
  flames.setDepth(depth);
  embers.setDepth(depth + 2);
  return [glow, smoke, flames, embers] as Phaser.GameObjects.GameObject[];
}

// ── Tropas con personajes reales (KayKit Adventurers, CC0) ───────────────
// Hojas de sprites renderizadas con tools/sprites/units.mjs: por cada tropa,
// una hoja base y una máscara con las piezas (capa, manta del caballo) que se
// tiñen del color del reino. Mientras se cargan, se usan las figuras de arriba.

export type Pose = 'walk' | 'idle' | 'attack' | 'die' | 'cheer';
type SheetInfo = { w: number; h: number; ax: number; ay: number; cols: number; rows: Record<string, { row: number; frames: number }> };
const SHEETS = unitSheets as Record<string, SheetInfo>;
const isUnit = (k: FigureKind): k is UnitType => k in SHEETS;

/** Encola la carga de las hojas de tropas en la escena (una vez por juego). */
export function loadUnits(scene: Phaser.Scene) {
  let queued = false;
  for (const k of Object.keys(SHEETS)) {
    for (const [key, file] of [
      [`u:${k}`, k],
      [`um:${k}`, `${k}-mask`],
    ]) {
      if (scene.textures.exists(key!)) continue;
      scene.load.image(key!, `${import.meta.env.BASE_URL}sprites/units/${file}.webp`);
      queued = true;
    }
  }
  if (queued && !scene.load.isLoading()) scene.load.start();
}

/** Hoja teñida con el color del reino (se compone una vez por color). */
function unitSheet(scene: Phaser.Scene, kind: UnitType, color: string): string | null {
  const key = `uc:${kind}:${color}`;
  if (scene.textures.exists(key)) return key;
  if (!scene.textures.exists(`u:${kind}`) || !scene.textures.exists(`um:${kind}`)) return null;
  const base = scene.textures.get(`u:${kind}`).getSourceImage() as HTMLImageElement;
  const mask = scene.textures.get(`um:${kind}`).getSourceImage() as HTMLImageElement;
  const c = document.createElement('canvas');
  c.width = base.width;
  c.height = base.height;
  const g = c.getContext('2d')!;
  g.drawImage(base, 0, 0);
  const t = document.createElement('canvas');
  t.width = c.width;
  t.height = c.height;
  const tg = t.getContext('2d')!;
  tg.drawImage(mask, 0, 0);
  tg.globalCompositeOperation = 'multiply';
  tg.fillStyle = color;
  tg.fillRect(0, 0, t.width, t.height);
  tg.globalCompositeOperation = 'destination-in';
  tg.drawImage(mask, 0, 0);
  g.drawImage(t, 0, 0);
  const tex = scene.textures.addCanvas(key, c)!;
  const m = SHEETS[kind]!;
  for (const [rk, r] of Object.entries(m.rows)) for (let i = 0; i < r.frames; i++) tex.add(`${rk}:${i}`, 0, i * m.w, r.row * m.h, m.w, m.h);
  return key;
}

/** ¿Hay personaje real para esta tropa en esta escena? */
export function hasUnitArt(scene: Phaser.Scene, kind: FigureKind) {
  return isUnit(kind) && scene.textures.exists(`u:${kind}`) && scene.textures.exists(`um:${kind}`);
}

/**
 * Pone a una imagen el fotograma de su figura: personaje real si ya está
 * cargado (pose y dirección: `back` = de espaldas, hacia arriba en pantalla),
 * o la figura dibujada si no. `frame` avanza la animación; en 'die' se queda
 * en el último fotograma.
 */
export function setFigure(img: Phaser.GameObjects.Image, kind: FigureKind, color: string, frame: number, pose: Pose = 'walk', back = false) {
  const scene = img.scene;
  if (isUnit(kind)) {
    const key = unitSheet(scene, kind, color);
    if (key) {
      const m = SHEETS[kind]!;
      const dir = back ? 'b' : 'f';
      const r = m.rows[`${pose}:${dir}`]!;
      const n = pose === 'die' ? Math.min(Math.max(0, frame), r.frames - 1) : ((frame % r.frames) + r.frames) % r.frames;
      img.setTexture(key, `${pose}:${dir}:${n}`);
      if (img.getData('fig') !== 'unit') {
        img.setOrigin(m.ax / m.w, m.ay / m.h);
        img.setData('fig', 'unit');
      }
      return;
    }
  }
  img.setTexture(figure(scene, kind, color, pose === 'walk' || pose === 'attack' ? frame : 0));
  if (img.getData('fig') !== 'draw') {
    img.setOrigin(...figureOrigin(kind));
    img.setData('fig', 'draw');
  }
}
