/** What narrows the list of jobs down. Null, or no days, lets every job through. */
import { roleOf, sourceName, type Job } from './stats.ts';

export interface JobFilters {
  /** A category's name, or '' for the jobs without one. */
  category: string | null;
  /** The kind of work, read from the title. */
  role: string | null;
  reach: string | null;
  source: string | null;
  /** Posted in the last so many days. */
  days: number | null;
  /** Posted or edited in the last so many days. */
  editedDays: number | null;
}
export const NO_FILTERS: JobFilters = { category: null, role: null, reach: null, source: null, days: null, editedDays: null };
export const DAYS: Record<number, string> = { 1: 'The last day', 7: 'The last 7 days', 30: 'The last 30 days' };

const DAY = 24 * 60 * 60 * 1000;
type Shown = Pick<Job, 'title' | 'category' | 'reach' | 'finds' | 'posted_at' | 'edited_at' | 'found_at'>;

/** When it was edited, if that was at least a day after it was posted. Many are touched up right away. */
export const editedLater = ({ posted_at, edited_at }: Pick<Job, 'posted_at' | 'edited_at'>) => (edited_at && (!posted_at || Date.parse(edited_at) - Date.parse(posted_at) >= DAY) ? edited_at : null);

export function passes(job: Shown, { category, role, reach, source, days, editedDays }: JobFilters, now: number): boolean {
  // One that doesn't say when it was posted was up at least when it was found.
  const postedAt = job.posted_at ?? job.found_at;
  const isWithin = (moment: string, most: number | null) => most === null || now - Date.parse(moment) <= most * DAY;
  return (
    (category === null || (job.category ?? '') === category) &&
    (role === null || roleOf(job.title) === role) &&
    (reach === null || job.reach === reach) &&
    (source === null || job.finds.some(({ via }) => sourceName(via) === source)) &&
    isWithin(postedAt, days) &&
    isWithin(editedLater(job) ?? postedAt, editedDays)
  );
}

/** What there is to pick from, each once. */
export const rolesOf = (jobs: Shown[]) => [...new Set(jobs.map(({ title }) => roleOf(title)))].sort();
export const sourcesOf = (jobs: Shown[]) => [...new Set(jobs.flatMap(({ finds }) => finds.map(({ via }) => sourceName(via))))].sort();
