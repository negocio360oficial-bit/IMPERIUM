import { RESOURCE_LABELS, BUILDINGS, BUILDING_TYPES, HARVEST_CAP_HOURS, type ResourceKey } from '@imperium/shared';
import { useEffect } from 'react';
import { signOut } from '../../auth/session';
import { config } from '../../config';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt, fmtDuration } from '../format';
import { useLiveResources, useServerNow } from '../hooks';
import { RESOURCE_ICONS } from '../icons';
import { Modal } from './Modal';
import { audio } from '../../audio/audio';
import { useAudioPrefs } from '../../audio/useAudioPrefs';
import { resetTutorial } from '../hud/Tutorial';
import p from './panels.module.css';

const close = () => useGame.getState().openPanel(null);

export function EventsModal({ id }: { id?: string }) {
  const events = useGame((st) => st.events);
  const now = useServerNow(1000);
  const list = id ? events.filter((e) => e.id === id) : events;
  return (
    <Modal title="Eventos" onClose={close}>
      {list.length === 0 && <p className={p.empty}>No hay eventos activos.</p>}
      {list.map((e) => (
        <div key={e.id} className={p.row}>
          <div className={p.grow}>
            <b className="title">{e.title}</b> {e.preview && <span className={`${p.tag} ${p.preview}`}>Vista previa</span>}
            <div className={p.desc}>{e.subtitle}</div>
            {e.progress && (
              <div className={p.progress}>
                <div className={p.progressFill} style={{ width: `${(e.progress.current / e.progress.max) * 100}%` }} />
              </div>
            )}
          </div>
          <div className={p.timer}>{e.endsAt > now ? fmtDuration(e.endsAt - now) : 'Finalizado'}</div>
        </div>
      ))}
      <p className={p.info}>
        Los eventos se publican desde el servidor. Sus mecánicas (invasiones, recompensas de temporada, pase real) llegarán en etapas
        posteriores: por ahora son informativos y no otorgan recompensas.
      </p>
    </Modal>
  );
}

