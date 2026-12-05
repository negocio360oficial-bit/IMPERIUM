import Phaser from 'phaser';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MARCH_SLOTS,
  UNITS,
  UNIT_TYPES,
  campDefense,
  campLoot,
  tileDistance,
  totalTroops,
  villageGuards,
  villageTributePerHour,
  VILLAGE_TRIBUTE_CAP_H,
  type MapDTO,
  type MapSiegeDTO,
  type MarchMission,
  type WorldMarchDTO,
} from '@imperium/shared';
import { fromWorld, toWorld, type WorldPick } from '../../game/bridge';
import { WorldScene } from '../../game/world/WorldScene';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { MENU } from '../hud/SideMenu';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { CloseIcon, ScrollIcon, SwordIcon } from '../icons';
import { MarchList, siegeText } from './MarchList';
import w from './world.module.css';

function ownTile(map: MapDTO) {
  const c = map.cities.find((x) => x.isOwn);
  return c ? { x: c.x, y: c.y } : { x: map.size / 2, y: map.size / 2 };
}

/** Monta la escena Phaser del mapa del mundo. */
function WorldStage({ onPick }: { onPick: (p: WorldPick) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    const st = useGame.getState();
    if (!host.current || !st.map || !st.world) return;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: host.current,
      backgroundColor: '#122a40',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
      render: { antialias: true, powerPreference: 'high-performance' },
      fps: { target: 60 },
      input: { activePointers: 3 },
      banner: false,
    });
    game.scene.add('world', WorldScene, true, { map: st.map, world: st.world, clockOffset: st.clockOffset });
    if (import.meta.env.DEV) (window as unknown as { __world: Phaser.Game }).__world = game;
    const offs = [
      fromWorld.on('progress', setProgress),
      fromWorld.on('ready', () => {
        setReady(true);
        // El mapa pudo llegar mientras la escena cargaba: se le pasa el último.
        const m = useGame.getState().map;
        if (m) toWorld.emit('map', m);
      }),
      fromWorld.on('pick', (p) => pickRef.current(p)),
      useGame.subscribe((s, prev) => {
        if (s.map && s.map !== prev.map) toWorld.emit('map', s.map);
        if (s.clockOffset !== prev.clockOffset) toWorld.emit('clock', s.clockOffset);
      }),
    ];
    return () => {
      offs.forEach((o) => o());
      game.destroy(true);
    };
  }, []);

  return (
    <div className={w.stage}>
      <div ref={host} className={w.stageHost} />
      {!ready && (
        <div className={w.stageLoading}>
          <span>Dibujando el reino… {progress}%</span>
        </div>
      )}
      <div className={w.zoom}>
        <button className="btn btn-secondary" aria-label="Acercar" onClick={() => toWorld.emit('zoom', 1.35)}>
          +
        </button>
        <button className="btn btn-secondary" aria-label="Alejar" onClick={() => toWorld.emit('zoom', 1 / 1.35)}>
          −
        </button>
        <button
          className="btn btn-secondary"
          aria-label="Ir a mi ciudad"
          title="Ir a mi ciudad"
          onClick={() => {
            const m = useGame.getState().map;
            if (m) toWorld.emit('focus', ownTile(m));
          }}
        >
          ⌂
        </button>
      </div>
    </div>
  );
}

