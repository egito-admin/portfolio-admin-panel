/**
 * What Claude and people changed in the texts of a job, for its history: everything that one of them did to a text
 * on a day is one line, as long as nobody else changed it in between. Each opens the text before and after
 * that (ui/JobChangePage.tsx).
 */
import { ApiError } from '../api.ts';
import { loadAction } from '../claude.ts';
import type { Action } from '../content/claude.ts';
import { supabase } from '../supabase.ts';
import { loadHandEdit, type HandEdit } from './application.ts';
import type { Drafts, Slot } from './proposals.ts';
import { dayOf } from './track.ts';

/** One change to one text. Its id has a letter first, since Claude's and people's are counted apart. */
export interface Change {
  id: string;
  item: string;
  /** Null for Claude, and `unknown` for an old one that can't be matched to a person. */
  by: string | null;
  at: string;
  /** Claude wrote the text, rather than changing one that was there. */
  isNew: boolean;
}
const UNKNOWN = 'unknown';

export interface Changed {
  /** The oldest first. */
  changes: [Change, ...Change[]];
  /** The document, or null for the answers to the form, which go together. */
  document: Drafts['documents'][number] | null;
  by: string | null;
  day: string;
  isNew: boolean;
}

/** Claude's changes to these that weren't taken back. */
export async function loadClaudeChanges(items: string[]): Promise<Change[]> {
  if (!items.length) return [];
  const { data, error } = await supabase.from('claude_actions').select('id, action, item, made_at').in('item', items).in('kind', ['cv', 'answer']).in('action', ['create', 'edit']).is('reverted_at', null).order('id');
  if (error) throw new ApiError(`Reading what Claude changed: ${error.message}`);
  return (data ?? []).map(({ id, action, item, made_at }) => ({ id: `c${id}`, item, by: null, at: made_at, isNew: action === 'create' }));
}
const byHand = ({ id, item, madeBy, madeAt }: HandEdit): Change => ({ id: `h${id}`, item, by: madeBy ?? UNKNOWN, at: madeAt, isNew: false });

export function groupChanges({ documents, answers }: Drafts, claudes: Change[], edits: HandEdit[]): Changed[] {
  const isAnswer = new Set(answers.map(({ id }) => id));
  /** The last line of each text, which the next change goes to when it's from the same day and the same hand. */
  const last = new Map<string, Changed>();
  const all: Changed[] = [];
  for (const change of [...claudes, ...edits.map(byHand)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const document = documents.find(({ id }) => id === change.item) ?? null;
    if (!document && !isAnswer.has(change.item)) continue;
    const text = document?.id ?? 'answers';
    const now = last.get(text);
    const day = dayOf(change.at);
    if (now && now.by === change.by && now.day === day) {
      now.changes.push(change);
      now.isNew ||= change.isNew;
    } else {
      const next: Changed = { changes: [change], document, by: change.by, day, isNew: change.isNew };
      last.set(text, next);
      all.push(next);
    }
  }
  return all;
}

const NOUN: Record<Slot, string> = { cv: 'the CV', letter: 'the cover letter', text: 'the letter as text', email: 'the email', dm: 'the direct message' };
export const theSlot = (slot: Slot) => NOUN[slot];
/** "Claude drafted the CV", and the file it's in or how many questions. */
export function sayChanged({ document, by, isNew, changes }: Changed, nameOf: (user: string | null) => string): { words: string; more: string } {
  const who = by === null ? 'Claude' : by === UNKNOWN ? 'Someone' : nameOf(by);
  const questions = new Set(changes.map(({ item }) => item)).size;
  return { words: `${who} ${isNew ? 'drafted' : 'edited'} ${document ? theSlot(document.slot) : 'the form answers'}`, more: document ? document.name : questions === 1 ? '1 question' : `${questions} questions` };
}

// ── the comparison ───────────────────────────────────────────────────────────

export const changePath = (job: string, { changes }: Pick<Changed, 'changes'>) => `/change?job=${job}&of=${changes.map(({ id }) => id).join(',')}`;
export interface ChangePlace {
  job: string;
  of: string[];
}
export function changeRoute(path: string): ChangePlace | null {
  const [, job, of] = /^\/change\?job=([0-9a-f-]{36})&of=([ch]\d+(?:,[ch]\d+)*)$/.exec(path) ?? [];
  return job && of ? { job, of: of.split(',') } : null;
}

/** A text before the first of some changes and after the last one. */
export interface Compared {
  item: string;
  kind: 'cv' | 'answer';
  /** Null when there was nothing before. */
  before: string | null;
  after: string;
  /** What Claude did in it, to take back. */
  actions: Action[];
}
/** What these changes did to each text, in the order they first came to it. */
export async function loadCompared(of: string[]): Promise<{ texts: Compared[]; by: string | null; at: string | null }> {
  const read = await Promise.all(
    of.map(async (id) => {
      const number = Number(id.slice(1));
      if (id.startsWith('h')) return loadHandEdit(number);
      const action = await loadAction(number);
      if (!action || action.revertedAt !== null || action.isGone) return null;
      const said = (side: Action['before']) => (typeof side?.content === 'string' ? side.content : null);
      return { item: action.item, kind: action.kind as Compared['kind'], before: said(action.before), after: said(action.after) ?? '', by: null, at: action.madeAt, action };
    }),
  );
  const found = read.filter((one) => one !== null);
  const texts = [...Map.groupBy(found, ({ item }) => item).values()].map((all) => ({
    item: all[0]!.item,
    kind: all[0]!.kind,
    before: all[0]!.before,
    after: all.at(-1)!.after,
    actions: all.flatMap((one) => ('action' in one ? [one.action] : [])),
  }));
  const last = found.at(-1);
  return { texts, by: last ? (last.by ?? null) : null, at: last?.at ?? null };
}
