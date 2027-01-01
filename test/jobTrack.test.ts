/** What the applications list works out. Every job, company and person here is made up. */
import { describe, expect, test } from 'vitest';
import { groupChanges } from '../src/jobs/changes.ts';
import type { ShownJob } from '../src/jobs/proposals.ts';
import { groupOf, isApplication, stagesFor } from '../src/jobs/stages.ts';
import { addTo, dayOf, dueSoon, nextOf, shortDay, storyOf, summaryOf, tenseOf, untilDay, type JobEvent } from '../src/jobs/track.ts';

const TODAY = '2026-12-27';
const job = (over: Partial<ShownJob> = {}): ShownJob => ({ id: '1', company: 'Tidepool', title: 'Game Tester', url: null, location: '', pay: '', found_at: '2026-12-01T15:00:00Z', posted_at: null, edited_at: null, reach: null, reach_why: '', is_remote: null, blockers: [], status: 'waiting', status_at: '2026-12-01T15:00:00Z', status_note: '', is_applied: true, applied_at: '2026-12-05T15:00:00Z', applied_by: 'a', category: null, field: null, finds: [], rejected_by: null, people: [], fit: null, fit_notes: '', is_favorite: false, system: null, board: null, next_step: '', next_on: null, next_at: null, follow_up: '', helpers: [], ...over });
const unsent = (status: string, more: Partial<ShownJob> = {}) => job({ status, is_applied: false, applied_at: null, applied_by: null, ...more });

describe('stages', () => {
  test('an application is one from when it can be sent, and a job is in one list only', () => {
    expect(['new', 'skipped', 'ready', 'needs', 'expired'].map((status) => isApplication(unsent(status)))).toEqual([false, false, true, true, true]);
    expect(isApplication(job())).toBe(true);
  });

  test('one that was sent waits for its answer, even when it is missing something', () => {
    expect([groupOf(unsent('needs')), groupOf(job({ status: 'needs' })), groupOf(job({ status: 'interviewed' })), groupOf(unsent('expired'))]).toEqual(['prep', 'waiting', 'interview', 'ended']);
  });

  test('only offers where the database lets it go', () => {
    expect(stagesFor(unsent('ready'))).toEqual(['needs', 'ready', 'expired']);
    expect(stagesFor(job())).toEqual(['needs', 'waiting', 'followed_up', 'talking', 'interview', 'interviewed', 'hired', 'finished', 'rejected', 'expired']);
  });
});

test('says how far a day is', () => {
  expect(['2026-12-19', '2026-12-26', TODAY, '2026-12-28', '2026-12-31', '2027-01-20'].map((day) => untilDay(day, TODAY))).toEqual(['8 days late', '1 day late', 'Today', 'Tomorrow', 'In 4 days', 'Jan 20, 2027']);
  expect(['2026-12-19', TODAY, '2026-12-28'].map((day) => tenseOf(day, TODAY))).toEqual(['late', 'today', '']);
  expect([shortDay('2026-12-05', TODAY), addTo('2026-12-30', 3)]).toEqual(['Dec 5', '2027-01-02']);
});

describe("what's next", () => {
  test('is what someone wrote down, and otherwise what its stage asks for', () => {
    expect(nextOf(job(), TODAY, 14)).toEqual({ what: 'Follow up, no answer yet', on: '2026-12-19', at: null, kind: 'follow' });
    expect(nextOf(job({ next_on: '2026-12-30' }), TODAY, 14)).toMatchObject({ on: '2026-12-30', kind: 'follow' });
    expect(nextOf(job({ next_step: 'Send the sample', next_on: '2026-12-29' }), TODAY, 14)).toEqual({ what: 'Send the sample', on: '2026-12-29', at: null, kind: 'step' });
    const at = new Date('2026-12-28T14:00').toISOString();
    expect(nextOf(job({ status: 'interview', next_step: 'Interview', next_on: '2026-12-29', next_at: at }), TODAY, 14)).toMatchObject({ on: '2026-12-28', at });
    expect(nextOf(unsent('ready'), TODAY, 14)).toMatchObject({ what: 'Send it', on: TODAY, kind: 'send' });
  });

  test('is nothing without a date to count from, once it is over, or while a change waits for a yes', () => {
    for (const one of [job({ applied_at: null }), job({ status: 'rejected' }), job({ status: 'talking' }), unsent('needs'), unsent('new'), unsent('ready', { waiting: 'status' })]) expect(nextOf(one, TODAY, 14)).toBeNull();
  });

  test('stops asking for a follow-up a month after it was due, unless someone picked the day', () => {
    expect(nextOf(job({ applied_at: '2026-11-13T15:00:00Z' }), TODAY, 14)).toMatchObject({ on: '2026-11-27' });
    expect(nextOf(job({ applied_at: '2026-11-12T15:00:00Z' }), TODAY, 14)).toBeNull();
    expect(nextOf(job({ applied_at: '2026-06-01T15:00:00Z', next_on: '2026-12-29' }), TODAY, 14)).toMatchObject({ on: '2026-12-29' });
  });

  test('is on top when it is late or due in a week, the first ones first and late follow-ups last', () => {
    const jobs = [job({ id: 'later', next_on: '2027-01-04' }), job({ id: 'far', next_on: '2027-01-05' }), job({ id: 'soon', next_on: '2026-12-28' }), job({ id: 'late' }), job({ id: 'late step', next_step: 'Send the test', next_on: '2026-12-26' })];
    const jobsDue = dueSoon(jobs.filter(({ id }) => id !== 'later').concat(job({ id: 'edge', next_on: '2027-01-03' })), TODAY, 14);
    expect(jobsDue.map(({ job }) => job.id)).toEqual(['late step', 'soon', 'edge', 'late']);
  });
});

