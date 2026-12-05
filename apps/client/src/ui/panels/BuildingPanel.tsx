import {
  BUILDINGS,
  RESOURCE_KEYS,
  RESOURCE_LABELS,
  checkUpgrade,
  cityDefense,
  productionPerHour,
  storageCapacity,
  type BuildingType,
  type CityDTO,
  type Resources,
} from '@imperium/shared';
import { useState } from 'react';
import { toScene } from '../../game/bridge';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { buildingThumb } from '../common/thumbs';
import { fmt, fmtDuration } from '../format';
import { useLiveResources, useServerNow } from '../hooks';
import { ArrowUpIcon, ClockIcon, HammerIcon, RESOURCE_ICONS } from '../icons';
import { Modal } from './Modal';
import p from './panels.module.css';

/** Comprobación local (solo informativa): el servidor vuelve a validarlo todo. */
export function localCheck(city: CityDTO, res: Resources, type: BuildingType, vipLevel: number, gameSpeed: number) {
  return checkUpgrade({ ...city, resources: res, playerId: '' }, type, { gameSpeed, vipLevel });
}

function effectLine(type: BuildingType, level: number, next: number, city: CityDTO, gameSpeed: number) {
  const def = BUILDINGS[type];
  if (def.production) {
    const cur = productionPerHour(type, level, city.research) * gameSpeed;
    const nxt = productionPerHour(type, next, city.research) * gameSpeed;
    return { label: `Producción de ${RESOURCE_LABELS[def.production.resource].toLowerCase()}`, cur: `${fmt(cur)}/h`, next: `${fmt(nxt)}/h` };
  }
  if (type === 'wall' || type === 'watchtower') {
    const d = city.defense[type === 'wall' ? 'wall' : 'tower'];
    const levels = { wall: city.buildings.wall.level, watchtower: city.buildings.watchtower.level, [type]: next };
    const nd = cityDefense(levels, city.troops, city.research)[type === 'wall' ? 'wall' : 'tower'];
    return { label: 'Defensa', cur: fmt(d), next: fmt(nd) };
  }
  if (type === 'warehouse') {
    const b = { ...city.buildings, warehouse: { ...city.buildings.warehouse, level: next } };
    return { label: 'Capacidad de almacén', cur: fmt(storageCapacity(city)), next: fmt(storageCapacity({ buildings: b })) };
  }
  return null;
}

export function BuildingPanel({ type }: { type: BuildingType }) {
  const city = useGame((st) => st.city)!;
  const player = useGame((st) => st.player)!;
  const world = useGame((st) => st.world)!;
  const pending = useGame((st) => !!st.pending[type]);
  const online = useGame((st) => st.status === 'online');
  const close = () => useGame.getState().openPanel(null);
  const res = useLiveResources() ?? city.resources;
  const now = useServerNow(500);
  const [error, setError] = useState<string | null>(null);

  const def = BUILDINGS[type];
  const b = city.buildings[type];
  const check = localCheck(city, res, type, player.vipLevel, world.gameSpeed);
  const effect = effectLine(type, b.level, check.targetLevel, city, world.gameSpeed);
  const c = b.construction;

  async function upgrade() {
    setError(null);
    const r = await gameClient.upgrade(type);
    if (!r.ok) setError(r.message);
    else {
      useGame.getState().notify(`${def.name}: obras iniciadas (Nv. ${check.targetLevel}).`, 'success');
      toScene.emit('focus', type);
    }
  }

  return (
    <Modal title={def.name} onClose={close}>
      <div className={p.hero}>
        <div className={p.thumb}>
          <img src={buildingThumb(type, Math.max(1, b.level))} alt="" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className={p.levelBig}>{b.level > 0 ? `Nivel ${b.level}` : 'Sin construir'} <small style={{ color: 'var(--text-faint)' }}>/ {def.maxLevel}</small></div>
          <p className={p.desc}>{def.description}</p>
          {effect && (
            <div className={p.stats}>
              <div className={p.stat}>
                <small>{effect.label}</small>
                <b>{effect.cur}</b>
                {b.level < def.maxLevel && (
                  <span className={p.up}> → {effect.next}</span>
                )}
              </div>
              <div className={p.stat}>
                <small>Poder</small>
                <b>{fmt(def.powerPerLevel * b.level)}</b>
                {b.level < def.maxLevel && <span className={p.up}> +{fmt(def.powerPerLevel)}</span>}
              </div>
            </div>
          )}
        </div>
      </div>

      {(type === 'academy' || type === 'barracks' || type === 'workshop' || type === 'harbor') && b.level > 0 && (
        <button className={`btn ${p.linkBtn}`} onClick={() => useGame.getState().openPanel({ kind: type === 'academy' ? 'research' : 'army' })}>
          {type === 'academy' ? 'Abrir investigación' : type === 'workshop' ? 'Catapultas y herramientas' : type === 'harbor' ? 'Botar barcos' : 'Entrenar tropas'}
        </button>
      )}

      {c ? (
        <div className={p.section}>
          <h3 className="title">En obras: nivel {c.targetLevel}</h3>
          <div className={p.progress}>
            <div className={p.progressFill} style={{ width: `${Math.min(100, ((now - c.startedAt) / (c.endsAt - c.startedAt)) * 100)}%` }} />
          </div>
          <div className={p.timer}>
            <ClockIcon size={16} /> Termina en {fmtDuration(c.endsAt - now)}
          </div>
          <p className={p.desc} style={{ marginTop: 8 }}>
            La finalización la decide el servidor: al cumplirse el tiempo el edificio sube de nivel aunque cierres el juego.
          </p>
        </div>
      ) : check.code === 'MAX_LEVEL' ? (
        <p className={p.info}>Este edificio ha alcanzado su nivel máximo.</p>
      ) : (
        <>
          <div className={p.section}>
            <h3 className="title">Coste del nivel {check.targetLevel}</h3>
            <div className={p.costs}>
              {RESOURCE_KEYS.filter((k) => check.cost[k]).map((k) => {
                const Icon = RESOURCE_ICONS[k];
                const lack = res[k] < (check.cost[k] ?? 0);
                return (
                  <span key={k} className={`${p.cost} ${lack ? p.lack : ''}`} title={RESOURCE_LABELS[k]}>
                    <Icon size={24} /> {fmt(check.cost[k]!)}
                  </span>
                );
              })}
              <span className={p.cost} title="Tiempo de construcción">
                <ClockIcon size={20} /> {fmtDuration(check.timeSec * 1000)}
              </span>
            </div>
          </div>
          {def.requirements.length > 0 && (
            <div className={p.section}>
              <h3 className="title">Requisitos</h3>
              {def.requirements
                .map((r) => ({ building: r.building, level: r.level(check.targetLevel) }))
                .filter((r) => r.level > 0 && r.building !== type)
                .map((r) => {
                  const ok = city.buildings[r.building].level >= r.level;
                  return (
                    <div key={r.building} className={`${p.req} ${ok ? p.ok : p.no}`}>
                      {ok ? '✔' : '✖'} {BUILDINGS[r.building].name} nivel {r.level}
                    </div>
                  );
                })}
            </div>
          )}
          <div className={p.footer}>
            <span className={p.msg}>{error ?? (check.ok ? '' : check.message)}</span>
            <button className="btn btn-green" disabled={!check.ok || pending || !online} onClick={upgrade}>
              {b.level === 0 ? <HammerIcon size={18} /> : <ArrowUpIcon size={18} />} {pending ? 'Enviando…' : b.level === 0 ? 'Construir' : 'Mejorar'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
