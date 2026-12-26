/**
 * Everything the panel asks of the backend. Saved changes and people go straight to the
 * database as the signed-in person, so Row Level Security decides what's allowed. Reading
 * the site and committing go through the portfolio Edge Function, which holds the GitHub
 * token.
 */
import { MEDIA_BUCKET, REPO } from './config.ts';
import type { ExportPage } from './analytics/live.ts';
import type { FoundWord } from './content/avoid.ts';
import type { Role } from './content/paths.ts';
import type { Made } from './cv/site.ts';
import type { ChangeStore, Heard } from './saving.ts';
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
  /** The games with encoded hero clips, the only ones the hero can play. */
  heroReady?: string[];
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
/** Merges the draft into main once its build check passed: the second half of publishing (Owner only). */
export const publishDraft = () => call<{ merged: string; pull: number }>('publish');
export const restoreGame = (slug: string) => call<{ files: string[] }>('restore', { slug });

/** A file as it would be committed. An upload has only its name to look at. */
export interface WordFile {
  path: string;
  content: string | null;
}

export interface WordsFound {
  found: FoundWord[];
  /** False when no private name is listed, so finding none says nothing. */
  listed: boolean;
}

/** The words to avoid that are in these files. It never says what else is on the lists. */
export const findWords = (files: WordFile[]) => call<WordsFound>('words', { files });
/** The visits after `since`, from the site's collector (Admin and Owner). */
export const loadVisits = (since: string) => call<ExportPage>('analytics', { since });

// ── history ──────────────────────────────────────────────────────────────────────────

/** A commit, as the history lists it. */
export interface HistoryEntry {
  sha: string;
  message: string;
  author: string;
  date: string;
  url: string;
  /** What the commit changed: the site settings, which games, and the code. Only the site history says. */
  touched?: Touched;
}

export interface Touched {
  settings: boolean;
  games: string[];
  code: boolean;
}

export interface History {
  branch: string;
  entries: HistoryEntry[];
  /** True when there may be older commits than the ones listed. */
  more: boolean;
}

export interface VersionFile {
  path: string;
  /** Against the parent, what the commit did. Against now, what has happened to the file since. */
  status: 'added' | 'modified' | 'removed' | 'unchanged';
  /** A text file on each side. Null for pictures and clips, code left out, or where it didn't exist. */
  before: string | null;
  after: string | null;
  /** Why a code file's text was left out: a lock file, a binary, too large, or past the files a commit shows. */
  omitted?: 'lock' | 'binary' | 'large' | 'many';
}

export interface Version {
  sha: string;
  parent: string | null;
  /** The commit each side was read from. */
  base: string | null;
  head: string;
  files: VersionFile[];
}

/** Each side of a version: before and after the commit, or the commit and the branch now. */
export type Against = 'parent' | 'head';

/** The newest commits that changed a game, or with no game, any game or setting. */
export const loadHistory = (slug?: string) => call<History>('history', slug ? { slug } : {});
/** The files one commit changed (only a game's, given its slug), code included. */
export const loadVersion = (sha: string, against: Against, slug?: string) => call<Version>('version', slug ? { sha, slug, against } : { sha, against });

/** These files on the live site and on the draft: what going live would change. */
export const loadPending = (paths: string[]) => call<Version>('pending', { paths });

// ── saved changes ────────────────────────────────────────────────────────────────────

export type ChangeKind = 'text' | 'file' | 'delete';

export interface Change {
  path: string;
  kind: ChangeKind;
  content: string | null;
  baseSha: string | null;
  updatedBy: string | null;
  updatedAt: string;
  /** Claude saved it, for that person. */
  throughClaude?: boolean;
  /** When it was marked ready for review, and by whom. Saving it again takes the mark off. */
  readyAt: string | null;
  readyBy: string | null;
  /** When an Admin approved it for publishing, and who. Saving it again takes this off too. */
  approvedAt: string | null;
  approvedBy: string | null;
  /** When it was moved to Going live. The site's files leave this list then, for the draft branch. */
  goingLiveAt?: string | null;
  /** A send-back's note (null when it had none), who sent it back and when. It stays through edits until the change is marked ready again. */
  reviewNote: string | null;
  notedBy: string | null;
  notedAt: string | null;
  /** The library's CV this PDF was made from, and the versions it has. */
  cv?: { id: string } & Made;
}

