import { RESOURCE_KEYS, RESOURCE_LABELS, type ResourceKey } from '@imperium/shared';
import { useGame } from '../../state/gameStore';
import { fmt } from '../format';
import { useLiveResources } from '../hooks';
import { BellIcon, GearIcon, KingdomCrest, LordAvatar, MailIcon, PlusIcon, PowerIcon, RESOURCE_ICONS } from '../icons';
import s from './hud.module.css';

/** Perfil del señor (avatar, VIP, nivel/experiencia, poder) e insignia del reino. */
export function ProfileCard() {
  const player = useGame((st) => st.player);
  if (!player) return null;
  const span = Math.max(1, player.xpNextLevel - player.xpLevelStart);
  const pct = Math.min(100, ((player.xp - player.xpLevelStart) / span) * 100);
  return (
    <div className={s.profile}>
      <button
        className={`${s.avatarWrap} ${s.avatarBtn}`}
        title={`${player.title} ${player.name} · Ver perfil`}
        onClick={() => useGame.getState().openPanel({ kind: 'profile' })}
      >
        <div className={s.avatarFrame}>
          <LordAvatar size={92} />
        </div>
        <div className={s.vip}>VIP {player.vipLevel}</div>
      </button>
      <div className={s.profileCard}>
        <div className={s.lordName}>
          {player.title} {player.name}
        </div>
        <div className={s.levelRow} title={`Experiencia: ${fmt(player.xp)} / ${fmt(player.xpNextLevel)}`}>
          <span>Nv. {player.level}</span>
          <div className={s.xpBar} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Experiencia">
            <div className={s.xpFill} style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className={s.powerRow} title="Poder total (edificios). Las tropas sumarán poder en la etapa militar.">
          <PowerIcon size={20} /> Poder: {fmt(player.power)}
        </div>
      </div>
      <button
        className={s.crest}
        title={player.kingdom ? player.kingdom.name : 'Reino'}
        onClick={() => useGame.getState().setScreen('map')}
        aria-label="Ver mi reino en el mapa"
      >
        <KingdomCrest color={player.kingdom?.color ?? '#8f1d1d'} size={52} />
      </button>
    </div>
  );
}

const signed = (n: number) => (n < 0 ? `−${fmt(-n)}` : `+${fmt(n)}`);

export function ResourceBar() {
  const res = useLiveResources();
  const city = useGame((st) => st.city);
  const player = useGame((st) => st.player);
  const openPanel = useGame((st) => st.openPanel);
  const unread = useGame((st) => st.unread);
  const setScreen = useGame((st) => st.setScreen);
  if (!res || !city || !player) return null;
  const GemI = RESOURCE_ICONS.gems;
  return (
    <div className={s.topRight}>
      <div className={s.resources}>
        {RESOURCE_KEYS.map((k: ResourceKey) => {
          const Icon = RESOURCE_ICONS[k];
          const full = res[k] >= city.capacity;
          return (
            <button
              key={k}
              className={`${s.res} ${full ? s.full : ''}`}
              onClick={() => openPanel({ kind: 'resource', key: k })}
              title={`${RESOURCE_LABELS[k]}: ${fmt(res[k])} · ${signed(city.ratesPerHour[k])}/h automático${k === 'food' && city.upkeepPerHour > 0 ? ` (ejército −${fmt(city.upkeepPerHour)}/h)` : ''} · +${fmt(city.harvestPerHour[k])}/h al recolectar${full ? ' · Almacén lleno' : ''}`}
            >
              <Icon size={30} />
              <span className={s.resValue}>{fmt(res[k])}</span>
            </button>
          );
        })}
        <button className={`${s.res} ${s.gems}`} onClick={() => openPanel({ kind: 'resource', key: 'gems' })} title={`Gemas: ${fmt(player.gems)}`}>
          <GemI size={30} />
          <span className={s.resValue}>{fmt(player.gems)}</span>
        </button>
        <button className={s.plus} onClick={() => setScreen('shop')} aria-label="Tienda">
          <PlusIcon size={22} />
        </button>
      </div>
      <div className={s.iconBtns}>
        <button className={s.roundBtn} onClick={() => useGame.getState().openPanel({ kind: 'reports' })} aria-label="Informes de batalla" title="Informes de batalla">
          <MailIcon size={26} />
        </button>
        <button className={s.roundBtn} onClick={() => openPanel({ kind: 'notifications' })} aria-label="Notificaciones" title="Notificaciones">
          <BellIcon size={26} />
          {unread > 0 && <span className={s.dot}>{unread > 9 ? '9+' : unread}</span>}
        </button>
        <button className={s.roundBtn} onClick={() => openPanel({ kind: 'settings' })} aria-label="Ajustes" title="Ajustes">
          <GearIcon size={26} />
        </button>
      </div>
    </div>
  );
}
