/** Which pile a job is in, and what narrows a pile down. Null, or no days, lets every job through. */
import { outcomeOf, roleOf, sourceName, type Job } from './stats.ts';

/** Every job is in one of these. A favorite is one nobody decided about yet, so it leaves once someone applies or rejects it. */
export type Pile = 'New' | 'Favorites' | 'Applied' | 'Rejected';
export const pileOf = (job: Pick<Job, 'is_applied' | 'status' | 'is_favorite'>): Pile => {
  const outcome = outcomeOf(job);
  return outcome === 'applied' ? 'Applied' : outcome === 'rejected' ? 'Rejected' : job.is_favorite ? 'Favorites' : 'New';
};

/** The folders by how well a job fits, the best first. */
export const FITS = [5, 4, 3, 2, 1];
export const NOT_RATED = 0;

export interface JobFilters {
  /** A category's name, or '' for the jobs without one. */
  category: string | null;
  /** How well it fits, from 1 to 5, or NOT_RATED. */
  fit: number | null;
  /** The kind of work, read from the title. */
  role: string | null;
  reach: string | null;
  isRemote: boolean | null;
  source: string | null;
  /** Posted in the last so many days. */
  days: number | null;
  /** Posted or edited in the last so many days. */
  editedDays: number | null;
}
export const NO_FILTERS: JobFilters = { category: null, fit: null, role: null, reach: null, isRemote: null, source: null, days: null, editedDays: null };
export const DAYS: Record<number, string> = { 1: 'Last day', 7: 'Last 7 days', 30: 'Last 30 days' };

const DAY = 24 * 60 * 60 * 1000;
type Shown = Pick<Job, 'title' | 'category' | 'fit' | 'reach' | 'is_remote' | 'finds' | 'posted_at' | 'edited_at' | 'found_at'>;

/** When it was edited, if that was at least a day after it was posted. Many are touched up right away. */
export const editedLater = ({ posted_at, edited_at }: Pick<Job, 'posted_at' | 'edited_at'>) => (edited_at && (!posted_at || Date.parse(edited_at) - Date.parse(posted_at) >= DAY) ? edited_at : null);

export function passes(job: Shown, { category, fit, role, reach, isRemote, source, days, editedDays }: JobFilters, now: number): boolean {
  // One that doesn't say when it was posted was up at least when it was found.
  const postedAt = job.posted_at ?? job.found_at;
  const isWithin = (moment: string, most: number | null) => most === null || now - Date.parse(moment) <= most * DAY;
  return (
    (category === null || (job.category ?? '') === category) &&
    (fit === null || (job.fit ?? NOT_RATED) === fit) &&
    (role === null || roleOf(job.title) === role) &&
    (reach === null || job.reach === reach) &&
    (isRemote === null || job.is_remote === isRemote) &&
    (source === null || job.finds.some(({ via }) => sourceName(via) === source)) &&
    isWithin(postedAt, days) &&
    isWithin(editedLater(job) ?? postedAt, editedDays)
  );
}

/** What there is to pick from, each once. */
export const rolesOf = (jobs: Shown[]) => [...new Set(jobs.map(({ title }) => roleOf(title)))].sort();
export const sourcesOf = (jobs: Shown[]) => [...new Set(jobs.flatMap(({ finds }) => finds.map(({ via }) => sourceName(via))))].sort();
