import { useState } from 'react';
import {
  BUILDINGS,
  RESOURCE_KEYS,
  RESOURCE_LABELS,
  TECHS,
  TECH_IDS,
  TRAINING_QUEUE_SLOTS,
  CRAFT_QUEUE_SLOTS,
  TOOLS,
  TOOL_TYPES,
  TOOL_STOCK_MAX,
  craftBatch,
  checkCraft,
  UNITS,
  UNIT_TYPES,
  checkResearch,
  checkTrain,
  maxBatch,
  type CityDTO,
  type Resources,
  type TechId,
  type ToolType,
  type UnitType,
} from '@imperium/shared';
import { toScene } from '../../game/bridge';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt, fmtDuration } from '../format';
import { useLiveResources, useServerNow } from '../hooks';
import { ClockIcon, FlaskIcon, RESOURCE_ICONS, ShieldIcon, SwordIcon } from '../icons';
import { MarchList } from '../world/MarchList';
import { Modal } from './Modal';
import p from './panels.module.css';

const close = () => useGame.getState().openPanel(null);
const asState = (city: CityDTO, res: Resources) => ({ ...city, resources: res, playerId: '' });

function CostLine({ cost, res, timeSec }: { cost: Partial<Resources>; res: Resources; timeSec: number }) {
  return (
    <div className={p.costs}>
      {RESOURCE_KEYS.filter((k) => cost[k]).map((k) => {
        const Icon = RESOURCE_ICONS[k];
        return (
          <span key={k} className={`${p.cost} ${p.small} ${res[k] < (cost[k] ?? 0) ? p.lack : ''}`} title={RESOURCE_LABELS[k]}>
            <Icon size={18} /> {fmt(cost[k]!)}
          </span>
        );
      })}
      <span className={`${p.cost} ${p.small}`} title="Duración">
        <ClockIcon size={16} /> {fmtDuration(timeSec * 1000)}
      </span>
    </div>
  );
}

function Progress({ startedAt, endsAt, now }: { startedAt: number; endsAt: number; now: number }) {
  const pct = Math.min(100, Math.max(0, ((now - startedAt) / Math.max(1, endsAt - startedAt)) * 100));
  return (
    <div className={p.progress}>
      <div className={p.progressFill} style={{ width: `${pct}%` }} />
    </div>
  );
}

function goBuild(type: 'academy' | 'barracks' | 'workshop' | 'harbor') {
  toScene.emit('focus', type);
  useGame.getState().openPanel({ kind: 'building', type });
}

