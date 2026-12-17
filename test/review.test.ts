import { describe, expect, test } from 'vitest';
import type { Change } from '../src/api.ts';
import { canCommit, canMark, isReady, reviewed } from '../src/content/review.ts';
import type { Role } from '../src/content/paths.ts';

const change = (path: string, updatedBy: string | null, readyAt: string | null = null): Change => ({
  path, kind: 'text', content: '', baseSha: null, updatedBy, updatedAt: '', readyAt, readyBy: readyAt && updatedBy,
});
const PAGE = 'src/content/games/destrua.mdx';
const COVER = 'src/content/games/destrua.webp';
const THEME = 'src/config/theme.json';
const roles = new Map<string, Role>([['ed', 'editor'], ['mo', 'moderator'], ['ana', 'admin'], ['roger', 'owner']]);

describe('review', () => {
  test('only Admin and Owner commit', () => {
    expect([null, 'editor', 'moderator', 'admin', 'owner'].map((role) => canCommit(role as Role | null))).toEqual([false, false, false, true, true]);
  });

  test('a group is ready when every change in it is', () => {
    expect(isReady([change(PAGE, 'ed', 'now'), change(COVER, 'ed', 'now')])).toBe(true);
    expect(isReady([change(PAGE, 'ed', 'now'), change(COVER, 'ed')])).toBe(false);
    expect(isReady([])).toBe(false);
  });

  test('editors mark games and their order, not the site settings', () => {
    expect(canMark([change(PAGE, 'ed'), change('src/content/games/order.json', 'ed')], 'editor')).toBe(true);
    expect(canMark([change(THEME, 'ana')], 'moderator')).toBe(false);
    expect(canMark([change(THEME, 'ana')], 'admin')).toBe(true);
  });

  test("ready changes and an Admin's own changes are reviewed, an Editor's unmarked ones aren't", () => {
    expect(reviewed([change(PAGE, 'ed', 'now')], roles)).toBe(true);
    expect(reviewed([change(PAGE, 'ana'), change(COVER, 'roger')], roles)).toBe(true);
    expect(reviewed([change(PAGE, 'ana'), change(COVER, 'mo')], roles)).toBe(false);
    expect(reviewed([change(PAGE, null)], roles)).toBe(false);
    expect(reviewed([change(PAGE, 'someone-removed')], roles)).toBe(false);
  });
});
