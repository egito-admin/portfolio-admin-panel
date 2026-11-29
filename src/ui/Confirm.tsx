/**
 * A confirmation pop-up for things that can't be taken back, like throwing away saved
 * changes or deleting a game. It says what will happen, and the safe choice is the one
 * that has the focus, so Enter on a stray keypress cancels.
 *
 *   const [confirmDialog, confirm] = useConfirm();
 *   if (await confirm({ title: 'Revert?', body: '...', action: 'Revert' })) ...
 *   return <>{confirmDialog}...</>;
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Ask {
  title: string;
  body: ReactNode;
  /** The button that goes ahead, like "Delete game". */
  action: string;
}

export function useConfirm(): [ReactNode, (ask: Ask) => Promise<boolean>] {
  const [open, setOpen] = useState<(Ask & { answer: (yes: boolean) => void }) | null>(null);

  const confirm = useCallback(
    (ask: Ask) =>
      new Promise<boolean>((resolve) =>
        setOpen({
          ...ask,
          answer: (yes) => {
            setOpen(null);
            resolve(yes);
          },
        }),
      ),
    [],
  );

  return [open ? <ConfirmDialog {...open} /> : null, confirm];
}

function ConfirmDialog({ title, body, action, answer }: Ask & { answer: (yes: boolean) => void }) {
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancel.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && answer(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer]);

  return createPortal(
    <div className="modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && answer(false)}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <div className="modal-body">{body}</div>
        <div className="row modal-actions">
          <button ref={cancel} type="button" onClick={() => answer(false)}>
            Cancel
          </button>
          <button type="button" className="danger-solid" onClick={() => answer(true)}>
            {action}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
