/**
 * The menu of actions on something in a list, like the one a right-click opens in a file
 * explorer: at the mouse, kept inside the window, and used with the mouse or the arrow keys.
 * It closes with Escape or a phone's back button, a click anywhere else, or when the page moves under it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { useCloseOutside } from './outside.ts';
import { Icon } from './Sidebar.tsx';
import { useCloseRequest } from './useCloseRequest.ts';

/** Something to do, or a page to go to. `color` makes it a solid button, for what's done most, and `isOn` for one of a few to pick from. Null is a line between two groups of them. */
export type MenuItem = { label: string; run: () => void; danger?: boolean; color?: 'gold' | 'green' | 'red'; icon?: IconDefinition; isOn?: boolean; /** The color of the dot before it, as one of the stage-* classes. */ dot?: string } | { label: string; href: string; icon: IconDefinition; isCurrent: boolean } | null;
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

/** A menu for each thing in a list, one open at a time: what to show, and what opens one at the mouse. */
export function useMenu(): [ReactNode, (label: string, items: () => MenuItem[]) => (event: MouseEvent) => void] {
  const [menu, setMenu] = useState<{ label: string; at: Point; items: MenuItem[] } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const open = (label: string, items: () => MenuItem[]) => (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ label, at: pointOf(event), items: items() });
  };
  return [menu && <Menu {...menu} onClose={close} />, open];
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

  useCloseOutside(list, onClose);
  useCloseRequest(onClose);
  useEffect(() => {
    const onScroll = (event: Event) => !list.current?.contains(event.target as Node) && onClose();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const onKey = (event: KeyboardEvent) => {
    const entries = [...list.current!.querySelectorAll<HTMLElement>('[role^=menuitem]')];
    const now = entries.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: now + 1, ArrowUp: now < 0 ? -1 : now - 1, Home: 0, End: -1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      entries.at(next % entries.length)!.focus();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
    }
  };

  return createPortal(
    <div ref={list} className="context-menu" role="menu" aria-label={label} tabIndex={-1} style={{ left: place.x, top: place.y }} onKeyDown={onKey} onContextMenu={(event) => event.preventDefault()}>
      {items.map((item, index) =>
        item && 'href' in item ? (
          <a key={item.label} href={item.href} role="menuitem" aria-current={item.isCurrent ? 'page' : undefined} onClick={onClose}>
            <Icon of={item.icon} />
            {item.label}
          </a>
        ) : item ? (
          <button key={item.label} type="button" role={item.isOn === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.isOn} className={item.color ? `solid ${item.color}` : item.danger ? 'danger' : ''} onClick={() => (onClose(), item.run())}>
            {item.icon && <Icon of={item.icon} />}
            {item.dot && <i className={`stage-dot ${item.dot}`} />}
            {item.label}
            {item.isOn && <Icon of={faCheck} />}
          </button>
        ) : (
          <hr key={index} />
        ),
      )}
    </div>,
    document.body,
  );
}
