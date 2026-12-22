/**
 * Reading everything the collector has. Its rows use Umami's column names, so readEvents
 * reads them as it read Umami's exports.
 */
import type { CsvRecord } from './csv.ts';

type Row = Record<string, string | number | null>;

/** One answer of the collector's export: events oldest first, and where the next one starts. */
export interface ExportPage {
  website_event: Row[];
  event_data: Row[];
  next: string | null;
}

/** Reads the events after `since`. An empty `since` starts from the first one. */
export type LoadPage = (since: string) => Promise<ExportPage>;

/** JSON values as the CSV parser would have given them: text, or null for nothing. */
const asRecord = (row: Row): CsvRecord => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, value === null ? null : String(value)]));

/** Every event the collector has, a page at a time. */
export async function readAll(load: LoadPage): Promise<{ records: CsvRecord[]; eventData: CsvRecord[] }> {
  const records: CsvRecord[] = [];
  const eventData: CsvRecord[] = [];
  let since: string | null = '';
  while (since !== null) {
    const page: ExportPage = await load(since);
    records.push(...page.website_event.map(asRecord));
    eventData.push(...page.event_data.map(asRecord));
    // Each page starts after the last one's final event. One that doesn't would never end.
    if (page.next !== null && page.next <= since) throw new Error('The collector answered the same events twice.');
    since = page.next;
  }
  return { records, eventData };
}
