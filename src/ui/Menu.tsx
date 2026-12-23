/**
 * The menu of actions on something in a list, like the one a right-click opens in a file
 * explorer: at the mouse, kept inside the window, and used with the mouse or the arrow keys.
 * It closes with Escape, a click anywhere else, or when the page moves under it.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

/** Null is a line between two groups of actions. */
export type MenuItem = { label: string; run: () => void; danger?: boolean } | null;
export interface Point {
  x: number;
  y: number;
}

const GAP = 8;

/** Where a menu opens: at the mouse, or under the button when the keyboard pressed it. */
export function pointOf(event: MouseEvent): Point {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };
  const box = event.currentTarget.getBoundingClientRect();
  return { x: box.left, y: box.bottom };
}

export function Menu({ label, at, items, onClose }: { label: string; at: Point; items: MenuItem[]; onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);

  // It opens to the other side of the mouse when there's no room on this one.
  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height } = list.current!;
    const fit = (start: number, size: number, room: number) => (start + size <= room - GAP ? start : Math.max(GAP, start - size));
    setPlace({ x: fit(at.x, width, window.innerWidth), y: fit(at.y, height, window.innerHeight) });
    list.current!.focus();
  }, [at]);

  useEffect(() => {
    const onDown = (event: Event) => !list.current?.contains(event.target as Node) && onClose();
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onDown, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onDown, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const onKey = (event: KeyboardEvent) => {
    const buttons = [...list.current!.querySelectorAll('button')];
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: now + 1, ArrowUp: now < 0 ? -1 : now - 1, Home: 0, End: -1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      buttons.at(next % buttons.length)!.focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose();
    }
  };

  return createPortal(
    <div ref={list} className="context-menu" role="menu" aria-label={label} tabIndex={-1} style={{ left: place.x, top: place.y }} onKeyDown={onKey} onContextMenu={(event) => event.preventDefault()}>
      {items.map((item, index) =>
        item ? (
          <button key={item.label} type="button" role="menuitem" className={item.danger ? 'danger' : ''} onClick={() => (onClose(), item.run())}>
            {item.label}
          </button>
        ) : (
          <hr key={index} />
        ),
      )}
    </div>,
    document.body,
  );
}
