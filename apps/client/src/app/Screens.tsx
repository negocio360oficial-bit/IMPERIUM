import type { ComponentType } from 'react';
import { useGame, type Screen } from '../state/gameStore';
import { MENU } from '../ui/hud/SideMenu';
import { CloseIcon } from '../ui/icons';
import a from './app.module.css';

/** Qué incluirá cada módulo. Se muestra tal cual: no hay mecánica simulada. */
const ROADMAP: Partial<Record<Screen, string[]>> = {
  alliance: ['Crear y unirse a alianzas', 'Rangos y permisos', 'Chat de alianza (ya operativo si perteneces a una)', 'Ayuda mutua en construcción'],
  trade: ['Mercado entre jugadores con órdenes validadas por el servidor', 'Caravanas con tiempo de viaje', 'Comisiones según nivel del Mercado'],
  quests: ['Misiones diarias y de progreso', 'Recompensas únicas protegidas contra duplicados (registro en el libro de recursos)'],
  inventory: ['Objetos y aceleradores', 'Uso validado por el servidor'],
  shop: ['Tienda de gemas', 'Sin compras reales en esta etapa'],
  messages: ['Correo entre jugadores (los informes de batalla ya están en el sobre de la barra superior)'],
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
