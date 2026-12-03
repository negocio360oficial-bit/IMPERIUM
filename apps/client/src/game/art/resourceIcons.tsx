import { renderToStaticMarkup } from 'react-dom/server';
import { IconDefs, RESOURCE_ICONS } from '../../ui/icons';

/**
 * Convierte los iconos SVG del HUD en imágenes para Phaser, de modo que las
 * burbujas de recolección usan exactamente la misma iconografía que la barra.
 */
let cache: Record<string, string> | null = null;

export function resourceIconUrls(): Record<string, string> {
  if (cache) return cache;
  const out: Record<string, string> = {};
  for (const [key, Icon] of Object.entries(RESOURCE_ICONS)) {
    const svg = renderToStaticMarkup(
      <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32">
        <IconDefs />
        <Icon size={32} />
      </svg>,
    );
    out[key] = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  cache = out;
  return out;
}
