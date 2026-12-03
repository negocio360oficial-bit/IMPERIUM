import { questById, type BuildingType } from '@imperium/shared';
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

  sendChat(channel: 'world' | 'alliance', text: string): Promise<Result> {
    return this.transport.sendChat(channel, text);
  }
}

export const gameClient = new GameClient();
export type { Result };
