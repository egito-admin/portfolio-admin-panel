/**
 * When each source of jobs is read: its first and last run of a day, the quiet time when none is read,
 * and searches by hand. The times are Brazil's, whatever the clock here says. The database picks the random
 * minutes and says when the next read is, and it has the same rules (`*_job_shared_times.sql` in
 * egito-backend). These are for showing only what it takes.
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
  /** How long after its time a run can be, at random. Null for the ones read every few minutes. */
  window_minutes: number | null;
  /** Its owner agreed to one read a day, so it's never searched by hand. */
  is_limited: boolean;
  /** When it's next read. Null when nothing is planned. */
  next_at: string | null;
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

/** When a window that starts then is over. */
const endOf = (first: string, window: number) => timeOf(minutesOf(first) + window);
/** Read once or twice a day, at a random time in a window of hours. They all start at the same time. */
export const isDaily = ({ window_minutes }: Pick<Times, 'window_minutes'>) => (window_minutes ?? 0) > 60;
/** The windows of a day of one of those, as "08:00 to 12:00". */
export function windowsOf({ every_minutes: every, window_minutes: window }: Pick<Times, 'every_minutes' | 'window_minutes'>, first: string): string[] {
  return [first, ...(every < DAY ? [timeOf(minutesOf(first) + every)] : [])].map((start) => `${start} to ${endOf(start, window!)}`);
}

/** Every hour that's out of the quiet time. */
export const hoursOf = (quiet: Quiet | null) => Array.from({ length: 24 }, (_, hour) => timeOf(hour * 60)).filter((time) => !isQuiet(time, quiet));

/** The next read, as "18:42", "Tomorrow, 10:06" or "Any minute now". */
export function nextRead({ next_at }: Pick<Times, 'next_at'>, now = new Date()): string | null {
  if (!next_at) return null;
  const at = new Date(next_at);
  if (at <= now) return 'Any minute now';
  const day = dayInBrazil(at);
  if (day === dayInBrazil(now)) return timeInBrazil(at);
  const isTomorrow = day === dayInBrazil(new Date(now.getTime() + DAY * 60_000));
  return `${isTomorrow ? 'Tomorrow' : at.toLocaleDateString('en-US', { timeZone: ZONE, month: 'short', day: 'numeric' })}, ${timeInBrazil(at)}`;
}

/** The times after a change of one. The ones read as often, or once or twice a day, change together. */
export function withTimes(all: Times[], via: string, { first_run, last_run }: Pick<Times, 'first_run' | 'last_run'>): Times[] {
  const own = all.find((one) => one.via === via);
  if (!own) return all;
  const isSame = (one: Times) => one.via === via || (!!own.window_minutes && (one.every_minutes === own.every_minutes || (isDaily(own) && isDaily(one))));
  return all.map((one) => (isSame(one) ? { ...one, first_run, last_run: isDaily(one) && one.every_minutes < DAY ? timeOf(minutesOf(first_run!) + one.every_minutes) : last_run, next_at: null } : one));
}

/** Whether any of a window is in the quiet time. */
const isCut = (first: string, window: number, quiet: Quiet) => isQuiet(first, quiet) || (quiet.from >= first && quiet.from < endOf(first, window));

/** Why the database wouldn't take these times, or null. */
export function timesProblem({ every_minutes: every, first_run: first, last_run: last, window_minutes: window }: Pick<Times, 'every_minutes' | 'first_run' | 'last_run' | 'window_minutes'>, quiet: Quiet | null): string | null {
  if (isDaily({ window_minutes: window })) {
    if (!first) return 'Pick when it can start.';
    if (minutesOf(first) > DAY / 2) return 'It can start until 12:00, so the second read of the day fits.';
    const cut = [first, ...(every < DAY ? [timeOf(minutesOf(first) + every)] : [])].find((start) => quiet && isCut(start, window!, quiet));
    return cut ? `Some of the time from ${cut} to ${endOf(cut, window!)} is in the quiet time, from ${quiet!.from} to ${quiet!.to}.` : null;
  }
  const inQuiet = [first, last].find((time) => time && isQuiet(time, quiet));
  if (inQuiet) return `${inQuiet} is in the quiet time, from ${quiet!.from} to ${quiet!.to}.`;
  if (!first) return last ? 'Pick a first run too.' : null;
  const runs = lastRuns(first, every, quiet);
  if (!runs.length) return "There's no second run that day. Pick an earlier first run.";
  if (!last) return 'Pick a last run too.';
  if (runs.includes(last)) return null;
  const near = [runs.findLast((time) => time < last), runs.find((time) => time > last)].filter((time) => time !== undefined);
  return `The runs are ${every} minutes apart from the first, so the last one can be at ${near.join(' or ')}.`;
}

/** The sources whose first or last run would be in a quiet time, which have to move first. */
export const inTheWay = (quiet: Quiet, all: Times[]) => all.filter((times) => [times.first_run, times.last_run].some((time) => time && (isDaily(times) ? isCut(time, times.window_minutes!, quiet) : isQuiet(time, quiet))));

/** Whether a search someone asked for is waiting or going on, or one that takes long is. */
export const isSearching = ({ asked_at, is_by_hand }: Times, service?: Service, now = Date.now()) =>
  service ? service.is_on && (!!asked_at || service.pending.length > 0 || (is_by_hand && Date.parse(service.busy_until ?? '') > now)) : !!asked_at || is_by_hand;
