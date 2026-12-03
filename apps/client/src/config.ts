/**
 * Configuración pública del cliente (variables VITE_*).
 * Solo contiene valores seguros para el navegador.
 *
 * VITE_BACKEND:
 *  - supabase (por defecto): Edge Function `game` + Realtime. Sin servidor propio.
 *  - node: servidor Node + WebSocket local (apps/server). Útil en desarrollo.
 */
const env = import.meta.env;

const backend = (env.VITE_BACKEND === 'node' ? 'node' : 'supabase') as 'node' | 'supabase';

export const config = {
  backend,
  /** Con backend=node se puede usar auth `dev` (sesiones locales) o `supabase`. */
  authMode: (backend === 'node' && env.VITE_AUTH_MODE === 'dev' ? 'dev' : 'supabase') as 'dev' | 'supabase',
  supabaseUrl: (env.VITE_SUPABASE_URL as string | undefined) || 'https://jhlnamfbyumdjmknqfxw.supabase.co',
  supabaseKey: (env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || 'sb_publishable_ZHepS_9ITbeHZHkqHeT8Xw_-jvAdOYj',
  httpUrl: (env.VITE_GAME_HTTP_URL as string | undefined) || 'http://localhost:8787',
  wsUrl: (env.VITE_GAME_WS_URL as string | undefined) || 'ws://localhost:8787/ws',
};

export function configProblems(): string[] {
  const out: string[] = [];
  if (config.authMode === 'supabase' && (!config.supabaseUrl || !config.supabaseKey)) {
    out.push('Falta la configuración de Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).');
  }
  return out;
}
