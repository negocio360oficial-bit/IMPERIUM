import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  BUILDING_TYPES,
  type BuildingType,
  type ChatMessageDTO,
  type EdgeRequest,
  type EdgeResponse,
  type EdgeState,
  type MarchMission,
  type SpeedupMode,
  type TargetKind,
  type TechId,
  type TroopCounts,
  type UnitType,
  type ToolCounts,
  type ToolType,
} from '@imperium/shared';
import { notifyCompleted } from './completed';
import { supabase } from '../auth/session';
import { useGame } from '../state/gameStore';
import type { GameTransport, Result } from './transport';

/**
 * Transporte de producción: Supabase Edge Function `game` (lógica autoritativa)
 * + Supabase Realtime (chat en tiempo real, filtrado por RLS).
 *
 * Las obras se completan en el servidor de forma perezosa; el cliente pide una
 * sincronización cuando vence la obra más próxima y periódicamente.
 */

const PERIODIC_SYNC_MS = 60_000;

export class SupabaseTransport implements GameTransport {
  private stopped = true;
  private retry = 0;
  private syncTimer: number | null = null;
  private periodic: number | null = null;
  private channel: RealtimeChannel | null = null;
  private seenChat = new Set<string>();
  /** Se incrementa en cada start/stop: descarta respuestas de ciclos anteriores. */
  private gen = 0;

  start() {
    this.stopped = false;
    const gen = ++this.gen;
    void this.bootstrap(gen);
  }

  stop() {
    this.stopped = true;
    this.gen++;
    if (this.syncTimer) window.clearTimeout(this.syncTimer);
    if (this.periodic) window.clearInterval(this.periodic);
    if (this.channel) void supabase().removeChannel(this.channel);
    this.channel = null;
  }

