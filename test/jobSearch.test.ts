import { expect, test } from 'vitest';
import { boardOf, careersPage, SHOWN, type Board } from '../src/jobs/search.ts';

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

test('a paused studio is not counted as one that fails', () => {
  const board: Board = { id: '1', system: 'lever', slug: 'x', region: '', name: 'X', field: 'games', is_on: false, is_new: false, read_at: null, last_error: 'It answered 404' };
  expect(SHOWN['Not answering'](board)).toBe(false);
  expect(SHOWN.Paused(board)).toBe(true);
  expect(SHOWN['Not answering']({ ...board, is_on: true })).toBe(true);
});
