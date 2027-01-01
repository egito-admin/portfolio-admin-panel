/**
 * An application as Claude and a person work on it: its documents and answers, what was asked about it, and what
 * Claude changed that nobody decided about yet. The Jobs page and the Changes page both read it from here.
 */
import { ApiError } from '../api.ts';
import { asRequest } from '../claude.ts';
import { isClosed, isRevertible, standingOf, type Action, type ClaudeRequest, type Standing } from '../content/claude.ts';
import { supabase } from '../supabase.ts';
import { ASK, askOf } from './draft.ts';
import { loadDrafts, loadJobProposals, loadJobs, type Drafts, type JobProposal, type Now } from './proposals.ts';

export interface Work {
  drafts: Drafts;
  /** What was asked about it, the newest first. */
  requests: ClaudeRequest[];
  /** What people changed in it by hand, the newest first. */
  edits: HandEdit[];
}
/** All that one person changed in a row in a document or an answer, by its id. */
export interface HandEdit {
  id: number;
  item: string;
  /** Null for an old one that can't be matched to a person. */
  madeBy: string | null;
  madeAt: string;
  /** When their Claude looked at how it sounds. */
  checkedAt: string | null;
  /** Reads the text before and after it. */
  load: () => Promise<{ before: string; after: string }>;
}
/** One to review on the Changes page. */
export interface Application extends Work {
  job: Now;
  /** What Claude proposed when it had all of the drafts, until someone decides about it. */
  ready: Ready | null;
}
export type Ready = Extract<JobProposal, { what: 'status' }>;
export const isReady = (proposal: JobProposal): proposal is Ready => proposal.what === 'status' && proposal.data.status === 'ready';

async function rpc<T>(what: string, name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new ApiError(`${what}: ${error.message}`);
  return data as T;
}

/** What's there of each of these jobs. */
export async function loadWork(jobs: string[]): Promise<Map<string, Work>> {
  const [drafts, talks, edits] = await Promise.all([
    loadDrafts(jobs),
    rpc<Record<string, Record<string, unknown>[]>>('Reading what Claude said', 'job_talks', { jobs }),
    rpc<{ id: number; item: string; made_by: string | null; made_at: string; checked_at: string | null }[]>('Reading who edited it', 'job_edits_by_hand', { jobs }),
  ]);
  return new Map(
    jobs.map((job) => {
      const its = drafts.get(job)!;
      const items = new Set([...its.documents, ...its.answers].map(({ id }) => id));
      return [job, { drafts: its, requests: (talks[job] ?? []).map(asRequest), edits: edits.filter(({ item }) => items.has(item)).map(({ id, item, made_by, made_at, checked_at }) => ({ id, item, madeBy: made_by, madeAt: made_at, checkedAt: checked_at, load: () => loadHandEdit(id) })) }];
    }),
  );
}

/** Everything about the jobs that waits on the Changes page: the applications, and what Claude proposed besides. */
export async function loadJobNews(): Promise<{ proposals: JobProposal[]; applications: Application[] }> {
  const [proposals, reviews] = await Promise.all([loadJobProposals(), rpc<string[]>('Reading which applications to review', 'job_reviews')]);
  const ready = new Map(proposals.filter(isReady).map((proposal) => [proposal.job.id, proposal]));
  const ids = [...new Set([...ready.keys(), ...reviews])];
  if (!ids.length) return { proposals, applications: [] };
  const [jobs, work] = await Promise.all([loadJobs(ids), loadWork(ids)]);
  return { proposals, applications: ids.flatMap((id) => (jobs.has(id) ? [{ job: jobs.get(id)!, ready: ready.get(id) ?? null, ...work.get(id)! }] : [])) };
}

/** Asks Claude to change one answer. The database lets that request save nothing else. */
export const askAnswer = (answer: string, instructions: string) => rpc<string>('Asking Claude', 'job_ask_answer', { answer, instructions });

/** An edit by hand, with the text before and after it. */
export async function loadHandEdit(id: number): Promise<{ item: string; kind: 'cv' | 'answer'; before: string; after: string; by: string | null; at: string }> {
  const { data, error } = await supabase.from('job_hand_edits').select('answer_id, document_id, made_by, made_at, before, after').eq('id', id).single();
  if (error) throw new ApiError(`Reading the edit: ${error.message}`);
  return { item: data.answer_id ?? data.document_id, kind: data.answer_id ? 'answer' : 'cv', before: data.before, after: data.after, by: data.made_by, at: data.made_at };
}

/** Whether this person changed one of them by hand and Claude didn't look at how it sounds yet. */
export const isUnchecked = (edits: HandEdit[], item: string, user: string | undefined) => edits.some((edit) => edit.item === item && edit.madeBy === user && edit.checkedAt === null);

/** The last request about one answer, or about the whole application. Null once it's over. */
export function lastAsk(requests: ClaudeRequest[], answer: string | null): ClaudeRequest | null {
  const last = requests.find(({ answerId }) => answerId === answer);
  return last && !last.stoppedAt && !isClosed(last) ? last : null;
}

/** One thing Claude did to a document or an answer, and for which request. */
export interface Step {
  action: Action;
  request: string;
}
/** What Claude did to one of them that waits for a decision, the newest first. */
export const stepsOn = (requests: ClaudeRequest[], item: string): Step[] =>
  requests
    .flatMap(({ id, done }) => done.filter((action) => action.item === item && action.settledAt === null && isRevertible(action)).map((action) => ({ action, request: id })))
    .sort((a, b) => b.action.id - a.action.id);
/** What Claude and people did to one of them, together, the newest first. */
export const changesTo = ({ requests, edits }: Pick<Work, 'requests' | 'edits'>, item: string): (Step | HandEdit)[] =>
  [...stepsOn(requests, item), ...edits.filter((edit) => edit.item === item)].sort((a, b) => Date.parse(madeAtOf(b)) - Date.parse(madeAtOf(a)));
const madeAtOf = (change: Step | HandEdit) => ('action' in change ? change.action.madeAt : change.madeAt);
/** All that waits in it, to keep in one go. */
export const undecidedIn = ({ requests }: Pick<Work, 'requests'>) => requests.flatMap(({ done }) => done.filter(({ settledAt, revertedAt }) => settledAt === null && revertedAt === null));

/** Whether Claude is at work on one answer, or on all of it. */
export const isAtWork = (requests: ClaudeRequest[], now: number, item?: string) => requests.some((request) => standingOf(request, now) === 'working' && (item === undefined || request.answerId === null || request.answerId === item));

/** Whether there's an answer or an interruption of Claude's to read, and not only a request on its way. */
export const isSaid = ({ finishedAt }: Pick<ClaudeRequest, 'finishedAt'>, standing: Standing) => standing === 'quiet' || (standing !== 'working' && finishedAt !== null);

/** Where it stands, in a word or two. What needs the person says so first. */
export function stateOf({ requests, ready }: Pick<Application, 'requests' | 'ready'>, now: number): { label: string; look: string } {
  const open = [...new Set(requests.map(({ answerId }) => answerId))].flatMap((answer) => lastAsk(requests, answer) ?? []).flatMap((request) => askOf(request, now) ?? []);
  const first = (['needs', 'working', 'quiet', 'partly', 'asked'] as const).find((state) => open.some((one) => one.state === state));
  if (first) return ASK[first];
  return ready ? { label: 'Ready to approve', look: 'good' } : { label: 'Claude finished', look: '' };
}
