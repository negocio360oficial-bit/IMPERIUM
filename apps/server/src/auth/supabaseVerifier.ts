import type { SupabaseClient } from '@supabase/supabase-js';
import { AuthError, type AuthIdentity, type AuthVerifier } from './types.js';

/**
 * Verifica el access token (JWT) emitido por Supabase Auth.
 * Se consulta a Supabase Auth, lo que también detecta sesiones revocadas.
 */
export class SupabaseAuthVerifier implements AuthVerifier {
  constructor(private readonly admin: SupabaseClient) {}

  async verify(token: string): Promise<AuthIdentity> {
    const { data, error } = await this.admin.auth.getUser(token);
    if (error || !data.user) throw new AuthError();
    const meta = data.user.user_metadata as Record<string, unknown> | undefined;
    const name = typeof meta?.display_name === 'string' ? meta.display_name : null;
    return { userId: data.user.id, suggestedName: name };
  }
}
