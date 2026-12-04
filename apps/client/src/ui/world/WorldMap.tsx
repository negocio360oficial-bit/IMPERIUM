import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  MARCH_SLOTS,
  campDefense,
  campLoot,
  tileDistance,
  type CampDTO,
  type MapCityDTO,
  type MapDTO,
  type MarchDTO,
} from '@imperium/shared';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { drawRealm } from '../hud/Minimap';
import { MENU } from '../hud/SideMenu';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { CloseIcon, ScrollIcon, SwordIcon } from '../icons';
import { MarchList } from './MarchList';
import w from './world.module.css';

export type Selection = { kind: 'camp'; camp: CampDTO } | { kind: 'city'; city: MapCityDTO } | null;

function ownTile(map: MapDTO) {
  const c = map.cities.find((x) => x.isOwn);
  return c ? { x: c.x, y: c.y } : { x: map.size / 2, y: map.size / 2 };
}

/** Dibuja el mapa: reinos de fondo, rejilla, campamentos, ciudades y marchas. */
function drawWorld(
  g: CanvasRenderingContext2D,
  size: number,
  map: MapDTO,
  kingdoms: Parameters<typeof drawRealm>[3],
  marches: MarchDTO[],
  now: number,
  selected: Selection,
) {
  drawRealm(g, size, size, kingdoms);
  const cell = size / map.size;
  const at = (t: { x: number; y: number }) => ({ x: (t.x + 0.5) * cell, y: (t.y + 0.5) * cell });

  // Rejilla de casillas.
  g.strokeStyle = 'rgba(20,12,4,0.16)';
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i <= map.size; i += 4) {
    g.moveTo(i * cell, 0);
    g.lineTo(i * cell, size);
    g.moveTo(0, i * cell);
    g.lineTo(size, i * cell);
  }
  g.stroke();

  // Marchas: línea discontinua y punto que avanza.
  const home = at(ownTile(map));
  for (const m of marches) {
    const target = at({ x: m.targetX, y: m.targetY });
    const back = m.state === 'returning';
    const t0 = back ? m.arriveAt : m.departAt;
    const t1 = back ? m.returnAt : m.arriveAt;
    const p = Math.min(1, Math.max(0, (now - t0) / Math.max(1, t1 - t0)));
    const from = back ? target : home;
    const to = back ? home : target;
    g.setLineDash([5, 5]);
    g.strokeStyle = back ? 'rgba(140,200,255,0.9)' : 'rgba(255,214,120,0.95)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(from.x + (to.x - from.x) * p, from.y + (to.y - from.y) * p, Math.max(3.5, cell * 0.35), 0, Math.PI * 2);
    g.fillStyle = back ? '#8cc8ff' : '#ffd678';
    g.strokeStyle = '#1b1006';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
  }

  // Campamentos: tienda con su nivel.
  const r = Math.max(6, cell * 0.62);
  for (const c of map.camps) {
    const p = at(c);
    const looted = c.respawnAt !== null && c.respawnAt > now;
    g.beginPath();
    g.moveTo(p.x, p.y - r);
    g.lineTo(p.x + r, p.y + r * 0.75);
    g.lineTo(p.x - r, p.y + r * 0.75);
    g.closePath();
    g.fillStyle = looted ? '#6f6a63' : '#8a2c1c';
    g.strokeStyle = '#1b1006';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
    g.font = `700 ${Math.max(9, r * 0.95)}px Cinzel, serif`;
    g.textAlign = 'center';
    g.fillStyle = '#ffe9c2';
    g.fillText(String(c.level), p.x, p.y + r * 0.6);
  }

  // Ciudades de jugadores: castillo con el color del reino.
  const s = Math.max(7, cell * 0.75);
  for (const c of map.cities) {
    const p = at(c);
    g.fillStyle = c.color;
    g.strokeStyle = c.isOwn ? '#ffe27a' : '#1b1006';
    g.lineWidth = c.isOwn ? 2.5 : 1.5;
    g.beginPath();
    g.rect(p.x - s, p.y - s * 0.6, s * 2, s * 1.4);
    // Almenas.
    for (let i = -1; i <= 1; i++) g.rect(p.x + i * s * 0.7 - s * 0.25, p.y - s, s * 0.5, s * 0.45);
    g.fill();
    g.stroke();
    if (c.protected) {
      g.beginPath();
      g.arc(p.x, p.y, s * 1.6, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(140,200,255,0.8)';
      g.lineWidth = 1.5;
      g.stroke();
    }
  }

  if (selected) {
    const p = at(selected.kind === 'camp' ? selected.camp : selected.city);
    g.beginPath();
    g.arc(p.x, p.y, Math.max(12, cell * 1.3), 0, Math.PI * 2);
    g.strokeStyle = '#ffe27a';
    g.lineWidth = 2.5;
    g.stroke();
  }
}

