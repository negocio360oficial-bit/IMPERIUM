import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { USERNAME_RE, usernameToEmail, type RegisterResponse } from '@imperium/shared';
import { config } from '../config';

/**
 * Gestión de sesión del jugador.
 *  - supabase: usuario + contraseña sobre Supabase Auth (clave publicable).
 *  - dev: token firmado por el servidor local (/dev/login). Solo desarrollo.
 */

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(config.supabaseUrl!, config.supabaseKey!, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

const DEV_KEY = 'imperium.devToken';

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* almacenamiento no disponible: la sesión dura lo que la pestaña */
  }
}

let devToken: string | null = null;

export async function getAccessToken(): Promise<string | null> {
  if (config.authMode === 'dev') return devToken ?? safeGet(DEV_KEY);
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

export async function devLogin(name: string): Promise<void> {
  const res = await fetch(`${config.httpUrl}/dev/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!res.ok || !body.token) throw new Error(body.error ?? 'No se pudo conectar con el servidor de juego.');
  devToken = body.token;
  safeSet(DEV_KEY, body.token);
}

/** Inicio de sesión con nombre de usuario (se traduce al correo interno). */
export async function signIn(username: string, password: string) {
  if (!USERNAME_RE.test(username)) throw new Error('Usuario o contraseña incorrectos.');
  const { error } = await supabase().auth.signInWithPassword({ email: usernameToEmail(username), password });
  if (error) throw new Error(translateAuthError(error.message));
}

/**
 * Registro con usuario + contraseña. La cuenta la crea la Edge Function
 * (ya confirmada, sin correo) y después se inicia sesión normalmente.
 */
export async function signUp(username: string, password: string): Promise<void> {
  const { data, error } = await supabase().functions.invoke<RegisterResponse>('game', {
    body: { action: 'register', username, password },
  });
  let res: RegisterResponse | null = data ?? null;
  if (error) {
    const ctx = (error as { context?: Response }).context;
    try {
      res = ctx && typeof ctx.json === 'function' ? ((await ctx.json()) as RegisterResponse) : null;
    } catch {
      res = null;
    }
  }
  if (!res) throw new Error('No se pudo contactar con el servidor. Inténtalo de nuevo.');
  if (!res.ok) throw new Error(res.message);
  await signIn(username, password);
}

/** Cambia la contraseña verificando antes la actual. */
export async function changePassword(current: string, next: string): Promise<void> {
  if (config.authMode === 'dev') throw new Error('En modo desarrollo no hay contraseñas.');
  const sb = supabase();
  const { data } = await sb.auth.getUser();
  const email = data.user?.email;
  if (!email) throw new Error('Tu sesión ha caducado. Vuelve a entrar.');
  const check = await sb.auth.signInWithPassword({ email, password: current });
  if (check.error) throw new Error('La contraseña actual no es correcta.');
  const { error } = await sb.auth.updateUser({ password: next });
  if (error) throw new Error(translateAuthError(error.message));
}

export async function signOut() {
  if (config.authMode === 'dev') {
    devToken = null;
    safeSet(DEV_KEY, null);
    return;
  }
  await supabase().auth.signOut();
}

export function hasStoredDevSession() {
  return config.authMode === 'dev' && !!(devToken ?? safeGet(DEV_KEY));
}

function translateAuthError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login')) return 'Usuario o contraseña incorrectos.';
  if (m.includes('password')) return 'La contraseña no cumple los requisitos (mínimo 8 caracteres).';
  if (m.includes('rate limit')) return 'Demasiados intentos. Espera un momento.';
  return msg;
}
