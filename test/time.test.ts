import { describe, expect, it } from 'vitest';
import { ago } from '../src/content/time.ts';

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
