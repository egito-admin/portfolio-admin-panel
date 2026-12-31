/** What someone writes about a job in a form (JobForm.tsx), as text, and what of it goes to the database. */
import { dayOf } from './track.ts';
import type { JobSays } from './api.ts';

export type JobText = Record<keyof JobSays, string>;
export const NOTHING: JobText = { title: '', company: '', url: '', location: '', is_remote: '', pay: '', posted_at: '', reach: '', category_id: '', fit: '', fit_notes: '', description: '' };

/** A job as its form shows it. */
export const asText = (says: JobSays): JobText => ({
  ...NOTHING,
  ...Object.fromEntries(Object.entries(says).map(([field, value]) => [field, value === null ? '' : String(value)])),
  posted_at: says.posted_at ? dayOf(says.posted_at) : '',
});

const asValue: { [Field in keyof JobSays]?: (text: string) => JobSays[Field] } = {
  url: (text) => text || null,
  is_remote: (text) => (text ? text === 'true' : null),
  // Noon, so it's the same day wherever it's read.
  posted_at: (text) => (text ? `${text}T12:00:00Z` : null),
  reach: (text) => text || null,
  category_id: (text) => text || null,
  fit: (text) => (text ? Number(text) : null),
};

/** What's different in a form from how it started, ready to save. */
export const changesIn = (form: JobText, before: JobText): Partial<JobSays> =>
  Object.fromEntries((Object.keys(NOTHING) as (keyof JobSays)[]).filter((field) => form[field].trim() !== before[field].trim()).map((field) => [field, asValue[field] ? asValue[field](form[field].trim()) : form[field].trim()]));
