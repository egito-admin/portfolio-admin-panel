/** What narrows the list of jobs down. Every job here is made up. */
import { expect, test } from 'vitest';
import { orderBy } from '../src/content/order.ts';
import { editedLater, NO_FILTERS, NOT_RATED, passes, pileOf, rolesOf, sourcesOf, type JobFilters } from '../src/jobs/filters.ts';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const find = (via: string) => ({ via, url: null, at: '2026-12-20T12:00:00Z' });
const JOBS = [
  { title: 'Game Tester', category: 'Developer', fit: 4, reach: 'open', is_remote: true, finds: [find('studios'), find('linkedin')], posted_at: '2026-12-25T12:00:00Z', edited_at: '2026-12-25T13:00:00Z', found_at: '2026-12-26T12:00:00Z' },
  { title: 'Narrative Designer', category: null, fit: null, reach: 'ask', is_remote: false, finds: [find('studios')], posted_at: '2026-10-01T12:00:00Z', edited_at: '2026-12-24T12:00:00Z', found_at: '2026-12-26T12:00:00Z' },
  { title: 'Office Manager', category: 'Writer', fit: 1, reach: null, is_remote: null, finds: [find('theirstack')], posted_at: null, edited_at: null, found_at: '2026-12-22T12:00:00Z' },
];
const kept = (filters: Partial<JobFilters>) => JOBS.filter((job) => passes(job, { ...NO_FILTERS, ...filters }, NOW)).map(({ title }) => title);

test.each<[Partial<JobFilters>, string[]]>([
  [{}, ['Game Tester', 'Narrative Designer', 'Office Manager']],
  [{ category: 'Writer' }, ['Office Manager']],
  [{ category: '' }, ['Narrative Designer']],
  [{ fit: 4 }, ['Game Tester']],
  [{ fit: 5 }, []],
  [{ fit: NOT_RATED }, ['Narrative Designer']],
  [{ role: 'QA and testing' }, ['Game Tester']],
  [{ reach: 'ask' }, ['Narrative Designer']],
  [{ isRemote: true }, ['Game Tester']],
  [{ isRemote: false }, ['Narrative Designer']],
  [{ source: "Studios' own boards" }, ['Game Tester', 'Narrative Designer']],
  // An old post that was only found today isn't new. Without a day of its own, the day it was found counts.
  [{ days: 7 }, ['Game Tester', 'Office Manager']],
  [{ editedDays: 7 }, ['Game Tester', 'Narrative Designer', 'Office Manager']],
  [{ editedDays: 1 }, ['Game Tester']],
  [{ days: 7, reach: 'open' }, ['Game Tester']],
])('%o keeps %o', (filters, titles) => {
  expect(kept(filters)).toEqual(titles);
});

test('a favorite has its own pile until someone decides', () => {
  const pile = (is_favorite: boolean, status = 'new', is_applied = false) => pileOf({ is_favorite, status, is_applied });
  expect([pile(false), pile(true), pile(true, 'ready'), pile(true, 'skipped'), pile(true, 'waiting', true)]).toEqual(['New', 'Favorites', 'Favorites', 'Rejected', 'Applied']);
});

test('an edit on the day it was posted says nothing', () => {
  expect(JOBS.map(editedLater)).toEqual([null, '2026-12-24T12:00:00Z', null]);
});

test('only offers what there is to pick', () => {
  expect(rolesOf(JOBS)).toHaveLength(3);
  expect(sourcesOf(JOBS)).toHaveLength(3);
});

test('puts the jobs that say nothing last, whichever way they are ordered', () => {
  for (const down of [true, false]) expect(orderBy(JOBS, down, ({ posted_at }) => posted_at).at(-1)!.title).toBe('Office Manager');
});
