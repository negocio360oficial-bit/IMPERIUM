import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import type { DevAuthVerifier } from '../auth/devVerifier.js';
import type { Config } from '../config.js';
import type { Gateway } from './gateway.js';
import { TokenBucket } from './rateLimit.js';

/**
 * Servidor HTTP mínimo: salud, login de desarrollo (solo AUTH_MODE=dev) y
 * upgrade a WebSocket en /ws.
 */
const DevLoginSchema = z.object({ name: z.string().trim().regex(/^[\p{L}\p{N} _'-]{3,24}$/u) });

export function createHttpServer(config: Config, gateway: Gateway, dev: DevAuthVerifier | null) {
  const loginLimiter = new TokenBucket(10, 0.2);

  const server = createServer(async (req, res) => {
    setSecurityHeaders(res);
    const origin = req.headers.origin;
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'content-type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return end(res, 204);

    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') {
      return json(res, 200, { ok: true, authMode: config.authMode, gameSpeed: config.gameSpeed });
    }
    if (req.method === 'POST' && url.pathname === '/dev/login' && dev) {
      if (!loginLimiter.take()) return json(res, 429, { error: 'Demasiados intentos.' });
      const body = await readBody(req).catch(() => null);
      const parsed = DevLoginSchema.safeParse(body);
      if (!parsed.success) return json(res, 400, { error: 'Nombre inválido (3–24 letras, números o espacios).' });
      return json(res, 200, { token: dev.issue(parsed.data.name) });
    }
    return json(res, 404, { error: 'No encontrado' });
  });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws' || !gateway.originAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    gateway.wss.handleUpgrade(req, socket, head, (ws) => gateway.wss.emit('connection', ws, req));
  });
  return server;
}

function setSecurityHeaders(res: ServerResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}
function end(res: ServerResponse, code: number) {
  res.writeHead(code);
  res.end();
}
function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 2048) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}
