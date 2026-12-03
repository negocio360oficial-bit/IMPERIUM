import type { BuildingType, Resources } from '@imperium/shared';

export type Result = { ok: true; gained?: Partial<Resources> } | { ok: false; code: string; message: string };

/** Canal de comunicación con el servidor autoritativo (Edge Function o Node). */
export interface GameTransport {
  start(): void;
  stop(): void;
  upgrade(building: BuildingType): Promise<Result>;
  /** Recolecta lo producido por un edificio (o por todos). */
  collect(building?: BuildingType): Promise<Result>;
  claimQuest(questId: string): Promise<Result>;
  sendChat(channel: 'world' | 'alliance', text: string): Promise<Result>;
}
