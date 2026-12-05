import type { IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ClientMessageSchema,
  MAX_MESSAGE_BYTES,
  type ChatMessageDTO,
  type ServerMessage,
} from '@imperium/shared';
import type { AuthVerifier } from '../auth/types.js';
import type { Config } from '../config.js';
import { ChatService } from '../chat/chatService.js';
import { GameError, type GameService } from '../game/gameService.js';
import { toEventDTO, toKingdomDTO } from '../game/rules.js';
import { logger } from '../logger.js';
import type { GameRepository } from '../persistence/repository.js';
import { WORLD_NAME } from '../world/worldData.js';
import { TokenBucket } from './rateLimit.js';

/**
 * Pasarela WebSocket: autenticación, validación de mensajes, límites de
 * frecuencia y enrutado hacia los servicios de juego y chat.
 */

const HELLO_TIMEOUT_MS = 10_000;
const MAX_INVALID = 5;

interface Conn {
  ws: WebSocket;
  userId: string | null;
  bucket: TokenBucket;
  invalid: number;
}

export class Gateway {
  readonly wss: WebSocketServer;
  private byUser = new Map<string, Set<Conn>>();
  game!: GameService;
  chat!: ChatService;

  constructor(
    private readonly config: Config,
    private readonly auth: AuthVerifier,
    private readonly repo: GameRepository,
  ) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_MESSAGE_BYTES,
    });
    this.wss.on('connection', (ws) => this.onConnection(ws));
  }

  /** Comprueba el Origin antes de aceptar el upgrade (mitiga CSWSH). */
  originAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return !this.config.production;
    return this.config.corsOrigins.includes(origin);
  }

  send(userId: string, msg: ServerMessage) {
    const conns = this.byUser.get(userId);
    if (!conns) return;
    const data = JSON.stringify(msg);
    for (const c of conns) if (c.ws.readyState === WebSocket.OPEN) c.ws.send(data);
  }

  broadcastChat(msg: ChatMessageDTO, allianceId: string | null) {
    const data = JSON.stringify({ type: 'chat', message: msg } satisfies ServerMessage);
    for (const p of this.game.onlinePlayers()) {
      if (msg.channel === 'alliance' && p.allianceId !== allianceId) continue;
      for (const c of this.byUser.get(p.id) ?? []) if (c.ws.readyState === WebSocket.OPEN) c.ws.send(data);
    }
  }

  private raw(c: Conn, msg: ServerMessage) {
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg));
  }

  private onConnection(ws: WebSocket) {
    const c: Conn = { ws, userId: null, bucket: new TokenBucket(20, 10), invalid: 0 };
    const helloTimer = setTimeout(() => ws.close(4001, 'hello timeout'), HELLO_TIMEOUT_MS);

    ws.on('message', (data, isBinary) => {
      if (isBinary || !c.bucket.take()) {
        this.raw(c, { type: 'error', code: 'RATE_LIMITED', message: 'Demasiadas solicitudes.' });
        return;
      }
      void this.onMessage(c, data.toString(), helloTimer);
    });
    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (c.userId) {
        this.byUser.get(c.userId)?.delete(c);
        if (this.byUser.get(c.userId)?.size === 0) this.byUser.delete(c.userId);
        this.game.detach(c.userId);
      }
    });
    ws.on('error', (err) => logger.warn('ws error', { err: String(err) }));
  }

  private async onMessage(c: Conn, text: string, helloTimer: NodeJS.Timeout) {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return this.invalid(c);
    }
    const parsed = ClientMessageSchema.safeParse(json);
    if (!parsed.success) return this.invalid(c);
    const msg = parsed.data;

    if (!c.userId) {
      if (msg.type !== 'hello') return this.invalid(c);
      clearTimeout(helloTimer);
      return this.handleHello(c, msg.token);
    }

    try {
      switch (msg.type) {
        case 'hello':
          return this.invalid(c);
        case 'ping':
          return this.raw(c, { type: 'pong', t: msg.t, serverTime: Date.now() });
        case 'sync':
          await this.game.sync(c.userId);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        case 'city.upgrade':
          await this.game.upgrade(c.userId, msg.reqId, msg.building);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        case 'city.collect': {
          const gained = await this.game.collect(c.userId, msg.reqId, msg.building);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true, gained });
        }
        case 'quest.claim': {
          const gained = await this.game.claimQuest(c.userId, msg.reqId, msg.questId);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true, gained });
        }
        case 'city.research': {
          await this.game.research(c.userId, msg.reqId, msg.tech);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
        case 'city.train': {
          await this.game.train(c.userId, msg.reqId, msg.unit, msg.count);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
        case 'city.craft': {
          await this.game.craft(c.userId, msg.reqId, msg.tool, msg.count);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
        case 'village.collect': {
          const gained = await this.game.collectVillages(c.userId, msg.reqId);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true, gained });
        }
        case 'army.march': {
          await this.game.march(c.userId, msg.reqId, { kind: msg.targetKind, id: msg.targetId }, msg.troops, msg.mission ?? 'attack', msg.tools ?? null);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
        case 'army.speedup': {
          await this.game.speedup(c.userId, msg.reqId, msg.marchId, msg.mode);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
        case 'world.map': {
          this.raw(c, { type: 'map', map: await this.game.map(c.userId) });
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
        case 'reports.list': {
          this.raw(c, { type: 'reports', reports: await this.game.reports(c.userId) });
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
        case 'chat.send': {
          const s = this.game.getSession(c.userId);
          if (!s) throw new GameError('NO_SESSION', 'Sesión no iniciada.');
          await this.chat.send({ id: s.player.id, name: s.player.name, allianceId: s.player.allianceId }, msg.channel, msg.text);
          return this.raw(c, { type: 'result', reqId: msg.reqId, ok: true });
        }
      }
    } catch (e) {
      const reqId = 'reqId' in msg ? msg.reqId : '';
      if (e instanceof GameError) {
        return this.raw(c, { type: 'result', reqId, ok: false, code: e.code, message: e.message });
      }
      logger.error('error procesando mensaje', { type: msg.type, err: String(e) });
      this.raw(c, { type: 'result', reqId, ok: false, code: 'INTERNAL', message: 'Error interno del servidor.' });
    }
  }

  private async handleHello(c: Conn, token: string) {
    try {
      const identity = await this.auth.verify(token);
      const session = await this.game.attach(identity.userId, identity.suggestedName);
      c.userId = identity.userId;
      if (!this.byUser.has(c.userId)) this.byUser.set(c.userId, new Set());
      this.byUser.get(c.userId)!.add(c);

      const now = Date.now();
      const [kingdoms, events, chat] = await Promise.all([
        this.repo.listKingdoms(),
        this.repo.listActiveEvents(now),
        this.chat.history(session.player.allianceId),
      ]);
      this.raw(c, {
        type: 'welcome',
        serverTime: now,
        player: this.game.playerDTO(session),
        city: this.game.cityDTO(session),
        world: {
          name: WORLD_NAME,
          gameSpeed: this.config.gameSpeed,
          kingdoms: kingdoms.map((k) => toKingdomDTO(k, session.player.id)),
        },
        map: await this.game.map(session.player.id),
        events: events.map(toEventDTO),
        chat,
      });
    } catch (e) {
      logger.warn('hello rechazado', { err: String(e) });
      this.raw(c, { type: 'error', code: 'AUTH', message: 'No se pudo validar la sesión.' });
      c.ws.close(4003, 'auth');
    }
  }

  private invalid(c: Conn) {
    c.invalid++;
    this.raw(c, { type: 'error', code: 'BAD_MESSAGE', message: 'Mensaje no válido.' });
    if (c.invalid >= MAX_INVALID) c.ws.close(4002, 'too many invalid messages');
  }
}
