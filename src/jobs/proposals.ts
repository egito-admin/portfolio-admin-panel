/**
 * What Claude wants to change about the jobs (egito-backend's job_proposals migration): one to add,
 * another status, how well one fits, or what to write to someone there. Each waits on the Changes page, and nothing of it is in the
 * jobs until a person approves it there. The Jobs page shows it already, marked as waiting.
 */
import { ApiError } from '../api.ts';
import { supabase } from '../supabase.ts';
import { ANSWER_COLUMNS, type Answer } from './answers.ts';
import { STAGES } from './stages.ts';
import { LEVELS, REACH, worstFirst, type Job, type Obstacle } from './stats.ts';

/** The job as it is now. */
export type Now = Pick<Job, 'id' | 'title' | 'company' | 'url' | 'location' | 'status' | 'reach' | 'blockers' | 'fit' | 'finds' | 'system' | 'board' | 'follow_up' | 'people'>;
type Added = Pick<Job, 'title' | 'company' | 'url'> & Partial<Pick<Job, 'location' | 'pay'> & { description: string; posted_at: string; source: string; type: string }>;
interface Moved {
  status: string;
  note?: string;
  /** The day the application was sent. */
  sent_on?: string;
}
interface Fit {
  fit: number;
  fit_notes?: string;
  blockers?: Obstacle[];
  reach?: string;
  category?: string;
}

/** What to write to the company, or to people there by their id. A person copies it and sends it. */
export interface Message {
  follow_up?: string;
  notes?: Record<string, string>;
}

/** What Claude wrote for a job, to read before saying that it's ready. */
export interface Drafts {
  documents: { id: string; slot: 'cv' | 'letter' | 'text' }[];
  answers: Answer[];
}

export type JobProposal = {
  id: string;
  why: string;
  /** Goes up each time Claude changes it, so an approval is only for what's on the screen. */
  revision: number;
  author: string;
  updatedAt: string;
} & ({ what: 'add'; data: Added } | { what: 'status'; data: Moved; job: Now; /** Its status when this was proposed. */ seen: string } | { what: 'fit'; data: Fit; job: Now } | { what: 'message'; data: Message; job: Now });

/** How well one job fits. */
export type Rating = Extract<JobProposal, { what: 'fit' }>;
/** Several ratings share a card, to approve at once. One alone has a card like any other. */
export function cardsOf(proposals: JobProposal[]): { ratings: Rating[]; others: JobProposal[]; count: number } {
  const ratings = proposals.filter((one) => one.what === 'fit');
  if (ratings.length < 2) return { ratings: [], others: proposals, count: proposals.length };
  const others = proposals.filter((one) => one.what !== 'fit');
  return { ratings, others, count: others.length + 1 };
}

const read = async <T>(what: string, query: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
  const { data, error } = await query;
  if (error) throw new ApiError(`${what}: ${error.message}`);
  return data as T;
};

interface Row {
  id: string;
  what: JobProposal['what'];
  job_id: string | null;
  data: unknown;
  why: string;
  seen: string;
  revision: number;
  author: string;
  updated_at: string;
}
const asProposal = ({ job_id, updated_at, ...row }: Row, jobs?: Map<string, Now>) => ({ ...row, updatedAt: updated_at, ...(job_id && { job: jobs?.get(job_id) }) }) as JobProposal;

/** What's drafted for each of these jobs. */
export async function loadDrafts(ids: string[]): Promise<Map<string, Drafts>> {
  const [documents, answers] = await Promise.all([
    read<{ document_id: string; job_id: string; slot: Drafts['documents'][number]['slot'] }[]>("Reading the jobs' drafts", supabase.from('job_documents').select('document_id, job_id, slot').in('job_id', ids).order('slot')),
    read<(Answer & { job_id: string })[]>("Reading the jobs' answers", supabase.from('job_answers').select(`job_id, ${ANSWER_COLUMNS}`).in('job_id', ids).order('place')),
  ]);
  return new Map(
    ids.map((id) => [
      id,
      {
        documents: documents.filter(({ job_id }) => job_id === id).map(({ document_id, slot }) => ({ id: document_id, slot })),
        answers: answers.filter(({ job_id }) => job_id === id),
      },
    ]),
  );
}

