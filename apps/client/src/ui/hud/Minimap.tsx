import { useEffect, useRef } from 'react';
import { toScene } from '../../game/bridge';
import { useGame } from '../../state/gameStore';
import { ExpandIcon, ZoomInIcon, ZoomOutIcon } from '../icons';
import s from './hud.module.css';

/**
 * Minimapa del reino: regiones reales recibidas del servidor (world.kingdoms),
 * con el reino propio resaltado. +/− controlan el zoom real de la cámara de la ciudad.
 */
export function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const world = useGame((st) => st.world);
  const setScreen = useGame((st) => st.setScreen);

  useEffect(() => {
    const c = ref.current;
    if (!c || !world) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.clientWidth, H = c.clientHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    drawRealm(g, W, H, world.kingdoms);
  }, [world]);

  /** Delta relativo de zoom; la escena aplica sus propios límites. */
  const zoomBy = (delta: number) => toScene.emit('zoom', delta);

  return (
    <div className={s.minimap}>
      <button className={s.minimapCanvas} onClick={() => setScreen('map')} aria-label="Abrir mapa del reino" title={world?.name}>
        <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} />
      </button>
      <div className={s.miniBtns}>
        <button className={s.miniBtn} onClick={() => zoomBy(0.2)} aria-label="Acercar">
          <ZoomInIcon size={18} />
        </button>
        <button className={s.miniBtn} onClick={() => zoomBy(-0.2)} aria-label="Alejar">
          <ZoomOutIcon size={18} />
        </button>
        <button className={s.miniBtn} onClick={() => setScreen('map')} aria-label="Mapa completo">
          <ExpandIcon size={18} />
        </button>
      </div>
    </div>
  );
}

type K = { x: number; y: number; color: string; isOwn: boolean; name: string };

/** Mapa de regiones tipo Voronoi coloreado por reino. Pintado procedural. */
export function drawRealm(g: CanvasRenderingContext2D, W: number, H: number, kingdoms: K[], opts: { labels?: boolean } = {}) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#2d4a6a';
  g.fillRect(0, 0, W, H);
  if (kingdoms.length === 0) return;
  const step = Math.max(1, Math.round(Math.min(W, H) / 300));
  const pts = kingdoms.map((k) => ({ ...k, px: k.x * W, py: k.y * H }));
  // Costa: elipse irregular.
  const land = (x: number, y: number) => {
    const nx = (x / W - 0.5) * 2, ny = (y / H - 0.5) * 2;
    const r = Math.hypot(nx * 0.95, ny * 1.05) + 0.08 * Math.sin(x * 0.05) * Math.cos(y * 0.06);
    return r < 0.92;
  };
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (!land(x, y)) continue;
      let best = 0, bd = Infinity, second = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = (pts[i]!.px - x) ** 2 + (pts[i]!.py - y) ** 2;
        if (d < bd) { second = bd; bd = d; best = i; } else if (d < second) second = d;
      }
      const p = pts[best]!;
      const border = Math.sqrt(second) - Math.sqrt(bd) < step * 1.2;
      g.fillStyle = border ? 'rgba(30,20,10,0.75)' : p.color;
      g.globalAlpha = border ? 1 : p.isOwn ? 0.95 : 0.72;
      g.fillRect(x, y, step, step);
    }
  }
  g.globalAlpha = 1;
  for (const p of pts) {
    g.beginPath();
    g.arc(p.px, p.py, p.isOwn ? 5 : 3.2, 0, Math.PI * 2);
    g.fillStyle = p.isOwn ? '#ffe27a' : '#f3e6c4';
    g.strokeStyle = '#2a1a0a';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
    if (opts.labels) {
      g.font = `600 ${Math.max(11, W / 70)}px Cinzel, serif`;
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(20,12,4,0.85)';
      g.strokeText(p.name, p.px, p.py - 10);
      g.fillStyle = p.isOwn ? '#ffe27a' : '#f6ead0';
      g.fillText(p.name, p.px, p.py - 10);
    }
  }
}
