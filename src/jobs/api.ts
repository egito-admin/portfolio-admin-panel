/** The job search's settings in the database, which only the Owner and Admins can see (egito-backend's job_discovery migration). */
import { ApiError } from '../api.ts';
import { dayHere } from '../content/time.ts';
import type { WordsChange } from '../cv/words.ts';
import { supabase } from '../supabase.ts';
import type { Alerts, Board, BoardPlace, Kind, Rater, SearchRules, Service } from './search.ts';
import type { Quiet, Times } from './times.ts';
import type { Job, Miss, MissCount, Reason } from './stats.ts';

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new ApiError(`${what} didn't work: ${error.message}`);
};

export interface Search {
  /** Null until the first list is loaded. */
  rules: SearchRules | null;
  isOn: boolean;
  /** When no source is read. */
  quiet: Quiet | null;
}

async function readSearch() {
  const { data, error } = await supabase.from('job_search').select('rules, is_on, version, quiet_from, quiet_to').single();
  fail('Reading the filter', error);
  const { rules, is_on, version, quiet_from, quiet_to } = data as { rules: SearchRules | Record<string, never>; is_on: boolean; version: number; quiet_from: string | null; quiet_to: string | null };
  return { rules: 'fields' in rules ? (rules as SearchRules) : null, isOn: is_on, version, quiet: quiet_from && quiet_to ? { from: quiet_from.slice(0, 5), to: quiet_to.slice(0, 5) } : null };
}

/** The alerts and the rater are null for anyone but the Owner, there are no services, and only the studios' times. */
export async function loadSearch(): Promise<Search & { boards: Board[]; alerts: Alerts | null; rater: Rater | null; services: Service[]; times: Times[] }> {
  const [search, boards, alerts, rater, services, times, next] = await Promise.all([
    readSearch(),
    supabase.from('job_boards').select('id, system, slug, region, name, field, is_on, is_new, is_auto, read_at, last_error').order('name'),
    supabase.from('job_alerts').select('script_url, send_to, test_asked_at, sent_at, error, reads_linkedin, linkedin_read_at, linkedin_error, linkedin_unread').maybeSingle(),
    supabase.from('job_rater').select('fire_url, started_at, error').maybeSingle(),
    supabase.from('job_services').select('via, has_key, is_on, monthly_limit, used_on, used_month, read_at, error, pending, busy_until').order('via'),
    supabase.from('job_times').select('via, every_minutes, first_run, last_run, window_minutes, is_limited, asked_at, is_by_hand, result, result_at').order('via'),
    supabase.rpc('job_next_reads'),
  ]);
  fail('Reading the studios', boards.error);
  fail('Reading the alerts', alerts.error);
  fail('Reading what rates the jobs', rater.error);
  fail('Reading the services', services.error);
  fail('Reading the times', times.error);
  fail('Reading the next reads', next.error);
  const nextOf = new Map((next.data as Pick<Times, 'via' | 'next_at'>[]).map(({ via, next_at }) => [via, next_at]));
  const short = (time: string | null) => time && time.slice(0, 5);
  return { rules: search.rules, isOn: search.isOn, quiet: search.quiet, boards: boards.data as Board[], alerts: alerts.data as Alerts | null, rater: rater.data as Rater | null, services: services.data as Service[], times: (times.data as Times[]).map((one) => ({ ...one, first_run: short(one.first_run), last_run: short(one.last_run), next_at: nextOf.get(one.via) ?? null })) };
}

export type RulesChange = (rules: SearchRules) => SearchRules;

/** Changes the filter as it is now. When someone else was first, it's made again on top of theirs. */
export async function changeRules(change: RulesChange): Promise<void> {
  for (;;) {
    const { rules, version } = await readSearch();
    if (!rules) throw new ApiError("The filter isn't loaded yet");
    const { data, error } = await supabase.from('job_search').update({ rules: change(rules) }).eq('version', version).select('version');
    if (error?.message.includes('job_search_rules')) throw new ApiError('Each word needs at least one letter or number, and 80 characters at most');
    fail('Saving the filter', error);
    if (data!.length) return;
  }
}