  private async call(body: EdgeRequest): Promise<EdgeResponse> {
    const { data, error } = await supabase().functions.invoke<EdgeResponse>('game', { body });
    if (!error && data) return data;
    // Errores HTTP de la función: su cuerpo JSON trae código y mensaje.
    const ctx = (error as { context?: Response } | null)?.context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        return (await ctx.json()) as EdgeResponse;
      } catch {
        /* sin cuerpo */
      }
    }
    return { ok: false, code: 'OFFLINE', message: 'No se pudo contactar con el servidor de juego.' };
  }

  private async bootstrap(gen: number) {
    const store = useGame.getState();
    store.setStatus(this.retry === 0 ? 'connecting' : 'reconnecting');
    const res = await this.call({ action: 'bootstrap' });
    if (this.stopped || gen !== this.gen) return;
    if (!res.ok) {
      if (res.code === 'AUTH') {
        store.setStatus('auth_error', res.message);
        return;
      }
      this.retry++;
      const delay = Math.min(20_000, 800 * 2 ** Math.min(this.retry, 5));
      store.setStatus('reconnecting', `${res.message} Reintentando en ${Math.round(delay / 1000)} s…`);
      window.setTimeout(() => gen === this.gen && void this.bootstrap(gen), delay);
      return;
    }
    if (res.action !== 'bootstrap') return;
    this.retry = 0;
    res.chat.forEach((m) => this.seenChat.add(m.id));
    store.setWelcome(res);
    this.notifyCompleted(res.completed);
    this.scheduleSync();
    this.periodic = window.setInterval(() => void this.sync(), PERIODIC_SYNC_MS);
    this.subscribeChat();
  }

  private applyState(s: Partial<EdgeState>) {
    const store = useGame.getState();
    if (s.city && s.serverTime) store.setCity(s.city, s.serverTime);
    if (s.player) store.setPlayer(s.player);
    if (s.completed) this.notifyCompleted(s.completed);
    this.scheduleSync();
  }

  private notifyCompleted(list: EdgeState['completed']) {
    notifyCompleted(list);
  }

  /** Programa una sincronización justo cuando vence la próxima obra. */
  private scheduleSync() {
    if (this.syncTimer) window.clearTimeout(this.syncTimer);
    const { city, clockOffset } = useGame.getState();
    if (!city) return;
    const ends = [
      ...BUILDING_TYPES.map((t) => city.buildings[t].construction?.endsAt),
      city.researchJob?.endsAt,
      ...city.training.map((b) => b.endsAt),
      ...(city.crafting ?? []).map((b) => b.endsAt),
      ...city.marches.map((m) => (m.state === 'outbound' ? m.arriveAt : m.returnAt)),
      ...city.incoming.map((m) => m.arriveAt),
    ].filter((v): v is number => !!v);
    const now = Date.now() + clockOffset;
    // Batallas en curso (ejércitos que ya llegaron): se consulta cada 10 s hasta que terminen.
    const fighting = ends.some((t) => t <= now);
    const future = ends.filter((t) => t > now);
    if (future.length === 0 && !fighting) return;
    const next = Math.min(future.length ? Math.min(...future) - now : Infinity, fighting ? 10_000 : Infinity);
    this.syncTimer = window.setTimeout(() => void this.sync(), Math.max(300, next + 400));
  }

  private async sync() {
    if (this.stopped) return;
    const res = await this.call({ action: 'sync' });
    if (res.ok && res.action !== 'bootstrap' && res.action !== 'chat') {
      useGame.getState().setStatus('online');
      this.applyState(res);
    } else if (!res.ok && res.code === 'AUTH') {
      useGame.getState().setStatus('auth_error', res.message);
    } else if (!res.ok && res.code === 'OFFLINE') {
      useGame.getState().setStatus('reconnecting', 'Conexión inestable. Reintentando…');
      this.syncTimer = window.setTimeout(() => void this.sync(), 5000);
    }
  }

  private subscribeChat() {
    const sb = supabase();
    this.channel = sb
      .channel('imperium-chat')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
        const r = payload.new as Record<string, unknown>;
        const msg: ChatMessageDTO = {
          id: String(r.id),
          channel: r.channel as ChatMessageDTO['channel'],
          senderName: String(r.sender_name),
          senderKind: r.sender_kind as ChatMessageDTO['senderKind'],
          text: String(r.body),
          at: new Date(String(r.created_at)).getTime(),
        };
        this.pushChat(msg);
      })
      .subscribe();
  }

  private pushChat(m: ChatMessageDTO) {
    if (this.seenChat.has(m.id)) return;
    this.seenChat.add(m.id);
    useGame.getState().addChat(m);
  }

  upgrade(building: BuildingType): Promise<Result> {
    return this.act({ action: 'upgrade', reqId: crypto.randomUUID(), building });
  }

  collect(building?: BuildingType): Promise<Result> {
    return this.act({ action: 'collect', reqId: crypto.randomUUID(), ...(building ? { building } : {}) });
  }

  claimQuest(questId: string): Promise<Result> {
    return this.act({ action: 'claimQuest', reqId: crypto.randomUUID(), questId });
  }

  research(tech: TechId): Promise<Result> {
    return this.act({ action: 'research', reqId: crypto.randomUUID(), tech });
  }

  train(unit: UnitType, count: number): Promise<Result> {
    return this.act({ action: 'train', reqId: crypto.randomUUID(), unit, count });
  }

  march(targetKind: TargetKind, targetId: string, troops: TroopCounts, mission: MarchMission, tools?: Partial<ToolCounts>): Promise<Result> {
    return this.act({ action: 'march', reqId: crypto.randomUUID(), targetKind, targetId, troops, mission, tools });
  }

  craft(tool: ToolType, count: number): Promise<Result> {
    return this.act({ action: 'craft', reqId: crypto.randomUUID(), tool, count });
  }

  collectVillages(): Promise<Result> {
    return this.act({ action: 'collectVillages', reqId: crypto.randomUUID() });
  }

  speedup(marchId: string, mode: SpeedupMode): Promise<Result> {
    return this.act({ action: 'speedup', reqId: crypto.randomUUID(), marchId, mode });
  }

  loadMap(): Promise<Result> {
    return this.act({ action: 'map' });
  }

  loadReports(): Promise<Result> {
    return this.act({ action: 'reports' });
  }

  /** Acción que modifica la ciudad: aplica el estado devuelto (también en error). */
  private async act(body: Exclude<EdgeRequest, { action: 'bootstrap' | 'chat' }>): Promise<Result> {
    const res = await this.call(body);
    if (res.ok) {
      if (res.action === 'map') useGame.getState().setMap(res.map);
      if (res.action === 'reports') useGame.getState().setReports(res.reports);
      if (res.action !== 'bootstrap' && res.action !== 'chat') {
        this.applyState(res);
        return { ok: true, gained: 'gained' in res ? res.gained : undefined };
      }
      return { ok: true };
    }
    this.applyState(res);
    return { ok: false, code: res.code, message: res.message };
  }

  async sendChat(channel: 'world' | 'alliance', text: string): Promise<Result> {
    const res = await this.call({ action: 'chat', reqId: crypto.randomUUID(), channel, text });
    if (res.ok && res.action === 'chat') {
      this.pushChat(res.message);
      return { ok: true };
    }
    return res.ok ? { ok: true } : { ok: false, code: res.code, message: res.message };
  }
}
