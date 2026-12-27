/**
 * What the job report counts, from the jobs, the counts of the ones that didn't match, and who did
 * what. Everything is an entry on the day it happened: a job that was found, one that someone
 * applied to, one that someone rejected. So "last 7 days" means the same for each number.
 */
import { addDays, bucketOf, clock, granularityOver, type Granularity, type Span } from '../analytics/explore.ts';
import { boardOf } from './search.ts';

/** Where a source had a job, and when it was read there. */
export interface Find {
  via: string;
  url: string | null;
  at: string;
}
/** Something in the way of a job, and how serious it is. The search and Claude say so. */
export interface Obstacle {
  text: string;
  level: 'high' | 'medium' | 'low';
}
/** From the worst. */
export const LEVELS: Record<Obstacle['level'], string> = { high: 'Pretty bad for you', medium: 'Complicated, but reasonable', low: 'Just so you know' };
const ORDER = Object.keys(LEVELS);
export const worstFirst = (obstacles: Obstacle[]) => [...obstacles].sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
/** Sorts by how much is in the way: a single bad one weighs more than any number of the others. */
export const weightOf = (obstacles: Obstacle[]) => ORDER.map((level) => String(obstacles.filter((one) => one.level === level).length).padStart(2, '0')).join('');

/** Someone at a company to write to about a job. */
export interface Contact {
  id: string;
  name: string;
  role: string;
  url: string | null;
  state: 'todo' | 'written' | 'answered';
  state_at: string | null;
  /** What to write to them, or what was written. */
  note: string;
  /** Goes up with each change, so nobody saves over one they haven't seen. */
  version: number;
}

/** A row of the database's job_facts. */
export interface Job {
  id: string;
  company: string;
  title: string;
  url: string | null;
  location: string;
  pay: string;
  found_at: string;
  posted_at: string | null;
  /** When the post last changed. Only some sources say. */
  edited_at: string | null;
  reach: string | null;
  reach_why: string;
  /** Null when nobody knows. */
  is_remote: boolean | null;
  blockers: Obstacle[];
  status: string;
  status_at: string;
  status_note: string;
  is_applied: boolean;
  applied_at: string | null;
  applied_by: string | null;
  category: string | null;
  field: string | null;
  finds: Find[];
  rejected_by: string | null;
  /** Who to write to there: whoever posted it, when the source says so, and who a person added. */
  people: Contact[];
  /** How well it fits, from 1 to 5, and why. Null until Claude looked. */
  fit: number | null;
  fit_notes: string;
  is_favorite: boolean;
  /** What its studio posts jobs on, and the studio's name there. */
  system: string | null;
  board: string | null;
  /** What to do next. A day without words is for what its status asks for by itself, like following up. */
  next_step: string;
  next_on: string | null;
  /** The moment, for one with a time. */
  next_at: string | null;
  /** What to write to them when they don't answer. */
  follow_up: string;
  /** Who helped, as far as whoever reads it may know. */
  helpers: string[];
}
export type Reason = 'title' | 'place' | 'closed';
export interface Miss {
  id: number;
  via: string;
  url: string;
  company: string;
  title: string;
  location: string;
  reason: Reason;
  why: string;
  found_at: string;
  posted_at: string | null;
  edited_at: string | null;
}
export interface MissCount {
  day: string;
  via: string;
  host: string | null;
  reason: Reason;
  jobs: number;
}

const SOURCES: Record<string, string> = { studios: "Studios' own boards", linkedin: 'LinkedIn emails', theirstack: 'TheirStack', fantastic: 'Fantastic Jobs', bebity: 'LinkedIn Jobs Scraper', reddit: 'Reddit', remotegamejobs: 'Remote Game Jobs', workwithindies: 'Work With Indies', gamejobs: 'GameJobs.co', gamesjobsindex: 'Games Jobs Index', hand: 'Added by hand', import: 'Imported' };
export const sourceName = (via: string) => SOURCES[via] ?? via;
export const REASONS: Record<Reason, string> = { title: 'Its title', place: "Doesn't say I can take it", closed: "Says I can't take it" };
export const REACH: Record<string, string> = { open: 'Possible from Brazil', helps: 'Helps with moving', ask: "Doesn't say" };
/** Where the work is done, by `is_remote`. */
export const PLACES: Record<string, string> = { true: 'Remote', false: 'On-site' };
const KINDS: Record<string, string> = { games: 'Games', ai: 'AI' };

const STUDIO = "The studio's own page";
const SITES: [RegExp, string][] = [[/(^|\.)linkedin\./, 'LinkedIn'], [/(^|\.)indeed\./, 'Indeed'], [/(^|\.)glassdoor\./, 'Glassdoor'], [/(^|\.)reddit\./, 'Reddit']];
/** The site a post was on, which isn't always who found it: a service reads many. */
export function siteOf(via: string, host: string | null | undefined): string {
  if (via === 'studios') return STUDIO;
  if (!host) return 'No address';
  return SITES.find(([at]) => at.test(host))?.[1] ?? (boardOf(`${host}/x`) ? STUDIO : host.replace(/^www\./, ''));
}
const siteOfFind = ({ via, url }: Find) => siteOf(via, url ? URL.parse(url)?.hostname : null);

