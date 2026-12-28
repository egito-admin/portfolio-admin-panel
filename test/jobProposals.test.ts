import { describe, expect, it } from 'vitest';
import { cardsOf, changesOf, draftsGone, isByFilter, isStale, withProposals, type Drafts, type JobProposal } from '../src/jobs/proposals.ts';
import type { Job } from '../src/jobs/stats.ts';

const job = (id: string, more: Partial<Job> = {}): Job => ({ id, company: 'Tin Robot', title: 'Unity Developer', url: null, location: '', pay: '', found_at: '2026-12-01T00:00:00Z', posted_at: null, edited_at: null, reach: null, reach_why: '', is_remote: null, blockers: [], status: 'new', status_at: '2026-12-01T00:00:00Z', status_note: '', is_applied: false, applied_at: null, applied_by: null, category: null, field: null, finds: [], rejected_by: null, people: [], fit: null, fit_notes: '', is_favorite: false, system: null, board: null, next_step: '', next_on: null, next_at: null, follow_up: '', helpers: [], ...more });
const base = { why: '', revision: 1, author: 'me', updatedAt: '2026-12-20T10:00:00Z' };
const status = (of: Job, data: { status: string; note?: string; sent_on?: string }, seen = of.status) => ({ ...base, id: `s${of.id}`, what: 'status', data, seen, job: { ...of, fit: null } }) as JobProposal;
const fit = (of: Job, data: { fit: number; reach?: string; blockers?: Job['blockers']; category?: string }) => ({ ...base, id: `f${of.id}`, what: 'fit', data, job: { ...of, fit: 2 } }) as JobProposal;
const add: JobProposal = { ...base, id: 'a', what: 'add', data: { title: 'Game Designer', company: 'Driftwood', url: 'https://driftwood.test/1', pay: '$10' } };

describe('the jobs with what Claude proposed', () => {
  it('shows a new status, says that it waits, and leaves the job itself alone', () => {
    const jobs = [job('1'), job('2')];
    const [applied, rejected] = withProposals(jobs, [status(jobs[0]!, { status: 'applied', sent_on: '2026-12-19' }), status(jobs[1]!, { status: 'skipped', note: 'Asks for a visa' })]);
    expect(applied).toMatchObject({ status: 'waiting', is_applied: true, applied_at: '2026-12-19T12:00:00Z', waiting: 'status' });
    expect(rejected).toMatchObject({ status: 'skipped', status_note: 'Asks for a visa', waiting: 'status' });
    expect(jobs[0]).toMatchObject({ status: 'new', is_applied: false });
    expect(jobs[0]).not.toHaveProperty('waiting');
  });

  it('lists a job to add, and the fit of one, beside a status of its own', () => {
    const one = job('1');
    const [added, both] = withProposals([one], [add, fit(one, { fit: 4, reach: 'open', category: 'Writer' }), status(one, { status: 'ready' })]);
    expect(added).toMatchObject({ id: 'a', title: 'Game Designer', status: 'new', waiting: 'add' });
    expect(both).toMatchObject({ fit: 4, reach: 'open', category: 'Writer', status: 'ready', waiting: 'status' });
  });

  it('leaves out one whose job a person moved since', () => {
    const moved = job('1', { status: 'expired' });
    const proposal = status(moved, { status: 'skipped', note: 'No' }, 'new');
    expect(isStale(proposal)).toBe(true);
    expect(withProposals([moved], [proposal])).toEqual([moved]);
  });

  it('puts several ratings on one card, and leaves one alone as it is', () => {
    const [one, two] = [fit(job('1'), { fit: 4 }), fit(job('2'), { fit: 1 })];
    expect(cardsOf([add, one, two])).toEqual({ ratings: [one, two], others: [add], count: 2 });
    expect(cardsOf([add, one])).toEqual({ ratings: [], others: [add, one], count: 2 });
    expect(cardsOf([])).toEqual({ ratings: [], others: [], count: 0 });
  });

  it('says what changes, with what was there', () => {
    expect(changesOf(status(job('1'), { status: 'applied', sent_on: '2026-12-19' }))).toEqual([
      { label: 'Status', before: 'New', after: 'Applied' },
      { label: 'Sent on', after: '2026-12-19' },
    ]);
    expect(changesOf(fit(job('1', { blockers: [{ text: 'C++', level: 'low' }] }), { fit: 4, reach: 'closed', blockers: [{ text: 'C++', level: 'low' }, { text: 'Asks for German', level: 'high' }] }))).toEqual([
      { label: 'Fit', before: '2 of 5', after: '4 of 5' },
      { label: 'Eligibility', after: "Can't take it" },
      { label: 'Obstacles', before: 'C++ (just so you know)', after: 'Asks for German (pretty bad for you), C++ (just so you know)' },
    ]);
    expect(changesOf(add)).toEqual([{ label: 'Pay', after: '$10' }]);
  });
});

describe("what discarding a job's drafts throws away", () => {
  const documents: Drafts['documents'] = [{ id: 'c', slot: 'cv' }, { id: 'l', slot: 'letter' }];
  const drafts = (answers = 3): Drafts => ({ documents, answers: Array(answers).fill({}) });

  it('is everything, except what someone unticked', () => {
    expect(draftsGone(drafts(), new Set())).toEqual({ gone: ['the CV', 'the cover letter', 'its 3 answers'], stays: [] });
    expect(draftsGone(drafts(1), new Set(['c']))).toEqual({ gone: ['the cover letter', 'its answer'], stays: ['the CV'] });
    expect(draftsGone(drafts(0), new Set(['c', 'l']))).toEqual({ gone: [], stays: ['the CV', 'the cover letter'] });
  });
});

it('says the filter rejected a job only when nobody did, and not while that waits for a yes', () => {
  const [ruled, mine, open] = [job('1', { status: 'skipped' }), job('2', { status: 'skipped', rejected_by: 'me' }), job('3')];
  expect(withProposals([ruled, mine, open], [status(open, { status: 'skipped', note: 'The pay' })]).map(isByFilter)).toEqual([true, false, false]);
});
