import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cinzel/800.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/alegreya-sans/800.css';
import './styles/global.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { IconDefs } from './ui/icons';

// Phaser pinta rótulos con fuentes web: esperar a que estén listas evita textos con fuente de reserva.
const fontsReady = Promise.race([
  Promise.all(['600 16px Cinzel', '700 16px Cinzel', '700 16px "Alegreya Sans"'].map((f) => document.fonts.load(f))),
  new Promise((r) => setTimeout(r, 2500)),
]);

void fontsReady.then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <IconDefs />
      <App />
    </StrictMode>,
  );
});
