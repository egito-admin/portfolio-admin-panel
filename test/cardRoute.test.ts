import { describe, expect, test } from 'vitest';
import { cardPath, cardRoute } from '../src/content/cardRoute.ts';

describe('card addresses', () => {
  test.each([
    { id: 'game:hotel-77', live: false, file: null },
    { id: 'game:hotel-77', live: true, file: 'src/content/games/hotel-77/a & b?.webp' },
    { id: 'file:src/content/games/hero.json', live: true, file: null },
    { id: 'file:src/content/games/hero.json', live: false, file: 'src/content/games/hero.json' },
    { id: 'code', live: true, file: 'src/lib/games.ts' },
  ])('$id reads back the same (live: $live, file: $file)', (route) => {
    expect(cardRoute(cardPath({ ...route, file: route.file ?? undefined }))).toEqual(route);
  });

  test('the board and other pages are no card', () => {
    for (const hash of ['/changes', '/changes/', '/games/hotel-77', '/']) expect(cardRoute(hash)).toBeNull();
  });
});
