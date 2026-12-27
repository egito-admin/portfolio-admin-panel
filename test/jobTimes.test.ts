/** When the sources of jobs are read. The times are Brazil's, 3 hours behind UTC. */
import { expect, test } from 'vitest';
import type { Service } from '../src/jobs/search.ts';
import { dayInBrazil, inTheWay, isQuiet, isSearching, lastRuns, nextRun, runsOf, timesProblem, type Times } from '../src/jobs/times.ts';

const NIGHT = { from: '23:00', to: '06:00' };
const times = (over: Partial<Times> = {}): Times => ({ via: 'theirstack', every_minutes: 180, first_run: null, last_run: null, window_minutes: null, asked_at: null, is_by_hand: false, result: null, result_at: null, ...over });

test('the last run is one of the runs after the first, outside of the quiet time', () => {
  expect(lastRuns('09:00', 180, NIGHT)).toEqual(['12:00', '15:00', '18:00', '21:00']);
  expect(lastRuns('08:00', 180, NIGHT)).toEqual(['11:00', '14:00', '17:00', '20:00']);
  expect(lastRuns('08:00', 180, null)).toEqual(['11:00', '14:00', '17:00', '20:00', '23:00']);
  expect(lastRuns('22:00', 180, null)).toEqual([]);
});
test('the quiet time can go past midnight, and a run can start at its end', () => {
  expect(['22:59', '23:00', '00:00', '05:59', '06:00'].map((time) => isQuiet(time, NIGHT))).toEqual([false, true, true, true, false]);
  expect(['11:59', '12:00', '14:00'].map((time) => isQuiet(time, { from: '12:00', to: '14:00' }))).toEqual([false, true, false]);
});
test('says when it runs next', () => {
  const at = (time: string) => new Date(`2026-12-26T${time}:00-03:00`);
  expect(runsOf(times(), NIGHT)).toEqual(['06:00', '09:00', '12:00', '15:00', '18:00', '21:00']);
  const own = times({ first_run: '09:00', last_run: '18:00' });
  expect(nextRun(own, NIGHT, null, at('09:00'))).toBe('12:00');
  expect(nextRun(own, NIGHT, null, at('18:01'))).toBe('Tomorrow, 09:00');
  expect(nextRun(times({ every_minutes: 1440, first_run: '09:00' }), null, null, at('08:00'))).toBe('09:00');
});
test('says why some times can not be saved', () => {
  const problem = (every_minutes: number, first_run: string | null, last_run: string | null) => timesProblem({ every_minutes, first_run, last_run, window_minutes: null }, NIGHT);
  expect([problem(180, null, null), problem(180, '09:00', '21:00'), problem(1440, '09:00', null), problem(10, '08:00', '22:50')]).toEqual([null, null, null, null]);
  expect(problem(180, '05:00', '20:00')).toContain('quiet time');
  expect(problem(10, '08:00', '23:10')).toContain('quiet time');
  expect(problem(180, '22:00', null)).toContain('no second run');
  expect(problem(1440, null, null)).toBe('Pick when it runs.');
  expect(problem(10, '08:00', '20:05')).toBe('The runs are 10 minutes apart from the first, so the last one can be at 20:00 or 20:10.');
});
test('one at a random time says from when to when, and needs all of it free', () => {
  const at = (time: string) => new Date(`2026-12-26T${time}:00-03:00`);
  const own = times({ every_minutes: 1440, first_run: '06:00', window_minutes: 240 });
  expect([nextRun(own, NIGHT, null, at('07:00')), nextRun(own, NIGHT, '2026-12-25T10:00:00Z', at('07:00')), nextRun(own, NIGHT, '2026-12-26T09:30:00Z', at('07:00')), nextRun(own, NIGHT, null, at('10:00'))]).toEqual(['06:00 to 10:00', '06:00 to 10:00', 'Tomorrow, 06:00 to 10:00', 'Tomorrow, 06:00 to 10:00']);
  expect(timesProblem(own, NIGHT)).toBeNull();
  expect([timesProblem({ ...own, first_run: '05:00' }, NIGHT), timesProblem({ ...own, first_run: '19:30' }, NIGHT)]).toEqual([expect.stringContaining('05:00 to 09:00'), expect.stringContaining('19:30 to 23:30')]);
  expect(timesProblem({ ...own, first_run: '20:30' }, null)).toBe('It needs 4 hours that day, so it can start until 20:00.');
  expect(inTheWay({ from: '08:00', to: '09:00' }, [own])).toEqual([own]);
  expect(inTheWay({ from: '10:00', to: '11:00' }, [own])).toEqual([]);
});
test('a quiet time names the sources in its way', () => {
  const all = [times({ via: 'a', first_run: '05:00', last_run: '20:00' }), times({ via: 'b', first_run: '08:00', last_run: '23:00' }), times({ via: 'c' }), times({ via: 'd', first_run: '09:00', last_run: '21:00' })];
  expect(inTheWay(NIGHT, all).map(({ via }) => via)).toEqual(['a', 'b']);
});
test('counts days by Brazil, where 1 AM in UTC is still the day before', () => {
  expect(dayInBrazil(new Date('2027-01-01T01:00:00Z'))).toBe('2026-12-31');
});
test('a search is going on until all of it is there, and not for one that broke', () => {
  const service = (over: Partial<Service> = {}): Service => ({ via: 'theirstack', has_key: true, is_on: true, monthly_limit: 1, used_on: '2026-12-26', used_month: 0, read_at: null, error: null, pending: [], busy_until: null, ...over });
  const now = Date.parse('2026-12-26T12:00:00Z');
  const asked = times({ asked_at: '2026-12-26T11:59:00Z' });
  const started = times({ is_by_hand: true });
  expect([isSearching(asked, service(), now), isSearching(asked, service({ is_on: false }), now), isSearching(times(), service({ pending: [{}] }), now)]).toEqual([true, false, true]);
  expect([isSearching(started, service({ busy_until: '2026-12-26T12:04:00Z' }), now), isSearching(started, service({ busy_until: '2026-12-26T11:00:00Z' }), now)]).toEqual([true, false]);
  expect([isSearching(times()), isSearching(started)]).toEqual([false, true]);
});
