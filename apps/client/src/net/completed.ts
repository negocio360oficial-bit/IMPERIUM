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
    case 'battle':
      if (e.ambush) {
        if (e.role === 'attacker') return e.win ? `¡Emboscada con éxito contra ${e.opponent}!` : `Tu emboscada contra ${e.opponent} ha fracasado.`;
        return e.win ? `${e.opponent} ha emboscado y destruido ${e.target}.` : `${e.target} ha rechazado una emboscada de ${e.opponent}.`;
      }
      if (e.role === 'attacker') return e.win ? `¡Victoria en ${e.target}! Mira el informe de batalla.` : `Derrota en ${e.target}. Tus tropas han caído.`;
      return e.win ? `${e.opponent} ha saqueado tu ciudad. Revisa el informe.` : `Has rechazado el ataque de ${e.opponent}.`;
    case 'return': {
      const total = Object.values(e.loot).reduce((a, v) => a + (v ?? 0), 0);
      return total > 0 ? `Tus tropas vuelven de ${e.target} con ${Math.floor(total).toLocaleString('es-ES')} recursos.` : `Tus tropas han vuelto de ${e.target}.`;
    }
    case 'missed':
      return `Tu emboscada no encontró a ${e.target}: ya no estaba en ese camino. Tus tropas regresan.`;
  }
}

const tone = (e: CompletedEvent) =>
  e.kind === 'battle' && ((e.role === 'attacker' && !e.win) || (e.role === 'defender' && e.win)) ? 'error' : 'success';

export function notifyCompleted(list: CompletedEvent[]) {
  for (const e of list) useGame.getState().notify(completedText(e), tone(e));
  // Batalla o regreso: el mapa (campamentos saqueados) y los informes se recargan.
  if (list.some((e) => e.kind === 'battle' || e.kind === 'return' || e.kind === 'missed')) useGame.getState().bumpWar();
  if (list.length) audio.play('complete');
}
