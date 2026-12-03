import { createClient } from '@supabase/supabase-js';
import { DevAuthVerifier } from './auth/devVerifier.js';
import { SupabaseAuthVerifier } from './auth/supabaseVerifier.js';
import type { AuthVerifier } from './auth/types.js';
import { ChatService } from './chat/chatService.js';
import { loadConfig } from './config.js';
import { GameService } from './game/gameService.js';
import { logger } from './logger.js';
import { Gateway } from './net/gateway.js';
import { createHttpServer } from './net/http.js';
import { MemoryRepository } from './persistence/memoryRepository.js';
import type { GameRepository } from './persistence/repository.js';
import { SupabaseRepository } from './persistence/supabaseRepository.js';
import { BOT_KINGDOMS, seasonEvents } from './world/worldData.js';

/** Punto de entrada del servidor de juego IMPERIUM. */
async function main() {
  const config = loadConfig();

  let repo: GameRepository;
  let auth: AuthVerifier;
  let dev: DevAuthVerifier | null = null;
  if (config.authMode === 'supabase') {
    const admin = createClient(config.supabaseUrl!, config.supabaseSecretKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    repo = new SupabaseRepository(admin);
    auth = new SupabaseAuthVerifier(admin);
  } else {
    logger.warn('AUTH_MODE=dev: sesiones locales y persistencia EN MEMORIA (solo desarrollo)');
    repo = new MemoryRepository();
    dev = new DevAuthVerifier(config.devSessionSecret);
    auth = dev;
  }

  // Siembra idempotente del mundo: reinos bot y eventos de temporada.
  await repo.upsertBotKingdoms(BOT_KINGDOMS);
  if ((await repo.listActiveEvents(Date.now())).length === 0) await repo.insertEvents(seasonEvents(Date.now()));

  const gateway = new Gateway(config, auth, repo);
  const game = new GameService(repo, config, (id, msg) => gateway.send(id, msg));
  const chat = new ChatService(repo, (m, a) => gateway.broadcastChat(m, a));
  gateway.game = game;
  gateway.chat = chat;
  await chat.ensureWelcome();
  game.start();

  const server = createHttpServer(config, gateway, dev);
  server.listen(config.port, () =>
    logger.info(`IMPERIUM server escuchando en :${config.port}`, {
      authMode: config.authMode,
      persistence: repo.kind,
      gameSpeed: config.gameSpeed,
    }),
  );

  const shutdown = () => {
    logger.info('apagando servidor…');
    game.stop();
    gateway.wss.clients.forEach((c) => c.close(1001, 'server shutdown'));
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  logger.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
});