// ── Academia ────────────────────────────────────────────────────────────
export function ResearchPanel() {
  const city = useGame((st) => st.city)!;
  const speed = useGame((st) => st.world!.gameSpeed);
  const online = useGame((st) => st.status === 'online');
  const res = useLiveResources() ?? city.resources;
  const now = useServerNow(500);
  const [busy, setBusy] = useState<TechId | null>(null);
  const academy = city.buildings.academy.level;
  const job = city.researchJob;

  async function start(tech: TechId) {
    setBusy(tech);
    await gameClient.research(tech);
    setBusy(null);
  }

  return (
    <Modal title="Academia · Investigación" onClose={close} icon={<FlaskIcon size={30} />} wide>
      {academy === 0 ? (
        <div className={p.info}>
          Construye la Academia para investigar. Cada tecnología puede subir hasta el nivel de la Academia.{' '}
          <button className="btn btn-secondary" onClick={() => goBuild('academy')}>Ir a la Academia</button>
        </div>
      ) : (
        <p className={p.desc}>
          Academia nivel {academy}: las tecnologías pueden subir hasta el nivel {academy}. Una investigación a la vez. Los efectos los aplica el
          servidor en cuanto termina.
        </p>
      )}
      {job && (
        <div className={p.section}>
          <h3 className="title">Investigando: {TECHS[job.tech].name} nivel {job.targetLevel}</h3>
          <Progress startedAt={job.startedAt} endsAt={job.endsAt} now={now} />
          <div className={p.timer}>
            <ClockIcon size={16} /> Termina en {fmtDuration(job.endsAt - now)}
          </div>
        </div>
      )}
      {(['economy', 'military'] as const).map((cat) => (
        <div key={cat} className={p.section}>
          <h3 className="title">{cat === 'economy' ? 'Economía' : 'Militar'}</h3>
          {TECH_IDS.filter((t) => TECHS[t].category === cat).map((t) => {
            const def = TECHS[t];
            const lvl = city.research[t];
            const check = checkResearch(asState(city, res), t, { gameSpeed: speed });
            const running = job?.tech === t;
            const blocked = check.code === 'REQUIREMENT' || check.code === 'NO_ACADEMY';
            return (
              <div key={t} className={`${p.row} ${blocked ? p.dim : ''}`}>
                <div className={p.grow}>
                  <b>{def.name}</b> <span className={`${p.tag} ${lvl > 0 ? p.ready : p.locked}`}>Nv. {lvl}/{def.maxLevel}</span>
                  <div className={p.desc}>
                    {def.description} {lvl > 0 ? `Ahora: ${def.effect(lvl)}.` : ''}
                    {check.code !== 'MAX_LEVEL' && ` Siguiente: ${def.effect(check.targetLevel)}.`}
                  </div>
                  {check.code === 'MAX_LEVEL' ? (
                    <span className={p.ok}>Nivel máximo.</span>
                  ) : (
                    <>
                      <CostLine cost={check.cost} res={res} timeSec={check.timeSec} />
                      {!check.ok && !running && check.code !== 'RESEARCH_BUSY' && <div className={p.err}>{check.message}</div>}
                    </>
                  )}
                </div>
                {running ? (
                  <span className={`${p.tag} ${p.busy}`}>En curso</span>
                ) : check.code !== 'MAX_LEVEL' ? (
                  <button className="btn btn-green" disabled={!check.ok || !online || busy !== null} onClick={() => start(t)}>
                    {busy === t ? 'Enviando…' : 'Investigar'}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </Modal>
  );
}

// ── Taller de asedio: herramientas ──────────────────────────────────────
function ToolsSection({ city, res, speed, online, now }: { city: CityDTO; res: Resources; speed: number; online: boolean; now: number }) {
  const level = city.buildings.workshop.level;
  return (
    <div className={p.section}>
      <h3 className="title">
        Herramientas de asedio (máx. {fmt(craftBatch(level))} por tanda · cola {city.crafting.length}/{CRAFT_QUEUE_SLOTS})
      </h3>
      <p className={p.desc}>
        Las de ataque viajan con tus ejércitos (elígelas al atacar) y se gastan en la batalla. Las de defensa se usan solas cuando atacan tu
        ciudad (hasta {TOOLS.oil.maxPerBattle} de cada una por batalla). Máximo {TOOL_STOCK_MAX} guardadas de cada tipo.
      </p>
      {TOOL_TYPES.map((t) => (
        <CraftRow key={t} tool={t} city={city} res={res} speed={speed} online={online} />
      ))}
      {city.crafting.map((j, i) => (
        <div key={`${j.tool}-${j.endsAt}`} className={p.row}>
          <div className={p.grow}>
            <b>
              {fmt(j.count)} × {TOOLS[j.tool].name.toLowerCase()}
            </b>
            {j.startedAt <= now ? (
              <Progress startedAt={j.startedAt} endsAt={j.endsAt} now={now} />
            ) : (
              <div className={p.desc}>En espera (empieza cuando termine la tanda {i}).</div>
            )}
          </div>
          <div className={p.timer}>
            <ClockIcon size={16} /> {fmtDuration(j.endsAt - now)}
          </div>
        </div>
      ))}
    </div>
  );
}

function CraftRow({ tool, city, res, speed, online }: { tool: ToolType; city: CityDTO; res: Resources; speed: number; online: boolean }) {
  const def = TOOLS[tool];
  const state = asState(city, res);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const maxCount = craftBatch(city.buildings.workshop.level);
  const n = Math.max(1, Math.min(count, maxCount));
  const check = checkCraft(state, tool, n, { gameSpeed: speed });
  const locked = check.code === 'REQUIREMENT';

  async function craft() {
    setBusy(true);
    const r = await gameClient.craft(tool, n);
    setBusy(false);
    if (r.ok) setCount(1);
  }

  return (
    <div className={`${p.row} ${locked ? p.dim : ''}`}>
      <div className={p.grow}>
        <b>{def.name}</b> <span className={`${p.tag} ${def.side === 'attack' ? p.locked : p.ready}`}>{def.side === 'attack' ? 'Ataque' : 'Defensa'}</span>{' '}
        <span className={`${p.tag} ${p.ready}`}>{fmt(city.tools[tool])} guardadas</span>
        <div className={p.desc}>
          {def.description} Máx. {def.maxPerBattle} por batalla.
        </div>
        {locked ? (
          <div className={p.err}>{check.message}</div>
        ) : (
          <>
            <div className={p.trainForm}>
              <input type="range" min={1} max={maxCount} value={n} onChange={(e) => setCount(Number(e.target.value))} aria-label={`Cantidad de ${def.name}`} />
              <input type="number" min={1} max={maxCount} value={n} onChange={(e) => setCount(Math.floor(Number(e.target.value) || 1))} className={p.countInput} />
            </div>
            <CostLine cost={check.cost} res={res} timeSec={check.timeSec} />
            {!check.ok && <div className={p.err}>{check.message}</div>}
          </>
        )}
      </div>
      {!locked && (
        <button className="btn btn-green" disabled={!check.ok || !online || busy} onClick={craft}>
          {busy ? 'Enviando…' : 'Fabricar'}
        </button>
      )}
    </div>
  );
}

// ── Cuartel ─────────────────────────────────────────────────────────────
function maxAffordable(cost: Partial<Resources>, res: Resources): number {
  let n = Infinity;
  for (const k of RESOURCE_KEYS) {
    const c = cost[k];
    if (c) n = Math.min(n, Math.floor(res[k] / c));
  }
  return Number.isFinite(n) ? n : 0;
}

function TrainRow({ unit, city, res, speed, online }: { unit: UnitType; city: CityDTO; res: Resources; speed: number; online: boolean }) {
  const def = UNITS[unit];
  const state = asState(city, res);
  const probe = checkTrain(state, unit, 1, { gameSpeed: speed });
  const limit = Math.max(0, Math.min(probe.maxCount, maxAffordable(def.cost, res)));
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const n = Math.max(1, Math.min(count, probe.maxCount || 1));
  const check = checkTrain(state, unit, n, { gameSpeed: speed });
  const locked = check.code === 'REQUIREMENT' || check.code === 'NO_BARRACKS';

  async function train() {
    setBusy(true);
    const r = await gameClient.train(unit, n);
    setBusy(false);
    if (r.ok) setCount(1);
  }

  return (
    <div className={`${p.row} ${locked ? p.dim : ''}`}>
      <div className={p.grow}>
        <b>{def.name}</b> <span className={`${p.tag} ${p.ready}`}>{fmt(city.troops[unit])} en casa</span>
        <div className={p.desc}>
          {def.description} Ataque {def.attack} · Defensa {def.defense} · Consume {def.upkeep} comida/h.
        </div>
        {locked ? (
          <div className={p.err}>{check.message}</div>
        ) : (
          <>
            <div className={p.trainForm}>
              <input
                type="range"
                min={1}
                max={Math.max(1, probe.maxCount)}
                value={n}
                onChange={(e) => setCount(Number(e.target.value))}
                aria-label={`Cantidad de ${def.plural.toLowerCase()}`}
              />
              <input
                type="number"
                min={1}
                max={probe.maxCount}
                value={n}
                onChange={(e) => setCount(Math.floor(Number(e.target.value) || 1))}
                className={p.countInput}
              />
              <button className="btn btn-secondary" disabled={limit < 1} onClick={() => setCount(Math.max(1, limit))} title="Máximo que puedes pagar">
                Máx. {fmt(limit)}
              </button>
            </div>
            <CostLine cost={check.cost} res={res} timeSec={check.timeSec} />
            {!check.ok && <div className={p.err}>{check.message}</div>}
          </>
        )}
      </div>
      {!locked && (
        <button className="btn btn-green" disabled={!check.ok || !online || busy} onClick={train}>
          {busy ? 'Enviando…' : 'Entrenar'}
        </button>
      )}
    </div>
  );
}

export function ArmyPanel() {
  const city = useGame((st) => st.city)!;
  const speed = useGame((st) => st.world!.gameSpeed);
  const online = useGame((st) => st.status === 'online');
  const res = useLiveResources() ?? city.resources;
  const now = useServerNow(500);
  const d = city.defense;
  const trainers = [
    { b: 'barracks' as const, hint: 'Construye el Cuartel para entrenar lanceros, espadachines, arqueros y caballería.' },
    { b: 'workshop' as const, hint: 'Construye el Taller de asedio para fabricar catapultas y herramientas.' },
    { b: 'harbor' as const, hint: 'Construye el Puerto para botar barcos de transporte y de guerra (necesarios para llegar a las islas).' },
  ];

  return (
    <Modal title="Cuartel · Ejército" onClose={close} icon={<SwordIcon size={30} />} wide>
      <div className={p.stats}>
        <div className={p.stat}><small>Tropas en casa</small><b>{fmt(UNIT_TYPES.reduce((a, u) => a + city.troops[u], 0))}</b></div>
        <div className={p.stat}><small>Ataque total</small><b>{fmt(city.attack)}</b></div>
        <div className={p.stat}><small>Defensa de la ciudad</small><b>{fmt(d.total)}</b></div>
        <div className={p.stat}><small>Consumo de comida</small><b>−{fmt(city.upkeepPerHour)}/h</b></div>
      </div>
      {city.ratesPerHour.food < 0 && (
        <p className={p.err}>
          El ejército come más de lo que produce el castillo (−{fmt(-city.ratesPerHour.food)}/h). La comida baja hasta 0; recolecta las granjas a
          menudo.
        </p>
      )}

      <div className={p.section}>
        <h3 className="title">Marchas</h3>
        <MarchList />
        <button className={`btn btn-secondary ${p.linkBtn}`} onClick={() => useGame.getState().setScreen('map')}>
          Abrir el mapa para atacar
        </button>
      </div>

      {trainers.map(({ b, hint }) => {
        const level = city.buildings[b].level;
        const units = UNIT_TYPES.filter((u) => UNITS[u].trainedAt === b);
        const queued = city.training.filter((j) => UNITS[j.unit].trainedAt === b).length;
        return level === 0 ? (
          <div key={b} className={p.info}>
            {hint}{' '}
            <button className="btn btn-secondary" onClick={() => goBuild(b)}>Ir a {BUILDINGS[b].name}</button>
          </div>
        ) : (
          <div key={b} className={p.section}>
            <h3 className="title">
              {BUILDINGS[b].name} Nv. {level} (máx. {fmt(maxBatch(level, units[0]))} por tanda · cola {queued}/{TRAINING_QUEUE_SLOTS})
            </h3>
            {units.map((u) => (
              <TrainRow key={u} unit={u} city={city} res={res} speed={speed} online={online} />
            ))}
          </div>
        );
      })}

      {city.buildings.workshop.level > 0 && <ToolsSection city={city} res={res} speed={speed} online={online} now={now} />}

      {city.training.length > 0 && (
        <div className={p.section}>
          <h3 className="title">Cola de entrenamiento</h3>
          {city.training.map((b, i) => (
            <div key={`${b.unit}-${b.endsAt}`} className={p.row}>
              <div className={p.grow}>
                <b>
                  {fmt(b.count)} {b.count === 1 ? UNITS[b.unit].name.toLowerCase() : UNITS[b.unit].plural.toLowerCase()}
                </b>
                {b.startedAt <= now ? (
                  <Progress startedAt={b.startedAt} endsAt={b.endsAt} now={now} />
                ) : (
                  <div className={p.desc}>En espera (empieza cuando termine la tanda {i}).</div>
                )}
              </div>
              <div className={p.timer}>
                <ClockIcon size={16} /> {fmtDuration(b.endsAt - now)}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className={p.section}>
        <h3 className="title">
          <ShieldIcon size={20} /> Defensa de la ciudad
        </h3>
        <div className={p.stats}>
          <div className={p.stat}><small>{BUILDINGS.wall.name} (Nv. {city.buildings.wall.level})</small><b>{fmt(d.wall)}</b></div>
          <div className={p.stat}><small>{BUILDINGS.watchtower.name} (Nv. {city.buildings.watchtower.level})</small><b>{fmt(d.tower)}</b></div>
          <div className={p.stat}><small>Tropas</small><b>{fmt(d.troops)}</b></div>
        </div>
        <p className={p.info}>
          Cuando otro señor te ataca, el servidor compara su ataque con esta defensa (muralla, torre, tropas en casa e investigaciones). Si
          pierdes, pierdes el 70 % de las tropas en casa y el 25 % de los recursos que no protege tu Almacén. Las ciudades con Castillo por
          debajo de 5 están protegidas.
        </p>
      </div>
    </Modal>
  );
}
