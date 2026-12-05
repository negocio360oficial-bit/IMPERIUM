import {
  EdgeRequestSchema,
  MAX_CHAT_LENGTH,
  RegisterRequestSchema,
  usernameToEmail,
  type RegisterResponse,
  type CityState,
  type EdgeResponse,
  type EdgeState,
  type Resources,
} from '@imperium/shared';
import {
  DuplicateRequestError,
  InsufficientGemsError,
  VersionConflictError,
  type GameRepository,
  type PlayerRecord,
} from '../persistence/repository.js';
import {
  GameError,
  claimQuest,
  collect,
  completeDue,
  createPlayer,
  sanitizeChat,
  startUpgrade,
  toChatDTO,
  toCityDTO,
  toEventDTO,
  toKingdomDTO,
  toPlayerDTO,
  startResearch,
  startTraining,
  startCraft,
} from '../game/rules.js';
import { WORLD_NAME } from '../world/worldData.js';
import { buildMap, collectVillages, listReports, processWar, settleWorld, speedupMarch, startMarch, warView } from '../game/war.js';

/**
 * Lógica HTTP del servidor autoritativo sin estado (Supabase Edge Function).
 * Independiente del runtime: usa la API estándar Request/Response, por lo que
 * se prueba en Node con MemoryRepository y se despliega en Deno.
 *
 * Cada petición: autentica → carga ciudad → completa obras vencidas → ejecuta
 * la acción → confirma en BD (versionado optimista) → responde con el estado.
 */

export interface EdgeDeps {
  repo: GameRepository;
  /** Verifica el JWT de Supabase Auth y devuelve el usuario. */
  verify(token: string): Promise<{ userId: string; suggestedName: string | null }>;
  /**
   * Crea una cuenta de Supabase Auth ya confirmada (registro con usuario y
   * contraseña). Lanza AccountExistsError si el correo interno ya existe.
   */
  createAccount(email: string, password: string, username: string): Promise<void>;
  gameSpeed: number;
  starter: 'demo' | 'fresh';
  allowedOrigins: string[];
  now?: () => number;
}

const CHAT_WINDOW_MS = 15_000;
const CHAT_MAX_IN_WINDOW = 5;
const MAX_BODY = 4096;
const REGISTER_WINDOW_MS = 10 * 60_000;
const REGISTER_MAX_PER_IP = 5;

export class AccountExistsError extends Error {
  constructor() {
    super('account_exists');
  }
}

/** Límite de registros por IP (por instancia de la función; freno básico anti-spam). */
const registerHits = new Map<string, number[]>();
function registerAllowed(ip: string, t: number): boolean {
  const list = (registerHits.get(ip) ?? []).filter((x) => t - x < REGISTER_WINDOW_MS);
  if (list.length >= REGISTER_MAX_PER_IP) return false;
  list.push(t);
  registerHits.set(ip, list);
  if (registerHits.size > 5000) registerHits.clear();
  return true;
}