export function WorldMapScreen() {
  const map = useGame((st) => st.map);
  const world = useGame((st) => st.world);
  const city = useGame((st) => st.city);
  const setScreen = useGame((st) => st.setScreen);
  const now = useServerNow(500);
  const ref = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<Selection>(null);

  // Al abrir el mapa y tras cada batalla se pide el estado actual (campamentos saqueados, ciudades nuevas).
  const warSeq = useGame((st) => st.warSeq);
  useEffect(() => {
    void gameClient.loadMap();
  }, [warSeq]);

  // Mantiene la selección al día cuando llega un mapa nuevo.
  useEffect(() => {
    if (!map || !selected) return;
    if (selected.kind === 'camp') {
      const c = map.camps.find((x) => x.id === selected.camp.id);
      if (c && c !== selected.camp) setSelected({ kind: 'camp', camp: c });
    }
  }, [map, selected]);

  const marches = city?.marches ?? [];
  useEffect(() => {
    const c = ref.current;
    if (!c || !map || !world) return;
    const size = c.clientWidth;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(size * dpr)) {
      c.width = Math.round(size * dpr);
      c.height = Math.round(size * dpr);
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWorld(g, size, map, world.kingdoms, marches, now, selected);
  }, [map, world, marches, now, selected]);

  if (!map || !world || !city) {
    return (
      <div className={w.screen}>
        <p className={w.loading}>Cargando el mapa…</p>
      </div>
    );
  }

  function pick(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const cell = rect.width / map!.size;
    const tx = (e.clientX - rect.left) / cell - 0.5;
    const ty = (e.clientY - rect.top) / cell - 0.5;
    let best: Selection = null;
    let bd = 1.6;
    for (const c of map!.cities) {
      const d = Math.hypot(c.x - tx, c.y - ty);
      if (d < bd) (bd = d), (best = { kind: 'city', city: c });
    }
    for (const c of map!.camps) {
      const d = Math.hypot(c.x - tx, c.y - ty);
      if (d < bd) (bd = d), (best = { kind: 'camp', camp: c });
    }
    setSelected(best);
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
          <canvas ref={ref} className={w.canvas} onPointerDown={pick} aria-label="Mapa del mundo: toca un campamento o una ciudad" />
          <aside className={w.side}>
            <TargetCard selected={selected} map={map} now={now} />
            <div className={`panel ${w.card}`}>
              <h3 className="title">
                Marchas {marches.length}/{MARCH_SLOTS}
              </h3>
              <MarchList />
            </div>
            <div className={`panel ${w.card} ${w.legend}`}>
              <span><i className={w.camp} /> Campamento (nivel)</span>
              <span><i className={w.looted} /> Saqueado</span>
              <span><i className={w.castle} /> Ciudad</span>
              <span><i className={w.shield} /> Protegida (Castillo &lt; 5)</span>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function TargetCard({ selected, map, now }: { selected: Selection; map: MapDTO; now: number }) {
  const open = () =>
    selected &&
    useGame.getState().openPanel({
      kind: 'attack',
      targetKind: selected.kind,
      targetId: selected.kind === 'camp' ? selected.camp.id : selected.city.playerId,
    });
  const home = ownTile(map);
  if (!selected) {
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">Elige un objetivo</h3>
        <p className={w.dim}>
          Toca un campamento de bandidos (tienda roja) para saquearlo o la ciudad de otro jugador. Todo el combate se resuelve en el servidor
          cuando llegan tus tropas.
        </p>
      </div>
    );
  }
  if (selected.kind === 'camp') {
    const c = selected.camp;
    const looted = c.respawnAt !== null && c.respawnAt > now;
    const loot = campLoot(c.level);
    return (
      <div className={`panel ${w.card}`}>
        <h3 className="title">{c.name}</h3>
        <div className={w.facts}>
          <span>Nivel <b>{c.level}</b></span>
          <span>Casilla <b>{c.x}:{c.y}</b></span>
          <span>Distancia <b>{tileDistance(home, c).toFixed(1)}</b></span>
          <span>Defensa <b>{fmt(campDefense(c.level))}</b></span>
        </div>
        {looted ? (
          <p className={w.dim}>Saqueado. Vuelve a estar ocupado en {fmtDuration(c.respawnAt! - now)}; si llegas antes, no habrá botín.</p>
        ) : (
          <p className={w.dim}>Botín máximo: {fmt(loot.wood ?? 0)} de madera, piedra y comida, {fmt(loot.iron ?? 0)} de hierro y {fmt(loot.gold ?? 0)} de oro (según lo que puedan cargar tus tropas).</p>
        )}
        <button className="btn btn-green" onClick={open}>
          <SwordIcon size={18} /> Atacar
        </button>
      </div>
    );
  }
  const c = selected.city;
  return (
    <div className={`panel ${w.card}`}>
      <h3 className="title">{c.isOwn ? 'Tu ciudad' : c.name}</h3>
      <div className={w.facts}>
        <span>Casilla <b>{c.x}:{c.y}</b></span>
        {!c.isOwn && <span>Distancia <b>{tileDistance(home, c).toFixed(1)}</b></span>}
        <span>Poder del reino <b>{fmt(c.power)}</b></span>
      </div>
      {c.isOwn ? (
        <p className={w.dim}>Desde aquí salen tus marchas.</p>
      ) : c.protected ? (
        <p className={w.dim}>Bajo protección de principiante (Castillo por debajo de 5): no se puede atacar.</p>
      ) : (
        <>
          <p className={w.dim}>Su defensa es desconocida: todavía no hay espionaje. Si ganas, te llevas una parte de lo que no protege su Almacén.</p>
          <button className="btn btn-green" onClick={open}>
            <SwordIcon size={18} /> Atacar
          </button>
        </>
      )}
    </div>
  );
}

/** Para el panel de ataque: objetivo actual desde el mapa guardado. */
export function useTarget(kind: 'camp' | 'city', id: string) {
  const map = useGame((st) => st.map);
  return useMemo(() => {
    if (!map) return null;
    const home = ownTile(map);
    if (kind === 'camp') {
      const camp = map.camps.find((c) => c.id === id);
      return camp ? { name: `${camp.name} (Nv. ${camp.level})`, distance: tileDistance(home, camp), camp, city: null } : null;
    }
    const city = map.cities.find((c) => c.playerId === id);
    return city ? { name: city.name, distance: tileDistance(home, city), camp: null, city } : null;
  }, [map, kind, id]);
}
