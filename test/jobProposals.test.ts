import { describe, expect, it } from 'vitest';
import { cardsOf, changesOf, draftsGone, isByFilter, isStale, withProposals, type Drafts, type JobProposal, type Said } from '../src/jobs/proposals.ts';
import type { Job } from '../src/jobs/stats.ts';

const job = (id: string, more: Partial<Job> = {}): Job => ({ id, company: 'Tin Robot', title: 'Unity Developer', url: null, location: '', pay: '', found_at: '2026-12-01T00:00:00Z', posted_at: null, edited_at: null, reach: null, reach_why: '', is_remote: null, blockers: [], status: 'new', status_at: '2026-12-01T00:00:00Z', status_note: '', is_applied: false, applied_at: null, applied_by: null, category: null, field: null, finds: [], rejected_by: null, people: [], fit: null, fit_notes: '', is_favorite: false, system: null, board: null, next_step: '', next_on: null, next_at: null, follow_up: '', helpers: [], ...more });
const base = { why: '', revision: 1, author: 'me', updatedAt: '2026-12-20T10:00:00Z' };
const status = (of: Job, data: { status: string; note?: string; sent_on?: string }, seen = of.status) => ({ ...base, id: `s${of.id}`, what: 'status', data, seen, job: { ...of, fit: null } }) as JobProposal;
const fit = (of: Job, data: { fit: number; reach?: string; blockers?: Job['blockers']; category?: string }) => ({ ...base, id: `f${of.id}`, what: 'fit', data, job: { ...of, fit: 2 } }) as JobProposal;
const edit = (of: Job, data: Said) => ({ ...base, id: `e${of.id}`, what: 'edit', data, job: { ...of, fit: null } }) as JobProposal;
const paid: Said = { pay: { from: '', to: '$10' }, is_remote: { from: null, to: true }, category: { from: 'Writer', to: null } };

describe('the jobs with what Claude proposed', () => {
  it('shows a new status, says that it waits, and leaves the job itself alone', () => {
    const jobs = [job('1'), job('2')];
    const [applied, rejected] = withProposals(jobs, [status(jobs[0]!, { status: 'applied', sent_on: '2026-12-19' }), status(jobs[1]!, { status: 'skipped', note: 'Asks for a visa' })]);
    expect(applied).toMatchObject({ status: 'waiting', is_applied: true, applied_at: '2026-12-19T12:00:00Z', waiting: 'status' });
    expect(rejected).toMatchObject({ status: 'skipped', status_note: 'Asks for a visa', waiting: 'status' });
    expect(jobs[0]).toMatchObject({ status: 'new', is_applied: false });
    expect(jobs[0]).not.toHaveProperty('waiting');
  });

  it('shows what one says and its fit, beside a status of its own', () => {
    const one = job('1');
    const [changed, both] = withProposals([job('2', { category: 'Writer' }), one], [edit(job('2'), { ...paid, description: { from: 'Old', to: 'New' } }), fit(one, { fit: 4, reach: 'open', category: 'Writer' }), status(one, { status: 'ready' })]);
    expect(changed).toMatchObject({ pay: '$10', is_remote: true, category: null, waiting: 'edit' });
    expect(changed).not.toHaveProperty('description');
    expect(both).toMatchObject({ fit: 4, reach: 'open', category: 'Writer', status: 'ready', waiting: 'status' });
  });

  it('leaves out one whose job a person moved since', () => {
    const moved = job('1', { status: 'expired' });
    const proposal = status(moved, { status: 'skipped', note: 'No' }, 'new');
    expect(isStale(proposal)).toBe(true);
    expect(withProposals([moved], [proposal])).toEqual([moved]);
    expect(isStale(edit(job('1'), { title: { from: 'Another', to: 'Third' } }))).toBe(true);
    expect(isStale(edit(job('1'), { title: { from: 'Unity Developer', to: 'Third' } }))).toBe(false);
  });

  it('puts several ratings on one card, and leaves one alone as it is', () => {
    const [one, two] = [fit(job('1'), { fit: 4 }), fit(job('2'), { fit: 1 })];
    const other = edit(job('3'), paid);
    expect(cardsOf([other, one, two])).toEqual({ ratings: [one, two], others: [other], count: 2 });
    expect(cardsOf([other, one])).toEqual({ ratings: [], others: [other, one], count: 2 });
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
    expect(changesOf(edit(job('1'), { ...paid, description: { from: 'Old', to: 'New' } }))).toEqual([
      { label: 'Where', after: 'Remote' },
      { label: 'Pay', after: '$10' },
      { label: 'Category', before: 'Writer', after: 'Nothing' },
    ]);
  });
});

describe("what discarding a job's drafts throws away", () => {
  const documents: Drafts['documents'] = [{ id: 'c', slot: 'cv', name: 'My CV', isSent: false, sentAt: null }, { id: 'l', slot: 'letter', name: 'My letter', isSent: false, sentAt: null }];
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
