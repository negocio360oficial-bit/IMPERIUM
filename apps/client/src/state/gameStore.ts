import { create } from 'zustand';
import type {
  BuildingType,
  ChatMessageDTO,
  CityDTO,
  GameEventDTO,
  PlayerDTO,
  ResourceKey,
  WorldDTO,
} from '@imperium/shared';

/**
 * Estado del cliente. Refleja el estado autoritativo recibido del servidor;
 * las acciones de juego se envían por GameClient y el resultado llega aquí.
 */

export type ConnStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'auth_error' | 'offline';

export type Screen =
  | 'city'
  | 'map'
  | 'alliance'
  | 'trade'
  | 'quests'
  | 'research'
  | 'army'
  | 'inventory'
  | 'shop'
  | 'messages';

export type Panel =
  | { kind: 'building'; type: BuildingType }
  | { kind: 'build' }
  | { kind: 'upgrade' }
  | { kind: 'events'; id?: string }
  | { kind: 'settings' }
  | { kind: 'notifications' }
  | { kind: 'resource'; key: ResourceKey | 'gems' }
  | { kind: 'profile' }
  | { kind: 'quests' }
  | { kind: 'research' }
  | { kind: 'army' }
  | null;

export interface Notice {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
  at: number;
}

interface GameState {
  status: ConnStatus;
  statusMessage: string | null;
  player: PlayerDTO | null;
  city: CityDTO | null;
  /** Instante local en que se recibió `city` (para interpolar recursos). */
  cityReceivedAt: number;
  clockOffset: number;
  world: WorldDTO | null;
  events: GameEventDTO[];
  chat: ChatMessageDTO[];
  screen: Screen;
  panel: Panel;
  notifications: Notice[];
  unread: number;
  toasts: Notice[];
  pending: Partial<Record<BuildingType, boolean>>;
  showLabels: boolean;
  /** Ciclo visual de día y noche (preferencia local). */
  dayNight: boolean;
  sceneReady: boolean;
  sceneProgress: number;

  setStatus(s: ConnStatus, msg?: string | null): void;
  setWelcome(d: { player: PlayerDTO; city: CityDTO; world: WorldDTO; events: GameEventDTO[]; chat: ChatMessageDTO[]; serverTime: number }): void;
  setCity(city: CityDTO, serverTime: number): void;
  setPlayer(p: PlayerDTO): void;
  addChat(m: ChatMessageDTO): void;
  setScreen(s: Screen): void;
  openPanel(p: Panel): void;
  notify(text: string, tone?: Notice['tone'], toast?: boolean): void;
  dismissToast(id: number): void;
  markRead(): void;
  setPending(t: BuildingType, v: boolean): void;
  setShowLabels(v: boolean): void;
  setDayNight(v: boolean): void;
  setSceneProgress(p: number, ready?: boolean): void;
  reset(): void;
}

let noticeSeq = 1;

function readPref(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}
function writePref(key: string, v: boolean) {
  try {
    localStorage.setItem(key, v ? '1' : '0');
  } catch {
    /* sin almacenamiento */
  }
}

const initial = {
  status: 'idle' as ConnStatus,
  statusMessage: null,
  player: null,
  city: null,
  cityReceivedAt: 0,
  clockOffset: 0,
  world: null,
  events: [],
  chat: [],
  screen: 'city' as Screen,
  panel: null as Panel,
  notifications: [],
  unread: 0,
  toasts: [],
  pending: {},
  showLabels: true,
  dayNight: readPref('imperium.dayNight', true),
  sceneReady: false,
  sceneProgress: 0,
};

export const useGame = create<GameState>((set) => ({
  ...initial,
  setStatus: (status, statusMessage = null) => set({ status, statusMessage }),
  setWelcome: (d) =>
    set({
      player: d.player,
      city: d.city,
      cityReceivedAt: Date.now(),
      clockOffset: d.serverTime - Date.now(),
      world: d.world,
      events: d.events,
      chat: d.chat,
      status: 'online',
      statusMessage: null,
    }),
  setCity: (city, serverTime) => set({ city, cityReceivedAt: Date.now(), clockOffset: serverTime - Date.now() }),
  setPlayer: (player) => set({ player }),
  addChat: (m) => set((s) => ({ chat: [...s.chat.slice(-199), m] })),
  setScreen: (screen) => set({ screen, panel: null }),
  openPanel: (panel) => set({ panel }),
  notify: (text, tone = 'info', toast = true) =>
    set((s) => {
      const n: Notice = { id: noticeSeq++, text, tone, at: Date.now() };
      return {
        notifications: [n, ...s.notifications].slice(0, 50),
        unread: s.unread + 1,
        toasts: toast ? [...s.toasts, n].slice(-4) : s.toasts,
      };
    }),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  markRead: () => set({ unread: 0 }),
  setPending: (t, v) => set((s) => ({ pending: { ...s.pending, [t]: v } })),
  setShowLabels: (showLabels) => set({ showLabels }),
  setDayNight: (dayNight) => {
    writePref('imperium.dayNight', dayNight);
    set({ dayNight });
  },
  setSceneProgress: (sceneProgress, ready) => set((s) => ({ sceneProgress, sceneReady: ready ?? s.sceneReady })),
  reset: () => set({ ...initial }),
}));
