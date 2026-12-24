/**
 * A small panel that floats over the page next to what it edits, so opening it never
 * moves the text being written. On a phone it's a sheet along the bottom of the screen
 * instead, since there's no room beside anything.
 *
 * It closes with Escape, its close button, a press anywhere outside it, or another click on
 * what opened it (outside.ts).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCloseOutside } from './outside.ts';

interface Props {
  title: string;
  /** What it sits next to, in the window's coordinates. Null shows it as a sheet. */
  anchor: DOMRect | null;
  sheet?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const GAP = 8;
const WIDTH = 420;

/**
 * Below what it edits, or above when there's no room below, kept inside the window. When
 * neither fits, it sits at the bottom of the window, over part of the picture.
 */
function place(anchor: DOMRect, height: number) {
  // Without the page's scrollbar, which would cover its edge.
  const room = document.documentElement.clientWidth;
  const width = Math.min(WIDTH, room - GAP * 2);
  const left = Math.min(Math.max(GAP, anchor.left + anchor.width / 2 - width / 2), room - width - GAP);
  let top = anchor.bottom + GAP;
  if (top + height > window.innerHeight - GAP) top = anchor.top - height - GAP;
  if (top < GAP) top = Math.max(GAP, window.innerHeight - height - GAP);
  return { left, top, width };
}

export function Popover({ title, anchor, sheet = false, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  // Its height decides where it fits, so it's measured before the browser paints, on
  // every render, and again whenever its content grows or shrinks (an error showing up).
  useLayoutEffect(() => {
    const measured = panel.current?.offsetHeight ?? 0;
    if (measured !== height) setHeight(measured);
  });
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useCloseOutside(panel, onClose);

  const floating = !sheet && anchor;
  const style = floating ? place(anchor, height) : undefined;

  return createPortal(
    <div ref={panel} className={floating ? 'popover' : 'popover sheet'} style={style} role="dialog" aria-label={title}>
      <header>
        <strong>{title}</strong>
        <button type="button" className="close" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </header>
      {children}
    </div>,
    document.body,
  );
}
