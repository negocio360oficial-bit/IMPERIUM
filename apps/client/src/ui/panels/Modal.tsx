import { useEffect, type ReactNode } from 'react';
import { CloseIcon } from '../icons';
import p from './panels.module.css';

export function Modal({ title, onClose, children, wide, icon }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; icon?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={p.backdrop} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`panel ${p.modal} ${wide ? p.wide : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className={p.head}>
          {icon}
          <h2 className="title">{title}</h2>
          <button className={p.close} onClick={onClose} aria-label="Cerrar">
            <CloseIcon size={18} />
          </button>
        </div>
        <div className={`${p.body} scroll`}>{children}</div>
      </div>
    </div>
  );
}
