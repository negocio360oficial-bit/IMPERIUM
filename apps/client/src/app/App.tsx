import { useEffect, useState } from 'react';
import { hasStoredDevSession, signOut, supabase } from '../auth/session';
import { config, configProblems } from '../config';
import { gameClient } from '../net/gameClient';
import { useGame } from '../state/gameStore';
import { PanelHost } from '../ui/panels/PanelHost';
import { ActionBar } from '../ui/hud/ActionBar';
import { ChatPanel } from '../ui/hud/ChatPanel';
import { QuestTracker } from '../ui/hud/QuestTracker';
import { Tutorial } from '../ui/hud/Tutorial';
import { audio } from '../audio/audio';
import { EventsPanel } from '../ui/hud/EventsPanel';
import { Minimap } from '../ui/hud/Minimap';
import { SideMenu } from '../ui/hud/SideMenu';
import { ConnectionBanner, Toasts } from '../ui/hud/Toasts';
import { ProfileCard, ResourceBar } from '../ui/hud/TopBar';
import s from '../ui/hud/hud.module.css';
import { AuthScreen, LoadingScreen } from './AuthScreen';
import { PhaserCity } from './PhaserCity';
import { ModuleScreen } from './Screens';
import { WorldMapScreen } from '../ui/world/WorldMap';
import a from './app.module.css';

type Phase = 'checking' | 'auth' | 'game';

export function App() {
  const [phase, setPhase] = useState<Phase>('checking');
  const problems = configProblems();

  useEffect(() => {
    if (problems.length) return;
    if (config.authMode === 'dev') {
      setPhase(hasStoredDevSession() ? 'game' : 'auth');
      return;
    }
    const sb = supabase();
    sb.auth.getSession().then(({ data }) => setPhase(data.session ? 'game' : 'auth'));
    const { data } = sb.auth.onAuthStateChange((evt, session) => {
      if (evt === 'SIGNED_OUT' || !session) setPhase('auth');
    });
    return () => data.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (problems.length) return <LoadingScreen progress={0} text={problems.join(' ')} />;
  if (phase === 'checking') return <LoadingScreen progress={5} text="Comprobando sesión…" />;
  if (phase === 'auth') return <AuthScreen onReady={() => setPhase('game')} />;
  return <Game onAuthError={() => setPhase('auth')} />;
}

function Game({ onAuthError }: { onAuthError: () => void }) {
  const status = useGame((st) => st.status);
  const statusMessage = useGame((st) => st.statusMessage);
  const hasCity = useGame((st) => !!st.city);
  const sceneReady = useGame((st) => st.sceneReady);
  const sceneProgress = useGame((st) => st.sceneProgress);
  const screen = useGame((st) => st.screen);

  useEffect(() => {
    gameClient.start();
    return () => gameClient.stop();
  }, []);

  // El audio del navegador solo puede arrancar tras un gesto del jugador.
  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  useEffect(() => {
    if (status === 'auth_error' && !hasCity) {
      // Sesión inválida o caducada: volver al acceso.
      gameClient.stop();
      void signOut().then(() => {
        useGame.getState().reset();
        onAuthError();
      });
    }
  }, [status, hasCity, onAuthError]);

  const loading = !hasCity || !sceneReady;
  const loadText = !hasCity
    ? statusMessage ?? 'Conectando con el servidor del reino…'
    : `Levantando la ciudad… ${Math.round(sceneProgress)}%`;

  return (
    <div className={a.root}>
      {hasCity && <PhaserCity />}
      {hasCity && (
        <>
          <div className={s.vignette} />
          <div className={s.hud}>
            <ProfileCard />
            <ResourceBar />
            <SideMenu />
            {screen === 'city' && (
              <>
                <EventsPanel />
                <ActionBar />
                <ChatPanel />
                <Minimap />
                <QuestTracker />
              </>
            )}
            <ConnectionBanner />
            <Toasts />
          </div>
          {screen === 'map' && <WorldMapScreen />}
          {screen !== 'city' && screen !== 'map' && <ModuleScreen screen={screen} />}
          <PanelHost />
          {sceneReady && <Tutorial />}
        </>
      )}
      {loading && <LoadingScreen progress={hasCity ? 30 + sceneProgress * 0.7 : 15} text={loadText} />}
    </div>
  );
}
