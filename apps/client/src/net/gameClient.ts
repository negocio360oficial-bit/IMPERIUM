import type { BuildingType } from '@imperium/shared';
import { config } from '../config';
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
      return await this.transport.upgrade(building);
    } finally {
      useGame.getState().setPending(building, false);
    }
  }

  sendChat(channel: 'world' | 'alliance', text: string): Promise<Result> {
    return this.transport.sendChat(channel, text);
  }
}

export const gameClient = new GameClient();
export type { Result };
