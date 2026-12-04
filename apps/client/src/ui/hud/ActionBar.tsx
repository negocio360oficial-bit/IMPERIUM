import { BUILDING_TYPES, checkUpgrade } from '@imperium/shared';
import { useGame } from '../../state/gameStore';
import { ArrowUpIcon, BannerIcon, BookIcon, HammerIcon, HelmetIcon, TrophyIcon } from '../icons';
import s from './hud.module.css';

/** Accesos rápidos inferiores. */
export function ActionBar() {
  const openPanel = useGame((st) => st.openPanel);
  const setScreen = useGame((st) => st.setScreen);
  const city = useGame((st) => st.city);
  const player = useGame((st) => st.player);
  const world = useGame((st) => st.world);
  // Indicador real: hay al menos un edificio sin construir que puede iniciarse ahora.
  const canBuild =
    !!city && !!player && !!world &&
    BUILDING_TYPES.some((t) => city.buildings[t].level === 0 && checkUpgrade({ ...city, playerId: player.id }, t, { gameSpeed: world.gameSpeed, vipLevel: player.vipLevel }).ok);
  const items = [
    { label: 'Construir', Icon: HammerIcon, onClick: () => openPanel({ kind: 'build' }), dot: canBuild },
    { label: 'Mejorar', Icon: ArrowUpIcon, onClick: () => openPanel({ kind: 'upgrade' }) },
    { label: 'Investigar', Icon: BookIcon, onClick: () => openPanel({ kind: 'research' }) },
    { label: 'Entrenar', Icon: HelmetIcon, onClick: () => openPanel({ kind: 'army' }) },
    { label: 'Alianza', Icon: BannerIcon, onClick: () => setScreen('alliance') },
    { label: 'Eventos', Icon: TrophyIcon, onClick: () => openPanel({ kind: 'events' }) },
  ];
  return (
    <div className={s.actions}>
      {items.map(({ label, Icon, onClick, dot }) => (
        <button key={label} className={s.action} onClick={onClick}>
          <span className={s.actionDisc}>
            <Icon size={40} />
          </span>
          <span className={s.actionLabel}>{label}</span>
          {dot && <span className={s.actionDot} aria-label="Hay construcciones disponibles" />}
        </button>
      ))}
    </div>
  );
}
