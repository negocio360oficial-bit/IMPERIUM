import { useEffect, useState } from 'react';
import {
  MARCH_SLOTS,
  RESOURCE_LABELS,
  UNITS,
  UNIT_TYPES,
  armyAttack,
  campDefense,
  campTroops,
  carryCapacity,
  emptyTroops,
  findIntercept,
  marchTimeSec,
  siegeRoundMs,
  simulateSiege,
  armyStrength,
  totalTroops,
  TOOLS,
  TOOL_TYPES,
  emptyTools,
  navalNeeds,
  villageGuards,
  villageWall,
  villageSlots,
  type ToolCounts,
  type MarchMission,
  type BattleReportDTO,
  type TargetKind,
  type TroopCounts,
} from '@imperium/shared';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { RESOURCE_ICONS, ScrollIcon, SwordIcon } from '../icons';
import { troopsText } from '../world/MarchList';
import { useTarget } from '../world/WorldMap';
import { Modal } from './Modal';
import p from './panels.module.css';

const close = () => useGame.getState().openPanel(null);
const lossText = (n: number) => (n === 0 ? 'sin bajas' : n === 1 ? 'con 1 baja' : `con unas ${fmt(n)} bajas`);

export function AttackPanel({ targetKind, targetId, mission = 'attack' }: { targetKind: TargetKind; targetId: string; mission?: MarchMission }) {
  const support = mission === 'support';
  const city = useGame((st) => st.city)!;
  const speed = useGame((st) => st.world!.gameSpeed);
  const online = useGame((st) => st.status === 'online');
  const target = useTarget(targetKind, targetId);
  const now = useServerNow(1000);
  const [troops, setTroops] = useState<TroopCounts>(emptyTroops());
  const [tools, setTools] = useState<ToolCounts>(emptyTools());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) {
    return (
      <Modal title="Atacar" onClose={close}>
        <p className={p.empty}>Ese objetivo ya no está en el mapa.</p>
      </Modal>
    );
  }

  const island = !!target.village?.island;
  // Los barcos solo navegan hasta las islas; en tierra no se muestran.
  const units = UNIT_TYPES.filter((u) => island || !UNITS[u].naval);
  const sent = Object.fromEntries(UNIT_TYPES.map((u) => [u, units.includes(u) ? Math.min(troops[u], city.troops[u]) : 0])) as TroopCounts;
  const total = totalTroops(sent);
  const naval = navalNeeds(sent);
  const navalErr = island && total > 0 ? (naval.ships === 0 ? 'Esa aldea está en una isla: añade barcos del Puerto.' : naval.seats > naval.capacity ? `Tus barcos llevan ${fmt(naval.capacity)} plazas y el ejército necesita ${fmt(naval.seats)}.` : null) : null;
  const pace = island ? (Object.fromEntries(UNIT_TYPES.map((u) => [u, UNITS[u].naval ? sent[u] : 0])) as TroopCounts) : sent;
  const toolKinds = support || target.march ? [] : TOOL_TYPES.filter((t) => TOOLS[t].side === 'attack');
  const sentTools = Object.fromEntries(TOOL_TYPES.map((t) => [t, toolKinds.includes(t) ? Math.min(tools[t], city.tools[t], TOOLS[t].maxPerBattle) : 0])) as ToolCounts;
  const intercept = target.march && total > 0 ? findIntercept(target.home, sent, speed, target.march, now) : null;
  const sec = target.march ? (intercept ? (intercept.at - now) / 1000 : 0) : total > 0 ? marchTimeSec(totalTroops(pace) > 0 ? pace : sent, target.distance, speed) : 0;
  const tooLate = !!target.march && total > 0 && !intercept;
  const attack = armyAttack(sent, city.research);
  // Los campamentos son públicos: se puede prever la batalla con la misma simulación por rondas que el servidor.
  // Las aldeas también: su milicia y su empalizada dependen solo del nivel.
  const forecast =
    (target.camp || target.village) && total > 0 && !support
      ? simulateSiege({
          startAt: 0,
          roundMs: siegeRoundMs(speed),
          armies: [{ id: 'me', side: 'attack', joinAt: 0, troops: sent, research: city.research, tools: sentTools }],
          garrison: target.camp ? campTroops(target.camp.level) : villageGuards(target.village!.level, target.village!.island),
          wall: target.village ? villageWall(target.village.level) : 0,
          watchtower: 0,
          until: Infinity,
        })
      : null;
  const forecastLost = forecast ? totalTroops(sent) - Math.round(totalTroops(sent) * (forecast.alive.me ?? 0)) : 0;
  const slotsFull = city.marches.length >= MARCH_SLOTS;

  async function send() {
    setBusy(true);
    setError(null);
    const r = await gameClient.march(targetKind, targetId, sent, target!.name, mission, toolKinds.length ? sentTools : undefined);
    setBusy(false);
    if (r.ok) close();
    else setError(r.message);
  }

  return (
    <Modal title={`${support ? 'Reforzar' : target.march ? 'Emboscar' : 'Atacar'}: ${target.name}`} onClose={close} icon={<SwordIcon size={30} />}>
      {units.map((u) => {
        const home = city.troops[u];
        return (
          <div key={u} className={`${p.row} ${home === 0 ? p.dim : ''}`}>
            <div className={p.grow}>
              <b>{UNITS[u].plural}</b> <span className={`${p.tag} ${p.ready}`}>{fmt(home)} en casa</span>
              <div className={p.trainForm}>
                <input
                  type="range"
                  min={0}
                  max={home}
                  value={sent[u]}
                  disabled={home === 0}
                  onChange={(e) => setTroops({ ...troops, [u]: Number(e.target.value) })}
                  aria-label={`${UNITS[u].plural} a enviar`}
                />
                <input
                  type="number"
                  min={0}
                  max={home}
                  value={sent[u]}
                  disabled={home === 0}
                  className={p.countInput}
                  onChange={(e) => setTroops({ ...troops, [u]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                />
                <button className="btn btn-secondary" disabled={home === 0} onClick={() => setTroops({ ...troops, [u]: home })}>
                  Todos
                </button>
              </div>
            </div>
          </div>
        );
      })}
      {toolKinds.some((t) => city.tools[t] > 0) && (
        <div className={p.section}>
          <h3 className="title">Herramientas de asedio</h3>
          {toolKinds.map((t) => {
            const max = Math.min(city.tools[t], TOOLS[t].maxPerBattle);
            return (
              <div key={t} className={`${p.row} ${max === 0 ? p.dim : ''}`}>
                <div className={p.grow}>
                  <b>{TOOLS[t].name}</b> <span className={`${p.tag} ${p.ready}`}>{fmt(city.tools[t])} guardadas</span>
                  <div className={p.desc}>{TOOLS[t].description} Se gastan en la batalla.</div>
                  <div className={p.trainForm}>
                    <input type="range" min={0} max={max} value={sentTools[t]} disabled={max === 0} onChange={(e) => setTools({ ...tools, [t]: Number(e.target.value) })} aria-label={`${TOOLS[t].name} a llevar`} />
                    <span className={p.countInput}>{sentTools[t]}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className={p.stats}>
        <div className={p.stat}><small>{support ? 'Defensa aportada' : 'Ataque'}</small><b>{fmt(support ? armyStrength('defense', sent, city.research) : attack)}</b></div>
        <div className={p.stat}><small>{target.march ? 'Tropas enemigas' : 'Defensa enemiga'}</small><b>{target.camp ? fmt(campDefense(target.camp.level)) : target.village ? `Milicia ${fmt(totalTroops(villageGuards(target.village.level, target.village.island)))} · empalizada Nv. ${villageWall(target.village.level)}` : target.march ? `~${fmt(target.march.size)}` : 'Desconocida'}</b></div>
        <div className={p.stat}><small>{target.march ? 'Lo alcanzas en' : 'Viaje (ida)'}</small><b>{total > 0 && !tooLate ? fmtDuration(sec * 1000) : '—'}</b></div>
        <div className={p.stat}><small>Capacidad de carga</small><b>{fmt(carryCapacity(sent))}</b></div>
      </div>
      {forecast && (
        <p className={forecast.winner === 'attack' ? p.ok : p.err}>
          {forecast.winner === 'attack'
            ? `Previsión: victoria en ${forecast.rounds.length} rondas (${fmtDuration(forecast.rounds.length * siegeRoundMs(speed))}), ${lossText(forecastLost)}.`
            : `Previsión: derrota tras ${forecast.rounds.length} rondas. Los supervivientes se retirarían (${lossText(forecastLost)}).`}
          {target.camp && target.camp.respawnAt && target.camp.respawnAt > Date.now() ? ' (Ahora está saqueado: sin botín si llegas antes de que se rearme.)' : ''}
        </p>
      )}
      {target.march && (
        <p className={tooLate ? p.err : p.info}>
          {tooLate
            ? 'Con estas tropas no llegas a tiempo: llegará a su destino antes. Prueba con tropas más rápidas (caballería).'
            : intercept
              ? `Emboscada en campo abierto, cerca de la casilla ${Math.round(intercept.x)}:${Math.round(intercept.y)}. Sin murallas: el bando que pierde lo pierde todo. Si ganas, te quedas con el botín que lleve, hasta lo que puedan cargar tus tropas.`
              : 'Elige tropas para calcular dónde lo alcanzas. La caballería es la más rápida.'}
        </p>
      )}
      {target.village && (
        <p className={p.info}>
          {target.village.isOwn
            ? 'Esta aldea ya es tuya.'
            : `Si vences a su milicia, la aldea pasa a ser tuya (si tienes hueco: ${villageSlots(city.buildings.castle.level)} aldeas con tu Castillo actual) y te paga tributo cada hora. ${target.village.ownerName ? `Ahora es de ${target.village.ownerName}: te llevas el tributo que tenga acumulado.` : 'Te llevas lo que guarda.'}`}
          {island ? ' Está en una isla: el ejército viaja en barco (transporte: 40 plazas, buque de guerra: 10; una catapulta ocupa 10).' : ''}
        </p>
      )}
      {navalErr && <p className={p.err}>{navalErr}</p>}
      {target.city && !support && (
        <p className={p.info}>
          La batalla dura varias rondas (30 s de juego cada una) y otros ejércitos pueden unirse a cualquiera de los dos bandos. La defensa de
          otra ciudad es secreta. Si ganáis, os repartís el 25 % de lo que su Almacén no protege según lo que pueda cargar cada ejército; si
          perdéis, los supervivientes se retiran.
        </p>
      )}
      {support && (
        <p className={p.info}>
          Tus tropas defenderán esta ciudad junto a su guarnición. Esperan allí hasta 30 minutos de juego por si la atacan; si llega una
          batalla, combaten en el bando defensor hasta que termine. Después vuelven a casa con los supervivientes. No pueden saquear.
        </p>
      )}
      <p className={p.desc}>Las tropas que salen no defienden tu ciudad ni consumen comida hasta que vuelven.</p>
      <div className={p.footer}>
        <span className={p.msg}>{error ?? (slotsFull ? `Ya tienes ${MARCH_SLOTS} marchas fuera.` : '')}</span>
        <button className="btn btn-green" disabled={total === 0 || busy || !online || slotsFull || tooLate || !!navalErr} onClick={send}>
          <SwordIcon size={18} /> {busy ? 'Enviando…' : support ? 'Enviar refuerzos' : 'Enviar tropas'}
        </button>
      </div>
    </Modal>
  );
}

function LootLine({ loot }: { loot: BattleReportDTO['loot'] }) {
  const keys = (Object.keys(loot) as (keyof typeof loot)[]).filter((k) => (loot[k] ?? 0) > 0);
  if (keys.length === 0) return <span className={p.desc}>Sin botín.</span>;
  return (
    <div className={p.costs}>
      {keys.map((k) => {
        const I = RESOURCE_ICONS[k];
        return (
          <span key={k} className={`${p.cost} ${p.small}`} title={RESOURCE_LABELS[k]}>
            <I size={18} /> {fmt(loot[k]!)}
          </span>
        );
      })}
    </div>
  );
}

export function ReportsPanel() {
  const reports = useGame((st) => st.reports);
  const warSeq = useGame((st) => st.warSeq);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    void gameClient.loadReports();
  }, [warSeq]);

  return (
    <Modal title="Informes de batalla" onClose={close} icon={<ScrollIcon size={30} />} wide>
      {reports === null && <p className={p.empty}>Cargando…</p>}
      {reports?.length === 0 && <p className={p.empty}>Todavía no hay batallas. Ataca un campamento desde el mapa.</p>}
      {reports?.map((r) => {
        const good = r.role === 'attacker' ? r.win : !r.win;
        const title =
          r.role === 'attacker'
            ? `${r.win ? 'Victoria' : 'Derrota'} contra ${r.defenderName}`
            : `${r.win ? 'Saqueado por' : 'Defensa contra'} ${r.attackerName}`;
        return (
          <div key={r.id} className={p.row} style={{ alignItems: 'flex-start' }}>
            <div className={p.grow}>
              <button className={p.reportHead} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span className={`${p.tag} ${good ? p.ready : p.locked}`}>{good ? '✔' : '✖'}</span> <b>{title}</b>
                <span className={p.desc}> · {new Date(r.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </button>
              <div className={p.desc}>
                Ataque {fmt(r.attackPower)} contra defensa {fmt(r.defensePower)}.
              </div>
              {r.villageCaptured && <div className={p.ok}>{r.role === 'attacker' ? '¡Aldea conquistada! Ahora te paga tributo.' : 'Has perdido esta aldea.'}</div>}
              <LootLine loot={r.loot} />
              {open === r.id && (
                <div className={p.stats}>
                  <div className={p.stat}><small>{r.attackerName}: enviadas</small><b>{troopsText(r.attackerSent)}</b></div>
                  <div className={p.stat}><small>{r.attackerName}: bajas</small><b>{troopsText(r.attackerLost)}</b></div>
                  <div className={p.stat}><small>{r.defenderName}: tropas</small><b>{troopsText(r.defenderTroops)}</b></div>
                  <div className={p.stat}><small>{r.defenderName}: bajas</small><b>{troopsText(r.defenderLost)}</b></div>
                  {r.kind === 'city' && (
                    <div className={p.stat}><small>Muralla · Torre</small><b>Nv. {r.wall} · Nv. {r.watchtower}</b></div>
                  )}
                  {r.defenseTools && Object.values(r.defenseTools).some((v) => (v ?? 0) > 0) && (
                    <div className={p.stat}>
                      <small>Herramientas de defensa</small>
                      <b>{TOOL_TYPES.filter((t) => (r.defenseTools![t] ?? 0) > 0).map((t) => `${r.defenseTools![t]} ${TOOLS[t].name.toLowerCase()}`).join(', ')}</b>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
      <p className={p.info}>
        Cada batalla se resuelve una sola vez en el servidor, en una ronda: ataque total contra defensa total (muralla, torre y tropas). Gana
        quien tenga más; en empate gana el defensor.
      </p>
    </Modal>
  );
}
