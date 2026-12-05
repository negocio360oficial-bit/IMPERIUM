import { TECHS, TOOLS, UNITS, questById, totalTroops, type BuildingType, type MarchMission, type SpeedupMode, type TargetKind, type TechId, type ToolCounts, type ToolType, type TroopCounts, type UnitType } from '@imperium/shared';
import { audio } from '../audio/audio';
import { config } from '../config';
import { toScene } from '../game/bridge';
import { useGame } from '../state/gameStore';
import { SupabaseTransport } from './supabaseTransport';
import type { GameTransport, Result } from './transport';
import { WsTransport } from './wsTransport';

/**
 * Fachada única que usa la interfaz para hablar con el servidor de juego.
 * Elige el transporte según VITE_BACKEND.
 */
class GameClient {
  private transport: GameTransport = config.backend === 'node' ? new WsTransport() : new SupabaseTransport();

  start() {
    this.transport.start();
  }
  stop() {
    this.transport.stop();
  }

  async upgrade(building: BuildingType): Promise<Result> {
    const store = useGame.getState();
    store.setPending(building, true);
    try {
      const r = await this.transport.upgrade(building);
      audio.play(r.ok ? 'build' : 'error');
      return r;
    } finally {
      useGame.getState().setPending(building, false);
    }
  }

  private collecting = false;

  /** Recolecta un edificio (o todos) y muestra las cantidades en la ciudad. */
  async collect(building?: BuildingType): Promise<Result> {
    if (this.collecting) return { ok: false, code: 'BUSY', message: 'Recolectando…' };
    this.collecting = true;
    try {
      const r = await this.transport.collect(building);
      if (r.ok) {
        audio.play('collect');
        if (r.gained) toScene.emit('collected', { gained: r.gained });
      } else {
        audio.play('error');
        useGame.getState().notify(r.message, 'error');
      }
      return r;
    } finally {
      this.collecting = false;
    }
  }

  async claimQuest(questId: string): Promise<Result> {
    const r = await this.transport.claimQuest(questId);
    if (r.ok) {
      audio.play('quest');
      const q = questById(questId);
      useGame.getState().notify(`Misión cumplida: ${q?.title ?? questId}. ¡Recompensa recibida!`, 'success');
    } else {
      audio.play('error');
      useGame.getState().notify(r.message, 'error');
    }
    return r;
  }

  private busy = false;

  /** Empieza a investigar una tecnología en la Academia. */
  async research(tech: TechId): Promise<Result> {
    return this.guarded(() => this.transport.research(tech), `Investigando ${TECHS[tech].name}.`);
  }

  /** Encola una tanda de tropas en el Cuartel. */
  async train(unit: UnitType, count: number): Promise<Result> {
    const u = UNITS[unit];
    return this.guarded(() => this.transport.train(unit, count), `Entrenando ${count} ${count === 1 ? u.name.toLowerCase() : u.plural.toLowerCase()}.`);
  }

  /** Envía tropas a un campamento o a otra ciudad. */
  async march(targetKind: TargetKind, targetId: string, troops: TroopCounts, targetName: string, mission: MarchMission = 'attack', tools?: Partial<ToolCounts>): Promise<Result> {
    const text = mission === 'support' ? `${totalTroops(troops)} tropas van a reforzar ${targetName}.` : `${totalTroops(troops)} tropas en marcha hacia ${targetName}.`;
    return this.guarded(() => this.transport.march(targetKind, targetId, troops, mission, tools), text);
  }

  /** Fabrica herramientas de asedio en el Taller. */
  async craft(tool: ToolType, count: number): Promise<Result> {
    return this.guarded(() => this.transport.craft(tool, count), `Fabricando ${count} × ${TOOLS[tool].name.toLowerCase()}.`);
  }

  /** Cobra el tributo acumulado de las aldeas propias. */
  async collectVillages(): Promise<Result> {
    const r = await this.guarded(() => this.transport.collectVillages(), 'Tributo de las aldeas cobrado.');
    if (r.ok) void this.loadMap();
    return r;
  }

  /** Acelera una marcha propia pagando gemas (lo valida y cobra el servidor). */
  async speedup(marchId: string, mode: SpeedupMode): Promise<Result> {
    const r = await this.guarded(() => this.transport.speedup(marchId, mode), mode === 'instant' ? 'Marcha forzada: llegan ya.' : 'Marcha acelerada.');
    if (r.ok) void this.loadMap();
    return r;
  }

  loadMap(): Promise<Result> {
    return this.transport.loadMap();
  }

  loadReports(): Promise<Result> {
    return this.transport.loadReports();
  }

  private async guarded(fn: () => Promise<Result>, okText: string): Promise<Result> {
    if (this.busy) return { ok: false, code: 'BUSY', message: 'Espera un momento…' };
    this.busy = true;
    try {
      const r = await fn();
      audio.play(r.ok ? 'build' : 'error');
      useGame.getState().notify(r.ok ? okText : r.message, r.ok ? 'info' : 'error');
      return r;
    } finally {
      this.busy = false;
    }
  }

  sendChat(channel: 'world' | 'alliance', text: string): Promise<Result> {
    return this.transport.sendChat(channel, text);
  }
}

export const gameClient = new GameClient();
export type { Result };

// Solo en desarrollo: acceso para las pruebas automáticas (nunca en producción).
if (import.meta.env.DEV) (globalThis as unknown as { __gc: typeof gameClient }).__gc = gameClient;
