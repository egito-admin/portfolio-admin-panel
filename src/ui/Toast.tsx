/** A line along the bottom that says what was just done, with a way to undo it for a few seconds. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const SHOWN_FOR = 8000;

export function useToast(): [ReactNode, (words: string, undo?: () => void) => void] {
  const [toast, setToast] = useState<{ words: string; undo?: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = (words: string, undo?: () => void) => {
    clearTimeout(timer.current);
    setToast({ words, undo });
    timer.current = setTimeout(() => setToast(null), SHOWN_FOR);
  };
  const shown = createPortal(
    // Always there, so a screen reader says what comes into it.
    <div className="toast" role="status">
      {toast && (
        <>
          <span>{toast.words}</span>
          {toast.undo && (
            <button type="button" className="small" onClick={() => (setToast(null), toast.undo!())}>
              Undo
            </button>
          )}
        </>
      )}
    </div>,
    document.body,
  );
  return [shown, say];
}