export function NotificationsPanel() {
  const list = useGame((st) => st.notifications);
  const markRead = useGame((st) => st.markRead);
  useEffect(() => markRead(), [markRead, list.length]);
  return (
    <Modal title="Notificaciones" onClose={close}>
      {list.length === 0 && <p className={p.empty}>Sin notificaciones en esta sesión.</p>}
      {list.map((n) => (
        <div key={n.id} className={`${p.notice} ${n.tone !== 'info' ? p[n.tone] : ''}`}>
          {n.text}
          <time>{new Date(n.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</time>
        </div>
      ))}
    </Modal>
  );
}

export function SettingsPanel() {
  const showLabels = useGame((st) => st.showLabels);
  const setShowLabels = useGame((st) => st.setShowLabels);
  const dayNight = useGame((st) => st.dayNight);
  const setDayNight = useGame((st) => st.setDayNight);
  const sound = useAudioPrefs();
  const player = useGame((st) => st.player);
  const world = useGame((st) => st.world);
  async function logout() {
    gameClient.stop();
    await signOut();
    useGame.getState().reset();
    window.location.reload();
  }
  return (
    <Modal title="Ajustes" onClose={close}>
      <div className={p.row}>
        <label className={p.toggle}>
          <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} /> Mostrar rótulos de edificios
        </label>
      </div>
      <div className={p.row}>
        <label className={p.toggle}>
          <input type="checkbox" checked={dayNight} onChange={(e) => setDayNight(e.target.checked)} /> Ciclo de día y noche (un día dura 12 minutos)
        </label>
      </div>
      <div className={p.row}>
        <label className={p.toggle}>
          <input type="checkbox" checked={sound.music} onChange={(e) => audio.setPrefs({ music: e.target.checked })} /> Música
        </label>
        <label className={p.toggle}>
          <input type="checkbox" checked={sound.sfx} onChange={(e) => audio.setPrefs({ sfx: e.target.checked })} /> Efectos de sonido
        </label>
      </div>
      <div className={p.row}>
        <label className={p.grow}>
          Volumen
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={sound.volume}
            onChange={(e) => audio.setPrefs({ volume: Number(e.target.value) })}
            style={{ width: '100%' }}
            aria-label="Volumen"
          />
        </label>
      </div>
      <div className={p.row}>
        <div className={p.grow}>
          <b>Tutorial</b>
          <div className={p.desc}>Vuelve a ver la guía de inicio.</div>
        </div>
        <button className="btn btn-secondary" onClick={() => { resetTutorial(); close(); }}>
          Ver de nuevo
        </button>
      </div>
      <div className={p.row}>
        <div className={p.grow}>
          <b>Cuenta</b>
          <div className={p.desc}>
            {player?.title} {player?.name} · Mundo: {world?.name} (velocidad ×{world?.gameSpeed})
          </div>
          <div className={p.desc}>Servidor: {config.backend === 'supabase' ? 'Supabase Edge Function' : 'Servidor Node (desarrollo)'}</div>
        </div>
        <button className="btn btn-secondary" onClick={logout}>
          Cerrar sesión
        </button>
      </div>
    </Modal>
  );
}

export function ResourcePanel({ resKey }: { resKey: ResourceKey | 'gems' }) {
  const city = useGame((st) => st.city)!;
  const player = useGame((st) => st.player)!;
  const res = useLiveResources() ?? city.resources;
  const Icon = RESOURCE_ICONS[resKey];
  if (resKey === 'gems') {
    return (
      <Modal title="Gemas" onClose={close} icon={<Icon size={30} />}>
        <p className={p.desc}>Tienes <b>{fmt(player.gems)}</b> gemas.</p>
        <p className={p.info}>Las gemas aún no tienen usos ni se pueden comprar: la tienda llegará en una etapa posterior.</p>
      </Modal>
    );
  }
  const producers = BUILDING_TYPES.filter((t) => BUILDINGS[t].production?.resource === resKey && city.buildings[t].level > 0);
  const rate = city.ratesPerHour[resKey];
  const harvest = city.harvestPerHour[resKey];
  const full = res[resKey] >= city.capacity;
  const toFull = rate > 0 && !full ? ((city.capacity - res[resKey]) / rate) * 3_600_000 : 0;
  return (
    <Modal title={RESOURCE_LABELS[resKey]} onClose={close} icon={<Icon size={30} />}>
      <div className={p.stats}>
        <div className={p.stat}><small>Reservas</small><b>{fmt(res[resKey])}</b></div>
        <div className={p.stat}><small>Automática</small><b className={rate < 0 ? p.err : undefined}>{rate < 0 ? `−${fmt(-rate)}` : `+${fmt(rate)}`}/h</b></div>
        {resKey === 'food' && city.upkeepPerHour > 0 && <div className={p.stat}><small>Consumo del ejército</small><b>−{fmt(city.upkeepPerHour)}/h</b></div>}
        <div className={p.stat}><small>Al recolectar</small><b>+{fmt(harvest)}/h</b></div>
        <div className={p.stat}><small>Capacidad</small><b>{fmt(city.capacity)}</b></div>
        <div className={p.stat}><small>Lleno en</small><b>{full ? 'Almacén lleno' : rate > 0 ? fmtDuration(toFull) : '—'}</b></div>
      </div>
      <p className={p.desc}>
        El castillo aporta una producción automática. {producers.length ? `${producers.map((t) => `${BUILDINGS[t].name} (Nv. ${city.buildings[t].level})`).join(', ')} acumula hasta ${HARVEST_CAP_HOURS} h de producción: toca la burbuja sobre el edificio para recolectarla.` : ''}{' '}
        Mejora el Almacén para aumentar la capacidad. El servidor calcula la producción real.
      </p>
      {resKey === 'food' && rate < 0 && (
        <p className={p.err}>
          Tu ejército come más de lo que produce el castillo. Las reservas bajarán hasta 0 (no por debajo); recolecta las granjas o
          investiga Intendencia. Por ahora no hay deserción por hambre.
        </p>
      )}
    </Modal>
  );
}
