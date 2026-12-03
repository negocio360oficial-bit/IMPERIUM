import { useEffect } from 'react';
import { useGame } from '../../state/gameStore';
import s from './hud.module.css';

export function Toasts() {
  const toasts = useGame((st) => st.toasts);
  const dismiss = useGame((st) => st.dismissToast);
  useEffect(() => {
    const timers = toasts.map((t) => window.setTimeout(() => dismiss(t.id), 4500));
    return () => timers.forEach(clearTimeout);
  }, [toasts, dismiss]);
  return (
    <div className={s.toasts} role="status" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} className={`${s.toast} ${t.tone !== 'info' ? s[t.tone] : ''}`} onClick={() => dismiss(t.id)}>
          {t.text}
        </button>
      ))}
    </div>
  );
}

export function ConnectionBanner() {
  const status = useGame((st) => st.status);
  const msg = useGame((st) => st.statusMessage);
  if (status === 'online' || status === 'idle') return null;
  const text =
    msg ?? (status === 'reconnecting' ? 'Reconectando con el servidor…' : status === 'connecting' ? 'Conectando…' : 'Sin conexión con el servidor');
  return (
    <div className={s.conn} role="alert">
      {text}
    </div>
  );
}