/** What a save answers. The text isn't in it: whoever saved has it, and people typing together save three times a second. */
const SAVED = 'path, kind, base_sha, updated_by, updated_at, through_claude, ready_at, ready_by, approved_at, approved_by, review_note, noted_by, noted_at, cv_id, cv_version, cv_layout_id, cv_layout_version';
const CHANGE = `${SAVED}, content` as const;
const toChange = (row: Record<string, unknown>): Change => ({
  path: row.path as string,
  kind: row.kind as ChangeKind,
  content: row.content as string | null,
  baseSha: row.base_sha as string | null,
  updatedBy: row.updated_by as string | null,
  updatedAt: row.updated_at as string,
  throughClaude: row.through_claude as boolean,
  readyAt: row.ready_at as string | null,
  readyBy: row.ready_by as string | null,
  approvedAt: row.approved_at as string | null,
  approvedBy: row.approved_by as string | null,
  reviewNote: row.review_note as string | null,
  notedBy: row.noted_by as string | null,
  notedAt: row.noted_at as string | null,
  ...(row.cv_id !== null && { cv: { id: row.cv_id as string, version: row.cv_version as number, layoutId: row.cv_layout_id as string | null, layoutVersion: row.cv_layout_version as number | null } }),
});

/** The edit in what the "posts" channel says about a save, when it came along. */
export const heardIn = ({ was, edit, row }: Record<string, unknown>): Heard | undefined =>
  was ? { was: was as string, edit: edit as Heard['edit'], row: toChange({ ...(row as Record<string, unknown>), content: null }) } : undefined;

/** What Postgres answers when a row with this path is there already. */
const TAKEN = '23505';

/**
 * The saved changes in the database. `updated_at` tells one version of a change from the
 * next: the database sets it on every edit, and leaves it alone on a review step.
 */
export const changeStore: ChangeStore = {
  async all() {
    const { data, error } = await supabase.from('portfolio_changes').select(CHANGE).order('updated_at');
    fail('Reading saved changes', error);
    return (data ?? []).map(toChange);
  },
  async one(path) {
    const { data, error } = await supabase.from('portfolio_changes').select(CHANGE).eq('path', path);
    fail(`Reading ${path}`, error);
    return data?.length ? toChange(data[0]) : null;
  },
  async write({ path, kind, content, baseSha }, over) {
    const table = supabase.from('portfolio_changes');
    const { data, error } = await (over
      ? table.update({ kind, content, base_sha: baseSha }).eq('path', path).eq('updated_at', over.updatedAt)
      : table.insert({ path, kind, content, base_sha: baseSha })
    ).select(SAVED);
    if (error?.code === TAKEN) return null;
    fail(`Saving ${path}`, error);
    return data?.length ? toChange({ ...data[0], content }) : null;
  },
  // Saves an upload under its repo path, over any other: a picture can't be merged.
  async upload(path, file, contentType, baseSha) {
    await uploadFile(path, file, contentType);
    const { data, error } = await supabase.from('portfolio_changes').upsert({ path, kind: 'file', content: null, base_sha: baseSha }, { onConflict: 'path' }).select(CHANGE).single();
    fail(`Saving ${path}`, error);
    return toChange(data!);
  },
  async drop({ path, kind, updatedAt }) {
    const { data, error } = await supabase.from('portfolio_changes').delete().eq('path', path).eq('updated_at', updatedAt).select('path');
    fail(`Discarding ${path}`, error);
    if (!data?.length) return false;
    if (kind === 'file') await supabase.storage.from(MEDIA_BUCKET).remove([path]);
    return true;
  },
};

/** Puts a file in the bucket under its repo path, over any other. */
export async function uploadFile(path: string, file: Blob, contentType: string): Promise<void> {
  // supabase-js sends a Blob as form data, where Storage reads the type off the Blob itself
  // and ignores the contentType option, so the Blob has to carry it.
  const typed = file.type === contentType ? file : file.slice(0, file.size, contentType);
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, typed, { contentType, upsert: true });
  fail(`Uploading ${path}`, error);
}

/** Marks saved changes ready for an Admin to review, or takes the mark (and any approval) off. */
export async function setReady(paths: string[], ready: boolean): Promise<void> {
  const { error } = await supabase.rpc('portfolio_set_ready', { paths, ready });
  fail(ready ? 'Marking changes ready' : 'Taking the ready mark off', error);
}

