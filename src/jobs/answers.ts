/**
 * The answers to a job's form. Claude drafts them, and people type in them together until the application is sent,
 * with comments and a history like a CV's.
 */
import { ApiError } from '../api.ts';
import type { Place } from '../cv/api.ts';
import type { Missed, Transport } from '../cv/live.ts';
import { noteOf, notesIn, type Note } from '../notes.ts';
import type { NoteColor } from '../content/colors.ts';
import { supabase } from '../supabase.ts';

export interface Answer {
  id: string;
  question: string;
  answer: string;
  /** What only a person can say. */
  needs_input: string | null;
  /** The most characters the form takes, when it says. */
  max_length: number | null;
  is_required: boolean;
  /** Goes up with each change, so nobody saves over one they haven't seen. */
  version: number;
  /** Goes up with each edit of its text, for who types in it. */
  text_version: number;
}
export const ANSWER_COLUMNS = 'id, question, answer, needs_input, max_length, is_required, version, text_version';

/** The same ones that keep an application from being accepted (job_accept in egito-backend). */
export const needsYou = ({ answer, needs_input, is_required }: Pick<Answer, 'answer' | 'needs_input' | 'is_required'>) => needs_input !== null || (is_required && !answer.trim());

/** An answer as it is now, or null once it's deleted. */
export async function loadAnswer(id: string): Promise<Pick<Answer, 'id' | 'answer' | 'version'> | null> {
  const { data, error } = await supabase.from('job_answers').select('id, answer, version').eq('id', id).maybeSingle();
  if (error) throw new ApiError(`Reading the answer didn't work: ${error.message}`);
  return data;
}

/** What these ask, by their ids. */
export async function loadQuestions(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('job_answers').select('id, question').in('id', ids);
  if (error) throw new ApiError(`Reading the questions: ${error.message}`);
  return new Map((data ?? []).map(({ id, question }) => [id, question]));
}

/** Puts back what it said before Claude. */
export const restoreAnswer = (answer: Pick<Answer, 'id' | 'version'>, text: string) => change(answer, { answer: text });

/** Refused when someone changed the answer since. */
async function change({ id, version }: Pick<Answer, 'id' | 'version'>, values: Partial<Answer>): Promise<void> {
  const { data, error } = await supabase.from('job_answers').update(values).eq('id', id).eq('version', version).select('id');
  if (error) throw new ApiError(`Saving the answer didn't work: ${error.message}`);
  if (!data.length) throw new ApiError("Someone changed this answer meanwhile, so yours isn't saved yet.");
}

const failed = (what: string, error: { message: string } | null) => {
  if (error) throw new ApiError(`${what}: ${error.message}`);
};

/** Says that a person wrote what Claude needed from them. */
export async function settleAnswer(id: string): Promise<void> {
  failed('Marking it as done', (await supabase.from('job_answers').update({ needs_input: null }).eq('id', id)).error);
}

/** What sends and brings the edits of whoever types in one. */
export const answerTransport = (id: string): Transport => ({
  push: async (base, updates, body, client, fresh) => {
    const { data, error } = await supabase.rpc('job_answer_push', { target: id, base, updates, body, client, fresh });
    failed('Saving', error);
    return data;
  },
  pull: async (base): Promise<Missed> => {
    const { data, error } = await supabase.rpc('job_answer_pull', { target: id, base });
    failed('Checking for edits', error);
    if (!data) throw new ApiError("This answer doesn't exist anymore.");
    return data;
  },
});

export async function loadAnswerNotes(id: string): Promise<{ version: number; notes: Note[] }> {
  const { data, error } = await supabase.rpc('job_answer_read_notes', { target: id });
  failed('Reading the comments', error);
  return { version: data?.version ?? 0, notes: ((data?.notes ?? []) as Record<string, unknown>[]).map(noteOf) };
}
export async function addAnswerNote(id: string, body: string, { replyTo = null, place, color = null }: { replyTo?: string | null; place?: Place; color?: NoteColor | null }): Promise<void> {
  const { error } = await supabase.rpc('job_answer_add_note', { target: id, body, reply_to: replyTo, color, ...(place && { base: place.version, from_pos: place.from, to_pos: place.to, quote: place.quote }) });
  failed('Adding the comment', error);
}
export const answerNotes = notesIn('job_answer_notes');

export interface AnswerVersion {
  id: string;
  content: string;
  authors: string[];
  through_claude: boolean;
  saved_at: string;
}
/** What it said after each time someone worked on it, the newest first. */
export async function loadAnswerVersions(id: string): Promise<AnswerVersion[]> {
  const { data, error } = await supabase.from('job_answer_versions').select('id, content, authors, through_claude, saved_at').eq('answer_id', id).order('number', { ascending: false });
  failed('Reading the history', error);
  return data ?? [];
}

/** A job with answers to its form, for the list of them. */
export interface Sheet {
  job: string;
  title: string;
  company: string;
  isSent: boolean;
  questions: string[];
  needYou: number;
  editedAt: string;
}
export async function loadSheets(): Promise<Sheet[]> {
  type Row = Pick<Answer, 'question' | 'answer' | 'needs_input' | 'is_required'> & { updated_at: string; job_id: string };
  const { data, error } = await supabase.from('job_answers').select('question, answer, needs_input, is_required, updated_at, job_id').order('place');
  failed("Reading the forms' answers", error);
  const byJob = Map.groupBy((data ?? []) as Row[], ({ job_id }) => job_id);
  if (!byJob.size) return [];
  const jobs = await supabase.from('jobs').select('id, title, company, is_applied').in('id', [...byJob.keys()]);
  failed('Reading the jobs with answers', jobs.error);
  // A job deleted between the two reads takes its answers along.
  return (jobs.data ?? []).map(({ id, title, company, is_applied: isSent }) => {
    const rows = byJob.get(id)!;
    return {
      job: id,
      title,
      company,
      isSent,
      questions: rows.map(({ question }) => question),
      needYou: isSent ? 0 : rows.filter(needsYou).length,
      editedAt: rows.map(({ updated_at }) => updated_at).reduce((a, b) => (a > b ? a : b)),
    };
  });
}
/** The job that an answer is for, or null once it's deleted. */
export async function jobOfAnswer(id: string): Promise<string | null> {
  const { data, error } = await supabase.from('job_answers').select('job_id').eq('id', id).maybeSingle();
  failed('Reading the answer', error);
  return data?.job_id ?? null;
}
