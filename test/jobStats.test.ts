/** What the job report counts. Every job, company and person here is made up. */
import { describe, expect, test } from 'vitest';
import { compare, counts, entriesOf, filterEntries, noFilters, roleOf, sharesOf, siteOf, slicesOf, sum, weightOf, worstFirst, type Job, type MissCount } from '../src/jobs/stats.ts';

const job = (over: Partial<Job> = {}): Job => ({ id: '1', company: 'Tidepool', title: 'Game Tester', url: 'https://tidepool.test/1', location: 'Oslo', pay: '', found_at: '2026-12-20T15:00:00Z', posted_at: null, edited_at: null, reach: 'open', reach_why: '', is_remote: null, blockers: [], status: 'new', status_at: '2026-12-20T15:00:00Z', status_note: '', is_applied: false, applied_at: null, applied_by: null, category: null, field: 'games', finds: [{ via: 'studios', url: 'https://jobs.lever.co/tidepool/1', at: '2026-12-20T15:00:00Z' }], rejected_by: null, people: [], fit: null, fit_notes: '', is_favorite: false, system: null, board: null, next_step: '', next_on: null, next_at: null, follow_up: '', helpers: [], ...over });
const indeed = { via: 'theirstack', url: 'https://uk.indeed.com/viewjob?jk=1', at: '2026-12-20T18:00:00Z' };
const linkedIn = { via: 'linkedin', url: 'https://www.linkedin.com/jobs/view/1', at: '2026-12-21T15:00:00Z' };
const JOBS = [
  job({ finds: [...job().finds, indeed, linkedIn] }),
  job({ id: '2', company: 'Driftwood', title: 'Narrative Designer', field: null, finds: [indeed], is_applied: true, status: 'interview', applied_at: '2026-12-22T15:00:00Z', applied_by: 'a' }),
  // Late at night in UTC is still the day before here.
  job({ id: '3', company: 'Driftwood', title: 'Prompt Engineer', finds: [linkedIn], status: 'skipped', status_at: '2026-12-23T01:00:00Z', rejected_by: 'b' }),
];
const MISSES: MissCount[] = [{ day: '2026-12-20', via: 'studios', host: 'jobs.lever.co', reason: 'title', jobs: 40 }, { day: '2026-12-21', via: 'theirstack', host: 'no.linkedin.com', reason: 'place', jobs: 5 }];
const ALL = entriesOf(JOBS, MISSES, (user) => ({ a: 'Ann', b: 'Ben' })[user]!, 'America/Sao_Paulo');
const of = (count: Parameters<typeof counts>[0], entries = ALL) => entries.filter((entry) => counts(count, entry));

test('obstacles go from the worst, and one bad one weighs more than several small ones', () => {
  const [low, medium, high] = (['low', 'medium', 'high'] as const).map((level) => ({ text: level, level }));
  expect(worstFirst([low!, high!, medium!])).toEqual([high, medium, low]);
  const jobs = [[high!], [low!, low!, low!], [], [medium!, low!], [medium!]];
  expect(jobs.sort((a, b) => weightOf(a).localeCompare(weightOf(b)))).toEqual([[], [low, low, low], [medium], [medium, low], [high]]);
});

