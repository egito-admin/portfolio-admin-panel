/**
 * When each source of jobs is read: its first and last run of a day, the quiet time when none is read,
 * and searches by hand. The times are Brazil's, whatever the clock here says. The database has the same
 * rules (`*_job_times.sql` in egito-backend). These are for showing only what it takes.
 */
import type { Service } from './search.ts';

const ZONE = 'America/Sao_Paulo';
const DAY = 24 * 60;

export interface Times {
  /** The source, as in a job's `finds`. */
  via: string;
  every_minutes: number;
  /** "09:00". Null for both is all day, and one that runs once a day has no last run. */
  first_run: string | null;
  last_run: string | null;
  /** It runs once at a random time this long after the first run, and never by hand. Null for the others. */
  window_minutes: number | null;
  /** When someone asked for a search that didn't start yet. */
  asked_at: string | null;
  /** The last search was asked for, and it isn't over. */
  is_by_hand: boolean;
  /** What came of the last search by hand. */
  result: string | null;
  result_at: string | null;
}
/** It can go past midnight. */
export interface Quiet {
  from: string;
  to: string;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const timeOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
/** The day in Brazil, like "2026-12-26". */
export const dayInBrazil = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(now);
const timeInBrazil = (now: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(now);

/** The end isn't in it: a run can start right then. */
export function isQuiet(time: string, quiet: Quiet | null): boolean {
  if (!quiet) return false;
  const [at, from, to] = [time, quiet.from, quiet.to].map(minutesOf) as [number, number, number];
  return from < to ? at >= from && at < to : at >= from || at < to;
}

/** The times the last run can have, which depend on the first. */
export function lastRuns(first: string, every: number, quiet: Quiet | null): string[] {
  const runs: string[] = [];
  for (let at = minutesOf(first) + every; at < DAY; at += every) if (!isQuiet(timeOf(at), quiet)) runs.push(timeOf(at));
  return runs;
}

/** Every run of a day. */
export function runsOf({ every_minutes: every, first_run, last_run }: Pick<Times, 'every_minutes' | 'first_run' | 'last_run'>, quiet: Quiet | null): string[] {
  const first = first_run ?? '00:00';
  const all = [first, ...lastRuns(first, every, quiet)].filter((time) => !isQuiet(time, quiet));
  return last_run ? all.filter((time) => time <= last_run) : all;
}

/** When a window that starts then is over. */
const endOf = (first: string, window: number) => timeOf(minutesOf(first) + window);

/** The next run, as "18:00", "Tomorrow, 09:00" or "Tomorrow, 04:00 to 08:00". `readAt` is when it was last read. */
export function nextRun(times: Times, quiet: Quiet | null, readAt: string | null = null, now = new Date()): string | null {
  if (times.window_minutes && times.first_run) {
    const end = endOf(times.first_run, times.window_minutes);
    const isToday = timeInBrazil(now) < end && (!readAt || dayInBrazil(new Date(readAt)) !== dayInBrazil(now));
    return `${isToday ? '' : 'Tomorrow, '}${times.first_run} to ${end}`;
  }
  const runs = runsOf(times, quiet);
  const today = runs.find((time) => time > timeInBrazil(now));
  return today ? today : runs[0] ? `Tomorrow, ${runs[0]}` : null;
}

/** Whether any of a window is in the quiet time. */
const isCut = (first: string, window: number, quiet: Quiet) => isQuiet(first, quiet) || (quiet.from >= first && quiet.from < endOf(first, window));

/** Why the database wouldn't take these times, or null. */
export function timesProblem({ every_minutes: every, first_run: first, last_run: last, window_minutes: window }: Pick<Times, 'every_minutes' | 'first_run' | 'last_run' | 'window_minutes'>, quiet: Quiet | null): string | null {
  if (window && first) {
    if (minutesOf(first) + window > DAY) return `It needs ${window / 60} hours that day, so it can start until ${timeOf(DAY - window)}.`;
    if (quiet && isCut(first, window, quiet)) return `Some of the time from ${first} to ${endOf(first, window)} is in the quiet time, from ${quiet.from} to ${quiet.to}.`;
  }
  const inQuiet = [first, last].find((time) => time && isQuiet(time, quiet));
  if (inQuiet) return `${inQuiet} is in the quiet time, from ${quiet!.from} to ${quiet!.to}.`;
  if (every === DAY) return first ? null : 'Pick when it runs.';
  if (!first) return last ? 'Pick a first run too.' : null;
  const runs = lastRuns(first, every, quiet);
  if (!runs.length) return "There's no second run that day. Pick an earlier first run.";
  if (!last) return 'Pick a last run too.';
  if (runs.includes(last)) return null;
  const near = [runs.findLast((time) => time < last), runs.find((time) => time > last)].filter((time) => time !== undefined);
  return `The runs are ${every} minutes apart from the first, so the last one can be at ${near.join(' or ')}.`;
}

/** The sources whose first or last run would be in a quiet time, which have to move first. */
export const inTheWay = (quiet: Quiet, all: Times[]) => all.filter(({ first_run, last_run, window_minutes }) => [first_run, last_run].some((time) => time && isQuiet(time, quiet)) || (!!window_minutes && !!first_run && isCut(first_run, window_minutes, quiet)));

/** Whether a search someone asked for is waiting or going on, or one that takes long is. */
export const isSearching = ({ asked_at, is_by_hand }: Times, service?: Service, now = Date.now()) =>
  service ? service.is_on && (!!asked_at || service.pending.length > 0 || (is_by_hand && Date.parse(service.busy_until ?? '') > now)) : !!asked_at || is_by_hand;
