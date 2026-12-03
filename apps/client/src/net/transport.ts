import type { BuildingType } from '@imperium/shared';

export type Result = { ok: true } | { ok: false; code: string; message: string };

/** Canal de comunicación con el servidor autoritativo (Edge Function o Node). */
export interface GameTransport {
  start(): void;
  stop(): void;
  upgrade(building: BuildingType): Promise<Result>;
  sendChat(channel: 'world' | 'alliance', text: string): Promise<Result>;
}
