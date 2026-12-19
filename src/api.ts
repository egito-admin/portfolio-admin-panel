/**
 * Everything the panel asks of the backend. Saved changes and people go straight to the
 * database as the signed-in person, so Row Level Security decides what's allowed. Reading
 * the site and committing go through the portfolio Edge Function, which holds the GitHub
 * token.
 */
import { MEDIA_BUCKET } from './config.ts';
import type { Role } from './content/paths.ts';
import { supabase } from './supabase.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly details: unknown;
  constructor(message: string, status = 0, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new ApiError(`${what}: ${error.message}`);
};

// ── the portfolio function ───────────────────────────────────────────────────────────

export interface RepoFile {
  path: string;
  sha: string;
  content: string;
}

export interface RepoMedia {
  path: string;
  sha: string;
  size?: number;
}

export interface Content {
  branch: string;
  sha: string;
  files: RepoFile[];
  media: RepoMedia[];
  /** What the draft's last successful build left for the panel. Null until it has built once. */
  assets: { builtFrom: string | null; schema: string | null; articleCss: string | null } | null;
}

export interface CommitResult {
  commit: string | null;
  message: string | null;
  files: string[];
  skipped: string[];
  pull: { number: number; url: string } | null;
}

export interface Status {
  draft: string | null;
  pull: { number: number; url: string } | null;
  checks: 'success' | 'failure' | 'pending' | 'missing';
  checksUrl: string | null;
  files: { path: string; status: string }[];
}

async function call<T>(action: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('portfolio', { body: { action, ...args } });
  if (!error) return data as T;
  const response = (error as { context?: Response }).context;
  let body: { error?: string; details?: unknown } = {};
  try {
    body = response ? await response.json() : {};
  } catch {
    body = {};
  }
  throw new ApiError(body.error ?? error.message, response?.status ?? 0, body.details);
}

export const loadContent = () => call<Content>('content');
/** Commits the saved changes to draft: all of them, or only the ones to `paths`. */
export const commitChanges = (paths?: string[]) => call<CommitResult>('commit', paths ? { paths } : {});
export const draftStatus = () => call<Status>('status');
export const restoreGame = (slug: string) => call<{ files: string[] }>('restore', { slug });

// ── history ──────────────────────────────────────────────────────────────────────────

/** A commit, as the history lists it. */
export interface HistoryEntry {
  sha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface History {
  branch: string;
  entries: HistoryEntry[];
  /** True when there may be older commits than the ones listed. */
  more: boolean;
}

export interface VersionFile {
  path: string;
  status: 'added' | 'modified' | 'removed';
  /** A text file before and after the commit. Null for pictures and clips, or where it didn't exist. */
  before: string | null;
  after: string | null;
}

export interface Version {
  sha: string;
  parent: string | null;
  files: VersionFile[];
}

/** The newest commits that changed a game, or with no game, any game or setting. */
export const loadHistory = (slug?: string) => call<History>('history', slug ? { slug } : {});
/** What one commit changed in the panel's files (only a game's, given its slug). */
export const loadVersion = (sha: string, slug?: string) => call<Version>('version', slug ? { sha, slug } : { sha });

// ── saved changes ────────────────────────────────────────────────────────────────────

export type ChangeKind = 'text' | 'file' | 'delete';

export interface Change {
  path: string;
  kind: ChangeKind;
  content: string | null;
  baseSha: string | null;
  updatedBy: string | null;
  updatedAt: string;
  /** When it was marked ready for review, and by whom. Saving it again takes the mark off. */
  readyAt: string | null;
  readyBy: string | null;
}

export async function loadChanges(): Promise<Change[]> {
  const { data, error } = await supabase.from('portfolio_changes').select('path, kind, content, base_sha, updated_by, updated_at, ready_at, ready_by').order('updated_at');
  fail('Reading saved changes', error);
  return (data ?? []).map((row) => ({
    path: row.path as string,
    kind: row.kind as ChangeKind,
    content: row.content as string | null,
    baseSha: row.base_sha as string | null,
    updatedBy: row.updated_by as string | null,
    updatedAt: row.updated_at as string,
    readyAt: row.ready_at as string | null,
    readyBy: row.ready_by as string | null,
  }));
}

/** Marks saved changes ready for an Admin to review and commit, or takes the mark off. */
export async function setReady(paths: string[], ready: boolean): Promise<void> {
  const { error } = await supabase.rpc('portfolio_set_ready', { paths, ready });
  fail(ready ? 'Marking changes ready' : 'Taking the ready mark off', error);
}

/** Saves one change, replacing any saved change to the same path. */
export async function saveChange(path: string, kind: ChangeKind, content: string | null, baseSha: string | null): Promise<void> {
  const { error } = await supabase.from('portfolio_changes').upsert({ path, kind, content, base_sha: baseSha }, { onConflict: 'path' });
  fail(`Saving ${path}`, error);
}

/** Uploads a picture or clip under its repo path, then saves it as a change. */
export async function saveUpload(path: string, file: Blob, contentType: string, baseSha: string | null): Promise<void> {
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, { contentType, upsert: true });
  fail(`Uploading ${path}`, error);
  await saveChange(path, 'file', null, baseSha);
}

