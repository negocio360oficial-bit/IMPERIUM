import Phaser from 'phaser';
import { useEffect, useMemo, useRef, useState } from 'react';
import { totalTroops } from '@imperium/shared';
import { BattleScene, VIEW_H, VIEW_W, toBattle } from '../../game/battle/BattleScene';
import { buildPlace, type PlaceArmy, type PlaceModel, type PlaceRef } from '../../game/battle/place';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { SwordIcon } from '../icons';
import { Modal } from '../panels/Modal';
import { troopsText } from './MarchList';
import p from '../panels/panels.module.css';
import w from './world.module.css';

const close = () => useGame.getState().openPanel(null);

/** Entrar a un lugar del mapa: verlo en calma o presenciar el combate en vivo. */
export function PlaceViewer({ placeRef }: { placeRef: PlaceRef }) {
  const map = useGame((st) => st.map);
  const city = useGame((st) => st.city);
  const reports = useGame((st) => st.reports);
  const clockOffset = useGame((st) => st.clockOffset);
  const warSeq = useGame((st) => st.warSeq);
  const now = useServerNow(1000);
  const memory = useRef(new Map<string, PlaceArmy>());
  const last = useRef<PlaceModel | null>(null);

  const model = useMemo(() => {
    if (!map) return last.current;
    const m = buildPlace(placeRef, map, city, reports, memory.current, now);
    if (m) last.current = m;
    return m ?? last.current;
  }, [placeRef, map, city, reports, now]);

  // Mientras el visor está abierto, el mapa se refresca a menudo (el servidor
  // resuelve los combates vencidos al pedirlo) y los informes tras cada batalla.
  const fighting = !!model?.attackers.some((a) => a.arriveAt <= now);
  useEffect(() => {
    void gameClient.loadMap();
    const id = window.setInterval(() => void gameClient.loadMap(), fighting ? 3000 : 8000);
    return () => window.clearInterval(id);
  }, [fighting]);
  useEffect(() => {
    void gameClient.loadReports();
  }, [warSeq]);

  // Juego Phaser propio del visor.
  const host = useRef<HTMLDivElement>(null);
  const first = useRef(model);
  useEffect(() => {
    if (!host.current || !first.current) return;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: host.current,
      backgroundColor: '#3d5f2a',
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: VIEW_W, height: VIEW_H },
      render: { antialias: true },
      banner: false,
    });
    game.scene.add('battle', BattleScene, true, { model: first.current, clockOffset: useGame.getState().clockOffset });
    return () => game.destroy(true);
  }, []);
  useEffect(() => {
    if (model) toBattle.emit('model', model);
  }, [model]);
  useEffect(() => toBattle.emit('clock', clockOffset), [clockOffset]);

  const [replaying, setReplaying] = useState<string | null>(null);

  if (!model) {
    return (
      <Modal title="Lugar" onClose={close}>
        <p className={p.empty}>Ese lugar ya no está en el mapa.</p>
      </Modal>
    );
  }

  const status = statusLines(model, now);
  const calm = model.attackers.length === 0 && status.length === 0;
  const garrison =
    model.kind === 'field'
      ? model.defender
        ? `${model.defender.approx ? '~' : ''}${fmt(model.defender.size)} tropas`
        : '—'
      : model.garrison
        ? totalTroops(model.garrison) > 0
          ? troopsText(model.garrison)
          : 'nadie'
        : model.looted
          ? 'saqueado, vacío'
          : 'secreta (no hay espionaje)';

  return (
    <Modal title={model.name} onClose={close} wide icon={<SwordIcon size={28} />}>
      <div className={w.viewer}>
        <div ref={host} className={w.viewerStage} />
        <span className={w.viewerBadge}>
          {model.attackers.some((a) => a.arriveAt <= now) ? '⚔ Combate en curso' : model.attackers.length ? '⚑ Ejércitos en camino' : calm ? 'En calma' : 'Tras el combate'}
        </span>
      </div>
      <div className={p.stats}>
        <div className={p.stat}>
          <small>{model.kind === 'camp' ? 'Bandidos' : model.kind === 'field' ? 'Ejército' : 'Señor'}</small>
          <b>{model.owner}</b>
        </div>
        <div className={p.stat}>
          <small>Tropas</small>
          <b>{garrison}</b>
        </div>
        <div className={p.stat}>
          <small>Casilla</small>
          <b>
            {model.x}:{model.y}
          </b>
        </div>
      </div>
      {model.attackers.map((a) => {
        const left = a.arriveAt - now;
        return (
          <div key={a.id} className={`${w.march} ${a.againstMe ? w.incoming : ''}`}>
            <b>
              ⚔ {a.isOwn ? 'Tu ejército' : `Ejército de ${a.name}`} · {a.approx ? '~' : ''}
              {fmt(a.size)} tropas
            </b>
            <span>{left > 0 ? `Llega en ${fmtDuration(left)}` : 'Combatiendo… el servidor está resolviendo la batalla.'}</span>
          </div>
        );
      })}
      {model.battles
        .slice()
        .reverse()
        .map((b) => (
          <div key={b.id} className={w.march}>
            <b>
              {b.attackerWon ? `Victoria de ${b.attackerName}` : `${b.defenderName} resiste a ${b.attackerName}`}
              <span className={w.dim}> · hace {fmtDuration(Math.max(0, now - b.at))}</span>
            </b>
            <span className={w.dim}>
              Bajas aproximadas: atacante {Math.round((b.attackerWon ? b.attackerLoss : 1) * 100)} %, defensor {Math.round(b.defenderLoss * 100)} %
              {b.report ? ' · tienes el informe completo' : ''}
            </span>
            <button
              className="btn btn-secondary"
              onClick={() => {
                setReplaying(b.id);
                toBattle.emit('replay', b.id);
              }}
            >
              {replaying === b.id ? 'Repetir otra vez' : 'Ver repetición'}
            </button>
          </div>
        ))}
      <p className={p.info}>
        Recreación visual del combate calculado por el servidor: ves a los ejércitos llegar con su tiempo real y, cuando el servidor resuelve la
        batalla, el resultado y la proporción de bajas reales. Las cifras de otros jugadores son aproximadas y la defensa de sus ciudades sigue
        siendo secreta.
      </p>
    </Modal>
  );
}

function statusLines(m: PlaceModel, now: number) {
  return [...m.attackers.filter((a) => a.arriveAt <= now), ...m.battles.filter((b) => now - b.at < 15 * 60_000)];
}
