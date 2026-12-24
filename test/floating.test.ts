import { describe, expect, test } from 'vitest';
import { dragged, sidesOf, spotOf } from '../src/content/floating.ts';

const WINDOW = { width: 1000, height: 800 };
const LEAST = { width: 280, height: 220 };
const box = { left: 600, top: 400, width: 368, height: 380 };
const drag = (grip: Parameters<typeof dragged>[1], dx: number, dy: number) => dragged(box, grip, dx, dy, WINDOW, LEAST);

describe('a floating box', () => {
  test('moves with its size, and stays in the window', () => {
    expect(drag('move', -100, -50)).toEqual({ ...box, left: 500, top: 350 });
    expect(drag('move', -5000, -5000)).toEqual({ ...box, left: 8, top: 8 });
    expect(drag('move', 5000, 5000)).toEqual({ ...box, left: 624, top: 412 });
  });

  test('is resized by the edge that was dragged, while the others stay', () => {
    expect(drag('nw', -100, -50)).toEqual({ left: 500, top: 350, width: 468, height: 430 });
    expect(drag('e', 10, 300)).toEqual({ ...box, width: 378 });
    expect(drag('s', 300, -60)).toEqual({ ...box, height: 320 });
  });

  test('gets no smaller than it can be, and no bigger than the window', () => {
    expect(drag('nw', 5000, 5000)).toEqual({ left: 688, top: 560, width: 280, height: 220 });
    expect(drag('se', -5000, -5000)).toEqual({ ...box, width: 280, height: 220 });
    expect(drag('nw', -5000, -5000)).toEqual({ left: 8, top: 8, width: 960, height: 772 });
    expect(drag('se', 5000, 5000)).toEqual({ ...box, width: 392, height: 392 });
  });

  test('keeps to the side it is nearest to, and to the half its header is in', () => {
    expect(sidesOf(box, WINDOW)).toEqual({ side: 'right', end: 'bottom' });
    expect(sidesOf({ ...box, left: 20, top: 390 }, WINDOW)).toEqual({ side: 'left', end: 'top' });
  });

  test('is measured from the sides it keeps to', () => {
    expect(spotOf(box, WINDOW, { side: 'right', end: 'bottom' })).toEqual({ side: 'right', x: 32, end: 'bottom', y: 20 });
    expect(spotOf(box, WINDOW, { side: 'left', end: 'top' })).toEqual({ side: 'left', x: 600, end: 'top', y: 400 });
  });
});
