import { useState, type FormEvent } from 'react';
import { BUILDING_TYPES, QUESTS, currentQuest, questDone } from '@imperium/shared';
import { changePassword } from '../../auth/session';
import { config } from '../../config';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { fmt } from '../format';
import { RewardList } from '../hud/QuestTracker';
import { LordAvatar, ScrollIcon } from '../icons';
import { Modal } from './Modal';
import p from './panels.module.css';

const close = () => useGame.getState().openPanel(null);

export function ProfilePanel() {
  const player = useGame((st) => st.player)!;
  const city = useGame((st) => st.city)!;
  const built = BUILDING_TYPES.filter((t) => city.buildings[t].level > 0).length;
  const levels = BUILDING_TYPES.reduce((a, t) => a + city.buildings[t].level, 0);
  const since = player.createdAt ? new Date(player.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
  return (
    <Modal title="Perfil del señor" onClose={close}>
      <div className={p.profileHead}>
        <LordAvatar size={84} />
        <div>
          <div className={p.profileName}>
            {player.title} {player.name}
          </div>
          <div className={p.desc}>{player.kingdom?.name ?? 'Sin reino'} · {player.alliance ? `Alianza [${player.alliance.tag}]` : 'Sin alianza'}</div>
          <div className={p.desc}>Señor desde el {since}</div>
        </div>
      </div>
      <div className={p.stats}>
        <div className={p.stat}><small>Nivel</small><b>{player.level}</b></div>
        <div className={p.stat}><small>Experiencia</small><b>{fmt(player.xp)}</b></div>
        <div className={p.stat}><small>Poder</small><b>{fmt(player.power)}</b></div>
        <div className={p.stat}><small>Edificios</small><b>{built} · {levels} niveles</b></div>
        <div className={p.stat}><small>Misiones</small><b>{player.questsClaimed.length} / {QUESTS.length}</b></div>
        <div className={p.stat}><small>VIP</small><b>{player.vipLevel}</b></div>
      </div>
      <PasswordForm />
    </Modal>
  );
}

function PasswordForm() {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (config.authMode === 'dev') return null;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next.length < 8) return setMsg({ ok: false, text: 'La nueva contraseña necesita al menos 8 caracteres.' });
    if (next !== again) return setMsg({ ok: false, text: 'Las contraseñas nuevas no coinciden.' });
    setBusy(true);
    setMsg(null);
    try {
      await changePassword(cur, next);
      setMsg({ ok: true, text: 'Contraseña actualizada.' });
      setCur('');
      setNext('');
      setAgain('');
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={p.section} onSubmit={submit}>
      <h3>Cambiar contraseña</h3>
      <p className={p.info}>No hay recuperación por correo: guarda bien tu contraseña.</p>
      <div className={p.formGrid}>
        <input type="password" autoComplete="current-password" placeholder="Contraseña actual" value={cur} onChange={(e) => setCur(e.target.value)} required />
        <input type="password" autoComplete="new-password" placeholder="Nueva contraseña" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} maxLength={72} required />
        <input type="password" autoComplete="new-password" placeholder="Repite la nueva" value={again} onChange={(e) => setAgain(e.target.value)} minLength={8} maxLength={72} required />
        <button className="btn" disabled={busy}>
          {busy ? 'Guardando…' : 'Cambiar'}
        </button>
      </div>
      {msg && <p className={msg.ok ? p.ok : p.err}>{msg.text}</p>}
    </form>
  );
}

export function QuestsPanel() {
  const player = useGame((st) => st.player)!;
  const city = useGame((st) => st.city)!;
  const current = currentQuest(player.questsClaimed);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Misiones de inicio" onClose={close} icon={<ScrollIcon size={30} />}>
      <p className={p.desc}>Complétalas en orden. El servidor comprueba cada objetivo y entrega la recompensa una sola vez.</p>
      {QUESTS.map((q, i) => {
        const claimed = player.questsClaimed.includes(q.id);
        const isCur = current?.id === q.id;
        const done = questDone(q, city);
        return (
          <div key={q.id} className={`${p.row} ${claimed ? p.dim : ''}`}>
            <div className={p.questNum}>{claimed ? '✔' : i + 1}</div>
            <div className={p.grow}>
              <b>{q.title}</b>
              <div className={p.desc}>{q.hint}</div>
              <RewardList reward={q.reward} />
            </div>
            {isCur && done && (
              <button
                className="btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await gameClient.claimQuest(q.id);
                  setBusy(false);
                }}
              >
                Reclamar
              </button>
            )}
            {isCur && !done && <span className={p.desc}>En curso</span>}
          </div>
        );
      })}
      {!current && <p className={p.ok}>¡Has completado todas las misiones de inicio! Pronto llegarán más.</p>}
    </Modal>
  );
}
