import { describe, expect, test } from 'vitest';
import type { Change } from '../src/api.ts';
import { cardPath, cardRoute, editPath } from '../src/content/cardRoute.ts';
import { editCard, groupChanges } from '../src/content/groups.ts';
import { BANNER_PATH, CVS_PATH, HERO_PATH, ORDER_PATH, SITE_PATH, TAGS_PATH, THEME_PATH, type Role } from '../src/content/paths.ts';

describe('card addresses', () => {
  test.each([
    { id: 'game:hotel-77', live: false, file: null },
    { id: 'game:hotel-77', live: true, file: 'src/content/games/hotel-77/a & b?.webp' },
    { id: 'file:src/content/games/hero.json', live: true, file: null },
    { id: 'file:src/content/games/hero.json', live: false, file: 'src/content/games/hero.json' },
    { id: 'code', live: true, file: 'src/lib/games.ts' },
  ])('$id reads back the same (live: $live, file: $file)', (route) => {
    expect(cardRoute(cardPath({ ...route, file: route.file ?? undefined }))).toEqual({ ...route, request: null });
  });

  test('one that opens on what Claude did for a request reads back the same', () => {
    const route = { id: 'edit:46382547-6d3b-408c-8df9-26a27e5692f8', request: '348c37d0-377a-4ce8-ab02-9402b4ecf75f' };
    expect(cardRoute(cardPath(route))).toEqual({ ...route, live: false, file: null });
  });

  test('the board and other pages are no card', () => {
    for (const hash of ['/changes', '/changes/', '/games/hotel-77', '/']) expect(cardRoute(hash)).toBeNull();
  });
});

describe("where a card's Edit button leads", () => {
  const PAGE = 'src/content/games/moon-farm.mdx';
  const change = (path: string, extra: Partial<Change> = {}): Change => ({
    path, kind: 'text', content: '', baseSha: null, updatedBy: null, updatedAt: '', readyAt: null, readyBy: null, approvedAt: null, approvedBy: null, reviewNote: null, notedBy: null, notedAt: null,
    ...extra,
  });
  const lead = (changed: Change, role: Role = 'owner') => editPath(groupChanges([changed], (slug) => slug)[0], role);

  test.each([
    [PAGE, '/games/moon-farm'],
    ['src/content/games/moon-farm/moon.webp', '/games/moon-farm'],
    ['src/content/games/shared/logo.webp', '/media?shared'],
    [THEME_PATH, '/site?theme'],
    [SITE_PATH, '/site?site'],
    [BANNER_PATH, '/site?banner'],
    [CVS_PATH, '/site?cvs'],
    ['public/Some_CV.pdf', '/site?cvs'],
    [TAGS_PATH, '/tags'],
    [ORDER_PATH, '/games'],
    [HERO_PATH, '/games?hero'],
    ['src/lib/games.ts', null],
  ])('%s goes to %s', (path, to) => {
    expect(lead(change(path))).toBe(to);
  });

  test('a CV opens in its editor, from its code or from a PDF made of it', () => {
    expect(lead(change('public/Some_CV.pdf', { kind: 'file', cv: { id: 'one', version: 1, layoutId: null, layoutVersion: null } }))).toBe('/cvs/one');
    expect(editPath({ id: editCard('one'), label: 'CV', changes: [change('cvs/one')] }, 'admin')).toBe('/cvs/one');
  });

  test("there's none for a game being deleted, or for what the role can't edit", () => {
    expect(lead(change(PAGE, { kind: 'delete' }))).toBeNull();
    expect(lead(change(THEME_PATH), 'editor')).toBeNull();
    expect(lead(change(TAGS_PATH), 'moderator')).toBeNull();
    expect(lead(change(PAGE), 'editor')).toBe('/games/moon-farm');
    expect(lead(change(HERO_PATH), 'editor')).toBe('/games?hero');
  });
});