/** Throws a saved change away, and its upload if it had one. */
export async function discardChange(change: Change): Promise<void> {
  const { error } = await supabase.from('portfolio_changes').delete().eq('path', change.path);
  fail(`Discarding ${change.path}`, error);
  if (change.kind === 'file') await supabase.storage.from(MEDIA_BUCKET).remove([change.path]);
}

/** A short-lived link to an upload that isn't committed yet, for previews. */
export async function uploadUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

// ── deleted games ────────────────────────────────────────────────────────────────────

export interface Deletion {
  slug: string;
  deletedAt: string;
}

export async function loadDeletions(): Promise<Deletion[]> {
  const { data, error } = await supabase.from('portfolio_deletions').select('slug, deleted_at').order('deleted_at', { ascending: false });
  fail('Reading deleted games', error);
  return (data ?? []).map((row) => ({ slug: row.slug, deletedAt: row.deleted_at }));
}

// ── people ───────────────────────────────────────────────────────────────────────────

export interface Member {
  userId: string;
  role: Role;
  email: string | null;
  displayName: string;
}

export interface AccessRequest {
  userId: string;
  email: string | null;
  displayName: string;
  requestedAt: string;
}

export async function myRole(): Promise<Role | null> {
  const { data, error } = await supabase.rpc('portfolio_my_role');
  fail('Reading your role', error);
  return (data as Role | null) ?? null;
}

export async function loadMembers(): Promise<Member[]> {
  const { data, error } = await supabase.from('portfolio_members').select('user_id, role, email, display_name').order('role');
  fail('Reading members', error);
  return (data ?? []).map((row) => ({ userId: row.user_id, role: row.role, email: row.email, displayName: row.display_name ?? '' }));
}

export async function loadRequests(): Promise<AccessRequest[]> {
  const { data, error } = await supabase.from('portfolio_requests').select('user_id, email, display_name, requested_at').order('requested_at');
  fail('Reading access requests', error);
  return (data ?? []).map((row) => ({ userId: row.user_id, email: row.email, displayName: row.display_name ?? '', requestedAt: row.requested_at }));
}

export async function requestAccess(displayName: string): Promise<void> {
  const { error } = await supabase.from('portfolio_requests').insert({ display_name: displayName });
  fail('Requesting access', error);
}

/** Gives someone a role, changes it, or (null) removes their access. */
export async function setRole(userId: string, role: Role | null): Promise<void> {
  const { error } = await supabase.rpc('portfolio_set_role', { target: userId, new_role: role });
  fail('Changing the role', error);
}