describe('the job report', () => {
  test('counts each thing on the day it happened', () => {
    expect((['found', 'matched', 'applied', 'rejected'] as const).map((count) => sum(of(count)))).toEqual([48, 3, 1, 1]);
    expect(of('rejected')[0]).toMatchObject({ day: '2026-12-22', values: { person: ['Ben'] } });
    expect((['found', 'applied', 'rejected'] as const).map((count) => sum(of(count, filterEntries(ALL, { ...noFilters(), from: '2026-12-22' }))))).toEqual([0, 1, 1]);
  });
  test('knows the site a post was on, whoever found it', () => {
    expect([siteOf('studios', 'careers.tidepool.test'), siteOf('theirstack', 'jobs.lever.co'), siteOf('theirstack', 'uk.indeed.com'), siteOf('fantastic', 'no.linkedin.com'), siteOf('reddit', 'www.reddit.com'), siteOf('theirstack', 'www.notindeed.test'), siteOf('hand', null)]).toEqual(["The studio's own page", "The studio's own page", 'Indeed', 'LinkedIn', 'Reddit', 'notindeed.test', 'No address']);
  });
  test('shares by source count a job for each one that had it', () => {
    expect(sharesOf(of('matched'), 'source').map(({ value, jobs, byKind }) => [value, jobs, byKind.applied, byKind.rejected])).toEqual([['LinkedIn emails', 2, 0, 1], ['TheirStack', 2, 1, 0], ["Studios' own boards", 1, 0, 0]]);
    expect(sharesOf(ALL, 'person').map(({ value }) => value)).toEqual(['Ann', 'Ben']);
  });
  test('puts the sources side by side', () => {
    const rows = Object.fromEntries(compare(ALL, 'source').map((row) => [row.value, row]));
    const [theirs, emails, studios] = [rows.TheirStack, rows['LinkedIn emails'], rows["Studios' own boards"]];
    expect(theirs).toEqual({ value: 'TheirStack', found: 7, matched: 2, only: 1, first: 0, late: 1, hoursLate: 3, applied: 1, rejected: 0, answered: 1 });
    expect(studios).toEqual({ value: "Studios' own boards", found: 41, matched: 1, only: 0, first: 1, late: 0, hoursLate: null, applied: 0, rejected: 0, answered: 0 });
    expect(emails).toMatchObject({ value: 'LinkedIn emails', only: 1, late: 1, hoursLate: 24, rejected: 1 });
    expect(compare(ALL, 'site').map(({ value, matched }) => [value, matched])).toEqual([['LinkedIn', 2], ['Indeed', 2], ["The studio's own page", 1]]);
  });
  test('filters narrow by dimension, and add inside one', () => {
    const pick = (values: object, except?: 'source') => sum(of('matched', filterEntries(ALL, { ...noFilters(), values }, except)));
    expect([pick({ source: ['TheirStack'] }), pick({ source: ['TheirStack', 'LinkedIn emails'] }), pick({ source: ['TheirStack'], company: ['Tidepool'] }), pick({ source: ['TheirStack'], company: ['Tidepool'] }, 'source')]).toEqual([2, 3, 1, 1]);
    expect(sum(of('matched', filterEntries(ALL, { ...noFilters(), search: 'driftWOOD' })))).toBe(2);
  });
  test('the chart shows empty days, and fits its columns to the span', () => {
    const { slices } = slicesOf(of('found'), { from: null, to: '2026-12-23' });
    expect(slices.map(({ key, byKind }) => [key, byKind.missed, byKind.open])).toEqual([['2026-12-20', 40, 1], ['2026-12-21', 5, 0], ['2026-12-22', 0, 0], ['2026-12-23', 0, 0]]);
    const long = slicesOf(of('found'), { from: '2026-06-01', to: '2026-12-31' });
    expect([long.granularity, sum(of('found'))]).toEqual(['week', long.slices.reduce((all, { byKind }) => all + byKind.applied + byKind.rejected + byKind.open + byKind.missed, 0)]);
    expect(slicesOf([], { from: null, to: null }).slices).toEqual([]);
  });
  test.each([['Senior Game Designer', 'Design'], ['QA Engineer', 'QA and testing'], ['Gameplay Programmer', 'Programming'], ['Localization Tester', 'QA and testing'], ['Narrative Designer', 'Writing and narrative'], ['Community Manager', 'Marketing and community'], ['Product Manager', 'Production'], ['Prompt Engineer', 'AI'], ['3D Artist', 'Art and audio'], ['Contest Judge', 'Other'], ['Accountant', 'Other']])('%s is %s', (title, role) => expect(roleOf(title)).toBe(role));
});
