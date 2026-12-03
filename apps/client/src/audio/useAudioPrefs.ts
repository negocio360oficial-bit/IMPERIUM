import { useSyncExternalStore } from 'react';
import { audio } from './audio';

/** Preferencias de sonido reactivas para la interfaz. */
export function useAudioPrefs() {
  return useSyncExternalStore(
    (fn) => audio.subscribe(fn),
    () => audio.prefs,
  );
}
