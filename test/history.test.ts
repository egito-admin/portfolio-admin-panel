import { describe, expect, it } from 'vitest';
import type { Version } from '../src/api.ts';
import { filesOf, firstPart, historyPath, historyRoute, versionSide, cvComparePath, cvCompareRoute, cvHistoryPath, cvHistoryRoute, cvPath, cvRoute } from '../src/content/history.ts';

const sha = 'a'.repeat(40);
const parent = 'b'.repeat(40);

const version: Version = {
  sha,
  parent,
  base: parent,
  head: sha,
  files: [
    { path: 'src/config/theme.json', status: 'modified', before: '{"a":1}', after: '{"a":2}' },
    { path: 'src/content/games/hotel-77.mdx', status: 'added', before: null, after: 'new page' },
    { path: 'src/content/games/hotel-77.webp', status: 'added', before: null, after: null },
    { path: 'src/content/games/destrua/boot.webp', status: 'removed', before: null, after: null },
    { path: 'src/layouts/Base.astro', status: 'modified', before: 'old', after: 'new' },
  ],
};

const rest = { textOf: (path: string) => `rest:${path}`, urlOf: async (path: string) => `rest:${path}` };

describe('history routes', () => {
  it('reads back every part', () => {
    for (const part of [{ kind: 'settings' }, { kind: 'code' }, { kind: 'game', slug: 'hotel-77' }] as const) {
      expect(historyRoute(historyPath(sha, part))).toEqual({ sha, part });
    }
  });

  it('turns down anything else', () => {
    expect(historyRoute('/history')).toBeNull();
    expect(historyRoute('/history/hotel-77')).toBeNull();
    expect(historyRoute(`/history/${sha}/game/Bad_Slug`)).toBeNull();
    expect(historyRoute(`/history/${sha}/files`)).toBeNull();
  });
});

describe('a version by part', () => {
  it('splits the files into settings, a game and code', () => {
    expect(filesOf(version, { kind: 'settings' }).map((file) => file.path)).toEqual(['src/config/theme.json']);
    expect(filesOf(version, { kind: 'game', slug: 'hotel-77' }).map((file) => file.path)).toEqual(['src/content/games/hotel-77.mdx', 'src/content/games/hotel-77.webp']);
    expect(filesOf(version, { kind: 'code' }).map((file) => file.path)).toEqual(['src/layouts/Base.astro']);
  });

  it('opens a version on its settings, else its first game, else its code', () => {
    expect(firstPart({ settings: true, games: ['a'], code: true })).toEqual({ kind: 'settings' });
    expect(firstPart({ settings: false, games: ['a', 'b'], code: true })).toEqual({ kind: 'game', slug: 'a' });
    expect(firstPart({ settings: false, games: [], code: true })).toEqual({ kind: 'code' });
    expect(firstPart(undefined)).toBeNull();
  });
});

describe('a side of a version', () => {
  it('has the touched files as that side has them, and the rest from elsewhere', async () => {
    const before = versionSide(version, 'before', rest);
    const after = versionSide(version, 'after', rest);
    expect(before.textOf('src/config/theme.json')).toBe('{"a":1}');
    expect(after.textOf('src/config/theme.json')).toBe('{"a":2}');
    expect(before.textOf('src/content/games/hotel-77.mdx')).toBeUndefined();
    expect(before.textOf('src/config/site.json')).toBe('rest:src/config/site.json');
  });

  it('points pictures at the commit each side was read from, and at nothing where a side lacks one', async () => {
    const before = versionSide(version, 'before', rest);
    const after = versionSide(version, 'after', rest);
    expect(await before.urlOf('src/content/games/hotel-77.webp')).toBeNull();
    expect(await after.urlOf('src/content/games/hotel-77.webp')).toContain(`/${sha}/src/content/games/hotel-77.webp`);
    expect(await before.urlOf('src/content/games/destrua/boot.webp')).toContain(`/${parent}/`);
    expect(await after.urlOf('src/content/games/destrua/boot.webp')).toBeNull();
    expect(await after.urlOf('src/content/games/destrua.webp')).toBe('rest:src/content/games/destrua.webp');
  });
});

it("a CV's comparison has its own address, and nothing else reads as one", () => {
  const id = '3d05667d-2e30-4d44-9a37-103700c17d84';
  for (const which of [id, 'original']) expect(cvHistoryRoute(cvHistoryPath(id, which))).toEqual({ id, which });
  expect(cvCompareRoute(cvComparePath(id, id.replace('3', '4')))).toEqual({ id, other: id.replace('3', '4') });
  for (const other of [`/cvs/${id}`, cvHistoryPath(id, id), `/cvs/${id}/compare/x`]) expect(cvCompareRoute(other)).toBeNull();
  expect(cvHistoryRoute(cvComparePath(id, id))).toBeNull();
  for (const other of [`/cvs/${id}`, `/cvs/${id}/history`, `/cvs/${id}/history/x`, `/history/${id}/code`]) expect(cvHistoryRoute(other)).toBeNull();
});

it('a CV opens at the definition of a name', () => {
  const id = '3d05667d-2e30-4d44-9a37-103700c17d84';
  expect(cvRoute(cvPath(id))).toEqual({ id, at: null });
  expect(cvRoute(cvPath(id, 'link-blue'))).toEqual({ id, at: 'link-blue' });
  expect(cvRoute(cvPath(id, 'cv/show-heading'))).toEqual({ id, at: 'cv/show-heading' });
  for (const other of [cvComparePath(id, id), cvHistoryPath(id, id), `/cvs/${id}/at/`, `/cvs/${id}/at/a/b`, '/cvs']) expect(cvRoute(other)).toBeNull();
});
