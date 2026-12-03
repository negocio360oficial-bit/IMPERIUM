import { BUILDINGS, type BuildingCategory, type BuildingType } from '@imperium/shared';

/**
 * Rótulos de edificios (placa oscura con borde dorado e insignia circular).
 * Se dibujan a doble resolución para que sean nítidos con zoom.
 */

export const PLATE_W = 188;
export const PLATE_H = 52;
const RES = 2;

export function plateTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = PLATE_W * RES;
  c.height = PLATE_H * RES;
  const ctx = c.getContext('2d')!;
  ctx.scale(RES, RES);
  const x = 24;
  const w = PLATE_W - x - 4;
  const y = 7;
  const h = PLATE_H - 14;
  // Sombra
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(ctx, x + 2, y + 3, w, h, 6);
  ctx.fill();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(46,40,32,0.94)');
  g.addColorStop(1, 'rgba(20,17,13,0.94)');
  ctx.fillStyle = g;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = '#b8924a';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,170,0.18)';
  ctx.lineWidth = 1;
  roundRect(ctx, x + 2.5, y + 2.5, w - 5, h - 5, 4);
  ctx.stroke();
  return c;
}

export function badgeTexture(type: BuildingType): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const S = 50;
  c.width = S * RES;
  c.height = S * RES;
  const ctx = c.getContext('2d')!;
  ctx.scale(RES, RES);
  const cx = S / 2;
  const cy = S / 2;
  const rg = ctx.createRadialGradient(cx - 6, cy - 8, 2, cx, cy, 24);
  rg.addColorStop(0, '#f3d98d');
  rg.addColorStop(0.5, '#c89a3e');
  rg.addColorStop(1, '#6e4f1c');
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.arc(cx + 1, cy + 2, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fill();
  const ig = ctx.createLinearGradient(0, cy - 17, 0, cy + 17);
  ig.addColorStop(0, '#3a3024');
  ig.addColorStop(1, '#1a1510');
  ctx.fillStyle = ig;
  ctx.beginPath();
  ctx.arc(cx, cy, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e9c66f';
  ctx.strokeStyle = '#e9c66f';
  drawGlyph(ctx, type, BUILDINGS[type].category, cx, cy);
  return c;
}

function drawGlyph(ctx: CanvasRenderingContext2D, type: BuildingType, cat: BuildingCategory, cx: number, cy: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  switch (type) {
    case 'castle':
    case 'wall':
    case 'watchtower': {
      // Torre almenada
      ctx.beginPath();
      ctx.moveTo(-9, 10);
      ctx.lineTo(-9, -6);
      ctx.lineTo(-9, -10); ctx.lineTo(-5, -10); ctx.lineTo(-5, -6); ctx.lineTo(-2, -6); ctx.lineTo(-2, -10);
      ctx.lineTo(2, -10); ctx.lineTo(2, -6); ctx.lineTo(5, -6); ctx.lineTo(5, -10); ctx.lineTo(9, -10);
      ctx.lineTo(9, 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1a1510';
      ctx.beginPath();
      ctx.arc(0, 6, 3.5, Math.PI, 0);
      ctx.lineTo(3.5, 10);
      ctx.lineTo(-3.5, 10);
      ctx.fill();
      break;
    }
    case 'town_hall':
    case 'academy': {
      // Edificio con frontón / libro
      if (type === 'academy') {
        ctx.beginPath();
        ctx.moveTo(0, -6); ctx.quadraticCurveTo(-6, -10, -11, -8); ctx.lineTo(-11, 8); ctx.quadraticCurveTo(-6, 6, 0, 10);
        ctx.quadraticCurveTo(6, 6, 11, 8); ctx.lineTo(11, -8); ctx.quadraticCurveTo(6, -10, 0, -6);
        ctx.fill();
        ctx.strokeStyle = '#1a1510';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 10); ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(-11, -3); ctx.lineTo(0, -11); ctx.lineTo(11, -3); ctx.closePath();
        ctx.fill();
        for (const x of [-8, -3, 2, 7]) ctx.fillRect(x, -1, 2.5, 9);
        ctx.fillRect(-11, 8, 22, 3);
      }
      break;
    }
    case 'farm': {
      ctx.lineWidth = 1.8;
      for (const a of [-0.35, 0, 0.35]) {
        ctx.save();
        ctx.rotate(a);
        ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(0, -6); ctx.stroke();
        for (let i = 0; i < 3; i++) {
          ctx.beginPath(); ctx.ellipse(-2, -6 + i * 4, 1.8, 3, -0.5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(2, -6 + i * 4, 1.8, 3, 0.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      break;
    }
    case 'sawmill':
    case 'warehouse': {
      if (type === 'sawmill') {
        for (const [x, y] of [[-6, 5], [6, 5], [0, -5]] as const) {
          ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#1a1510'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.stroke();
        }
      } else {
        ctx.fillRect(-10, -4, 20, 14);
        ctx.beginPath(); ctx.moveTo(-12, -3); ctx.lineTo(0, -11); ctx.lineTo(12, -3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#1a1510';
        ctx.fillRect(-4, 2, 8, 8);
      }
      break;
    }
    case 'quarry':
    case 'iron_mine': {
      // Pico
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(-8, 10); ctx.lineTo(7, -6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-1, -11); ctx.quadraticCurveTo(10, -10, 12, 1); ctx.quadraticCurveTo(8, -5, -1, -11); ctx.fill();
      if (type === 'iron_mine') { ctx.fillRect(-11, 4, 7, 5); }
      break;
    }
    case 'barracks':
    case 'smithy': {
      if (type === 'barracks') {
        // Espadas cruzadas
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(-9, 9); ctx.lineTo(9, -9); ctx.moveTo(9, 9); ctx.lineTo(-9, -9); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-10, 4); ctx.lineTo(-4, 10); ctx.moveTo(10, 4); ctx.lineTo(4, 10); ctx.stroke();
      } else {
        // Yunque
        ctx.beginPath();
        ctx.moveTo(-12, -4); ctx.lineTo(8, -4); ctx.quadraticCurveTo(12, -3, 12, -1); ctx.lineTo(4, 0); ctx.lineTo(4, 3);
        ctx.lineTo(7, 8); ctx.lineTo(-7, 8); ctx.lineTo(-4, 3); ctx.lineTo(-4, 0); ctx.quadraticCurveTo(-10, -1, -12, -4);
        ctx.fill();
      }
      break;
    }
    case 'market': {
      // Bolsa de monedas
      ctx.beginPath(); ctx.ellipse(0, 3, 9, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-4, -5); ctx.lineTo(4, -5); ctx.lineTo(6, -10); ctx.lineTo(-6, -10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1a1510';
      ctx.font = 'bold 9px serif';
      ctx.textAlign = 'center';
      ctx.fillText('$', 0, 6.5);
      break;
    }
    default: {
      void cat;
      ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const LABEL_RES = RES;
