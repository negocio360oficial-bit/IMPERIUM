import type { ComponentType } from 'react';
import { useEffect, useRef } from 'react';
import { useGame, type Screen } from '../state/gameStore';
import { drawRealm } from '../ui/hud/Minimap';
import { MENU } from '../ui/hud/SideMenu';
import { fmt } from '../ui/format';
import { CloseIcon } from '../ui/icons';
import a from './app.module.css';

const KIND: Record<string, string> = {
  player: 'Jugador',
  neutral: 'Neutral',
  bandits: 'Bandidos',
  feudal_lord: 'Señor feudal',
  merchants: 'Gremio mercante',
  neutral_army: 'Ejército neutral',
};

/** Qué incluirá cada módulo. Se muestra tal cual: no hay mecánica simulada. */
const ROADMAP: Partial<Record<Screen, string[]>> = {
  alliance: ['Crear y unirse a alianzas', 'Rangos y permisos', 'Chat de alianza (ya operativo si perteneces a una)', 'Ayuda mutua en construcción'],
  trade: ['Mercado entre jugadores con órdenes validadas por el servidor', 'Caravanas con tiempo de viaje', 'Comisiones según nivel del Mercado'],
  quests: ['Misiones diarias y de progreso', 'Recompensas únicas protegidas contra duplicados (registro en el libro de recursos)'],
  research: ['Árbol tecnológico en la Academia', 'Mejoras de producción, construcción y combate'],
  army: ['Entrenamiento de tropas en el Cuartel con tiempos validados', 'Movimientos militares en el mapa calculados en el servidor', 'Combate resuelto en el servidor'],
  inventory: ['Objetos y aceleradores', 'Uso validado por el servidor'],
  shop: ['Tienda de gemas', 'Sin compras reales en esta etapa'],
  messages: ['Correo entre jugadores', 'Informes de batalla'],
};

function Header({ title, Icon }: { title: string; Icon?: ComponentType<{ size?: number }> }) {
  const setScreen = useGame((st) => st.setScreen);
  return (
    <div className={a.screenHead}>
      {Icon && <Icon size={40} />}
      <h1 className="title">{title}</h1>
      <button className="btn btn-secondary" onClick={() => setScreen('city')} aria-label="Volver a la ciudad">
        <CloseIcon size={14} /> Ciudad
      </button>
    </div>
  );
}

export function MapScreen() {
  const world = useGame((st) => st.world);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !world) return;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = c.clientWidth, H = c.clientHeight;
      c.width = W * dpr;
      c.height = H * dpr;
      const g = c.getContext('2d')!;
      g.scale(dpr, dpr);
      drawRealm(g, W, H, world.kingdoms, { labels: true });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [world]);
  if (!world) return null;
  const sorted = [...world.kingdoms].sort((x, y) => Number(y.isOwn) - Number(x.isOwn) || y.power - x.power);
  return (
    <div className={a.screen}>
      <div className={a.screenInner}>
        <Header title={world.name} Icon={MENU.find((m) => m.id === 'map')!.Icon} />
        <canvas ref={ref} className={a.realm} />
        <div className={a.legend}>
          {sorted.map((k) => (
            <div key={k.id} className={`${a.kingdom} ${k.isOwn ? a.own : ''}`}>
              <span className={a.swatch} style={{ background: k.color }} />
              <span>
                <b>{k.name}</b>
                <small>
                  {k.isOwn ? 'Tu reino' : KIND[k.kind]} · Poder {fmt(k.power)}
                </small>
              </span>
            </div>
          ))}
        </div>
        <p className="panel" style={{ padding: 12, marginTop: 14, color: 'var(--text-dim)' }}>
          Mapa político real del mundo (datos del servidor). Explorar casillas, atacar y enviar ejércitos llegará con la etapa militar.
        </p>
      </div>
    </div>
  );
}

export function ModuleScreen({ screen }: { screen: Screen }) {
  const item = MENU.find((m) => m.id === screen);
  const title = item?.label ?? 'Mensajes';
  return (
    <div className={a.screen}>
      <div className={a.screenInner}>
        <Header title={title} Icon={item?.Icon} />
        <div className={`panel ${a.soon}`}>
          <b className="title">Módulo en desarrollo</b>
          <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>
            Esta sección aún no está implementada. No mostramos datos ficticios como si funcionaran. Planificado:
          </p>
          <ul>
            {(ROADMAP[screen] ?? []).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