/** The first one that fits, so what says more comes first. */
const ROLES: [string, RegExp][] = [
  ['QA and testing', /\b(qa|quality|test|tests|tester|testing|sdet|testador\w*|qualidade)\b/i],
  ['Localization', /locali[sz]|translat|linguist|tradu[tç]/i],
  ['Writing and narrative', /narrat|writer|writing|roteir|redator|editor\b/i],
  ['Marketing and community', /communit|comunidade|social media|marketing|\bbrand|influencer|\bpr\b/i],
  ['Support', /support|suporte|customer|player experience|atendimento/i],
  ['Production', /produc|produt|project manage|scrum|gerente de projeto/i],
  ['AI', /prompt|\bllm|annotat|data label|\bai train|machine learning/i],
  ['Art and audio', /\bart|anima[td]|\bvfx|audio|sound|music|illustrat/i],
  ['Programming', /program|engineer|developer|software|unity|unreal|desenvolved|engenheir/i],
  ['Design', /design/i],
];
export const roleOf = (title: string) => ROLES.find(([, words]) => words.test(title))?.[0] ?? 'Other';

/** What became of a post: nobody decided yet, or someone applied or rejected it, or it didn't match. */
export const OUTCOMES = { applied: 'Applied', rejected: 'Rejected', open: 'Not decided', missed: "Didn't match" } as const;
export type Outcome = keyof typeof OUTCOMES;
export const outcomes = Object.keys(OUTCOMES) as Outcome[];
export const outcomeOf = ({ is_applied, status }: Pick<Job, 'is_applied' | 'status'>): Outcome => (is_applied ? 'applied' : status === 'skipped' ? 'rejected' : 'open');
/** Where a company answered something, even no. */
const ANSWERED = ['talking', 'interview', 'interviewed', 'hired', 'finished', 'rejected'];
export const isAnswered = ({ is_applied, status }: Pick<Job, 'is_applied' | 'status'>) => is_applied && ANSWERED.includes(status);

export const COUNTS = { found: 'Found', matched: 'Matched', applied: 'Applied', rejected: 'Rejected' } as const;
export type Count = keyof typeof COUNTS;

export const DIMENSIONS = { source: 'Source', site: 'Site', role: 'Role', kind: 'Kind of company', company: 'Company', reach: 'Eligibility', person: 'Who', reason: "Why it didn't match" } as const;
export type Dimension = keyof typeof DIMENSIONS;

export interface Entry {
  what: 'matched' | 'missed' | 'applied' | 'rejected';
  day: string;
  /** How many posts it stands for. */
  jobs: number;
  outcome: Outcome;
  /** One post can have several sources and sites. */
  values: Partial<Record<Dimension, string[]>>;
  words: string;
  job: Job | null;
}

const once = (values: string[]) => [...new Set(values)];

export function entriesOf(jobs: Job[], misses: MissCount[], nameOf: (user: string) => string, timeZone: string): Entry[] {
  const dayOf = (moment: string) => clock(new Date(moment), timeZone).date;
  const entries: Entry[] = misses.map(({ day, via, host, reason, jobs: count }) => {
    const values = { source: [sourceName(via)], site: [siteOf(via, host)], reason: [REASONS[reason]] };
    return { what: 'missed', day, jobs: count, outcome: 'missed', values, words: Object.values(values).join(' ').toLowerCase(), job: null };
  });
  for (const job of jobs) {
    const outcome = outcomeOf(job);
    const values = {
      source: once(job.finds.map(({ via }) => sourceName(via))),
      site: once(job.finds.map(siteOfFind)),
      role: [roleOf(job.title)],
      kind: [KINDS[job.field ?? ''] ?? 'Not a followed studio'],
      company: [job.company],
      reach: [REACH[job.reach ?? ''] ?? 'Not checked'],
    };
    const words = [job.title, job.company, job.location, ...values.source, ...values.site].join(' ').toLowerCase();
    const add = (what: Entry['what'], moment: string, by: string | null) => entries.push({ what, day: dayOf(moment), jobs: 1, outcome, values: by ? { ...values, person: [nameOf(by)] } : values, words, job });
    // The old spreadsheet's weren't found by the search, and one without a date goes on the day it was posted.
    if (job.finds.some(({ via }) => via !== 'import')) add('matched', job.found_at, null);
    if (outcome === 'applied') add('applied', job.applied_at ?? job.posted_at ?? job.status_at, job.applied_by);
    if (outcome === 'rejected') add('rejected', job.status_at, job.rejected_by);
  }
  return entries.sort((a, b) => a.day.localeCompare(b.day));
}

