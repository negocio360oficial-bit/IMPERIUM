import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from '../config';

/**
 * Gestión de sesión del jugador.
 *  - supabase: Supabase Auth (email + contraseña) con la clave publicable.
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

export async function signIn(email: string, password: string) {
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  if (error) throw new Error(translateAuthError(error.message));
}

export async function signUp(email: string, password: string, displayName: string): Promise<'signed_in' | 'confirm_email'> {
  const { data, error } = await supabase().auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName } },
  });
  if (error) throw new Error(translateAuthError(error.message));
  return data.session ? 'signed_in' : 'confirm_email';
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
  if (m.includes('invalid login')) return 'Correo o contraseña incorrectos.';
  if (m.includes('email not confirmed')) return 'Debes confirmar tu correo antes de entrar.';
  if (m.includes('already registered')) return 'Ese correo ya está registrado.';
  if (m.includes('password')) return 'La contraseña no cumple los requisitos (mínimo 6 caracteres).';
  if (m.includes('rate limit')) return 'Demasiados intentos. Espera un momento.';
  return msg;
}
