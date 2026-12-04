import { UNITS, UNIT_TYPES, speedupCost, type MapSiegeDTO, type MarchDTO, type SpeedupMode, type TroopCounts } from '@imperium/shared';
import { useState } from 'react';
import { useGame } from '../../state/gameStore';
import type { PlaceRef } from '../../game/battle/place';
import { gameClient } from '../../net/gameClient';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { RESOURCE_ICONS } from '../icons';
import w from './world.module.css';

export function troopsText(t: TroopCounts): string {
  const parts = UNIT_TYPES.filter((u) => t[u] > 0).map((u) => `${fmt(t[u])} ${(t[u] === 1 ? UNITS[u].name : UNITS[u].plural).toLowerCase()}`);
  return parts.length ? parts.join(', ') : 'ninguna';
}

const watch = (ref: PlaceRef) => useGame.getState().openPanel({ kind: 'place', ref });

/** Batalla en curso en la que combate una marcha (si la hay). */
export function siegeOf(sieges: MapSiegeDTO[] | undefined, marchId: string): MapSiegeDTO | undefined {
  return sieges?.find((s) => s.armies.some((a) => a.marchId === marchId));
}

export function siegeText(s: MapSiegeDTO): string {
  if (s.winner) return s.winner === 'attack' ? 'Los atacantes han vencido · cerrando la batalla…' : 'La defensa ha resistido · cerrando la batalla…';
  return `Combatiendo · ronda ${s.rounds.length + 1} de ${s.maxRounds} como mucho`;
}

/** Marchas propias en curso y ataques entrantes, con temporizadores y aceleradores. */
export function MarchList() {
  const city = useGame((st) => st.city);
  const playerId = useGame((st) => st.player?.id ?? '');
  const sieges = useGame((st) => st.map?.sieges);
  const now = useServerNow(500);
  if (!city) return null;
  const { marches, incoming } = city;
  return (
    <div className={w.marches}>
      {incoming.map((m) => {
        const s = m.mission === 'attack' ? siegeOf(sieges, m.id) : undefined;
        const title =
          m.mission === 'support'
            ? `Refuerzo de ${m.attackerName}`
            : m.targetKind === 'march'
              ? `Emboscada de ${m.attackerName} contra ${m.targetName}`
              : `Ataque de ${m.attackerName}`;
        return (
          <div key={m.id} className={`${w.march} ${m.mission === 'support' ? '' : w.incoming}`}>
            <b>
              {m.mission === 'support' ? '🛡' : '⚔'} {title}
            </b>
            <span>
              {m.arriveAt > now ? `Llega en ${fmtDuration(m.arriveAt - now)}` : m.mission === 'support' ? 'Defendiendo tu ciudad' : s ? siegeText(s) : 'Combatiendo…'}
              <button className={`btn btn-secondary ${w.see}`} onClick={() => watch(m.targetKind === 'march' ? { kind: 'march', id: m.targetId } : { kind: 'city', id: playerId })}>
                Ver
              </button>
            </span>
          </div>
        );
      })}
      {marches.length === 0 && incoming.length === 0 && <p className={w.dim}>No hay tropas fuera.</p>}
      {marches.map((m) => (
        <OwnMarch key={m.id} m={m} now={now} siege={siegeOf(sieges, m.id)} />
      ))}
    </div>
  );
}

function OwnMarch({ m, now, siege }: { m: MarchDTO; now: number; siege: MapSiegeDTO | undefined }) {
  const back = m.state === 'returning';
  const t0 = back ? Math.max(m.departAt, m.arriveAt) : m.departAt;
  const t1 = back ? m.returnAt : m.arriveAt;
  const pct = Math.min(100, Math.max(0, ((now - t0) / Math.max(1, t1 - t0)) * 100));
  const loot = Object.values(m.loot).reduce((a, v) => a + (v ?? 0), 0);
  const support = m.mission === 'support';
  const arrived = !back && t1 <= now;
  const title = back ? `Volviendo de ${m.targetName}` : support ? `Reforzando ${m.targetName}` : `Hacia ${m.targetName}`;
  const status = back
    ? `En casa en ${fmtDuration(Math.max(0, t1 - now))}`
    : !arrived
      ? `Llega en ${fmtDuration(t1 - now)}`
      : siege
        ? siegeText(siege)
        : support
          ? 'Esperando en la ciudad aliada por si la atacan'
          : 'Combatiendo…';
  // Una emboscada no se acelera (su punto de encuentro está calculado), ni un ejército que ya llegó.
  const canSpeed = t1 > now + 1000 && !(m.state === 'outbound' && m.targetKind === 'march');
  return (
    <div className={w.march}>
      <b>{title}</b>
      <span className={w.dim}>
        {troopsText(m.troops)}
        {back && loot > 0 ? ` · botín ${fmt(loot)}` : ''}
      </span>
      <div className={w.bar}>
        <div className={back ? w.barBack : w.barGo} style={{ width: `${arrived ? 100 : pct}%` }} />
      </div>
      <span>
        {status}
        <button className={`btn btn-secondary ${w.see}`} onClick={() => watch(back ? { kind: 'march', id: m.id } : m.targetKind === 'march' ? { kind: 'march', id: m.targetId } : { kind: m.targetKind, id: m.targetId })}>
          Ver
        </button>
      </span>
      {canSpeed && <SpeedupButtons marchId={m.id} remainingMs={t1 - now} />}
    </div>
  );
}

/** Aceleradores de una marcha propia (se pagan con gemas; el servidor valida coste y tiempos). */
export function SpeedupButtons({ marchId, remainingMs }: { marchId: string; remainingMs: number }) {
  const gems = useGame((st) => st.player?.gems ?? 0);
  const speed = useGame((st) => st.world?.gameSpeed ?? 1);
  const [busy, setBusy] = useState(false);
  const Gem = RESOURCE_ICONS.gems;
  const boost = async (mode: SpeedupMode) => {
    setBusy(true);
    await gameClient.speedup(marchId, mode);
    setBusy(false);
  };
  const btn = (mode: SpeedupMode, label: string) => {
    const c = speedupCost(remainingMs, mode, speed).gems;
    return (
      <button
        className={`btn ${mode === 'instant' ? 'btn-primary' : 'btn-secondary'} ${w.see}`}
        disabled={busy || gems < c}
        title={gems < c ? `Necesitas ${c} gemas` : mode === 'instant' ? 'Llegan inmediatamente' : 'Reduce a la mitad el tiempo que falta'}
        onClick={() => void boost(mode)}
      >
        {label} · <Gem size={14} /> {fmt(c)}
      </button>
    );
  };
  return (
    <span className={w.boosts}>
      {btn('half', '½ tiempo')}
      {btn('instant', '⚡ Ya')}
    </span>
  );
}
