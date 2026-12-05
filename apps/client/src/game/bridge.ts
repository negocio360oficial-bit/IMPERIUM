import type { BuildingType, CityDTO, Resources } from '@imperium/shared';

/**
 * Canal tipado de eventos entre React (HUD) y Phaser (escena de ciudad).
 * Evita que la escena dependa del store y que React dependa de Phaser.
 */
export interface ToScene {
  city: { city: CityDTO; clockOffset: number; gameSpeed: number };
  /** Recolección confirmada: muestra las cantidades sobre los edificios. */
  collected: { gained: Partial<Resources> };
  dayNight: boolean;
  focus: BuildingType;
  labels: boolean;
  zoom: number;
}
export interface FromScene {
  ready: void;
  select: BuildingType;
  collect: BuildingType;
  progress: number;
  view: { x: number; y: number; w: number; h: number };
}

type Handler<T> = (payload: T) => void;

export class Channel<E> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();
  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(fn as Handler<never>);
    return () => this.handlers.get(type)?.delete(fn as Handler<never>);
  }
  emit<K extends keyof E>(type: K, payload: E[K]) {
    this.handlers.get(type)?.forEach((fn) => (fn as Handler<E[K]>)(payload));
  }
}

export const toScene = new Channel<ToScene>();
export const fromScene = new Channel<FromScene>();

// ── Mapa del mundo ─────────────────────────────────────────────────────
export type WorldPick = { kind: 'camp' | 'city' | 'march' | 'battle' | 'village'; id: string } | null;

export interface ToWorld {
  map: import('@imperium/shared').MapDTO;
  clock: number;
  selected: WorldPick;
  focus: { x: number; y: number };
  /** Factor de zoom relativo (botones + / −). */
  zoom: number;
}
export interface FromWorld {
  progress: number;
  ready: void;
  pick: WorldPick;
}

export const toWorld = new Channel<ToWorld>();
export const fromWorld = new Channel<FromWorld>();
