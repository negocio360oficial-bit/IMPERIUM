import { useEffect, useState } from 'react';
import { RESOURCE_KEYS, type Resources } from '@imperium/shared';
import { useGame } from '../state/gameStore';

/** Fuerza un re-render periódico (para temporizadores). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Hora del servidor estimada. */
export function useServerNow(intervalMs = 1000): number {
  const now = useNow(intervalMs);
  const offset = useGame((s) => s.clockOffset);
  return now + offset;
}

/**
 * Recursos mostrados: último valor autoritativo del servidor + interpolación
 * visual de la producción. No altera el estado real (el servidor lo recalcula).
 */
export function useLiveResources(): Resources | null {
  const city = useGame((s) => s.city);
  const receivedAt = useGame((s) => s.cityReceivedAt);
  const now = useNow(1000);
  if (!city) return null;
  const hours = Math.max(0, now - receivedAt) / 3_600_000;
  const out = { ...city.resources };
  for (const k of RESOURCE_KEYS) {
    const rate = city.ratesPerHour[k];
    // El ejército puede dejar la comida en negativo: baja hasta 0, nunca por debajo.
    if (rate < 0) out[k] = Math.max(0, out[k] + rate * hours);
    else if (out[k] < city.capacity) out[k] = Math.min(city.capacity, out[k] + rate * hours);
  }
  return out;
}