export interface Filters extends Span {
  values: Partial<Record<Dimension, string[]>>;
  search: string;
}
export const noFilters = (): Filters => ({ from: null, to: null, values: {}, search: '' });

/** The entries that fit. Each value picked in a dimension adds, and each dimension narrows. `except` keeps a list of values whole. */
export function filterEntries(entries: Entry[], { from, to, values, search }: Filters, except?: Dimension): Entry[] {
  const wanted = search.trim().toLowerCase();
  const picked = (Object.entries(values) as [Dimension, string[]][]).filter(([dimension, list]) => dimension !== except && list.length);
  return entries.filter((entry) => (!from || entry.day >= from) && (!to || entry.day <= to) && (!wanted || entry.words.includes(wanted)) && picked.every(([dimension, list]) => entry.values[dimension]?.some((value) => list.includes(value))));
}

export const counts = (count: Count, { what }: Entry) => (count === 'found' ? what === 'matched' || what === 'missed' : what === count);
export const sum = (entries: Entry[]) => entries.reduce((total, { jobs }) => total + jobs, 0);
const zero = (): Record<Outcome, number> => ({ applied: 0, rejected: 0, open: 0, missed: 0 });

export interface Share {
  value: string;
  jobs: number;
  byKind: Record<Outcome, number>;
}
/** How many for each value of a dimension, most first. */
export function sharesOf(entries: Entry[], dimension: Dimension): Share[] {
  const shares = new Map<string, Share>();
  for (const { values, jobs, outcome } of entries) {
    for (const value of values[dimension] ?? []) {
      const share = shares.get(value) ?? { value, jobs: 0, byKind: zero() };
      share.jobs += jobs;
      share.byKind[outcome] += jobs;
      shares.set(value, share);
    }
  }
  return [...shares.values()].sort((a, b) => b.jobs - a.jobs || a.value.localeCompare(b.value));
}

export interface Slice {
  key: string;
  from: string;
  to: string;
  byKind: Record<Outcome, number>;
}
/** The entries over time, with the empty days too, across the whole span when there's one. */
export function slicesOf(entries: Entry[], span: Span): { slices: Slice[]; granularity: Granularity } {
  const from = span.from ?? entries[0]?.day;
  const to = span.to ?? entries.at(-1)?.day;
  if (!from || !to || from > to) return { slices: [], granularity: 'day' };
  const granularity = granularityOver((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1);
  const slices = new Map<string, Slice>();
  for (let day = from; day <= to; ) {
    const { key, from: start, to: end } = bucketOf(day, '00', granularity);
    slices.set(key, { key, from: start, to: end, byKind: zero() });
    day = addDays(end, 1);
  }
  for (const { day, jobs, outcome } of entries) slices.get(bucketOf(day, '00', granularity).key)!.byKind[outcome] += jobs;
  return { slices: [...slices.values()], granularity };
}

export interface Compared {
  value: string;
  found: number;
  matched: number;
  /** Matches that no other source had. */
  only: number;
  /** Matches that others had too, and this one had first. */
  first: number;
  /** Matches that another one had first, and by how many hours, for the one in the middle. */
  late: number;
  hoursLate: number | null;
  applied: number;
  rejected: number;
  answered: number;
}
/** The sources, or the sites, side by side. */
export function compare(entries: Entry[], by: 'source' | 'site'): Compared[] {
  const rows = new Map<string, Compared & { waits: number[] }>();
  const nameOf = (find: Find) => (by === 'source' ? sourceName(find.via) : siteOfFind(find));
  for (const { what, job, jobs, values } of entries) {
    for (const value of values[by] ?? []) {
      const row = rows.get(value) ?? { value, found: 0, matched: 0, only: 0, first: 0, late: 0, hoursLate: null, applied: 0, rejected: 0, answered: 0, waits: [] };
      rows.set(value, row);
      if (what === 'missed') row.found += jobs;
      if (what === 'applied') {
        row.applied++;
        if (isAnswered(job!)) row.answered++;
      }
      if (what === 'rejected') row.rejected++;
      if (what !== 'matched') continue;
      row.found++;
      row.matched++;
      const times = (mine: boolean) => job!.finds.filter((find) => (nameOf(find) === value) === mine).map(({ at }) => Date.parse(at));
      const others = times(false);
      if (!others.length) row.only++;
      else {
        const wait = Math.min(...times(true)) - Math.min(...others);
        if (wait <= 0) row.first++;
        else row.waits.push(wait / 3_600_000);
      }
    }
  }
  return [...rows.values()]
    .map(({ waits, ...row }) => ({ ...row, late: waits.length, hoursLate: waits.length ? waits.sort((a, b) => a - b)[Math.floor(waits.length / 2)]! : null }))
    .sort((a, b) => b.matched - a.matched || b.found - a.found || a.value.localeCompare(b.value));
}
