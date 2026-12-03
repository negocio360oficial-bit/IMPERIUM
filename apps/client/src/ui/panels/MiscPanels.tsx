import { RESOURCE_LABELS, BUILDINGS, BUILDING_TYPES, type ResourceKey } from '@imperium/shared';
import { useEffect } from 'react';
import { signOut } from '../../auth/session';
import { config } from '../../config';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt, fmtDuration } from '../format';
import { useLiveResources, useServerNow } from '../hooks';
import { RESOURCE_ICONS } from '../icons';
import { Modal } from './Modal';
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
  const full = res[resKey] >= city.capacity;
  const toFull = rate > 0 && !full ? ((city.capacity - res[resKey]) / rate) * 3_600_000 : 0;
  return (
    <Modal title={RESOURCE_LABELS[resKey]} onClose={close} icon={<Icon size={30} />}>
      <div className={p.stats}>
        <div className={p.stat}><small>Reservas</small><b>{fmt(res[resKey])}</b></div>
        <div className={p.stat}><small>Producción</small><b>+{fmt(rate)}/h</b></div>
        <div className={p.stat}><small>Capacidad</small><b>{fmt(city.capacity)}</b></div>
        <div className={p.stat}><small>Lleno en</small><b>{full ? 'Almacén lleno' : rate > 0 ? fmtDuration(toFull) : '—'}</b></div>
      </div>
      <p className={p.desc}>
        Producido por: {producers.length ? producers.map((t) => `${BUILDINGS[t].name} (Nv. ${city.buildings[t].level})`).join(', ') : 'el castillo'}.
        Mejora el Almacén para aumentar la capacidad. El servidor calcula la producción real; aquí solo se interpola visualmente.
      </p>
    </Modal>
  );
}
