/**
 * Putting a CV, a letter or an email of the library with a job, and taking it off. A job has one of each, and a
 * document belongs to one job, which the database holds them to (job_attach in egito-backend).
 */
import { ApiError } from '../api.ts';
import { changeCv, copyCv, deleteCv, type CvDocument } from '../cv/api.ts';
import { supabase } from '../supabase.ts';
import type { Drafts } from './proposals.ts';
import type { Job } from './stats.ts';

export type Slot = Drafts['documents'][number]['slot'];
export type OpenJob = Pick<Job, 'id' | 'title' | 'company' | 'location' | 'status' | 'is_applied'>;

const CLOSED = ['finished', 'rejected', 'expired', 'skipped'];
/** What was sent can't change, and one that's over needs nothing more. */
export const canAttach = ({ is_applied, status }: Pick<Job, 'is_applied' | 'status'>) => !is_applied && !CLOSED.includes(status);

/** Which of the job's documents it would be. */
export const slotOf = ({ purpose, isText }: Pick<CvDocument, 'purpose' | 'isText'>): Slot => (purpose === 'letter' && isText ? 'text' : purpose);

/** Why only a copy of it can go with a job, or null when it can go itself. `isGoingToSite` is for one whose PDF waits in Changes. */
export function onlyCopied(cv: CvDocument, isGoingToSite: boolean): string | null {
  if (cv.job) return 'It belongs to another job';
  if (cv.frozenAt) return 'It was sent already';
  if (cv.sitePath) return "It's on the site";
  if (isGoingToSite) return "It's waiting to go on the site";
  return null;
}
/** Whether others start from it, so taking it to a job's folder would take it from them. */
export const isBase = (cv: CvDocument, documents: CvDocument[]) => cv.isTemplate || documents.some(({ copiedFrom }) => copiedFrom === cv.id);

const plain = (text: string) => ` ${text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** Whether a document's name says the company. */
export const names = (document: string, company: string) => plain(company).trim() !== '' && plain(document).includes(plain(company));
/** The ones that go together by their names come first, and the rest stay in their order. */
export const likelyFirst = <T>(all: T[], isLikely: (one: T) => boolean): T[] => [...all.filter(isLikely), ...all.filter((one) => !isLikely(one))];

const LONGEST = 120;
/** What a copy for a job is called. */
export function copyName(name: string, company: string): string {
  const end = names(name, company) ? ' copy' : ` - ${company.trim()}`;
  return `${name.slice(0, Math.max(1, LONGEST - end.length))}${end}`.slice(0, LONGEST);
}

const PAGE = 1000;
/** The jobs a document can go with, the newest first. */
export async function loadOpenJobs(): Promise<OpenJob[]> {
  const all: OpenJob[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from('job_facts')
      .select('id, title, company, location, status, is_applied')
      .eq('is_applied', false)
      .not('status', 'in', `(${CLOSED.join()})`)
      .order('found_at', { ascending: false })
      .order('id')
      .range(all.length, all.length + PAGE - 1);
    if (error) throw new ApiError(`Reading the jobs: ${error.message}`);
    all.push(...(data as OpenJob[]));
    if (data.length < PAGE) return all;
  }
}

async function put(job: string, document: string): Promise<void> {
  const { error } = await supabase.rpc('job_attach', { job, doc: document });
  if (error) throw new ApiError(error.message);
}

/** Puts it with the job, or a copy of it, and gives the id of the one that's there. */
export async function attachDocument(job: Pick<Job, 'id' | 'company'>, cv: CvDocument, asCopy: boolean): Promise<string> {
  if (!asCopy) {
    await put(job.id, cv.id);
    return cv.id;
  }
  const copy = await copyCv(cv, { name: copyName(cv.name, job.company) });
  try {
    await put(job.id, copy.id);
  } catch (failure) {
    // The job took another one meanwhile, so nobody needs this copy.
    await changeCv(copy.id, { status: 'trashed' });
    await deleteCv(copy.id);
    throw failure;
  }
  return copy.id;
}

/** Takes it off its job. It stays in the library. */
export async function detachDocument(document: string): Promise<void> {
  const { error } = await supabase.rpc('job_detach', { doc: document });
  if (error) throw new ApiError(error.message);
}
