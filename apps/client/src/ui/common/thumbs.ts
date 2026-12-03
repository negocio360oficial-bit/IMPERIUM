import type { BuildingType } from '@imperium/shared';
import { spriteUrl, tierForLevel } from '../../game/art/sprites';

/**
 * Miniaturas de edificios: los mismos sprites que usa la escena de la ciudad,
 * de modo que paneles y mapa comparten un único estilo visual.
 */
export function buildingThumb(type: BuildingType, level: number): string {
  if (type === 'wall') return spriteUrl('gate_x');
  return spriteUrl(`b_${type}_${tierForLevel(Math.max(1, level))}`);
}