export async function setSearching(isOn: boolean): Promise<void> {
  fail('Saving that', (await supabase.from('job_search').update({ is_on: isOn }).eq('id', true)).error);
}

export async function addBoard(board: BoardPlace & { name: string; field: Kind }): Promise<void> {
  const { error } = await supabase.from('job_boards').insert(board);
  if (error?.message.includes('job_boards_place')) throw new ApiError('That studio is already on the list');
  fail('Adding the studio', error);
}

export async function changeBoard(id: string, change: Partial<Pick<Board, 'field' | 'is_on'>>): Promise<void> {
  fail('Saving the studio', (await supabase.from('job_boards').update(change).eq('id', id)).error);
}

export async function removeBoard(id: string): Promise<void> {
  fail('Removing the studio', (await supabase.from('job_boards').delete().eq('id', id)).error);
}

/** Changes who gets the alerts, starting from who gets them now. */
export async function changeSendTo(change: WordsChange): Promise<void> {
  const now = await supabase.from('job_alerts').select('send_to').single();
  fail('Reading the addresses', now.error);
  const { error } = await supabase.from('job_alerts').update({ send_to: change((now.data as Pick<Alerts, 'send_to'>).send_to) }).eq('id', true);
  if (error?.message.includes('job_alerts_send_to')) throw new ApiError("That isn't an email address, or there are more than 10");
  fail('Saving the addresses', error);
}

/** Whether LinkedIn's own alerts are read from the account that sends ours. */
export async function setReadsLinkedIn(reads: boolean): Promise<void> {
  fail('Saving that', (await supabase.from('job_alerts').update({ reads_linkedin: reads }).eq('id', true)).error);
}

/** Sets the script that sends the alerts. The key can't be read back. */
export async function connectScript(address: string, key: string): Promise<void> {
  const { error } = await supabase.rpc('job_alerts_connect', { address: address.trim(), key: key.trim() });
  if (error?.message.includes('job_alerts_script_url')) throw new ApiError("That isn't a web app's address. It starts with https://script.google.com/macros/s/ and ends with /exec");
  fail('Connecting', error);
}

/** Sets the Claude task that rates new jobs. The token can't be read back. */
export async function connectRater(address: string, token: string): Promise<void> {
  const { error } = await supabase.rpc('job_rater_connect', { address: address.trim(), token: token.trim() });
  if (error?.message.includes('job_rater_fire_url')) throw new ApiError("That isn't a task's address. It starts with https://api.anthropic.com/v1/claude_code/routines/trig_ and ends with /fire");
  fail('Connecting', error);
}

/** The email comes a few seconds later, and how it went shows in the alerts. */
export async function sendTest(): Promise<void> {
  fail('Sending a test', (await supabase.rpc('job_alerts_test')).error);
}

export async function changeService(via: string, change: Partial<Pick<Service, 'is_on' | 'monthly_limit'>>): Promise<void> {
  fail('Saving the service', (await supabase.from('job_services').update(change).eq('via', via)).error);
}

/** Starts a search of one source, or of all that are on. What came of it shows in its times. */
export async function searchNow(via: string | null): Promise<void> {
  fail('Searching', (await supabase.rpc('job_search_now', { via })).error);
}
export async function changeTimes(via: string, first_run: string | null, last_run: string | null): Promise<void> {
  fail('Saving the times', (await supabase.rpc('job_set_times', { via, first_run, last_run })).error);
}
/** Null is no quiet time. */
export async function changeQuiet(quiet: Quiet | null): Promise<void> {
  fail('Saving the quiet time', (await supabase.rpc('job_set_quiet', { starts: quiet?.from ?? null, ends: quiet?.to ?? null })).error);
}

/** Sets a service's key and turns it on. The key can't be read back. */
export async function connectService(via: string, key: string): Promise<void> {
  fail('Connecting', (await supabase.rpc('job_service_connect', { via, key: key.trim() })).error);
}

