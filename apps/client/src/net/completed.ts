import { BUILDINGS, TECHS, UNITS, type CompletedEvent } from '@imperium/shared';
import { audio } from '../audio/audio';
import { useGame } from '../state/gameStore';

/** Texto de aviso para un evento completado en el servidor. */
export function completedText(e: CompletedEvent): string {
  switch (e.kind) {
    case 'building':
      return `${BUILDINGS[e.building].name} ha alcanzado el nivel ${e.level}.`;
    case 'research':
      return `Investigación completada: ${TECHS[e.tech].name} nivel ${e.level}.`;
    case 'training':
      return e.count === 1
        ? `1 ${UNITS[e.unit].name.toLowerCase()} listo en el Cuartel.`
        : `${e.count} ${UNITS[e.unit].plural.toLowerCase()} listos en el Cuartel.`;
  }
}

export function notifyCompleted(list: CompletedEvent[]) {
  for (const e of list) useGame.getState().notify(completedText(e), 'success');
  if (list.length) audio.play('complete');
}
