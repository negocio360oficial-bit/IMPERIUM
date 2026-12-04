import { useState } from 'react';
import {
  BUILDINGS,
  BUILDING_TYPES,
  QUESTS,
  RESOURCE_KEYS,
  currentQuest,
  harvestCap,
  isProducer,
  pendingHarvest,
  questBuilding,
  questDone,
  questProgress,
  type QuestReward,
} from '@imperium/shared';
import { toScene } from '../../game/bridge';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt, fmtDuration } from '../format';
import { useServerNow } from '../hooks';
import { RESOURCE_ICONS, ScrollIcon } from '../icons';
import s from './hud.module.css';

export function RewardList({ reward }: { reward: QuestReward }) {
  const GemI = RESOURCE_ICONS.gems;
  return (
    <span className={s.rewards}>
      {RESOURCE_KEYS.filter((k) => reward[k]).map((k) => {
        const I = RESOURCE_ICONS[k];
        return (
          <span key={k}>
            <I size={16} /> {fmt(reward[k]!)}
          </span>
        );
      })}
      {reward.gems ? (
        <span>
          <GemI size={16} /> {reward.gems}
        </span>
      ) : null}
    </span>
  );
}

/** Misión de inicio actual + botón de recolectar todo. */
export function QuestTracker() {
  const player = useGame((st) => st.player);
  const city = useGame((st) => st.city);
  const speed = useGame((st) => st.world?.gameSpeed ?? 1);
  const now = useServerNow(1000);
  const [busy, setBusy] = useState(false);
  if (!player || !city) return null;

  const quest = currentQuest(player.questsClaimed);
  const ready = BUILDING_TYPES.filter((t) => {
    const b = city.buildings[t];
    return isProducer(t) && b.level > 0 && pendingHarvest(b, now, speed, city.research) >= Math.max(1, harvestCap(t, b.level, city.research) * 0.05);
  });

  const go = () => {
    if (!quest) return;
    const target = questBuilding(quest);
    toScene.emit('focus', target);
    useGame.getState().openPanel({ kind: 'building', type: target });
  };
  const claim = async () => {
    if (!quest) return;
    setBusy(true);
    await gameClient.claimQuest(quest.id);
    setBusy(false);
  };
  const collectAll = async () => {
    setBusy(true);
    await gameClient.collect();
    setBusy(false);
  };

  const done = quest ? questDone(quest, city) : false;
  const prog = quest ? questProgress(quest, city) : null;
  const step = quest ? QUESTS.indexOf(quest) + 1 : QUESTS.length;

  return (
    <div className={s.questBox}>
      {city.incoming.length > 0 && (
        <button className={s.incomingAlert} onClick={() => useGame.getState().openPanel({ kind: 'army' })}>
          ⚔ Ataque de {city.incoming[0]!.attackerName} en {fmtDuration(city.incoming[0]!.arriveAt - now)}
          {city.incoming.length > 1 ? ` (+${city.incoming.length - 1})` : ''}
        </button>
      )}
      {ready.length > 0 && (
        <button className={s.collectAll} onClick={collectAll} disabled={busy} title={ready.map((t) => BUILDINGS[t].name).join(', ')}>
          <span className={s.collectIcon}>✦</span> Recolectar todo <b>{ready.length}</b>
        </button>
      )}
      {quest && (
        <div className={`${s.quest} ${done ? s.questDone : ''}`}>
          <button className={s.questHead} onClick={() => useGame.getState().openPanel({ kind: 'quests' })} aria-label="Ver misiones">
            <ScrollIcon size={30} />
            <span className={s.questStep}>
              Misión {step}/{QUESTS.length}
            </span>
          </button>
          <div className={s.questBody}>
            <div className={s.questTitle}>{quest.title}</div>
            <div className={s.questProgress}>
              {done ? '¡Objetivo cumplido!' : `${prog!.label}: ${fmt(prog!.current)} / ${fmt(prog!.target)}`}
            </div>
            <RewardList reward={quest.reward} />
          </div>
          {done ? (
            <button className={`${s.questBtn} ${s.questClaim}`} onClick={claim} disabled={busy}>
              Reclamar
            </button>
          ) : (
            <button className={s.questBtn} onClick={go}>
              Ir
            </button>
          )}
        </div>
      )}
    </div>
  );
}
