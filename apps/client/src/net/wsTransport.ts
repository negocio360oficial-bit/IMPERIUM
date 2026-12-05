import {
  PROTOCOL_VERSION,
  type BuildingType,
  type MarchMission,
  type SpeedupMode,
  type TargetKind,
  type TechId,
  type TroopCounts,
  type UnitType,
  type ClientMessage,
  type ServerMessage,
  type ToolCounts,
  type ToolType,
} from '@imperium/shared';
import { getAccessToken } from '../auth/session';
import { config } from '../config';
import { useGame } from '../state/gameStore';

import { notifyCompleted } from './completed';
import type { GameTransport, Result } from './transport';

/**
 * Transporte WebSocket hacia el servidor Node (apps/server). Desarrollo local.
 *  - Autenticación con el token de sesión en el primer mensaje (`hello`).
 *  - Peticiones con `reqId` (UUID) y respuesta asociada; los reenvíos con el
 *    mismo reqId son idempotentes en el servidor.
 *  - Reconexión automática con espera exponencial.
 */

const REQUEST_TIMEOUT_MS = 10_000;

export class WsTransport implements GameTransport {
  private ws: WebSocket | null = null;
  private pending = new Map<string, { resolve: (r: Result) => void; timer: number }>();
  private retry = 0;
  private stopped = true;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  /** Se incrementa en cada start/stop: evita conexiones duplicadas (p. ej. StrictMode). */
  private gen = 0;

  start() {
    this.stopped = false;
    void this.connect(++this.gen);
  }

  stop() {
    this.stopped = true;
    this.gen++;
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    this.ws?.close(1000);
    this.ws = null;
    this.failAll('Desconectado.');
  }

  private async connect(gen: number) {
    const store = useGame.getState();
    store.setStatus(this.retry === 0 ? 'connecting' : 'reconnecting');
    const token = await getAccessToken();
    if (gen !== this.gen || this.stopped) return;
    if (!token) {
      store.setStatus('auth_error', 'Tu sesión ha caducado. Vuelve a entrar.');
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(config.wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'hello', token, protocol: PROTOCOL_VERSION } satisfies ClientMessage));
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      this.failAll('Conexión perdida.');
      if (this.stopped) return;
      if (ev.code === 4003) {
        useGame.getState().setStatus('auth_error', 'No se pudo validar tu sesión. Vuelve a entrar.');
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    this.retry++;
    const delay = Math.min(15_000, 600 * 2 ** Math.min(this.retry, 5)) * (0.8 + Math.random() * 0.4);
    useGame.getState().setStatus('reconnecting', `Reconectando en ${Math.round(delay / 1000)} s…`);
    const gen = this.gen;
    this.reconnectTimer = window.setTimeout(() => gen === this.gen && void this.connect(gen), delay);
  }

  private handle(msg: ServerMessage) {
    const store = useGame.getState();
    switch (msg.type) {
      case 'welcome':
        this.retry = 0;
        store.setWelcome(msg);
        this.pingTimer = window.setInterval(() => this.send({ type: 'ping', t: Date.now() }), 25_000);
        break;
      case 'city':
        store.setCity(msg.city, msg.serverTime);
        break;
      case 'player':
        store.setPlayer(msg.player);
        break;
      case 'chat':
        store.addChat(msg.message);
        break;
      case 'map':
        store.setMap(msg.map);
        break;
      case 'reports':
        store.setReports(msg.reports);
        break;
      case 'completed':
        notifyCompleted([msg.event]);
        break;
      case 'result': {
        const p = this.pending.get(msg.reqId);
        if (p) {
          window.clearTimeout(p.timer);
          this.pending.delete(msg.reqId);
          p.resolve(msg.ok ? { ok: true, gained: msg.gained } : { ok: false, code: msg.code, message: msg.message });
        }
        break;
      }
      case 'error':
        if (msg.code === 'AUTH') store.setStatus('auth_error', msg.message);
        else if (msg.code === 'RATE_LIMITED') store.notify(msg.message, 'error');
        break;
      case 'pong':
        break;
    }
  }

  private send(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private request(build: (reqId: string) => ClientMessage): Promise<Result> {
    const reqId = crypto.randomUUID();
    return new Promise((resolve) => {
      if (!this.send(build(reqId))) {
        resolve({ ok: false, code: 'OFFLINE', message: 'Sin conexión con el servidor.' });
        return;
      }
      const timer = window.setTimeout(() => {
        this.pending.delete(reqId);
        resolve({ ok: false, code: 'TIMEOUT', message: 'El servidor no respondió a tiempo.' });
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(reqId, { resolve, timer });
    });
  }

  private failAll(message: string) {
    for (const [id, p] of this.pending) {
      window.clearTimeout(p.timer);
      p.resolve({ ok: false, code: 'OFFLINE', message });
      this.pending.delete(id);
    }
  }

  // ── API pública ──────────────────────────────────────────────────────
  upgrade(building: BuildingType): Promise<Result> {
    return this.request((reqId) => ({ type: 'city.upgrade', reqId, building }));
  }

  collect(building?: BuildingType): Promise<Result> {
    return this.request((reqId) => ({ type: 'city.collect', reqId, ...(building ? { building } : {}) }));
  }

  claimQuest(questId: string): Promise<Result> {
    return this.request((reqId) => ({ type: 'quest.claim', reqId, questId }));
  }

  research(tech: TechId): Promise<Result> {
    return this.request((reqId) => ({ type: 'city.research', reqId, tech }));
  }

  train(unit: UnitType, count: number): Promise<Result> {
    return this.request((reqId) => ({ type: 'city.train', reqId, unit, count }));
  }

  march(targetKind: TargetKind, targetId: string, troops: TroopCounts, mission: MarchMission, tools?: Partial<ToolCounts>): Promise<Result> {
    return this.request((reqId) => ({ type: 'army.march', reqId, targetKind, targetId, troops, mission, tools }));
  }

  craft(tool: ToolType, count: number): Promise<Result> {
    return this.request((reqId) => ({ type: 'city.craft', reqId, tool, count }));
  }

  collectVillages(): Promise<Result> {
    return this.request((reqId) => ({ type: 'village.collect', reqId }));
  }

  speedup(marchId: string, mode: SpeedupMode): Promise<Result> {
    return this.request((reqId) => ({ type: 'army.speedup', reqId, marchId, mode }));
  }

  loadMap(): Promise<Result> {
    return this.request((reqId) => ({ type: 'world.map', reqId }));
  }

  loadReports(): Promise<Result> {
    return this.request((reqId) => ({ type: 'reports.list', reqId }));
  }

  sendChat(channel: 'world' | 'alliance', text: string): Promise<Result> {
    return this.request((reqId) => ({ type: 'chat.send', reqId, channel, text }));
  }
}

