import type { ToolCounts, ToolType, BuildingType, MarchMission, SpeedupMode, Resources, TargetKind, TechId, TroopCounts, UnitType } from '@imperium/shared';

export type Result = { ok: true; gained?: Partial<Resources> } | { ok: false; code: string; message: string };

/** Canal de comunicación con el servidor autoritativo (Edge Function o Node). */
export interface GameTransport {
  start(): void;
  stop(): void;
  upgrade(building: BuildingType): Promise<Result>;
  /** Recolecta lo producido por un edificio (o por todos). */
  collect(building?: BuildingType): Promise<Result>;
  claimQuest(questId: string): Promise<Result>;
  research(tech: TechId): Promise<Result>;
  train(unit: UnitType, count: number): Promise<Result>;
  march(targetKind: TargetKind, targetId: string, troops: TroopCounts, mission: MarchMission, tools?: Partial<ToolCounts>): Promise<Result>;
  craft(tool: ToolType, count: number): Promise<Result>;
  collectVillages(): Promise<Result>;
  speedup(marchId: string, mode: SpeedupMode): Promise<Result>;
  /** Pide el mapa del mundo; llega al estado (`map`). */
  loadMap(): Promise<Result>;
  /** Pide los informes de batalla; llegan al estado (`reports`). */
  loadReports(): Promise<Result>;
  sendChat(channel: 'world' | 'alliance', text: string): Promise<Result>;
}
