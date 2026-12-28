import { expect, test } from 'vitest';
import { applyAt, boardOf, careersPage, SHOWN, type Board } from '../src/jobs/search.ts';

test.each([
  ['https://job-boards.greenhouse.io/tidepool/jobs/123?gh_src=x', { system: 'greenhouse', slug: 'tidepool', region: '' }],
  ['https://boards.greenhouse.io/embed/job_board?for=tidepool', { system: 'greenhouse', slug: 'tidepool', region: '' }],
  ['jobs.lever.co/tidepool', { system: 'lever', slug: 'tidepool', region: '' }],
  ['https://jobs.eu.lever.co/tidepool/1-2-3/apply', { system: 'lever', slug: 'tidepool', region: 'eu' }],
  ['https://jobs.ashbyhq.com/tidepool', { system: 'ashby', slug: 'tidepool', region: '' }],
  ['https://apply.workable.com/tidepool/j/ABC/', { system: 'workable', slug: 'tidepool', region: '' }],
  ['https://jobs.smartrecruiters.com/TidePool/123-tester', { system: 'smartrecruiters', slug: 'TidePool', region: '' }],
  ['https://tidepool.teamtailor.com/jobs', { system: 'teamtailor', slug: 'tidepool', region: '' }],
  ['https://tidepool.recruitee.com/o/tester', { system: 'recruitee', slug: 'tidepool', region: '' }],
  ['https://tidepool.bamboohr.com/careers/12', { system: 'bamboohr', slug: 'tidepool', region: '' }],
  ['https://tidepool.breezy.hr/p/abc', { system: 'breezy', slug: 'tidepool', region: '' }],
])('finds the board in %s, and its page leads back to it', (address, place) => {
  expect(boardOf(address)).toEqual(place);
  expect(boardOf(careersPage(place)!)).toEqual(place);
});

test.each(['', 'tidepool', 'https://tidepool.test/careers', 'https://jobs.lever.co/', 'https://notgreenhouse.io/tidepool', 'https://breezy.hr/', 'https://www.linkedin.com/jobs/view/1'])('has no board for "%s"', (address) => {
  expect(boardOf(address)).toBeNull();
});

test.each([
  ['https://job-boards.greenhouse.io/tidepool/jobs/123?gh_src=x', 'https://job-boards.greenhouse.io/tidepool/jobs/123?gh_src=x#application-form'],
  ['https://jobs.eu.lever.co/tidepool/1-2-3', 'https://jobs.eu.lever.co/tidepool/1-2-3/apply'],
  ['https://jobs.lever.co/tidepool/1-2-3/apply', 'https://jobs.lever.co/tidepool/1-2-3/apply'],
  ['https://jobs.ashbyhq.com/tidepool/1-2-3', 'https://jobs.ashbyhq.com/tidepool/1-2-3/application'],
  ['https://apply.workable.com/tidepool/j/ABC/', 'https://apply.workable.com/tidepool/j/ABC/apply'],
  ['https://jobs.smartrecruiters.com/TidePool/123-tester', 'https://jobs.smartrecruiters.com/TidePool/123-tester?oga=true'],
  ['https://tidepool.teamtailor.com/jobs/1-tester', 'https://tidepool.teamtailor.com/jobs/1-tester/applications/new'],
  ['https://tidepool.recruitee.com/o/tester', 'https://tidepool.recruitee.com/o/tester/c/new'],
  ['https://tidepool.breezy.hr/p/abc', 'https://tidepool.breezy.hr/p/abc/apply'],
])('finds the form of %s', (url, form) => {
  expect(applyAt({ url, system: null, board: null, finds: [] })).toEqual({ url: form, isForm: true });
});

test('opens the post when nobody knows where its form is, and the one of the studio first', () => {
  const [own, linkedIn] = ['https://careers.tidepool.test/jobs/1', 'https://www.linkedin.com/jobs/view/1'];
  const studio = (url: string) => [{ via: 'linkedin', url: linkedIn }, { via: 'studios', url }];
  expect(applyAt({ url: null, system: null, board: null, finds: [] })).toBeNull();
  expect(applyAt({ url: linkedIn, system: null, board: null, finds: [] })).toEqual({ url: linkedIn, isForm: false });
  expect(applyAt({ url: linkedIn, system: null, board: null, finds: studio(own) })).toEqual({ url: own, isForm: false });
  expect(applyAt({ url: linkedIn, system: null, board: null, finds: studio('https://jobs.lever.co/tidepool/1') })).toEqual({ url: 'https://jobs.lever.co/tidepool/1/apply', isForm: true });
  // Only the board says what is behind a studio's own address.
  expect(applyAt({ url: own, system: 'teamtailor', board: null, finds: [] })).toEqual({ url: `${own}/applications/new`, isForm: true });
  expect(applyAt({ url: `${own}?gh_jid=1`, system: 'greenhouse', board: null, finds: [] })).toEqual({ url: `${own}?gh_jid=1`, isForm: false });
  expect(applyAt({ url: `${own}?gh_jid=1`, system: 'greenhouse', board: 'tidepool', finds: [] })).toEqual({ url: 'https://job-boards.greenhouse.io/embed/job_app?for=tidepool&token=1', isForm: true });
});

test('a paused studio is not counted as one that fails', () => {
  const board: Board = { id: '1', system: 'lever', slug: 'x', region: '', name: 'X', field: 'games', is_on: false, is_new: false, is_auto: false, read_at: null, last_error: 'It answered 404' };
  expect(SHOWN['Not answering'](board)).toBe(false);
  expect(SHOWN.Paused(board)).toBe(true);
  expect(SHOWN['Not answering']({ ...board, is_on: true })).toBe(true);
});
