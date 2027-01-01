/**
 * Putting a document of the library with a job, or a new one, and taking it off. A job has one of each until it's
 * sent, besides its direct messages, and a document belongs to one job, which the database holds them to
 * (job_add_document in egito-backend).
 */
import { ApiError } from '../api.ts';
import { changeCv, copyCv, createCv, deleteCv, type CvDocument } from '../cv/api.ts';
import { withHead } from '../cv/email.ts';
import { supabase } from '../supabase.ts';
import type { JobDocument, Slot } from './proposals.ts';
import type { Job } from './stats.ts';

export type OpenJob = Pick<Job, 'id' | 'title' | 'company' | 'location' | 'status' | 'is_applied'>;

const CLOSED = ['finished', 'rejected', 'expired', 'skipped'];
/** One that was sent takes what was sent to them later, also once it's over. One that never was and is over needs nothing more. */
export const canAttach = ({ is_applied, status }: Pick<Job, 'is_applied' | 'status'>) => is_applied || !CLOSED.includes(status);
/** What goes out by itself, and not with the application. */
const isMessage = (slot: Slot) => slot === 'email' || slot === 'dm';
/** Whether it can have a day of its own: a message always, and the rest once the application is out. */
export const canBeSentApart = (job: Pick<Job, 'is_applied'>, slot: Slot) => job.is_applied || isMessage(slot);
export const canMarkSent = (job: Pick<Job, 'is_applied'>, { slot, isSent }: JobDocument) => !isSent && canBeSentApart(job, slot);
export const canChangeDay = ({ sentAt }: JobDocument) => sentAt !== null;
/** What went out with the application stays with it. */
export const canDetach = ({ is_applied }: Pick<Job, 'is_applied'>, { isSent, sentAt }: JobDocument) => !is_applied || !isSent || sentAt !== null;
/** The kinds a job can't get another one of, until it's sent. */
export const takenIn = ({ is_applied }: Pick<Job, 'is_applied'>, documents: JobDocument[]): Slot[] => (is_applied ? [] : [...new Set(documents.filter(({ slot, sentAt }) => slot !== 'dm' && sentAt === null).map(({ slot }) => slot))]);

/** Which of the job's documents it would be. */
export const slotOf = ({ purpose, isText }: Pick<CvDocument, 'purpose' | 'isText'>): Slot => (purpose === 'letter' && isText ? 'text' : purpose);

/** Why only a copy of it can go with a job, or null when it can go itself. `isGoingToSite` is for one whose PDF waits in Changes. Without a job yet, it's as for one that wasn't sent. */
export function onlyCopied(cv: CvDocument, isGoingToSite: boolean, job: Pick<Job, 'is_applied'> = { is_applied: false }): string | null {
  if (cv.job) return 'It belongs to another job';
  if (cv.frozenAt && !canBeSentApart(job, slotOf(cv))) return 'It was sent already';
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
/** The jobs a document can go with, the newest first (canAttach). */
export async function loadOpenJobs(): Promise<OpenJob[]> {
  const all: OpenJob[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from('job_facts')
      .select('id, title, company, location, status, is_applied')
      .or(`is_applied.eq.true,status.not.in.(${CLOSED.join()})`)
      .order('found_at', { ascending: false })
      .order('id')
      .range(all.length, all.length + PAGE - 1);
    if (error) throw new ApiError(`Reading the jobs: ${error.message}`);
    all.push(...(data as OpenJob[]));
    if (data.length < PAGE) return all;
  }
}

/** With the day it was sent, when it was. */
async function put(job: string, document: string, sentOn: string | null): Promise<void> {
  const { error } = await supabase.rpc('job_attach', { job, doc: document, sent_on: sentOn });
  if (error) throw new ApiError(error.message);
}
/** Puts one there that was made for it, and leaves nothing behind when that's refused. */
async function putNew(job: string, { id }: CvDocument, sentOn: string | null): Promise<string> {
  try {
    await put(job, id, sentOn);
  } catch (failure) {
    await changeCv(id, { status: 'trashed' });
    await deleteCv(id);
    throw failure;
  }
  return id;
}

/** The same for one that waits to be sent. */
export const putWithJob = (job: string, document: CvDocument) => putNew(job, document, null);

/** Puts it with the job, or a copy of it, and gives the id of the one that's there. */
export async function attachDocument(job: Pick<Job, 'id' | 'company'>, cv: CvDocument, asCopy: boolean, sentOn: string | null = null): Promise<string> {
  if (asCopy) return putNew(job.id, await copyCv(cv, { name: copyName(cv.name, job.company) }), sentOn);
  await put(job.id, cv.id, sentOn);
  return cv.id;
}

/** The ones that are only text, which can be typed or pasted right there. */
export type Written = Extract<Slot, 'dm' | 'email' | 'text'>;
export async function attachWritten(job: Pick<Job, 'id'>, { slot, name, content }: { slot: Written; name: string; content: string }, sentOn: string | null): Promise<string> {
  const text = `${content.trim()}\n`;
  return putNew(job.id, await createCv({ kind: 'cv', purpose: slot === 'text' ? 'letter' : slot, isText: true, name: name.trim(), content: slot === 'email' ? withHead(text) : text }), sentOn);
}

/** Writes down the day a document was sent on its own, or changes it. */
export async function markDocumentSent(document: string, day: string): Promise<void> {
  const { error } = await supabase.rpc('job_document_sent', { doc: document, sent_on: day });
  if (error) throw new ApiError(error.message);
}

/** Takes it off its job. It stays in the library. */
export async function detachDocument(document: string): Promise<void> {
  const { error } = await supabase.rpc('job_detach', { doc: document });
  if (error) throw new ApiError(error.message);
}
