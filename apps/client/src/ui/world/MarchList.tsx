import { UNITS, UNIT_TYPES, type TroopCounts } from '@imperium/shared';
import { useGame } from '../../state/gameStore';
import type { PlaceRef } from '../../game/battle/place';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import w from './world.module.css';

export function troopsText(t: TroopCounts): string {
  const parts = UNIT_TYPES.filter((u) => t[u] > 0).map((u) => `${fmt(t[u])} ${(t[u] === 1 ? UNITS[u].name : UNITS[u].plural).toLowerCase()}`);
  return parts.length ? parts.join(', ') : 'ninguna';
}

const watch = (ref: PlaceRef) => useGame.getState().openPanel({ kind: 'place', ref });

/** Marchas propias en curso y ataques entrantes, con temporizadores. */
export function MarchList() {
  const city = useGame((st) => st.city);
  const playerId = useGame((st) => st.player?.id ?? '');
  const now = useServerNow(500);
  if (!city) return null;
  const { marches, incoming } = city;
  return (
    <div className={w.marches}>
      {incoming.map((m) => (
        <div key={m.id} className={`${w.march} ${w.incoming}`}>
          <b>⚔ {m.targetKind === 'march' ? `Emboscada de ${m.attackerName} contra ${m.targetName}` : `Ataque de ${m.attackerName}`}</b>
          <span>
            {m.arriveAt > now ? `Llega en ${fmtDuration(m.arriveAt - now)}` : 'Combatiendo…'}
            <button className={`btn btn-secondary ${w.see}`} onClick={() => watch(m.targetKind === 'march' ? { kind: 'march', id: m.targetId } : { kind: 'city', id: playerId })}>
              Ver
            </button>
          </span>
        </div>
      ))}
      {marches.length === 0 && incoming.length === 0 && <p className={w.dim}>No hay tropas fuera.</p>}
      {marches.map((m) => {
        const back = m.state === 'returning';
        const t0 = back ? m.arriveAt : m.departAt;
        const t1 = back ? m.returnAt : m.arriveAt;
        const pct = Math.min(100, Math.max(0, ((now - t0) / Math.max(1, t1 - t0)) * 100));
        const loot = Object.values(m.loot).reduce((a, v) => a + (v ?? 0), 0);
        return (
          <div key={m.id} className={w.march}>
            <b>{back ? `Volviendo de ${m.targetName}` : `Hacia ${m.targetName}`}</b>
            <span className={w.dim}>{troopsText(m.troops)}{back && loot > 0 ? ` · botín ${fmt(loot)}` : ''}</span>
            <div className={w.bar}>
              <div className={back ? w.barBack : w.barGo} style={{ width: `${pct}%` }} />
            </div>
            <span>
              {back ? 'En casa en ' : t1 > now ? 'Llega en ' : 'Combatiendo…'}
              {t1 > now || back ? fmtDuration(Math.max(0, t1 - now)) : ''}
              <button className={`btn btn-secondary ${w.see}`} onClick={() => watch(back ? { kind: 'march', id: m.id } : { kind: m.targetKind, id: m.targetId })}>
                Ver
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
