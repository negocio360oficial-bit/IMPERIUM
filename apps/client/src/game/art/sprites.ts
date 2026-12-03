import manifest from './sprites.json';

/**
 * Sprites pre-renderizados a partir de KayKit Medieval Hexagon Pack (CC0,
 * Kay Lousberg). Se generan con `tools/sprites` y se sirven desde /sprites/.
 *
 * Cada entrada trae el ancla (ax, ay): el píxel que corresponde al origen de
 * rejilla de la composición (esquina trasera de la parcela), y (tx, ty), el
 * punto alto del modelo, usado para colocar rótulos.
 */
export interface SpriteInfo {
  w: number;
  h: number;
  ax: number;
  ay: number;
  tx: number;
  ty: number;
}

export const SPRITES = manifest as Record<string, SpriteInfo>;
export type SpriteName = keyof typeof manifest;

export function spriteUrl(name: string): string {
  return `${import.meta.env.BASE_URL}sprites/${name}.webp`;
}

export function hasSprite(name: string): boolean {
  return name in SPRITES;
}

/** Nivel visual de un edificio: 1 (nv1-9), 2 (nv10-19), 3 (nv20+). */
export function tierForLevel(level: number): 1 | 2 | 3 {
  if (level >= 20) return 3;
  if (level >= 10) return 2;
  return 1;
}
