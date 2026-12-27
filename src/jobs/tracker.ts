/** What people do with the applications, in the database (egito-backend's job_tracker migration). */
import { ApiError, loadVisits } from '../api.ts';
import { reportConfig } from '../analytics/config.ts';
import { readAll } from '../analytics/live.ts';
import { buildSessions, classifyAll, readEvents } from '../analytics/sessions.ts';
import { linkId } from '../cv/jobLinks.ts';
import { supabase } from '../supabase.ts';
import type { SheetRow } from './sheet.ts';
import type { Contact, Job } from './stats.ts';
import type { JobEvent } from './track.ts';

type Of = Pick<Job, 'id'>;
const run = async <T = void>(what: string, query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> => {
  const { data, error } = await query;
  if (error) throw new ApiError(`${what} didn't work: ${error.message}`);
  return data as T;
};

/** `status` is where the page had it, so a job someone else moved meanwhile stays where they put it. */
export const moveJob = ({ id, status }: Pick<Job, 'id' | 'status'>, to: string) => run('Moving it', supabase.rpc('job_set_status', { job: id, status: to, seen: status }));
/** Takes back the last thing one did to it, within 10 minutes. */
export const undoLast = ({ id }: Of, what: 'moved' | 'done' | 'note') => run('Undoing that', supabase.rpc('job_undo', { job: id, what }));
/** Without words, `on` is the day for what its stage asks for by itself, or null for the usual one. */
export const planStep = ({ id }: Of, step: string, on: string | null, at: string | null = null) => run('Saving the next step', supabase.rpc('job_plan', { job: id, step, on_day: on, at_time: at }));
export const finishStep = ({ id }: Of) => run('Saving that', supabase.rpc('job_done', { job: id }));
export const addNote = ({ id }: Of, words: string) => run('Writing that down', supabase.rpc('job_note', { job: id, words }));
export const saveFollowUp = ({ id }: Of, text: string) => run('Saving the message', supabase.from('jobs').update({ follow_up: text }).eq('id', id));

/** What goes out with an application: each document and answer, with the version it's at. */
export interface Going {
  documents: Record<string, number>;
  answers: Record<string, number>;
  /** How many answers still need a person. */
  open: number;
}
export async function loadGoing({ id }: Of): Promise<Going> {
  const [files, answers] = await Promise.all([
    run<{ document_id: string }[]>('Reading its documents', supabase.from('job_documents').select('document_id').eq('job_id', id)),
    run<{ id: string; version: number; answer: string; needs_input: string | null; is_required: boolean }[]>('Reading its answers', supabase.from('job_answers').select('id, version, answer, needs_input, is_required').eq('job_id', id)),
  ]);
  const documents = files.length ? await run<{ id: string; version: number }[]>('Reading its documents', supabase.from('cv_documents').select('id, version').in('id', files.map(({ document_id }) => document_id))) : [];
  const versions = (rows: { id: string; version: number }[]) => Object.fromEntries(rows.map((row) => [row.id, row.version]));
  return { documents: versions(documents), answers: versions(answers), open: answers.filter(({ answer, needs_input, is_required }) => needs_input !== null || (is_required && !answer.trim())).length };
}
/** Locks what went out with it, so it's refused when any of it changed since. */
export const sendJob = ({ id }: Of, { documents, answers }: Going) => run('Marking it as sent', supabase.rpc('job_send', { job: id, documents, answers }));

export const loadEvents = ({ id }: Of) => run<JobEvent[]>('Reading what happened', supabase.from('job_events').select('id, action, details, made_by, through_claude, made_at').eq('job_id', id).order('id'));

// ── who to write to ────────────────────────────────────────────────────────────────────

/** Someone new, or someone who was removed, as they were. */
export const addContact = ({ id: job_id }: Of, { version: _, ...person }: Pick<Contact, 'name' | 'role' | 'url'> & Partial<Contact>) => run('Adding them', supabase.from('job_people').insert({ job_id, ...person })).catch(alreadyThere);
const alreadyThere = (failure: Error) => {
  throw failure.message.includes('job_people_once') ? new ApiError('Someone with that link is on this job already') : failure.message.includes('job_people_url') ? new ApiError("That link doesn't work here. It starts with https://") : failure;
};
/** Refused when someone changed them since, so nobody's note is lost. */
export async function changeContact({ id, version }: Contact, change: Partial<Pick<Contact, 'name' | 'role' | 'url' | 'state' | 'note'>>): Promise<void> {
  const rows = await run<unknown[]>('Saving that', supabase.from('job_people').update(change).eq('id', id).eq('version', version).select('id')).catch(alreadyThere);
  if (!rows.length) throw new ApiError("Someone changed this person meanwhile, so yours isn't saved yet.");
}
export const removeContact = ({ id }: Contact) => run('Removing them', supabase.from('job_people').delete().eq('id', id));

// ── who helped ─────────────────────────────────────────────────────────────────────────

/** Someone's part in a job. The Owner gets everyone's, and a helper only their own. */
export interface Payment {
  job_id: string;
  user_id: string;
  company: string;
  title: string;
  applied_at: string | null;
  is_owed: boolean;
  paid_at: string | null;
  has_sent: boolean;
  has_edited: boolean;
}
export const loadPayments = () => run<Payment[]>('Reading who helped', supabase.rpc('job_payments'));
export const didWhat = ({ has_sent, has_edited }: Payment) => (has_sent ? (has_edited ? 'Edited and sent it' : 'Sent it') : has_edited ? 'Edited the drafts' : 'Added by hand');
export const setPaid = (jobs: string[], person: string, paid: boolean) => run('Saving that', supabase.rpc('job_set_paid', { jobs, person, paid }));
export const setHelper = ({ id }: Of, person: string, helped: boolean) => run('Saving that', supabase.rpc('job_set_helper', { job: id, person, helped }));

// ── from outside the panel ─────────────────────────────────────────────────────────────

export const addSent = (data: { title: string; company: string; url?: string }, status: string, sentOn: string | null) => run<string>('Adding it', supabase.rpc('job_add_sent', { data, status, sent_on: sentOn }));
export const importRows = (rows: SheetRow[]) => run<number>('Importing', supabase.rpc('job_import', { rows }));

export async function loadFollowUpDays(): Promise<number> {
  return (await run<{ follow_up_days: number }>('Reading when to follow up', supabase.from('job_search').select('follow_up_days').single())).follow_up_days;
}
export const setFollowUpDays = (days: number) => run('Saving that', supabase.from('job_search').update({ follow_up_days: days }).eq('id', true));

// ── the CV's link ──────────────────────────────────────────────────────────────────────

/** Every visit is read to find the ones from a CV, so they're only read again after a while. */
const KEPT = 10 * 60 * 1000;
let visits: { at: number; read: Promise<Map<string, string[]>> } | null = null;
const readOpens = async () => {
  const { records } = await readAll(loadVisits);
  const opens = new Map<string, string[]>();
  for (const { kind, visits } of classifyAll(buildSessions(readEvents(records), reportConfig), reportConfig, {})) {
    if (kind !== 'real') continue;
    for (const { applications, start } of visits) for (const id of applications) opens.set(id, [...(opens.get(id) ?? []), start.toISOString()]);
  }
  return opens;
};
/** When people opened a link in this job's documents, the newest last. */
export async function loadOpens({ id }: Of): Promise<string[]> {
  if (!visits || Date.now() - visits.at > KEPT) {
    const read = readOpens();
    visits = { at: Date.now(), read };
    read.catch(() => (visits = null));
  }
  return ((await visits.read).get(linkId(id)) ?? []).sort();
}