/** These jobs as they are now, by id. */
export const loadJobs = async (ids: string[]) =>
  new Map((await read<Now[]>('Reading the jobs', supabase.from('job_facts').select('id, title, company, url, location, status, reach, blockers, fit, finds, system, board, follow_up, people').in('id', ids))).map((job) => [job.id, job]));

export async function loadJobProposals(): Promise<JobProposal[]> {
  const rows = await read<Row[]>('Reading what Claude proposed for the jobs', supabase.from('job_proposals').select('id, what, job_id, data, why, seen, revision, author, updated_at').is('decided_at', null).order('updated_at'));
  const ids = [...new Set(rows.flatMap(({ job_id }) => job_id ?? []))];
  if (!ids.length) return rows.map((row) => asProposal(row));
  // A job deleted between the two reads takes its proposals along.
  const known = await loadJobs(ids);
  return rows.filter(({ job_id }) => job_id === null || known.has(job_id)).map((row) => asProposal(row, known));
}

/** Makes it so. The database refuses one that Claude changed since, or whose job someone moved. */
export async function approveJob({ id, revision }: JobProposal): Promise<void> {
  await read("That didn't work", supabase.rpc('job_approve', { proposal: id, expected: revision }));
}
/** Turns it down. A job's drafts are thrown away with it, except the documents to `keep`. */
export async function declineJob({ id, revision }: JobProposal, keep: string[] = []): Promise<void> {
  await read("That didn't work", supabase.rpc('job_decline', { proposal: id, expected: revision, keep }));
}

const SLOT = { cv: 'CV', letter: 'cover letter', text: 'letter as text' };
export const slotName = (slot: keyof typeof SLOT) => SLOT[slot].replace(/^./, (first) => first.toUpperCase());
/** What discarding a job's drafts throws away and what it leaves in the library, in words. */
export function draftsGone({ documents, answers }: Drafts, kept: ReadonlySet<string>): { gone: string[]; stays: string[] } {
  const names = (isKept: boolean) => documents.filter(({ id }) => kept.has(id) === isKept).map(({ slot }) => `the ${SLOT[slot]}`);
  return { gone: [...names(false), ...(answers.length ? [answers.length === 1 ? 'its answer' : `its ${answers.length} answers`] : [])], stays: names(true) };
}

/** Approves or discards all of these, or none if someone changed one since. */
export async function decideJobs(proposals: JobProposal[], isApproved: boolean): Promise<void> {
  await read("That didn't work", supabase.rpc('job_decide_many', { proposals: Object.fromEntries(proposals.map(({ id, revision }) => [id, revision])), approve: isApproved }));
}

/** Where a job is, in the panel's words. */
export const STATUS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(STAGES).map(([status, { label }]) => [status, label])),
  new: 'New', applied: 'Applied', skipped: 'Rejected',
  // Here it's beside the one above.
  rejected: 'They said no',
};
const statusName = (status: string) => STATUS[status] ?? status;
const reachName = (reach: string) => (reach === 'closed' ? "Can't take it" : (REACH[reach] ?? reach));

const obstaclesText = (obstacles: Obstacle[] = []) => worstFirst(obstacles).map(({ text, level }) => `${text} (${LEVELS[level].toLowerCase()})`).join(', ');

