import type { BuildingType } from '@imperium/shared';
import { BUILDING_PAINTERS, tierForLevel } from '../../game/art/buildings';
import { gatehouse } from '../../game/art/props';

/**
 * Miniaturas de edificios generadas con los mismos pintores procedurales que
 * la escena (no hay imágenes externas). Se recortan al contenido y se cachean.
 */
const cache = new Map<string, string>();

function crop(src: HTMLCanvasElement, max = 160): string {
  const g = src.getContext('2d')!;
  const { width: w, height: h } = src;
  const data = g.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2)
      if (data[(y * w + x) * 4 + 3]! > 160) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 <= x0 || y1 <= y0) return src.toDataURL();
  const cw = x1 - x0 + 2, ch = y1 - y0 + 2;
  const k = Math.min(1, max / Math.max(cw, ch));
  const out = document.createElement('canvas');
  out.width = Math.round(cw * k);
  out.height = Math.round(ch * k);
  const o = out.getContext('2d')!;
  o.imageSmoothingQuality = 'high';
  o.drawImage(src, x0, y0, cw, ch, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

export function buildingThumb(type: BuildingType, level: number): string {
  const tier = tierForLevel(Math.max(1, level));
  const key = `${type}:${tier}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let canvas: HTMLCanvasElement;
  if (type === 'wall') canvas = gatehouse(120, 'x').canvas;
  else canvas = BUILDING_PAINTERS[type]!(tier).iso.canvas;
  const url = crop(canvas);
  cache.set(key, url);
  return url;
}
