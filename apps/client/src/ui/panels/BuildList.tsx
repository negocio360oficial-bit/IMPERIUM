import { BUILDINGS, BUILDING_TYPES, activeConstructions, queueSlots, type BuildingType } from '@imperium/shared';
import { toScene } from '../../game/bridge';
import { useGame } from '../../state/gameStore';
import { buildingThumb } from '../common/thumbs';
import { fmtDuration } from '../format';
import { useLiveResources, useServerNow } from '../hooks';
import { localCheck } from './BuildingPanel';
import { Modal } from './Modal';
import p from './panels.module.css';

/** Lista de construcción (edificios a nivel 0) o de mejora (edificios existentes). */
export function BuildList({ mode }: { mode: 'build' | 'upgrade' }) {
  const city = useGame((st) => st.city)!;
  const player = useGame((st) => st.player)!;
  const world = useGame((st) => st.world)!;
  const res = useLiveResources() ?? city.resources;
  const now = useServerNow(1000);
  const open = (type: BuildingType) => {
    useGame.getState().openPanel({ kind: 'building', type });
    toScene.emit('focus', type);
  };
  const types = BUILDING_TYPES.filter((t) => (mode === 'build' ? city.buildings[t].level === 0 : city.buildings[t].level > 0));
  const busy = activeConstructions(city).length;
  const slots = queueSlots(player.vipLevel);

  return (
    <Modal title={mode === 'build' ? 'Construir' : 'Mejorar edificios'} onClose={() => useGame.getState().openPanel(null)} wide>
      <p className={p.desc}>
        Cuadrillas de obra ocupadas: <b>{busy}/{slots}</b>
        {slots > 1 ? ' (ventaja VIP)' : ''}.
      </p>
      {types.length === 0 && <p className={p.empty}>{mode === 'build' ? 'Ya has levantado todos los edificios disponibles.' : 'Aún no hay edificios.'}</p>}
      <div className={p.list}>
        {types.map((t) => {
          const b = city.buildings[t];
          const chk = localCheck(city, res, t, player.vipLevel, world.gameSpeed);
          let tag = <span className={`${p.tag} ${p.ready}`}>Disponible · {fmtDuration(chk.timeSec * 1000)}</span>;
          if (b.construction) tag = <span className={`${p.tag} ${p.busy}`}>En obras · {fmtDuration(b.construction.endsAt - now)}</span>;
          else if (!chk.ok) tag = <span className={`${p.tag} ${p.locked}`}>{chk.message}</span>;
          return (
            <button key={t} className={p.card} onClick={() => open(t)}>
              <span className={p.mini}>
                <img src={buildingThumb(t, Math.max(1, b.level))} alt="" />
              </span>
              <span style={{ minWidth: 0 }}>
                <b>{BUILDINGS[t].name}</b>
                <small>{b.level > 0 ? `Nivel ${b.level} → ${b.level + 1}` : 'Nuevo edificio'}</small>
                <br />
                {tag}
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
