/**
 * The career context: the files Claude reads before it writes anything about my work, and
 * the changes proposed to them. Everything goes through the database functions of the context
 * migration (egito-backend), which let Admins propose and only the Owner approve.
 */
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
  updated_at: string;
}

const checked = <T>({ data, error }: { data: unknown; error: { message: string } | null }): T => {
  if (error) throw new Error(error.message);
  return data as T;
};

export async function loadContext(): Promise<{ files: ContextFile[]; proposals: Proposal[] }> {
  const [files, proposals] = await Promise.all([
    supabase.from('context_files').select('path, content, version, updated_at').order('path'),
    supabase.from('context_proposals').select('id, path, content, base_version, revision, note, author, through_app, updated_at').eq('status', 'pending').order('updated_at'),
  ]);
  return { files: checked(files), proposals: checked(proposals) };
}

/** Proposes a file's new text. `seen` is the waiting proposal it builds on, if there is one. */
export async function propose(change: { path: string; version: number; content: string | null; note: string; seen?: Proposal }): Promise<{ id: string; revision: number }> {
  return checked(await supabase.rpc('context_propose', { file: change.path, base: change.version, body: change.content, why: change.note, seen: change.seen?.revision ?? 0 }));
}

export async function approve({ id, revision }: { id: string; revision: number }): Promise<void> {
  checked(await supabase.rpc('context_approve', { proposal: id, expected: revision }));
}

export async function decline({ id, revision }: Proposal, reason: string): Promise<void> {
  checked(await supabase.rpc('context_decline', { proposal: id, expected: revision, reason }));
}

export async function withdraw({ id }: Proposal): Promise<void> {
  checked(await supabase.rpc('context_withdraw', { proposal: id }));
}