test('sums up the ones that were sent', () => {
  expect(summaryOf([job(), job({ status: 'followed_up' }), job({ status: 'rejected' }), job({ status: 'finished' }), job({ status: 'expired' }), unsent('ready')])).toBe('5 sent, 2 got an answer, and 2 are still waiting.');
});

describe('what happened', () => {
  const nameOf = (user: string | null) => ({ a: 'You', b: 'Bia' })[user ?? ''] ?? 'Someone';
  let id = 0;
  const event = (action: string, made_at: string, more: Partial<JobEvent> = {}): JobEvent => ({ id: ++id, action, made_at, details: {}, made_by: 'a', through_claude: false, ...more });
  const at = (day: string) => new Date(`${day}T12:00`).toISOString();

  test('reads from the oldest to the newest, whatever order it was written down in', () => {
    const story = storyOf(
      [
        event('added', at('2026-12-06'), { made_by: null, details: { lane: 'board' } }),
        event('attached', at('2026-12-07'), { through_claude: true, details: { slot: 'cv' } }),
        event('attached', at('2026-12-07'), { through_claude: true, details: { slot: 'letter' } }),
        event('edited', at('2026-12-08'), { made_by: 'b' }),
        event('edited', at('2026-12-08'), { made_by: 'b' }),
        event('note', at('2026-12-11'), { made_by: 'b', details: { text: 'They use Unity' } }),
        // Marked on the 12th, and sent on the 9th.
        event('sent', at('2026-12-12'), { details: { at: at('2026-12-09') } }),
        event('person', at('2026-12-16'), { details: { name: 'Nora Vale', state: 'written' } }),
        event('moved', at('2026-12-18'), { made_by: 'b', details: { to: 'rejected', note: 'Too junior' } }),
        event('fit', at('2026-12-18')),
        event('moved', at('2026-12-19'), { made_by: null, details: { to: 'skipped', note: 'Too old' } }),
        event('moved', at('2026-12-20'), { details: { to: 'skipped', note: 'The pay' } }),
      ],
      nameOf,
    );
    expect(story.map(({ day, words, more }) => [day, words, more])).toEqual([
      ['2026-12-06', 'Found by the search', undefined],
      ['2026-12-07', 'Claude drafted the CV', undefined],
      ['2026-12-07', 'Claude drafted the cover letter', undefined],
      ['2026-12-08', 'Bia edited the drafts', undefined],
      ['2026-12-09', 'Sent by you', undefined],
      ['2026-12-11', 'They use Unity', 'By Bia'],
      ['2026-12-16', 'You wrote to Nora Vale', undefined],
      ['2026-12-18', 'Rejected', 'Too junior. By Bia'],
      ['2026-12-19', 'Rejected by the filter', 'Too old'],
      ['2026-12-20', 'Turned down by us', 'The pay'],
    ]);
    expect(dayOf(at('2026-12-06'))).toBe('2026-12-06');
  });

  test('names the documents a person attached or took off', () => {
    const story = storyOf([event('attached', at('2026-12-07'), { details: { slot: 'cv', name: 'Writer CV' } }), event('detached', at('2026-12-08'), { made_by: 'b', details: { name: 'Writer CV' } })], nameOf);
    expect(story.map(({ words, more }) => [words, more])).toEqual([['You attached the CV', 'Writer CV'], ['Bia took a document off', 'Writer CV']]);
  });

  test('puts a message on the day it was sent, and leads from an edit to what changed', () => {
    const document = { id: 'd', slot: 'dm' as const, name: 'To Ana', isSent: true, sentAt: at('2026-12-08') };
    const [change] = groupChanges({ documents: [document], answers: [] }, [{ id: 'c5', item: 'd', by: null, at: at('2026-12-07'), isNew: true }], []);
    const story = storyOf([event('document_sent', at('2026-12-20'), { details: { slot: 'dm', name: 'To Ana', document: 'd', at: at('2026-12-08') } }), event('note', at('2026-12-10'), { details: { text: 'Hm' } })], nameOf, { job: 'j', documents: new Set(['d']), changed: [change!] });
    expect(story.map(({ day, words, path }) => [day, words, path])).toEqual([
      ['2026-12-07', 'Claude drafted the direct message', '/change?job=j&of=c5'],
      ['2026-12-08', 'Sent the direct message', expect.toBeOneOf([undefined, expect.any(String)])],
      ['2026-12-10', 'Hm', undefined],
    ]);
  });

  test('one from the spreadsheet only has the days the sheet had', () => {
    const now = at('2026-12-27');
    const from = (sent: string | null) => storyOf([event('added', now, { details: { lane: 'import' } }), event('sent', now, { details: { at: sent, is_by_unknown: true } }), event('moved', now, { details: { to: 'rejected' } }), event('note', at('2026-12-28'), { details: { text: 'Wrote again' } })], nameOf);
    expect(from(at('2026-09-30')).map(({ day, words }) => [day, words])).toEqual([['2026-09-30', 'Sent'], [null, 'Rejected'], ['2026-12-27', 'Came from the spreadsheet'], ['2026-12-28', 'Wrote again']]);
    expect(from(null).map(({ day }) => day)).toEqual([null, null, '2026-12-27', '2026-12-28']);
  });
});
