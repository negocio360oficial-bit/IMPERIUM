import Phaser from 'phaser';
import { useEffect, useRef } from 'react';
import { fromScene, toScene } from '../game/bridge';
import { CityScene } from '../game/city/CityScene';
import { resourceIconUrls } from '../game/art/resourceIcons';
import { gameClient } from '../net/gameClient';
import { useGame } from '../state/gameStore';
import a from './app.module.css';

/** Monta el juego Phaser y lo conecta con el store mediante el bridge. */
export function PhaserCity() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: host.current,
      backgroundColor: '#6a9a43',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
      render: { antialias: true, powerPreference: 'high-performance' },
      fps: { target: 60 },
      scene: [CityScene],
      input: { activePointers: 3 },
      banner: false,
    });
    game.registry.set('resourceIcons', resourceIconUrls());
    if (import.meta.env.DEV) (window as unknown as { __game: Phaser.Game }).__game = game;

    const pushCity = () => {
      const { city, clockOffset, world } = useGame.getState();
      if (city) toScene.emit('city', { city, clockOffset, gameSpeed: world?.gameSpeed ?? 1 });
    };
    let first = true;
    const offs = [
      fromScene.on('progress', (p) => {
        if (first) {
          first = false;
          pushCity();
          toScene.emit('labels', useGame.getState().showLabels);
          toScene.emit('dayNight', useGame.getState().dayNight);
        }
        useGame.getState().setSceneProgress(p);
      }),
      fromScene.on('ready', () => {
        useGame.getState().setSceneProgress(100, true);
        pushCity();
      }),
      fromScene.on('select', (type) => useGame.getState().openPanel({ kind: 'building', type })),
      fromScene.on('collect', (type) => void gameClient.collect(type)),
      useGame.subscribe((s, prev) => {
        if (s.city !== prev.city || s.clockOffset !== prev.clockOffset) pushCity();
        if (s.showLabels !== prev.showLabels) toScene.emit('labels', s.showLabels);
        if (s.dayNight !== prev.dayNight) toScene.emit('dayNight', s.dayNight);
        // Con el mapa del mundo abierto, la ciudad no se dibuja (ahorra batería y GPU).
        if (s.screen !== prev.screen) {
          if (s.screen === 'map') game.loop.sleep();
          else if (prev.screen === 'map') game.loop.wake();
        }
      }),
    ];
    return () => {
      offs.forEach((o) => o());
      game.destroy(true);
      useGame.getState().setSceneProgress(0, false);
    };
  }, []);

  return <div ref={host} className={a.stage} />;
}
