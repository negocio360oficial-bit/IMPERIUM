/**
 * Punto de entrada Deno de la Supabase Edge Function `game`.
 * Se empaqueta con esbuild en supabase/functions/game/index.ts (`npm run build:edge`).
 *
 * Variables (inyectadas por Supabase): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 * Opcionales (secrets): GAME_SPEED, STARTER_PROFILE, ALLOWED_ORIGINS.
 */
import { createClient } from '@supabase/supabase-js';
import { SupabaseRepository } from '../persistence/supabaseRepository.js';
import { AccountExistsError, handleGameRequest } from './handler.js';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const url = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !key) throw new Error('Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const repo = new SupabaseRepository(admin);
const speed = Number(Deno.env.get('GAME_SPEED') ?? '1');
const allowedOrigins = (
  Deno.env.get('ALLOWED_ORIGINS') ?? 'https://negocio360oficial-bit.github.io,http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

Deno.serve((req) =>
  handleGameRequest(req, {
    repo,
    gameSpeed: Number.isFinite(speed) && speed > 0 ? speed : 1,
    starter: Deno.env.get('STARTER_PROFILE') === 'fresh' ? 'fresh' : 'demo',
    allowedOrigins,
    async createAccount(email, password, username) {
      const { error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: username, username },
      });
      if (error) {
        if (error.status === 422 || /already|exists|registered/i.test(error.message)) throw new AccountExistsError();
        throw new Error(error.message);
      }
    },
    async verify(token) {
      if (!token) throw new Error('no token');
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) throw new Error('invalid token');
      const meta = data.user.user_metadata as Record<string, unknown> | undefined;
      return { userId: data.user.id, suggestedName: typeof meta?.display_name === 'string' ? meta.display_name : null };
    },
  }),
);