/** Approves these versions of saved changes for the Owner to publish, or takes the approval back (Admin and up). A newer version is refused. */
export async function setApproved(changes: Change[], approved: boolean): Promise<void> {
  const { error } = await supabase.rpc('portfolio_approve', { paths: changes.map((change) => change.path), approved, versions: changes.map((change) => change.updatedAt) });
  fail(approved ? 'Approving changes' : 'Taking the approval back', error);
}

/** Gives saved changes back to their author, with an optional note (Admin and up). */
export async function sendBack(paths: string[], note: string): Promise<void> {
  const { error } = await supabase.rpc('portfolio_send_back', { paths, note });
  fail('Sending changes back', error);
}

/** A short-lived link to an upload that isn't committed yet, for previews. */
export async function uploadUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

/** An uncommitted upload's size in bytes, or null when it can't be read. */
export async function uploadSize(path: string): Promise<number | null> {
  const { data } = await supabase.storage.from(MEDIA_BUCKET).info(path);
  return data?.size ?? null;
}

// ── what's stored ────────────────────────────────────────────────────────────────────

/** Everything kept in Supabase, in bytes (Admin and up). */
export interface Stored {
  files: { bucket: string; name: string; size: number }[];
  /** Each CV and layout, with its history and comments. */
  cvs: { id: string; name: string; size: number }[];
  database: number;
}

export async function loadStored(): Promise<Stored> {
  const { data, error } = await supabase.rpc('portfolio_storage');
  fail("Reading what's in Supabase", error);
  return data;
}

/** The site's whole repo in bytes, with every old version of its files. Null when GitHub doesn't say. */
export async function repoSize(): Promise<number | null> {
  const response = await fetch(`https://api.github.com/repos/${REPO}`).catch(() => null);
  // GitHub counts it in kilobytes.
  return response?.ok ? ((await response.json()) as { size: number }).size * 1024 : null;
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
  displayName: string;
  /** Like #ff9f5a. */
  color: string;
  /** A small picture, as a data: address, or null for their name's first letter. */
  icon: string | null;
}

export interface AccessRequest {
  userId: string;
  displayName: string;
  requestedAt: string;
}

export async function myRole(): Promise<Role | null> {
  const { data, error } = await supabase.rpc('portfolio_my_role');
  fail('Reading your role', error);
  return (data as Role | null) ?? null;
}

export async function loadMembers(): Promise<Member[]> {
  const { data, error } = await supabase.from('portfolio_members').select('user_id, role, display_name, color, icon').order('role');
  fail('Reading members', error);
  return (data ?? []).map((row) => ({ userId: row.user_id, role: row.role, displayName: row.display_name ?? '', color: row.color, icon: row.icon }));
}

/** Changes a member's color: your own, or that of someone with a role below yours. */
export async function setMemberColor(userId: string, color: string): Promise<void> {
  const { error } = await supabase.rpc('portfolio_set_color', { target: userId, new_color: color });
  fail('Changing the color', error);
}

/** Changes your own icon, or takes it off with null. */
export async function setMyIcon(icon: string | null): Promise<void> {
  const { error } = await supabase.rpc('portfolio_set_icon', { new_icon: icon });
  fail('Changing your icon', error);
}

/** Tells the others you're online. It has to be told again every minute. */
export async function sayOnline(): Promise<void> {
  const { error } = await supabase.rpc('portfolio_seen');
  fail("Telling the others you're online", error);
}

export interface Presence {
  online: boolean;
  /** Null when they haven't been online since the panel started to keep it. */
  seenAt: string | null;
}

export async function presenceOf(userId: string): Promise<Presence> {
  const { data, error } = await supabase.rpc('portfolio_presence', { target: userId });
  fail('Reading who is online', error);
  return { online: data?.online ?? false, seenAt: data?.seen_at ?? null };
}

export async function loadRequests(): Promise<AccessRequest[]> {
  const { data, error } = await supabase.from('portfolio_requests').select('user_id, display_name, requested_at').order('requested_at');
  fail('Reading access requests', error);
  return (data ?? []).map((row) => ({ userId: row.user_id, displayName: row.display_name ?? '', requestedAt: row.requested_at }));
}

/** The email addresses of members and of people asking for access, by their id. Only the Owner can ask. */
export async function loadEmails(): Promise<Map<string, string>> {
  const { data, error } = await supabase.rpc('portfolio_emails');
  fail('Reading the email addresses', error);
  return new Map((data as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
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
