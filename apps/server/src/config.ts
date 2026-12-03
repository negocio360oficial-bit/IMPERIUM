import { z } from 'zod';

/** Configuración validada del servidor. Falla al arrancar si falta algo crítico. */
const EnvSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8787),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    GAME_SPEED: z.coerce.number().min(0.1).max(1000).default(1),
    AUTH_MODE: z.enum(['supabase', 'dev']).default('supabase'),
    SUPABASE_URL: z.string().url().optional(),
    SUPABASE_SECRET_KEY: z.string().optional(),
    STARTER_PROFILE: z.enum(['demo', 'fresh']).default('fresh'),
    DEV_SESSION_SECRET: z.string().optional(),
    NODE_ENV: z.string().default('development'),
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_MODE === 'supabase') {
      if (!env.SUPABASE_URL) ctx.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'requerido con AUTH_MODE=supabase' });
      if (!env.SUPABASE_SECRET_KEY) ctx.addIssue({ code: 'custom', path: ['SUPABASE_SECRET_KEY'], message: 'requerido con AUTH_MODE=supabase' });
    }
    if (env.AUTH_MODE === 'dev' && env.NODE_ENV === 'production') {
      ctx.addIssue({ code: 'custom', path: ['AUTH_MODE'], message: 'AUTH_MODE=dev no está permitido en producción' });
    }
  });

export type Config = {
  port: number;
  corsOrigins: string[];
  gameSpeed: number;
  authMode: 'supabase' | 'dev';
  supabaseUrl?: string;
  supabaseSecretKey?: string;
  starterProfile: 'demo' | 'fresh';
  devSessionSecret: string;
  production: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuración inválida del servidor:\n${lines}`);
  }
  const e = parsed.data;
  let devSecret = e.DEV_SESSION_SECRET ?? '';
  if (e.AUTH_MODE === 'dev' && devSecret.length < 32) {
    // Secreto efímero: las sesiones dev dejan de valer al reiniciar el servidor.
    devSecret = crypto.randomUUID() + crypto.randomUUID();
  }
  return {
    port: e.PORT,
    corsOrigins: e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    gameSpeed: e.GAME_SPEED,
    authMode: e.AUTH_MODE,
    supabaseUrl: e.SUPABASE_URL,
    supabaseSecretKey: e.SUPABASE_SECRET_KEY,
    starterProfile: e.STARTER_PROFILE,
    devSessionSecret: devSecret,
    production: e.NODE_ENV === 'production',
  };
}