export async function handleGameRequest(req: Request, deps: EdgeDeps): Promise<Response> {
  const origin = req.headers.get('origin');
  const cors: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && deps.allowedOrigins.includes(origin)) cors['Access-Control-Allow-Origin'] = origin;
  const json = (status: number, body: EdgeResponse) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  const fail = (status: number, code: string, message: string, extra: Partial<EdgeState> = {}) =>
    json(status, { ok: false, code, message, ...extra });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return fail(405, 'METHOD', 'Método no permitido.');
  if (origin && !cors['Access-Control-Allow-Origin']) return fail(403, 'ORIGIN', 'Origen no permitido.');

  const raw = await req.text();
  if (raw.length > MAX_BODY) return fail(413, 'TOO_LARGE', 'Petición demasiado grande.');
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return fail(400, 'BAD_REQUEST', 'JSON inválido.');
  }
  const now = deps.now ?? Date.now;

  // ── Registro (única acción sin sesión) ─────────────────────────────
  if ((input as { action?: unknown } | null)?.action === 'register') {
    const reg = RegisterRequestSchema.safeParse(input);
    if (!reg.success) {
      return fail(400, 'BAD_REQUEST', 'Usuario: 3–16 letras, números o _. Contraseña: 8 caracteres o más.');
    }
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || 'unknown';
    if (!registerAllowed(ip, now())) return fail(429, 'RATE_LIMITED', 'Demasiados registros seguidos. Espera unos minutos.');
    const { username, password } = reg.data;
    try {
      if (await deps.repo.isNameTaken(username)) return fail(409, 'NAME_TAKEN', 'Ese nombre de usuario ya está en uso.');
      await deps.createAccount(usernameToEmail(username), password, username);
    } catch (e) {
      if (e instanceof AccountExistsError) return fail(409, 'NAME_TAKEN', 'Ese nombre de usuario ya está en uso.');
      console.error('[game] registro', e instanceof Error ? e.message : String(e));
      return fail(500, 'INTERNAL', 'No se pudo crear la cuenta.');
    }
    const ok: RegisterResponse = { ok: true, action: 'register' };
    return new Response(JSON.stringify(ok), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  let identity: { userId: string; suggestedName: string | null };
  try {
    identity = await deps.verify(token);
  } catch {
    return fail(401, 'AUTH', 'Sesión no válida. Vuelve a entrar.');
  }

  const parsed = EdgeRequestSchema.safeParse(input);
  if (!parsed.success) return fail(400, 'BAD_REQUEST', 'Petición no válida.');
  const body = parsed.data;
  const { repo } = deps;
  const opts = { gameSpeed: deps.gameSpeed };

  try {
    // ── Jugador ──────────────────────────────────────────────────────
    let player: PlayerRecord | null = await repo.getPlayer(identity.userId);
    let city: CityState | null = null;
    if (!player) {
      if (body.action !== 'bootstrap') return fail(409, 'NO_PLAYER', 'Jugador no inicializado.');
      const created = await createPlayer(repo, identity.userId, identity.suggestedName, deps.starter);
      player = created.player;
      city = created.city;
    } else {
      city = await repo.getCityByPlayer(player.id);
    }
    if (!city) return fail(500, 'NO_CITY', 'No se encontró la ciudad.');

    // ── Chat (no modifica la ciudad) ─────────────────────────────────
    if (body.action === 'chat') {
      if (body.channel === 'alliance' && !player.allianceId) throw new GameError('NO_ALLIANCE', 'No perteneces a ninguna alianza.');
      const text = sanitizeChat(body.text, MAX_CHAT_LENGTH);
      if (!text) throw new GameError('EMPTY', 'El mensaje está vacío.');
      if ((await repo.countChatSince(player.id, now() - CHAT_WINDOW_MS)) >= CHAT_MAX_IN_WINDOW) {
        throw new GameError('RATE_LIMITED', 'Estás enviando mensajes demasiado rápido.');
      }
      const rec = await repo.insertChat({
        channel: body.channel,
        allianceId: body.channel === 'alliance' ? player.allianceId : null,
        senderId: player.id,
        senderName: player.name,
        senderKind: 'player',
        text,
      });
      return json(200, { ok: true, action: 'chat', message: toChatDTO(rec) });
    }

    // ── Marchas vencidas (propias y ataques contra esta ciudad) ──────
    const completed: EdgeState['completed'] = [];
    const war = await processWar(repo, player.id, now(), opts);
    completed.push(...war.completed);
    if (war.touched.size > 0 || war.completed.length > 0) {
      city = (await repo.getCityByPlayer(player.id)) ?? city;
      player = (await repo.getPlayer(player.id)) ?? player;
    }

    // ── Estado de la ciudad (con reintento ante conflicto de versión) ─
    let xpGained = 0;
    let gemsGained = 0;
    let gained: Partial<Resources> | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        const t = now();
        let working = city!;
        const due = completeDue(working, t, opts);
        if (due) {
          const v = await repo.commitCity({ city: due.city, expectedVersion: working.version, ledger: due.ledger, xpDelta: due.xp });
          working = { ...due.city, version: v };
          completed.push(...due.completed);
          xpGained += due.xp;
          city = working;
        }
        if (body.action === 'upgrade' && !(await repo.hasRequest(player.id, body.reqId))) {
          const up = startUpgrade(working, body.building, body.reqId, t, { ...opts, vipLevel: player.vipLevel });
          const v = await repo.commitCity({ city: up.city, expectedVersion: working.version, ledger: up.ledger, xpDelta: 0 });
          city = { ...up.city, version: v };
        }
        if (body.action === 'collect' && !(await repo.hasRequest(player.id, body.reqId))) {
          const r = collect(working, body.building, body.reqId, t, opts);
          const v = await repo.commitCity({ city: r.city, expectedVersion: working.version, ledger: r.ledger, xpDelta: 0 });
          city = { ...r.city, version: v };
          gained = r.gained;
        }
        if (body.action === 'research' && !(await repo.hasRequest(player.id, body.reqId))) {
          const r = startResearch(working, body.tech, body.reqId, t, opts);
          const v = await repo.commitCity({ city: r.city, expectedVersion: working.version, ledger: r.ledger, xpDelta: 0 });
          city = { ...r.city, version: v };
        }
        if (body.action === 'train' && !(await repo.hasRequest(player.id, body.reqId))) {
          const r = startTraining(working, body.unit, body.count, body.reqId, t, opts);
          const v = await repo.commitCity({ city: r.city, expectedVersion: working.version, ledger: r.ledger, xpDelta: 0 });
          city = { ...r.city, version: v };
        }
        if (body.action === 'march' && !(await repo.hasRequest(player.id, body.reqId))) {
          const target = { kind: body.targetKind, id: body.targetId };
          const r = await startMarch(repo, working, player, target, body.troops, body.reqId, t, opts, body.mission ?? 'attack', body.tools ?? null);
          const v = await repo.commitCity({ city: r.city, expectedVersion: working.version, ledger: r.ledger, xpDelta: 0, effects: { marchInsert: r.march } });
          city = { ...r.city, version: v };
        }
        if (body.action === 'craft' && !(await repo.hasRequest(player.id, body.reqId))) {
          const r = startCraft(working, body.tool, body.count, body.reqId, t, opts);
          const v = await repo.commitCity({ city: r.city, expectedVersion: working.version, ledger: r.ledger, xpDelta: 0 });
          city = { ...r.city, version: v };
        }
        if (body.action === 'collectVillages' && !(await repo.hasRequest(player.id, body.reqId))) {
          const r = await collectVillages(repo, working, body.reqId, t, opts);
          const v = await repo.commitCity({ city: r.city, expectedVersion: working.version, ledger: r.ledger, xpDelta: 0, effects: r.effects });
          city = { ...r.city, version: v };
          gained = r.gained;
        }
        if (body.action === 'speedup' && !(await repo.hasRequest(player.id, body.reqId))) {
          const r = await speedupMarch(repo, working, player, body.marchId, body.mode, body.reqId, t, opts);
          const v = await repo.commitCity({ city: working, expectedVersion: working.version, ledger: r.ledger, xpDelta: 0, gemsDelta: -r.gems, effects: { marchTransition: r.transition } });
          city = { ...working, version: v };
          gemsGained -= r.gems;
        }
        if (body.action === 'claimQuest' && !(await repo.hasRequest(player.id, body.reqId))) {
          const r = claimQuest(working, player.questsClaimed, body.questId, body.reqId, t, opts);
          const v = await repo.commitCity({
            city: r.city,
            expectedVersion: working.version,
            ledger: r.ledger,
            xpDelta: r.xp,
            gemsDelta: r.gems,
            questId: r.questId,
          });
          city = { ...r.city, version: v };
          gained = r.gained;
          xpGained += r.xp;
          gemsGained += r.gems;
          player = { ...player, questsClaimed: [...player.questsClaimed, r.questId] };
        }
        break;
      } catch (e) {
        if (e instanceof VersionConflictError && attempt < 2) {
          city = await repo.getCityByPlayer(player.id);
          if (!city) return fail(500, 'NO_CITY', 'No se encontró la ciudad.');
          continue;
        }
        if (e instanceof InsufficientGemsError) throw new GameError('NO_GEMS', 'No tienes gemas suficientes.');
        if (e instanceof DuplicateRequestError) {
          // La misma petición ya se aplicó: se devuelve el estado actual (idempotencia).
          city = (await repo.getCityByPlayer(player.id)) ?? city;
          player = (await repo.getPlayer(player.id)) ?? player;
          break;
        }
        throw e;
      }
    }
    if (xpGained || gemsGained) player = { ...player, xp: player.xp + xpGained, gems: player.gems + gemsGained };
    if (body.action === 'speedup') {
      // Con un acelerador «inmediato» el ejército llega (o vuelve) ya: se resuelve en esta misma petición.
      const again = await processWar(repo, player.id, now(), opts);
      if (again.touched.size > 0 || again.completed.length > 0) {
        completed.push(...again.completed);
        city = (await repo.getCityByPlayer(player.id)) ?? city;
        player = (await repo.getPlayer(player.id)) ?? player;
      }
    }

    const kingdoms = await repo.listKingdoms();
    const own = kingdoms.find((k) => k.id === player!.kingdomId);
    const alliance = player.allianceId ? await repo.getAlliance(player.allianceId) : null;
    const state: EdgeState = {
      serverTime: now(),
      player: toPlayerDTO(player, city!, own ? { id: own.id, name: own.name, color: own.color } : null, alliance),
      city: toCityDTO(city!, now(), { ...opts, vipLevel: player.vipLevel }, await warView(repo, player.id)),
      completed,
    };

    if (body.action === 'bootstrap') {
      const [events, world, ally] = await Promise.all([
        repo.listActiveEvents(now()),
        repo.recentChat('world', null, 40),
        player.allianceId ? repo.recentChat('alliance', player.allianceId, 40) : Promise.resolve([]),
      ]);
      return json(200, {
        ok: true,
        action: 'bootstrap',
        ...state,
        world: { name: WORLD_NAME, gameSpeed: deps.gameSpeed, kingdoms: kingdoms.map((k) => toKingdomDTO(k, player!.id)) },
        map: await buildMap(repo, player.id, now(), opts),
        events: events.map(toEventDTO),
        chat: [...world, ...ally].sort((a, b) => a.at - b.at).map(toChatDTO),
      });
    }
    if (body.action === 'map') {
      await settleWorld(repo, player.id, now(), opts);
      return json(200, { ok: true, action: 'map', ...state, map: await buildMap(repo, player.id, now(), opts) });
    }
    if (body.action === 'reports') return json(200, { ok: true, action: 'reports', ...state, reports: await listReports(repo, player.id) });
    return json(200, { ok: true, action: body.action, ...state, ...(gained ? { gained } : {}) });
  } catch (e) {
    if (e instanceof GameError) {
      // Se adjunta el estado actual para que el cliente se resincronice.
      let extra: Partial<EdgeState> = {};
      try {
        const p = await repo.getPlayer(identity.userId);
        const c = p ? await repo.getCityByPlayer(p.id) : null;
        if (p && c) extra = { serverTime: now(), city: toCityDTO(c, now(), { ...opts, vipLevel: p.vipLevel }, await warView(repo, p.id)) };
      } catch {
        /* sin estado adicional */
      }
      return fail(e.code === 'RATE_LIMITED' ? 429 : 422, e.code, e.message, extra);
    }
    console.error('[game] error interno', e instanceof Error ? e.message : String(e));
    return fail(500, 'INTERNAL', 'Error interno del servidor.');
  }
}
