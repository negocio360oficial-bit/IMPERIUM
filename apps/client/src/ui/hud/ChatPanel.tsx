import { MAX_CHAT_LENGTH } from '@imperium/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { gameClient } from '../../net/gameClient';
import { useGame } from '../../state/gameStore';
import { SendIcon } from '../icons';
import s from './hud.module.css';

type Tab = 'world' | 'alliance' | 'private';
const TABS: { id: Tab; label: string }[] = [
  { id: 'world', label: 'Mundo' },
  { id: 'alliance', label: 'Alianza' },
  { id: 'private', label: 'Privado' },
];
const time = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

export function ChatPanel() {
  const [tab, setTab] = useState<Tab>('world');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const chat = useGame((st) => st.chat);
  const player = useGame((st) => st.player);
  const online = useGame((st) => st.status === 'online');
  const logRef = useRef<HTMLDivElement>(null);

  const lines = chat.filter((m) => (tab === 'world' ? m.channel === 'world' || m.channel === 'system' : m.channel === tab));
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length, tab]);

  const hasAlliance = !!player?.alliance;
  const canWrite = online && (tab === 'world' || (tab === 'alliance' && hasAlliance));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || !canWrite || sending) return;
    setSending(true);
    const r = await gameClient.sendChat(tab, t);
    setSending(false);
    if (r.ok) setText('');
    else useGame.getState().notify(r.message, 'error');
  }

  let empty: string | null = null;
  if (tab === 'private') empty = 'Los mensajes privados llegarán en una próxima etapa.';
  else if (tab === 'alliance' && !hasAlliance) empty = 'Aún no perteneces a ninguna alianza.';
  else if (lines.length === 0) empty = 'Sin mensajes todavía.';

  return (
    <section className={s.chat} aria-label="Chat">
      <div className={s.chatTabs} role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`${s.chatTab} ${tab === t.id ? s.active : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className={s.chatBody}>
        <div className={`${s.chatLog} scroll`} ref={logRef} aria-live="polite">
          {empty ? (
            <div className={s.chatEmpty}>{empty}</div>
          ) : (
            lines.map((m) => (
              <div key={m.id} className={s.chatLine} title={time(m.at)}>
                <span className={`${s.chatChan} ${m.channel === 'alliance' ? s.alliance : m.senderKind === 'system' ? s.system : ''}`}>
                  [{m.channel === 'alliance' ? 'Alianza' : m.senderKind === 'system' ? 'Sistema' : 'Mundo'}]
                </span>{' '}
                <span className={`${s.chatName} ${m.senderKind !== 'player' ? s[m.senderKind] : ''}`}>{m.senderName}:</span> {m.text}
              </div>
            ))
          )}
        </div>
        <form className={s.chatForm} onSubmit={submit}>
          <input
            className={s.chatInput}
            value={text}
            maxLength={MAX_CHAT_LENGTH}
            onChange={(e) => setText(e.target.value)}
            placeholder={canWrite ? 'Escribe un mensaje…' : tab === 'private' ? 'No disponible' : online ? 'Sin alianza' : 'Sin conexión'}
            disabled={!canWrite}
            aria-label="Mensaje"
          />
          <button className={s.chatSend} disabled={!canWrite || sending || !text.trim()} aria-label="Enviar">
            <SendIcon size={20} />
          </button>
        </form>
      </div>
    </section>
  );
}