/** What it changes, one line each, with what's there now when there's something. */
export function changesOf(proposal: JobProposal): { label: string; before?: string; after: string }[] {
  const line = (label: string, after: string | null | undefined, before?: string | null) => (after ? [{ label, after, ...(before && before !== after ? { before } : {}) }] : []);
  if (proposal.what === 'add') {
    const { location, pay, posted_at, source, type } = proposal.data;
    return [...line('Place', location), ...line('Pay', pay), ...line('Category', type), ...line('Found on', source), ...line('Posted', posted_at?.slice(0, 10))];
  }
  if (proposal.what === 'status') {
    const { status, note, sent_on } = proposal.data;
    return [...line('Status', statusName(status), statusName(proposal.job.status)), ...line('Sent on', sent_on), ...line('Note', note)];
  }
  if (proposal.what === 'message') {
    const { data, job } = proposal;
    const notes = Object.entries(data.notes ?? {}).flatMap(([id, note]) => {
      const person = job.people.find((one) => one.id === id);
      return person ? line(`Note to ${person.name}`, note, person.note) : [];
    });
    return [...line('Follow-up', data.follow_up, job.follow_up), ...notes];
  }
  const { data, job } = proposal;
  return [
    ...line('Fit', `${data.fit} of 5`, job.fit === null ? null : `${job.fit} of 5`),
    ...line('Eligibility', data.reach && reachName(data.reach), job.reach && reachName(job.reach)),
    ...line('Category', data.category),
    ...line('Obstacles', obstaclesText(data.blockers), obstaclesText(job.blockers)),
    ...line('Why', data.fit_notes),
  ];
}

/** Whether a person moved the job after this was proposed, so it can only be discarded. */
export const isStale = (proposal: JobProposal) => proposal.what === 'status' && proposal.job.status !== proposal.seen;

export type ShownJob = Job & { /** What of it waits for a yes in Changes. */ waiting?: JobProposal['what']; /** What Claude wrote for it, which waits too. */ message?: Message };

/** Whether nobody rejected it: the backend's rule did, for its place or its age. */
export const isByFilter = ({ status, rejected_by, waiting }: Pick<ShownJob, 'status' | 'rejected_by' | 'waiting'>) => status === 'skipped' && !rejected_by && waiting !== 'status';

/** The jobs as they'd be with everything that waits, for the list only. What's counted anywhere is what's approved. */
export function withProposals(jobs: Job[], proposals: JobProposal[]): ShownJob[] {
  const about = Map.groupBy(proposals.filter((one) => one.what !== 'add' && !isStale(one)), (one) => (one as Extract<JobProposal, { job: Now }>).job.id);
  const added = proposals.flatMap(({ id, what, data, updatedAt }): ShownJob[] => {
    if (what !== 'add') return [];
    const { title, company, url, location = '', pay = '', posted_at = null, type = null } = data as Added;
    return [{ id, title, company, url, location, pay, posted_at, edited_at: null, found_at: updatedAt, reach: null, reach_why: '', is_remote: null, blockers: [], status: 'new', status_at: updatedAt, status_note: '', is_applied: false, applied_at: null, applied_by: null, category: type, field: null, finds: [{ via: 'hand', url, at: updatedAt }], rejected_by: null, people: [], fit: null, fit_notes: '', is_favorite: false, system: null, board: null, next_step: '', next_on: null, next_at: null, follow_up: '', helpers: [], waiting: 'add' }];
  });
  const changed = jobs.map((job) =>
    (about.get(job.id) ?? []).reduce<ShownJob>((now, one) => {
      if (one.what === 'fit') return { ...now, fit: one.data.fit, fit_notes: one.data.fit_notes ?? '', reach: one.data.reach ?? now.reach, blockers: one.data.blockers ?? now.blockers, category: one.data.category ?? now.category, waiting: now.waiting ?? 'fit' };
      if (one.what === 'message') return { ...now, message: one.data, waiting: now.waiting ?? 'message' };
      if (one.what !== 'status') return now;
      const { status, note = '', sent_on } = one.data;
      const moved = { ...now, status_at: one.updatedAt, status_note: note, waiting: 'status' as const };
      return status === 'applied' ? { ...moved, status: 'waiting', is_applied: true, applied_at: sent_on ? `${sent_on}T12:00:00Z` : one.updatedAt, applied_by: one.author } : { ...moved, status };
    }, job),
  );
  return [...added, ...changed];
}
