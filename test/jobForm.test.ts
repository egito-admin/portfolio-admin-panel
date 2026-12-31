import { expect, it } from 'vitest';
import type { JobSays } from '../src/jobs/api.ts';
import { asText, changesIn, NOTHING } from '../src/jobs/form.ts';
import { jobIn, jobPath } from '../src/jobs/route.ts';

const says: JobSays = { title: 'Unity Developer', company: 'Tin Robot', url: null, location: 'Oslo', is_remote: false, pay: '', posted_at: '2026-12-20T15:00:00+00:00', reach: 'open', category_id: 'c', fit: 4, fit_notes: '', description: 'Text' };

it('saves only what someone changed of a job', () => {
  const form = asText(says);
  expect(form).toMatchObject({ url: '', is_remote: 'false', posted_at: '2026-12-20', fit: '4' });
  expect(changesIn(form, asText(says))).toEqual({});
  expect(changesIn({ ...form, title: ' Unity Developer ', is_remote: 'true', posted_at: '2026-12-21', fit: '', category_id: '', url: 'https://tin.test/1' }, asText(says))).toEqual({
    is_remote: true, posted_at: '2026-12-21T12:00:00Z', fit: null, category_id: null, url: 'https://tin.test/1',
  });
});

it('leaves out of a new job what nobody wrote', () => {
  expect(changesIn({ ...NOTHING, title: 'Writer', company: 'Driftwood', is_remote: 'false' }, NOTHING)).toEqual({ title: 'Writer', company: 'Driftwood', is_remote: false });
});

it('has an address of its own for each job', () => {
  const id = '3f2a91bc-1111-4111-8111-111111111111';
  expect(jobIn(jobPath(id))).toBe(id);
  expect(jobIn('/jobs')).toBeNull();
});