/** The most rows the database gives at once. */
const PAGE = 1000;
async function readAll<T>(what: string, view: string, order: string[]): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    let query = supabase.from(view).select('*');
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(all.length, all.length + PAGE - 1);
    fail(what, error);
    all.push(...(data as T[]));
    if (data!.length < PAGE) return all;
  }
}
export const loadJobs = () => readAll<Job>('Reading the jobs', 'job_facts', ['found_at', 'id']);
/** A job's post. It isn't in the list, since it's long. */
export async function loadPost(id: string): Promise<string> {
  const { data, error } = await supabase.from('jobs').select('description').eq('id', id).maybeSingle();
  fail('Reading the post', error);
  return (data as { description: string } | null)?.description ?? '';
}
/** What a person can write about a job, by its columns. */
export interface JobSays {
  title: string;
  company: string;
  url: string | null;
  location: string;
  /** Null when nobody knows. */
  is_remote: boolean | null;
  pay: string;
  posted_at: string | null;
  reach: string | null;
  category_id: string | null;
  fit: number | null;
  fit_notes: string;
  description: string;
}
export async function loadSays(id: string): Promise<JobSays> {
  const { data, error } = await supabase.from('jobs').select('title, company, url, location, is_remote, pay, posted_at, reach, category_id, fit, fit_notes, description').eq('id', id).single();
  fail('Reading the job', error);
  return data as JobSays;
}
/** `why` is for Claude to learn from. It gives the new job's id. */
export async function addJob(says: Partial<JobSays>, why: string): Promise<string> {
  const { data, error } = await supabase.rpc('job_add', { fields: says, why });
  fail('Adding the job', error);
  return data as string;
}
/** Changes some of what a job says. Refused when any of it isn't what this person `saw` anymore. */
export async function editJob(id: string, change: Partial<JobSays>, saw: JobSays, why: string): Promise<void> {
  const seen = Object.fromEntries(Object.keys(change).map((field) => [field, saw[field as keyof JobSays]]));
  fail('Changing the job', (await supabase.rpc('job_edit', { job: id, fields: change, seen, why })).error);
}
/** Asks Claude to change what a job says, and gives the request. */
export async function askEdit(id: string, instructions: string, why: string): Promise<string> {
  const { data, error } = await supabase.rpc('job_ask_edit', { job: id, instructions, why });
  fail('Saving the request', error);
  return data as string;
}
export const loadMissCounts = () => readAll<MissCount>("Counting the jobs that didn't match", 'job_miss_counts', ['day', 'via', 'host', 'reason']);

/** Of the jobs that didn't match and have these words: how many for each reason, and the newest `many`, of one reason or of all. */
export async function findMisses(words: string, reason: Reason | null, many: number): Promise<{ counts: Partial<Record<Reason, number>>; misses: Miss[] }> {
  const { data, error } = await supabase.rpc('job_find_misses', { words, reason, many });
  fail("Reading the jobs that didn't match", error);
  const { counts, misses } = data as { counts: Partial<Record<Reason, number>>; misses: Miss[] };
  return { counts, misses: misses.map((miss) => ({ ...miss, posted_at: miss.posted_at && dayHere(miss.posted_at) })) };
}

/** Moves a job that wasn't sent to the rejected ones, or back from them. `seen` is where the page had it. */
export async function rejectJob({ id, status }: Job, why: string): Promise<void> {
  fail('Rejecting the job', (await supabase.rpc('job_set_status', { job: id, status: 'skipped', seen: status, note: why })).error);
}
export async function takeBack({ id, status }: Job): Promise<void> {
  fail('Putting the job back', (await supabase.rpc('job_set_status', { job: id, status: 'new', seen: status })).error);
}
export async function markApplied({ id }: Job): Promise<void> {
  fail('Marking it as applied', (await supabase.rpc('job_send', { job: id })).error);
}
/** Null takes it out of its category. */
export async function setCategory({ id }: Job, category: string | null): Promise<void> {
  fail('Saving the category', (await supabase.from('jobs').update({ category_id: category }).eq('id', id)).error);
}
export async function setFavorite({ id }: Job, isFavorite: boolean): Promise<void> {
  fail('Saving the favorite', (await supabase.from('jobs').update({ is_favorite: isFavorite }).eq('id', id)).error);
}
/** Puts a job that the filter left out with the new ones. */
export async function keepMiss({ id }: Miss): Promise<void> {
  fail('Keeping the job', (await supabase.rpc('job_keep_miss', { miss: id })).error);
}
