import { describe, expect, it } from 'vitest';
import { ago, byMonth, dayHere, madeOn, versionTime } from '../src/content/time.ts';

it('keeps a day without a time on that day, wherever it is read', () => {
  for (const day of ['2026-12-20', '2026-12-20T00:00:00+00:00']) expect(madeOn(dayHere(day))).toBe('Dec 20, 2026');
  expect(dayHere('2026-12-20T15:30:00Z')).toBe('2026-12-20T15:30:00Z');
});

describe('short card times', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  const before = (seconds: number) => new Date(now - seconds * 1000).toISOString();

  it('counts minutes, hours and days, then gives the date', () => {
    expect(ago(before(20), now)).toBe('just now');
    expect(ago(before(5 * 60), now)).toBe('5 min. ago');
    expect(ago(before(3 * 3600), now)).toBe('3 hr. ago');
    expect(ago(before(30 * 3600), now)).toBe('yesterday');
    expect(ago(before(3 * 86400), now)).toBe('3 days ago');
    expect(ago('2026-12-01T12:00:00Z', now)).toBe('Dec 1');
  });
});

describe('version history times', () => {
  // Built from local times, since the history shows the reader's own.
  const now = new Date(2026, 11, 19, 12, 0).getTime();
  const at = (...parts: [number, number, number, number, number]) => new Date(...parts).toISOString();

  it('names a version by its date and time, with the year only when it is not this one', () => {
    expect(versionTime(at(2026, 11, 1, 1, 18), now)).toBe('December 1, 1:18 AM');
    expect(versionTime(at(2026, 10, 30, 23, 56), now)).toBe('November 30, 11:56 PM');
    expect(versionTime(at(2025, 10, 30, 23, 56), now)).toBe('November 30, 2025, 11:56 PM');
  });

  it('groups versions by month, newest first', () => {
    const entries = [at(2026, 11, 18, 9, 0), at(2026, 11, 1, 1, 18), at(2026, 10, 30, 23, 56), at(2025, 10, 2, 8, 0)].map((date) => ({ date }));
    expect(byMonth(entries, now).map((group) => [group.month, group.entries.length])).toEqual([
      ['This month', 2],
      ['November', 1],
      ['November 2025', 1],
    ]);
  });
});
