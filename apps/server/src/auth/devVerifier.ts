import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AuthError, type AuthIdentity, type AuthVerifier } from './types.js';

/**
 * Sesiones locales firmadas con HMAC. SOLO para desarrollo sin Supabase:
 * el servidor rechaza AUTH_MODE=dev en producción.
 */
const TTL_MS = 7 * 24 * 3600 * 1000;

export class DevAuthVerifier implements AuthVerifier {
  constructor(private readonly secret: string) {}

  issue(name: string, userId: string = randomUUID()): string {
    const payload = Buffer.from(JSON.stringify({ sub: userId, name, exp: Date.now() + TTL_MS })).toString('base64url');
    return `${payload}.${this.sign(payload)}`;
  }

  async verify(token: string): Promise<AuthIdentity> {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) throw new AuthError();
    const expected = Buffer.from(this.sign(payload));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new AuthError();
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { sub: string; name: string; exp: number };
    if (typeof data.exp !== 'number' || data.exp < Date.now()) throw new AuthError('Sesión caducada');
    return { userId: data.sub, suggestedName: data.name };
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }
}
