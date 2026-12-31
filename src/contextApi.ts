/**
 * The career context: the files Claude reads before it writes anything about my work, and
 * the changes proposed to them. Everything goes through the database functions of the context
 * migration (egito-backend), which let Admins propose and only the Owner approve and publish. A file
 * changes when its change is published. What's typed in the panel is a change too, and stays
 * in Editing until someone says it's ready.
 */
import type { Standing, Waiting } from './contextText.ts';
import { supabase } from './supabase.ts';

export interface ContextFile {
  path: string;
  content: string;
  version: number;
  updated_at: string;
}

export interface Proposal {
  id: string;
  path: string;
  /** The whole file as proposed, or null to delete it. */
  content: string | null;
  base_version: number;
  /** Goes up with every edit to the proposal, so an approval only covers the text on screen. */
  revision: number;
  note: string;
  author: string;
  /** Proposed by Claude, connected to the author's account. */
  through_app: boolean;
  /** Someone is still writing it in the panel. */
  is_draft: boolean;
  /** Set while it's sent back to be changed: when, by whom, and the note, if there was one. */
  returned_at: string | null;
  returned_by: string | null;
  return_note: string | null;
  approved_at: string | null;
  approved_by: string | null;
  going_live_at: string | null;
  /** The requests to Claude it came from, oldest first. */
  request_ids: string[];
  updated_at: string;
}

/** A proposal as it was read, so a step only covers that text. */
type Read = Pick<Proposal, 'id' | 'revision'>;

const checked = <T>({ data, error }: { data: unknown; error: { message: string } | null }): T => {
  if (error) throw new Error(error.message);
  return data as T;
};

const FILE = 'path, content, version, updated_at';

export async function loadContext(): Promise<{ files: ContextFile[]; proposals: Proposal[] }> {
  const [files, proposals] = await Promise.all([supabase.from('context_files').select(FILE).order('path'), loadProposals()]);
  return { files: checked(files), proposals };
}

/** The proposals that wait for the Owner, the ones sent back too. */
export async function loadProposals(): Promise<Proposal[]> {
  return checked(await supabase.from('context_proposals').select('id, path, content, base_version, revision, note, author, through_app, is_draft, returned_at, returned_by, return_note, approved_at, approved_by, going_live_at, request_ids, updated_at').eq('status', 'pending').order('updated_at'));
}

/** One published file, or null when there's none at that path. */
export async function loadContextFile(path: string): Promise<ContextFile | null> {
  return checked(await supabase.from('context_files').select(FILE).eq('path', path).maybeSingle());
}

/** A file and the change that waits for it, for the one who writes in it (contextText.ts). */
export async function loadStanding(path: string): Promise<Standing> {
  const [file, waiting] = await Promise.all([
    loadContextFile(path),
    supabase.from('context_proposals').select('id, revision, content, author, through_app').eq('path', path).eq('status', 'pending').maybeSingle(),
  ]);
  return { file, waiting: checked(waiting) };
}

/** What someone typed over a version of a file and a revision of its change. A text that says what's published takes the change back. */
export async function saveText(path: string, base: number, content: string, seen: number, author: string): Promise<{ isLate: true } | { isLate: false; waiting: Waiting | null }> {
  const { data, error } = await supabase.rpc('context_save', { file: path, base, body: content, seen });
  // Someone else saved it first.
  if (error?.code === '55000') return { isLate: true };
  const saved = checked<{ id: string; revision: number } | null>({ data, error });
  return { isLate: false, waiting: saved && { ...saved, content, author, through_app: false } };
}

/** One published version of a file. A deletion is one too, with no text. */
export interface ContextVersion {
  version: number;
  content: string | null;
  note: string;
  author: string | null;
  saved_at: string;
}

/** Every version of a file, newest first. */
export async function loadContextVersions(path: string): Promise<ContextVersion[]> {
  return checked(await supabase.from('context_versions').select('version, content, note, author, saved_at').eq('path', path).order('version', { ascending: false }));
}

/** Proposes a file's new text. `seen` is the waiting proposal it builds on, if there is one. */
export async function propose(change: { path: string; version: number; content: string | null; note: string; seen?: Pick<Proposal, 'revision'> | null }): Promise<{ id: string; revision: number }> {
  return checked(await supabase.rpc('context_propose', { file: change.path, base: change.version, body: change.content, why: change.note, seen: change.seen?.revision ?? 0 }));
}

export async function approve({ id, revision }: Read): Promise<void> {
  checked(await supabase.rpc('context_approve', { proposal: id, expected: revision }));
}

export async function unapprove({ id, revision }: Read): Promise<void> {
  checked(await supabase.rpc('context_unapprove', { proposal: id, expected: revision }));
}

/** Moves an approved change to Going live. */
export async function goLive({ id, revision }: Read): Promise<void> {
  checked(await supabase.rpc('context_go_live', { proposal: id, expected: revision }));
}

export async function publish({ id, revision }: Read): Promise<void> {
  checked(await supabase.rpc('context_publish', { proposal: id, expected: revision }));
}

export async function decline({ id, revision }: Read, reason: string): Promise<void> {
  checked(await supabase.rpc('context_decline', { proposal: id, expected: revision, reason }));
}

/** Gives a proposal back to its author, with an optional note. An edit to it, or saying it's ready, puts it in review again. */
export async function sendBack({ id, revision }: Read, note: string): Promise<void> {
  checked(await supabase.rpc('context_send_back', { proposal: id, expected: revision, note }));
}

/** `why` goes with what the change already says about itself. */
export async function markReady({ id }: Pick<Proposal, 'id'>, why = ''): Promise<void> {
  checked(await supabase.rpc('context_ready', { proposal: id, why }));
}

export async function withdraw({ id }: Pick<Proposal, 'id'>): Promise<void> {
  checked(await supabase.rpc('context_withdraw', { proposal: id }));
}
