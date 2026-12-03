/**
 * Utilidades compartidas por el arte de la ciudad.
 *
 * Proyección isométrica 2:1: sx = (x - y) * TW/2, sy = (x + y) * TH/2.
 * Los sprites KayKit (tools/sprites) se renderizan con esta misma proyección.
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

export const GOLD = '#e2b84c';
