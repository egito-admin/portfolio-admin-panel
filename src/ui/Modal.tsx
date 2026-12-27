/** A pop-up over the page, closed with Escape, a phone's back button or a press outside. Without onClose, only what's in it closes it. */
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCloseRequest } from './useCloseRequest.ts';

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  useCloseRequest(() => onClose?.());

  useEffect(() => {
    if (!panel.current!.contains(document.activeElement)) panel.current!.focus();
  }, []);

  return createPortal(
    <div className="modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <div ref={panel} className={wide ? 'modal wide' : 'modal'} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
