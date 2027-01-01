/**
 * Asking Claude for the drafts of the jobs a person picked (egito-backend's job_draft_requests migration).
 * Each job has a request of its own, and Claude gets one message for all of them.
 */
import { ApiError } from '../api.ts';
import { asRequest } from '../claude.ts';
import { CONNECTOR_NAME } from '../config.ts';
import { isClosed, needsYou, requestText, standingOf, type ClaudeRequest } from '../content/claude.ts';
import { supabase } from '../supabase.ts';

/** The most jobs in one go, which is what Claude's list has room for. */
export const MOST = 30;

export const DRAFTS = { cv: 'CV', letter: 'Cover letter', email: 'Email to apply with', dm: 'Direct message', answers: 'Answers to the form' } as const;
export type Draft = keyof typeof DRAFTS;
/** What most jobs ask for. An email is only for the ones that take applications by one, and a direct message for when there's someone to write to. */
export const USUAL: Draft[] = ['cv', 'letter', 'answers'];
const IN_WORDS: Record<Draft, string> = { cv: 'the CV', letter: 'the cover letter', email: 'the email', dm: 'a direct message', answers: 'the answers to the form' };
export const listed = (names: string[]) => new Intl.ListFormat('en-US').format(names);

/** What Claude reads in each job's request. `isMore` is for jobs that have some of it already. */
export function draftWords(wanted: readonly Draft[], note: string, isMore: boolean): string {
  const all = Object.keys(DRAFTS) as Draft[];
  const [chosen, others] = [all.filter((one) => wanted.includes(one)), USUAL.filter((one) => !wanted.includes(one))];
  const words = (drafts: Draft[]) => listed(drafts.map((one) => IN_WORDS[one]));
  return [
    `${others.length ? 'Only draft' : 'Draft'} ${words(chosen)}.${others.length ? ` Leave out ${words(others)}.` : ''}`,
    ...(isMore ? ["If some of it is drafted already, keep that as it is and only add what's missing, unless the words below say otherwise."] : []),
    ...(note.trim() ? [note.trim()] : []),
  ].join('\n\n');
}

/** What Claude can do for a job as it's added. */
export const WANTS = { rate: 'Rate it', cv: 'Draft a CV', letter: 'Draft a cover letter', email: 'Write an email', dm: 'Write a direct message', answers: 'Answer the form' } as const;
export type Want = keyof typeof WANTS;
/** The same in what Claude reads. A rating by hand never counts, since it was asked for its own. */
export function wantWords(wants: readonly Want[], note: string): string {
  const drafts = wants.filter((one) => one !== 'rate');
  return [
    wants.includes('rate') ? 'Rate it by its post, and ignore the rating it has, if any.' : "Don't rate it.",
    drafts.length ? draftWords(drafts, '', false) : "Don't draft anything.",
    ...(note.trim() ? [note.trim()] : []),
  ].join('\n\n');
}
/** What Claude reads to add a job: where its post is, and what to do with it after that. */
export function addWords({ url, hasText, images, wants, note }: { url: string; hasText: boolean; images: number; wants: readonly Want[]; note: string }): string {
  const post = [...(url ? [`Its link: ${url}`] : []), ...(hasText ? ['The text of its post is attached.'] : []), ...(images ? [images === 1 ? 'The attached image shows its post.' : 'The attached images show its post.'] : [])];
  return [`Add this job to the panel. ${post.join(' ')}`, wantWords(wants, note)].join('\n\n');
}

export interface Asked {
  /** The last job's own request. */
  request: string;
  /** How many jobs wait for this person's Claude, with the ones asked for before. */
  waiting: number;
}
/** The message for Claude: one job by its own request, and several by the list they're on. */
export const askedText = (jobs: number, { request, waiting }: Asked) =>
  jobs === 1 ? requestText(request) : `Use my "${CONNECTOR_NAME}" connector to draft the ${waiting} job applications I picked in my portfolio admin panel, one after the other. list_jobs has them.`;

export async function askDrafts(jobs: string[], instructions: string): Promise<Asked> {
  const { data, error } = await supabase.rpc('job_ask_drafts', { jobs, instructions });
  if (error) throw new ApiError(`Asking for the drafts: ${error.message}`);
  return data as Asked;
}

/** Where a job is with Claude, from its last request. */
export type JobAsk = { id: string; askedBy: string; state: 'asked' | 'working' | 'quiet' | 'partly' | 'needs' };
export const ASK: Record<JobAsk['state'], { label: string; look: string }> = {
  asked: { label: 'Waiting for Claude', look: '' },
  working: { label: 'Claude is drafting', look: 'info' },
  quiet: { label: 'Claude stopped halfway', look: 'warn' },
  partly: { label: 'Partly drafted', look: 'warn' },
  needs: { label: 'Claude needs you', look: 'warn' },
};

type Row = Pick<ClaudeRequest, 'id' | 'askedBy' | 'askedAt' | 'startedAt' | 'heardAt' | 'finishedAt' | 'stoppedAt' | 'repliedAt' | 'outcome' | 'dismissedAt'>;
export function askOf(request: Row, now: number): JobAsk | null {
  const standing = standingOf(request, now);
  const is = (state: JobAsk['state']): JobAsk => ({ id: request.id, askedBy: request.askedBy, state });
  // In a row of jobs, one can wait long for its turn.
  if (standing === 'waiting' || standing === 'unopened') return is('asked');
  if (standing === 'working') return is('working');
  if (standing === 'stopped' || isClosed(request)) return null;
  if (standing === 'quiet') return is('quiet');
  return needsYou(request) ? is('needs') : request.outcome === 'partly' ? is('partly') : null;
}

/** The last request of each job that has one, by the job. */
export async function loadAsks(): Promise<Map<string, Row>> {
  const { data, error } = await supabase.rpc('job_requests');
  if (error) throw new ApiError(`Reading what Claude was asked to draft: ${error.message}`);
  return new Map((data as ({ job_id: string } & Record<string, unknown>)[]).map((row) => [row.job_id, asRequest(row)]));
}
