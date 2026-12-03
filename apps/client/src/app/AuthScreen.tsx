import { useState, type FormEvent } from 'react';
import { devLogin, signIn, signUp } from '../auth/session';
import { config } from '../config';
import a from './app.module.css';

/** Acceso: Supabase Auth (correo + contraseña) o sesión local de desarrollo. */
export function AuthScreen({ onReady }: { onReady: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dev = config.authMode === 'dev';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (dev) {
        await devLogin(name.trim());
        onReady();
      } else if (mode === 'login') {
        await signIn(username.trim(), password);
        onReady();
      } else {
        await signUp(username.trim(), password);
        onReady();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  }

  const nameField = (
    <label className={a.field}>
      <span>Nombre de tu señor (3–20 letras)</span>
      <input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={20} pattern="[\p{L}\p{N} _\-]{3,20}" autoComplete="nickname" />
    </label>
  );

  return (
    <div className={a.splash}>
      <div style={{ width: 'min(420px, 100%)' }}>
        <h1 className={a.logo}>IMPERIUM</h1>
        <p className={a.tagline}>Forja tu reino en Valdoria</p>
        <form className={`panel ${a.authCard}`} onSubmit={submit}>
          {dev ? (
            <>
              <p className={a.fine} style={{ marginTop: 0 }}>Modo desarrollo: sesión local firmada por el servidor Node.</p>
              {nameField}
            </>
          ) : (
            <>
              <div className={a.tabs} role="tablist">
                <button type="button" role="tab" aria-selected={mode === 'login'} className={`${a.tab} ${mode === 'login' ? a.on : ''}`} onClick={() => setMode('login')}>
                  Entrar
                </button>
                <button type="button" role="tab" aria-selected={mode === 'register'} className={`${a.tab} ${mode === 'register' ? a.on : ''}`} onClick={() => setMode('register')}>
                  Crear cuenta
                </button>
              </div>
              <label className={a.field}>
                <span>Usuario{mode === 'register' ? ' (3–16: letras, números o _ · será el nombre de tu señor)' : ''}</span>
                <input name="username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={16} pattern="[A-Za-z0-9_]{3,16}" autoComplete="username" autoCapitalize="none" spellCheck={false} />
              </label>
              <label className={a.field}>
                <span>Contraseña{mode === 'register' ? ' (mínimo 8 caracteres)' : ''}</span>
                <input type="password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'register' ? 8 : 1} maxLength={72} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
              </label>
            </>
          )}
          {error && <div className={a.error} role="alert">{error}</div>}
          <button className={`btn ${a.submit}`} disabled={busy}>
            {busy ? 'Un momento…' : dev ? 'Entrar (dev)' : mode === 'login' ? 'Entrar' : 'Fundar mi reino'}
          </button>
          <p className={a.fine}>Tu progreso se guarda en el servidor. El navegador nunca puede modificar tus recursos.</p>
        </form>
      </div>
    </div>
  );
}

export function LoadingScreen({ progress, text }: { progress: number; text: string }) {
  return (
    <div className={a.splash}>
      <div className={a.loadBox}>
        <h1 className={a.logo}>IMPERIUM</h1>
        <div className={a.bar}>
          <div className={a.barFill} style={{ width: `${Math.max(4, progress)}%` }} />
        </div>
        <div className={a.loadText}>{text}</div>
      </div>
    </div>
  );
}
