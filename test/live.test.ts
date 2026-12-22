// Reading the collector's events a page at a time (src/analytics/live.ts).
import { describe, expect, test } from 'vitest';
import { readAll, type ExportPage } from '../src/analytics/live.ts';

const page = (ids: string[], next: string | null): ExportPage => ({
  website_event: ids.map((event_id) => ({ event_id, event_type: 1, city: null })),
  event_data: ids.map((website_event_id) => ({ website_event_id, data_key: 'game', number_value: null })),
  next,
});

describe('readAll', () => {
  test('follows every page, in order, and gives text or null as a CSV would', async () => {
    const asked: string[] = [];
    const pages: Record<string, ExportPage> = { '': page(['a', 'b'], '2026-12-01 10:00:00.000'), '2026-12-01 10:00:00.000': page(['c'], null) };
    const { records, eventData } = await readAll(async (since) => (asked.push(since), pages[since]));
    expect(asked).toEqual(['', '2026-12-01 10:00:00.000']);
    expect(records.map((row) => row.event_id)).toEqual(['a', 'b', 'c']);
    expect(records[0]).toEqual({ event_id: 'a', event_type: '1', city: null });
    expect(eventData).toHaveLength(3);
  });

  test('stops when a page would start over instead of moving on', async () => {
    const stuck = page(['a'], '2026-12-01 10:00:00.000');
    await expect(readAll(async () => stuck)).rejects.toThrow('the same events twice');
  });

  test("passes on the function's refusal", async () => {
    await expect(readAll(async () => Promise.reject(new Error("Your role can't do that.")))).rejects.toThrow("Your role can't do that.");
  });
});
