/**
 * A box over the page that's dragged by its header and resized from any edge or corner. Where
 * it was left, and how big, is kept in this browser.
 */
import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { dragged, EDGE, sidesOf, spotOf, type Grip, type Rect, type Spot } from '../content/floating.ts';
import { useStored } from './useStored.ts';

/** The window without its scrollbar, which is what the box's CSS is measured in too. */
const page = () => ({ width: document.documentElement.clientWidth, height: document.documentElement.clientHeight });

const GRIPS: Grip[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

interface Place extends Spot {
  width: number;
  /** Null while it's as tall as what's in it. */
  height: number | null;
}

interface Options {
  /** What it's kept under in this browser. */
  key: string;
  initial: Place;
  least: { width: number; height: number };
  /** Its height is what's in it for now, whatever was picked. */
  isShort: boolean;
}

export function useFloating({ key, initial, least, isShort }: Options) {
  const [place, setPlace] = useStored<Place>(key, initial);
  const [now, setNow] = useState<Rect | null>(null);
  const drag = useRef<{ grip: Grip; x: number; y: number; from: Rect; now: Rect | null } | null>(null);

  const grab = (grip: Grip) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || (event.target as Element).closest('button')) return;
      const { left, top, width, height } = event.currentTarget.closest('[data-floating]')!.getBoundingClientRect();
      drag.current = { grip, x: event.clientX, y: event.clientY, from: { left, top, width, height }, now: null };
      // The moves keep coming here over the page's frame too.
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const held = drag.current;
      if (!held) return;
      held.now = dragged(held.from, held.grip, event.clientX - held.x, event.clientY - held.y, page(), least);
      setNow(held.now);
    },
    onLostPointerCapture: () => {
      const held = drag.current;
      drag.current = null;
      setNow(null);
      if (!held?.now) return;
      setPlace({
        ...spotOf(held.now, page(), held.grip === 'move' ? sidesOf(held.now, page()) : place),
        width: /[ew]/.test(held.grip) ? held.now.width : place.width,
        height: /[ns]/.test(held.grip) ? held.now.height : place.height,
      });
    },
  });

  // In a window that got smaller it moves in, and shrinks once there's no room for it.
  const width = `min(${place.width}px, calc(100% - ${2 * EDGE}px))`;
  const y = `min(${place.y}px, calc(100% - ${least.height + EDGE}px))`;
  const style: CSSProperties = now
    ? { ...now }
    : {
        width,
        height: isShort || place.height === null ? undefined : place.height,
        maxHeight: `calc(100% - ${y} - ${EDGE}px)`,
        [place.side]: `max(${EDGE}px, min(${place.x}px, calc(100% - ${width} - ${EDGE}px)))`,
        [place.end]: `max(${EDGE}px, ${y})`,
      };

  return {
    place,
    style,
    /** For the header, which moves it. */
    header: grab('move'),
    /** Its edges and corners. */
    grips: (isShort ? GRIPS.filter((grip) => !/[ns]/.test(grip)) : GRIPS).map((grip) => <span key={grip} className={`grip ${grip}`} aria-hidden {...grab(grip)} />),
    /** To the bottom corner on a side, as big as it is. */
    toCorner: (side: Spot['side']) => setPlace({ ...place, side, x: initial.x, end: 'bottom', y: initial.y }),
    isInCorner: !now && place.end === 'bottom' && place.x === initial.x && place.y === initial.y,
  };
}
