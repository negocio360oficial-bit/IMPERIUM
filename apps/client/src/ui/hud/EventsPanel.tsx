import type { GameEventDTO } from '@imperium/shared';
import { useGame } from '../../state/gameStore';
import { fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { BannerIcon, ClockIcon, CrownIcon, HelmetIcon, TrophyIcon } from '../icons';
import s from './hud.module.css';

const STYLE: Record<GameEventDTO['kind'], { bg: string; Icon: typeof BannerIcon }> = {
  invasion: { bg: 'radial-gradient(circle at 40% 35%, #8a3a2a, #2a0e0a)', Icon: HelmetIcon },
  season: { bg: 'radial-gradient(circle at 40% 35%, #a3262a, #3a0a0a)', Icon: BannerIcon },
  pass: { bg: 'radial-gradient(circle at 40% 35%, #6a3aa8, #1f0a3a)', Icon: CrownIcon },
  tournament: { bg: 'radial-gradient(circle at 40% 35%, #8a6a2a, #2a1a0a)', Icon: TrophyIcon },
  special: { bg: 'radial-gradient(circle at 40% 35%, #2a6a8a, #0a1f2a)', Icon: TrophyIcon },
};

export function EventsPanel() {
  const events = useGame((st) => st.events);
  const openPanel = useGame((st) => st.openPanel);
  const now = useServerNow(1000);
  const active = events.filter((e) => e.endsAt > now);
  if (active.length === 0) return null;
  return (
    <aside className={s.events} aria-label="Eventos activos">
      {active.map((e) => {
        const { bg, Icon } = STYLE[e.kind];
        return (
          <button key={e.id} className={s.eventCard} onClick={() => openPanel({ kind: 'events', id: e.id })}>
            <div className={s.eventIcon} style={{ background: bg }}>
              <Icon size={40} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className={s.eventTitle}>{e.title}</div>
              {e.progress ? (
                <div className={s.passBar}>
                  <div className={s.passFill} style={{ width: `${(e.progress.current / e.progress.max) * 100}%` }} />
                  <span className={s.passText}>
                    Nv. {e.progress.current}/{e.progress.max}
                  </span>
                </div>
              ) : (
                <div className={s.eventSub}>{e.subtitle}</div>
              )}
              <div className={s.eventTime}>
                <ClockIcon size={14} /> {fmtDuration(e.endsAt - now)}
              </div>
            </div>
          </button>
        );
      })}
    </aside>
  );
}
