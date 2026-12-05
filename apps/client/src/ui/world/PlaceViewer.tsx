import Phaser from 'phaser';
import { useEffect, useMemo, useRef, useState } from 'react';
import { totalTroops } from '@imperium/shared';
import { audio } from '../../audio/audio';
import { BattleScene, VIEW_H, VIEW_W, toBattle } from '../../game/battle/BattleScene';
import { CityScene } from '../../game/city/CityScene';
import { SiegeBattle } from '../../game/city/siegeBattle';
import { buildPlace, type PlaceArmy, type PlaceModel, type PlaceRef } from '../../game/battle/place';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { SwordIcon } from '../icons';
import { Modal } from '../panels/Modal';
import { SpeedupButtons, troopsText } from './MarchList';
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
  // Música de guerra mientras se ve una batalla en curso (o un ejército a punto de llegar).
  const warMusic = !!model && ((!!model.siege && !model.siege.winner) || model.attackers.some((a) => a.arriveAt - now < 20_000));
  useEffect(() => {
    audio.setMusicMode(warMusic ? 'battle' : 'peace');
  }, [warMusic]);
  useEffect(() => () => audio.setMusicMode('peace'), []);
  useEffect(() => {
    void gameClient.loadMap();
    const id = window.setInterval(() => void gameClient.loadMap(), fighting ? 3000 : 8000);
    return () => window.clearInterval(id);
  }, [fighting]);
  useEffect(() => {
    void gameClient.loadReports();
  }, [warSeq]);

  // Juego Phaser propio del visor. Una ciudad se ve por dentro (su castillo
  // real, en modo asedio); un campamento o el campo abierto, en la escena de batalla.
  const host = useRef<HTMLDivElement>(null);
  const first = useRef(model);
  const latest = useRef(model);
  latest.current = model;
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const m0 = first.current;
    if (!host.current || !m0) return;
    const inCity = m0.kind === 'city' && !!m0.look;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: host.current,
      backgroundColor: inCity ? '#6a9a43' : '#3d5f2a',
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: VIEW_W, height: VIEW_H },
      render: { antialias: true },
      input: { activePointers: 3 },
      banner: false,
    });
    const offs: (() => void)[] = [];
    if (inCity) {
      let battle: SiegeBattle | null = null;
      game.scene.add('city', CityScene, true, {
        siege: {
          look: m0.look!,
          onReady: (scene: CityScene) => {
            battle = new SiegeBattle(scene, latest.current ?? m0, useGame.getState().clockOffset);
            if (import.meta.env.DEV) (globalThis as unknown as { __siege: unknown }).__siege = battle;
            setLoading(false);
          },
        },
      });
      offs.push(
        toBattle.on('model', (m) => battle?.setModel(m)),
        toBattle.on('clock', (c) => battle?.setClock(c)),
        toBattle.on('replay', (id) => battle?.replay(id)),
        () => battle?.destroy(),
      );
    } else {
      game.scene.add('battle', BattleScene, true, { model: m0, clockOffset: useGame.getState().clockOffset });
      setLoading(false);
    }
    return () => {
      offs.forEach((o) => o());
      game.destroy(true);
    };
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
        {loading && <div className={w.viewerLoading}>Preparando el escenario…</div>}
        <span className={w.viewerBadge}>
          {model.siege && !model.siege.winner
            ? '⚔ Combate en curso'
            : model.siege
              ? 'Cerrando la batalla…'
              : model.attackers.some((a) => a.arriveAt <= now)
                ? '⚔ Combate en curso'
                : model.attackers.length
                  ? '⚑ Ejércitos en camino'
                  : calm
                    ? 'En calma'
                    : 'Tras el combate'}
        </span>
        {model.siege && <SiegeHud siege={model.siege} now={now} />}
      </div>
      <div className={p.stats}>
        <div className={p.stat}>
          <small>{model.key.startsWith('village:') ? 'Señor de la aldea' : model.kind === 'camp' ? 'Bandidos' : model.kind === 'field' ? 'Ejército' : 'Señor'}</small>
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
      {model.allies.map((a) => (
        <div key={a.id} className={w.march}>
          <b>
            🛡 Refuerzo de {a.name} · {a.approx ? '~' : ''}
            {fmt(a.size)} tropas
          </b>
          <span>{a.arriveAt > now ? `Llega en ${fmtDuration(a.arriveAt - now)}` : 'Dentro de la ciudad, listo para defender.'}</span>
        </div>
      ))}
      {model.attackers.map((a) => {
        const left = a.arriveAt - now;
        const sa = model.siege?.armies.find((x) => x.marchId === a.id);
        return (
          <div key={a.id} className={`${w.march} ${a.againstMe ? w.incoming : ''}`}>
            <b>
              ⚔ {a.isOwn ? 'Tu ejército' : `Ejército de ${a.name}`} · {a.approx ? '~' : ''}
              {fmt(a.size)} tropas
            </b>
            <span>
              {left > 0
                ? `Llega en ${fmtDuration(left)}`
                : sa
                  ? `Combatiendo desde la ronda ${sa.joinedRound} · le queda ${Math.round(sa.alive * 100)} % de sus tropas`
                  : 'Combatiendo…'}
            </span>
            {a.isOwn && left > 1000 && <SpeedupButtons marchId={a.id} remainingMs={left} />}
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
        La batalla la calcula el servidor ronda a ronda (30 s de juego cada una) y aquí se representa con sus datos reales: la llegada de cada
        ejército, las bajas de cada bando, cuándo cede la puerta y el resultado final. Las ciudades se ven por dentro con el aspecto real de sus
        edificios; las cifras de otros jugadores son aproximadas y su guarnición sigue siendo secreta.
      </p>
    </Modal>
  );
}

function SiegeHud({ siege, now }: { siege: NonNullable<PlaceModel['siege']>; now: number }) {
  const last = siege.rounds[siege.rounds.length - 1];
  const att = last ? last.attack : 1;
  const def = last ? last.defense : 1;
  const nextAt = siege.startAt + (siege.rounds.length + 1) * siege.roundMs;
  const breached = siege.breachRound !== null && siege.breachRound <= siege.rounds.length;
  return (
    <div className={w.siegeHud}>
      <div className={w.siegeRound}>
        {siege.winner
          ? siege.winner === 'attack'
            ? siege.targetKind === 'city'
              ? 'El castillo ha caído'
              : 'Campamento arrasado'
            : 'La defensa resiste'
          : `Ronda ${siege.rounds.length + 1} / ${siege.maxRounds} · ${fmtDuration(Math.max(0, nextAt - now))}`}
      </div>
      {!siege.winner && siege.targetKind === 'city' && <div className={w.siegePhase}>{breached ? '⚔ ¡Brecha! Combate en las calles' : '🏰 Asalto a la muralla'}</div>}
      <div className={w.siegeBar}>
        <span>Atacantes</span>
        <i style={{ width: `${Math.round(att * 100)}%` }} className={w.barAtt} />
      </div>
      <div className={w.siegeBar}>
        <span>Defensores</span>
        <i style={{ width: `${Math.round(def * 100)}%` }} className={w.barDef} />
      </div>
      {siege.targetKind === 'city' && (
        <div className={w.siegeBar}>
          <span>Muralla</span>
          <i style={{ width: `${Math.round(siege.fortAlive * 100)}%` }} className={w.barWall} />
        </div>
      )}
    </div>
  );
}

function statusLines(m: PlaceModel, now: number) {
  return [...m.attackers.filter((a) => a.arriveAt <= now), ...m.battles.filter((b) => now - b.at < 15 * 60_000)];
}
