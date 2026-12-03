import { useEffect, useState } from 'react';
import { audio } from '../../audio/audio';
import { useGame } from '../../state/gameStore';
import s from './hud.module.css';

/**
 * Guía breve de bienvenida (se muestra una vez por navegador; se puede volver
 * a ver desde Ajustes). Solo explica: no da recompensas ni modifica el juego.
 */
const KEY = 'imperium.tutorial.v1';

export function resetTutorial() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
  window.dispatchEvent(new Event('imperium:tutorial'));
}

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

const STEPS: { title: string; text: string }[] = [
  {
    title: 'Bienvenido a tu fortaleza',
    text: 'Eres el nuevo señor de estas tierras. Tu castillo es pequeño, pero con buena administración se convertirá en un gran reino.',
  },
  {
    title: 'Recolecta tus recursos',
    text: 'La granja, el aserradero, la cantera, la mina y el ayuntamiento producen sin parar, pero hay que recoger lo producido. Cuando veas una burbuja sobre un edificio, tócala. Acumulan hasta 4 horas: no las dejes llenas.',
  },
  {
    title: 'Mejora tus edificios',
    text: 'Toca cualquier edificio para ver su nivel, su coste y mejorarlo. El castillo marca el nivel máximo del resto. Las obras tardan un tiempo y siguen aunque cierres el juego.',
  },
  {
    title: 'Sigue las misiones',
    text: 'Abajo a la derecha tienes tu misión actual. Pulsa «Ir» para encontrar el edificio y «Reclamar» cuando la cumplas: cada misión da recursos y algunas gemas.',
  },
];

export function Tutorial() {
  const [step, setStep] = useState(() => (seen() ? -1 : 0));
  const player = useGame((st) => st.player);
  // Permite reabrirlo desde Ajustes
  useEffect(() => {
    const open = () => setStep(0);
    window.addEventListener('imperium:tutorial', open);
    return () => window.removeEventListener('imperium:tutorial', open);
  }, []);
  if (step < 0 || !player) return null;
  const last = step === STEPS.length - 1;
  const cur = STEPS[step]!;
  const finish = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* sin almacenamiento */
    }
    setStep(-1);
  };
  return (
    <div className={s.tutorial} role="dialog" aria-label="Guía de inicio">
      <div className={`panel ${s.tutorialCard}`}>
        <div className={s.tutorialStep}>
          {step + 1} / {STEPS.length}
        </div>
        <h2 className="title">{cur.title}</h2>
        <p>{cur.text}</p>
        <div className={s.tutorialBtns}>
          <button className="btn btn-secondary" onClick={finish}>
            Saltar
          </button>
          <button
            className="btn"
            onClick={() => {
              audio.unlock();
              audio.play('click');
              if (last) finish();
              else setStep(step + 1);
            }}
          >
            {last ? '¡A gobernar!' : 'Siguiente'}
          </button>
        </div>
      </div>
    </div>
  );
}
