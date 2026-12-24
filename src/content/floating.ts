/** Where a box that floats over the page is, and how big, as someone drags it or its edges. */

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How far the box is from two sides of the window. It keeps to them when either changes size. */
export interface Spot {
  side: 'left' | 'right';
  x: number;
  end: 'top' | 'bottom';
  y: number;
}

/** What is being dragged: the whole box, or edges by their first letters, like "se". */
export type Grip = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

type Size = Pick<Rect, 'width' | 'height'>;

/** It always leaves this much of the window free around it. */
export const EDGE = 8;

const between = (least: number, value: number, most: number) => Math.max(least, Math.min(value, most));

/** The box after dragging a grip this far. It stays in the window, and no smaller than `least`. */
export function dragged(from: Rect, grip: Grip, dx: number, dy: number, window: Size, least: Size): Rect {
  const [right, bottom] = [from.left + from.width, from.top + from.height];
  if (grip === 'move') {
    return { ...from, left: between(EDGE, from.left + dx, window.width - EDGE - from.width), top: between(EDGE, from.top + dy, window.height - EDGE - from.height) };
  }
  const left = grip.includes('w') ? between(EDGE, from.left + dx, right - least.width) : from.left;
  const top = grip.includes('n') ? between(EDGE, from.top + dy, bottom - least.height) : from.top;
  return {
    left,
    top,
    width: (grip.includes('e') ? between(left + least.width, right + dx, window.width - EDGE) : right) - left,
    height: (grip.includes('s') ? between(top + least.height, bottom + dy, window.height - EDGE) : bottom) - top,
  };
}

/**
 * The sides a box keeps to once it's moved. Up and down it goes by its header, so a box in the
 * upper half of the window folds and grows below a header that stays put.
 */
export const sidesOf = ({ left, top, width }: Rect, window: Size): Pick<Spot, 'side' | 'end'> => ({
  side: left < window.width - left - width ? 'left' : 'right',
  end: top < window.height / 2 ? 'top' : 'bottom',
});

export const spotOf = ({ left, top, width, height }: Rect, window: Size, { side, end }: Pick<Spot, 'side' | 'end'>): Spot => ({
  side,
  x: side === 'left' ? left : window.width - left - width,
  end,
  y: end === 'top' ? top : window.height - top - height,
});