export function WorldMapScreen() {
  const map = useGame((st) => st.map);
  const world = useGame((st) => st.world);
  const city = useGame((st) => st.city);
  const setScreen = useGame((st) => st.setScreen);
  const now = useServerNow(1000);
  const [selected, setSelected] = useState<WorldPick>(null);

  // Al abrir, tras cada batalla y cada 20 s: estado actual del mundo (ejércitos de otros, combates, fuego).
  const warSeq = useGame((st) => st.warSeq);
  useEffect(() => {
    void gameClient.loadMap();
  }, [warSeq]);
  useEffect(() => {
    const id = window.setInterval(() => void gameClient.loadMap(), 20_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => toWorld.emit('selected', selected), [selected]);
  // Al salir o volver una marcha propia, el mapa se pide de nuevo para verla.
  const marchKey = city?.marches.map((m) => `${m.id}:${m.state}`).join(',') ?? '';
  useEffect(() => {
    if (marchKey) void gameClient.loadMap();
  }, [marchKey]);

  if (!map || !world || !city) {
    return (
      <div className={w.screen}>
        <p className={w.loading}>Cargando el mapa…</p>
      </div>
    );
  }

  const MapI = MENU.find((m) => m.id === 'map')!.Icon;
  return (
    <div className={w.screen}>
      <div className={w.inner}>
        <div className={w.head}>
          <MapI size={40} />
          <h1 className="title">{world.name}</h1>
          <button className="btn btn-secondary" onClick={() => useGame.getState().openPanel({ kind: 'reports' })}>
            <ScrollIcon size={18} /> Informes
          </button>
          <button className="btn btn-secondary" onClick={() => setScreen('city')} aria-label="Volver a la ciudad">
            <CloseIcon size={14} /> Ciudad
          </button>
        </div>
        <div className={w.layout}>
          <WorldStage onPick={setSelected} />
          <aside className={w.side}>
            <TargetCard selected={selected} map={map} now={now} />
            <div className={`panel ${w.card}`}>
              <h3 className="title">
                Marchas {city.marches.length}/{MARCH_SLOTS}
              </h3>
              <MarchList />
            </div>
            <p className={w.hint}>Arrastra para moverte · rueda, pellizco o botones +/− para el zoom · toca castillos, campamentos, ejércitos o batallas.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}

const enter = (ref: NonNullable<WorldPick>) => useGame.getState().openPanel({ kind: 'place', ref });

function mixText(m: WorldMarchDTO) {
  return UNIT_TYPES.filter((u) => m.mix[u] > 0)
    .map((u) => `${UNITS[u].plural.toLowerCase()} ${Math.round(m.mix[u] * 100)} %`)
    .join(', ');
}

function TargetCard({ selected, map, now }: { selected: WorldPick; map: MapDTO; now: number }) {
  const home = ownTile(map);
  const attack = (kind: 'camp' | 'city' | 'march' | 'village', id: string, mission: MarchMission = 'attack') =>
    useGame.getState().openPanel({ kind: 'attack', targetKind: kind, targetId: id, mission });
  const siegeAt = (kind: 'camp' | 'city' | 'village', id: string) => map.sieges?.find((s) => s.targetKind === kind && s.targetId === id);
  const siegeLine = (s: MapSiegeDTO | undefined) =>
    s ? (
      <p className={w.alert}>
        ⚔ Batalla en curso: {s.armies.filter((a) => a.side === 'attack').length} ejército(s) atacando, {siegeText(s).toLowerCase()}. Si envías
        tropas ahora, se unirán en la ronda en que lleguen.
      </p>
    ) : null;
  const incomingTo = (kind: 'camp' | 'city' | 'march' | 'village', id: string) => map.marches.filter((m) => m.state === 'outbound' && m.targetKind === kind && m.targetId === id);

  if (!selected) {
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">Elige algo del mapa</h3>
        <p className={w.dim}>
          Toca un castillo, un campamento de bandidos, un ejército en marcha o unas espadas de batalla. Puedes entrar a cualquier lugar para verlo en
          calma o presenciar el combate en vivo. Todo el combate se resuelve en el servidor.
        </p>
      </div>
    );
  }

  if (selected.kind === 'camp') {
    const c = map.camps.find((x) => x.id === selected.id);
    if (!c) return null;
    const looted = c.respawnAt !== null && c.respawnAt > now;
    const loot = campLoot(c.level);
    const coming = incomingTo('camp', c.id);
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">{c.name}</h3>
        <div className={w.facts}>
          <span>Nivel <b>{c.level}</b></span>
          <span>Casilla <b>{c.x}:{c.y}</b></span>
          <span>Distancia <b>{tileDistance(home, c).toFixed(1)}</b></span>
          <span>Defensa <b>{fmt(campDefense(c.level))}</b></span>
        </div>
        {siegeLine(siegeAt('camp', c.id)) ??
          (coming.length > 0 && <p className={w.alert}>⚔ {coming.length === 1 ? 'Un ejército va' : `${coming.length} ejércitos van`} hacia aquí.</p>)}
        {looted ? (
          <p className={w.dim}>Saqueado. Vuelve a estar ocupado en {fmtDuration(c.respawnAt! - now)}; si llegas antes, no habrá botín.</p>
        ) : (
          <p className={w.dim}>Botín máximo: {fmt(loot.wood ?? 0)} de madera, piedra y comida, {fmt(loot.iron ?? 0)} de hierro y {fmt(loot.gold ?? 0)} de oro (según lo que puedan cargar tus tropas).</p>
        )}
        <div className={w.actions}>
          <button className="btn btn-secondary" onClick={() => enter(selected)}>
            {coming.some((m) => m.mission === 'attack' && m.arriveAt <= now + 60_000) ? '⚔ Ver en vivo' : 'Entrar'}
          </button>
          <button className="btn btn-green" onClick={() => attack('camp', c.id)}>
            <SwordIcon size={18} /> Atacar
          </button>
        </div>
      </div>
    );
  }

  if (selected.kind === 'village') {
    const v = map.villages?.find((x) => x.id === selected.id);
    if (!v) return null;
    const coming = incomingTo('village', v.id);
    const tribute = v.tribute ? Object.values(v.tribute).reduce((a, n) => a + (n ?? 0), 0) : 0;
    const per = villageTributePerHour(v.level, v.island);
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">{v.name}{v.isOwn ? ' (tuya)' : ''}</h3>
        <div className={w.facts}>
          <span>Nivel <b>{v.level}</b></span>
          <span>Casilla <b>{v.x}:{v.y}</b></span>
          <span>Distancia <b>{tileDistance(home, v).toFixed(1)}</b></span>
          <span>Señor <b>{v.ownerName ?? 'libre'}</b></span>
          <span>Milicia <b>{fmt(totalTroops(villageGuards(v.level, v.island)))}</b></span>
        </div>
        {siegeLine(siegeAt('village', v.id)) ??
          (coming.length > 0 && <p className={w.alert}>⚔ {coming.length === 1 ? 'Un ejército va' : `${coming.length} ejércitos van`} hacia aquí.</p>)}
        <p className={w.dim}>
          {v.island ? 'Isla: solo se llega en barco (construye el Puerto). ' : ''}
          Tributo: {fmt(per.wood ?? 0)} de madera, piedra y comida, {fmt(per.iron ?? 0)} de hierro y {fmt(per.gold ?? 0)} de oro por hora de juego (se acumula
          hasta {VILLAGE_TRIBUTE_CAP_H} h).
          {v.isOwn && ` Acumulado: ${fmt(tribute)}${v.fullAt && v.fullAt <= now ? ' (lleno).' : '.'}`}
        </p>
        <div className={w.actions}>
          <button className="btn btn-secondary" onClick={() => enter(selected)}>
            Entrar
          </button>
          {v.isOwn ? (
            <button className="btn btn-green" disabled={tribute <= 0} onClick={() => void gameClient.collectVillages()}>
              Cobrar tributo
            </button>
          ) : (
            <button className="btn btn-green" onClick={() => attack('village', v.id)}>
              <SwordIcon size={18} /> {v.ownerId ? 'Conquistar' : 'Tomar aldea'}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (selected.kind === 'city') {
    const c = map.cities.find((x) => x.playerId === selected.id);
    if (!c) return null;
    const coming = incomingTo('city', c.playerId);
    const burning = c.burningUntil !== null && c.burningUntil > now;
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">{c.isOwn ? 'Tu ciudad' : c.name}</h3>
        <div className={w.facts}>
          <span>Casilla <b>{c.x}:{c.y}</b></span>
          <span>Castillo <b>Nv. {c.castleLevel}</b></span>
          {!c.isOwn && <span>Distancia <b>{tileDistance(home, c).toFixed(1)}</b></span>}
          <span>Poder del reino <b>{fmt(c.power)}</b></span>
        </div>
        {burning && <p className={w.alert}>🔥 Saqueada hace poco: arde todavía.</p>}
        {siegeLine(siegeAt('city', c.playerId)) ??
          (coming.length > 0 && <p className={w.alert}>⚔ {coming.length === 1 ? 'Un ejército va' : `${coming.length} ejércitos van`} hacia aquí.</p>)}
        {c.isOwn ? (
          <p className={w.dim}>Desde aquí salen tus marchas.</p>
        ) : c.protected ? (
          <p className={w.dim}>Bajo protección de principiante (Castillo por debajo de 5): no se puede atacar.</p>
        ) : (
          <p className={w.dim}>Su defensa es secreta: todavía no hay espionaje. Si ganas, te llevas una parte de lo que no protege su Almacén.</p>
        )}
        <div className={w.actions}>
          <button className="btn btn-secondary" onClick={() => enter(selected)}>
            {coming.some((m) => m.mission === 'attack' && m.arriveAt <= now + 60_000) ? '⚔ Ver en vivo' : 'Entrar'}
          </button>
          {!c.isOwn && !c.protected && (
            <button className="btn btn-green" onClick={() => attack('city', c.playerId)}>
              <SwordIcon size={18} /> Atacar
            </button>
          )}
          {!c.isOwn && (
            <button className="btn btn-secondary" onClick={() => attack('city', c.playerId, 'support')}>
              🛡 Reforzar
            </button>
          )}
        </div>
      </div>
    );
  }

  if (selected.kind === 'battle') {
    const b = map.battles.find((x) => x.id === selected.id);
    if (!b) return null;
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">Batalla</h3>
        <p className={w.dim}>
          {b.attackerWon ? `${b.attackerName} venció a ${b.defenderName}` : `${b.defenderName} resistió el ataque de ${b.attackerName}`} hace{' '}
          {fmtDuration(Math.max(0, now - b.at))} en la casilla {b.x}:{b.y}
          {b.kind === 'march' ? ' (en campo abierto).' : '.'}
        </p>
        <div className={w.actions}>
          <button className="btn btn-secondary" onClick={() => enter(selected)}>
            ⚔ Ver la batalla
          </button>
        </div>
      </div>
    );
  }

  const m = map.marches.find((x) => x.id === selected.id);
  if (!m) {
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">Ejército</h3>
        <p className={w.dim}>Ese ejército ya no está en camino.</p>
      </div>
    );
  }
  const back = m.state === 'returning';
  const end = back ? m.returnAt : m.arriveAt;
  const ambushers = incomingTo('march', m.id);
  const canAmbush = !m.isOwn && !m.protected && m.targetKind !== 'march';
  return (
    <div className={`panel ${w.card}`}>
      <h3 className="title">{m.isOwn ? 'Tu ejército' : `Ejército de ${m.ownerName}`}</h3>
      <div className={w.facts}>
        <span>Tropas <b>{m.isOwn ? '' : '~'}{fmt(m.size)}</b></span>
        <span>{back ? 'Vuelve en' : 'Llega en'} <b>{fmtDuration(Math.max(0, end - now))}</b></span>
      </div>
      <p className={w.dim}>
        {m.targetKind === 'march' ? `Va a emboscar a ${m.targetName}.` : back ? `Vuelve de ${m.targetName}${m.carrying ? ' con carros de botín' : ''}.` : `Marcha hacia ${m.targetName}.`}
        {' '}Composición: {mixText(m)}.
      </p>
      {m.againstMe && <p className={w.alert}>⚠ Viene a por ti.</p>}
      {ambushers.length > 0 && <p className={w.alert}>⚔ Alguien va a emboscarlo.</p>}
      {!m.isOwn && m.protected && <p className={w.dim}>Su dueño está bajo protección de principiante: no se le puede emboscar.</p>}
      <div className={w.actions}>
        <button className="btn btn-secondary" onClick={() => enter(selected)}>
          {ambushers.length ? '⚔ Ver en vivo' : 'Seguir de cerca'}
        </button>
        {canAmbush && (
          <button className="btn btn-green" onClick={() => attack('march', m.id)}>
            <SwordIcon size={18} /> Emboscar
          </button>
        )}
      </div>
    </div>
  );
}

/** Para el panel de ataque: objetivo actual desde el mapa guardado. */
export function useTarget(kind: 'camp' | 'city' | 'march' | 'village', id: string) {
  const map = useGame((st) => st.map);
  return useMemo(() => {
    if (!map) return null;
    const home = ownTile(map);
    if (kind === 'camp') {
      const camp = map.camps.find((c) => c.id === id);
      return camp ? { name: `${camp.name} (Nv. ${camp.level})`, distance: tileDistance(home, camp), camp, city: null, march: null, village: null, home } : null;
    }
    if (kind === 'village') {
      const village = map.villages?.find((v) => v.id === id);
      return village ? { name: `${village.name} (Nv. ${village.level})`, distance: tileDistance(home, village), camp: null, city: null, march: null, village, home } : null;
    }
    if (kind === 'march') {
      const march = map.marches.find((m) => m.id === id);
      return march ? { name: `ejército de ${march.ownerName}`, distance: 0, camp: null, city: null, march, village: null, home } : null;
    }
    const city = map.cities.find((c) => c.playerId === id);
    return city ? { name: city.name, distance: tileDistance(home, city), camp: null, city, march: null, village: null, home } : null;
  }, [map, kind, id]);
}
