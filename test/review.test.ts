import { describe, expect, test } from 'vitest';
import type { Change } from '../src/api.ts';
import { canMark, canPublish, canReview, columnOf, isReady, reviewed, sendBackOf } from '../src/content/review.ts';
import type { Role } from '../src/content/paths.ts';

const change = (path: string, updatedBy: string | null, readyAt: string | null = null, extra: Partial<Change> = {}): Change => ({
  path, kind: 'text', content: '', baseSha: null, updatedBy, updatedAt: '', readyAt, readyBy: readyAt && updatedBy, approvedAt: null, approvedBy: null, reviewNote: null, notedBy: null, notedAt: null,
  ...extra,
});
const PAGE = 'src/content/games/destrua.mdx';
const COVER = 'src/content/games/destrua.webp';
const THEME = 'src/config/theme.json';
const roles = new Map<string, Role>([['ed', 'editor'], ['mo', 'moderator'], ['ana', 'admin'], ['roger', 'owner']]);

describe('review', () => {
  test('Admin and Owner review, and only the Owner publishes the site and the context', () => {
    const roles = [null, 'editor', 'moderator', 'admin', 'owner'] as (Role | null)[];
    expect(roles.map(canReview)).toEqual([false, false, false, true, true]);
    for (const card of ['game:destrua', 'context:some-id']) expect(roles.map((role) => canPublish(role, card))).toEqual([false, false, false, false, true]);
    expect(roles.map((role) => canPublish(role, 'edit:some-cv'))).toEqual([false, false, false, true, true]);
  });

  test('a card sits in the column every change in it has reached', () => {
    const approved = { approvedAt: 'now', approvedBy: 'ana' };
    expect(columnOf([change(PAGE, 'ed', 'now', approved), change(COVER, 'ana', null, approved)])).toBe('approved');
    expect(columnOf([change(PAGE, 'ed', 'now', approved), change(COVER, 'ed', 'now')])).toBe('review');
    expect(columnOf([change(PAGE, 'ed', 'now', approved), change(COVER, 'ed')])).toBe('editing');
    expect(columnOf([change(PAGE, 'ed', 'now', { ...approved, goingLiveAt: 'now' })])).toBe('live');
  });

  test("a card's send-back says who and what, with or without a note", () => {
    expect(sendBackOf([change(PAGE, 'ed')])).toBeNull();
    expect(sendBackOf([change(PAGE, 'ed'), change(COVER, 'ed', null, { reviewNote: 'Shorter', notedBy: 'ana', notedAt: 'now' })])).toEqual({ note: 'Shorter', by: 'ana' });
    expect(sendBackOf([change(PAGE, 'ed', null, { notedBy: 'roger', notedAt: 'now' })])).toEqual({ note: null, by: 'roger' });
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
