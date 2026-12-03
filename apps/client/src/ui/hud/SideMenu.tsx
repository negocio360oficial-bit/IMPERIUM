import type { ComponentType } from 'react';
import { useGame, type Screen } from '../../state/gameStore';
import { CastleIcon, ChestIcon, FlaskIcon, GemIcon, MapIcon, ScalesIcon, ScrollIcon, ShieldIcon, SwordIcon } from '../icons';
import s from './hud.module.css';

export const MENU: { id: Screen; label: string; Icon: ComponentType<{ size?: number }> }[] = [
  { id: 'city', label: 'Ciudad', Icon: CastleIcon },
  { id: 'map', label: 'Mapa', Icon: MapIcon },
  { id: 'alliance', label: 'Alianza', Icon: ShieldIcon },
  { id: 'trade', label: 'Comercio', Icon: ScalesIcon },
  { id: 'quests', label: 'Misiones', Icon: ScrollIcon },
  { id: 'research', label: 'Investigación', Icon: FlaskIcon },
  { id: 'army', label: 'Ejército', Icon: SwordIcon },
  { id: 'inventory', label: 'Inventario', Icon: ChestIcon },
  { id: 'shop', label: 'Tienda', Icon: GemIcon },
];

/** Módulos que ya funcionan y se abren como panel sobre la ciudad. */
const AS_PANEL: Partial<Record<Screen, 'research' | 'army' | 'quests'>> = { research: 'research', army: 'army', quests: 'quests' };

export function SideMenu() {
  const screen = useGame((st) => st.screen);
  const setScreen = useGame((st) => st.setScreen);
  const open = (id: Screen) => {
    const kind = AS_PANEL[id];
    if (!kind) return setScreen(id);
    setScreen('city');
    useGame.getState().openPanel({ kind });
  };
  return (
    <nav className={s.side} aria-label="Menú principal">
      {MENU.map(({ id, label, Icon }) => (
        <button
          key={id}
          className={`${s.sideItem} ${screen === id ? s.active : ''}`}
          onClick={() => open(id)}
          aria-current={screen === id ? 'page' : undefined}
          title={label}
        >
          <Icon size={30} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
