import { expect, test } from 'vitest';
import { builtAt, builtMeta } from '../src/content/release.ts';

test('a page says when it was built, and a later one is newer', () => {
  const page = (day: string) => `<head>${builtMeta(new Date(`${day}T12:00:00Z`))}</head>`;
  expect(builtAt(page('2026-12-24'))).toBe('2026-12-24T12:00:00.000Z');
  expect(builtAt(page('2026-12-25')) > builtAt(page('2026-12-24'))).toBe(true);
  // The page of a local run, or an error page: neither is newer than anything.
  expect(builtAt('<head></head>') > builtAt(page('2026-12-24'))).toBe(false);
});
