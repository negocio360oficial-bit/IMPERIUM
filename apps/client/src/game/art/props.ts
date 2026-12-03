import { GOLD, rng, tone } from './iso';

/**
 * Pequeños elementos procedurales que complementan los sprites KayKit:
 * habitantes, cascada, humo y brillos del agua.
 */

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
    ctx.fillStyle = GOLD;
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
