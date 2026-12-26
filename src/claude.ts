/**
 * What people asked Claude to edit, kept up to date for the whole panel, and whether this
 * person's Claude is connected. Each of Claude's saves announces its request, so the panel sees
 * it at work. Who can ask and who sees what is up to the database (the Claude migration in
 * egito-backend).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import type { Action, ClaudeApp, ClaudeEdit, ClaudeRequest, SentFile, Subject } from './content/claude.ts';
import { MEDIA_BUCKET } from './config.ts';
import { useNews } from './news.ts';
import { supabase } from './supabase.ts';

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new ApiError(`${what}: ${error.message}`);
};

const COLUMNS = 'id, document_id, game, instructions, asked_by, asked_at, started_at, heard_at, finished_at, summary, outcome, saves, stopped_at, replied_at, settled_at, left_to_do';
const ACTION = 'id, action, kind, item, name, affects, made_at, settled_at, reverted_at, reverted_by, before, after';
type Row = Record<string, unknown>;

const hasText = (row: Row) => [row.before, row.after].every((side) => typeof (side as Row | null)?.content === 'string');
/** From claude_done, which leaves the texts out and says so, or as the table has it. */
const asAction = (row: Row) =>
  ({
    id: row.id, action: row.action, kind: row.kind, item: row.item, name: row.name, affects: row.affects, madeAt: row.made_at, settledAt: row.settled_at, revertedAt: row.reverted_at, revertedBy: row.reverted_by,
    isGone: row.is_gone ?? (row.before === null && row.after === null), isText: row.is_text ?? hasText(row), forJob: row.for_job ?? false, isLetter: row.purpose === 'letter', before: row.before, after: row.after,
  }) as Action;
const asRequest = (row: Row) =>
  ({
    id: row.id, documentId: row.document_id, game: row.game, instructions: row.instructions, askedBy: row.asked_by, askedAt: row.asked_at,
    startedAt: row.started_at, heardAt: row.heard_at, finishedAt: row.finished_at, summary: row.summary, outcome: row.outcome, saves: row.saves, stoppedAt: row.stopped_at,
    repliedAt: row.replied_at, settledAt: row.settled_at, name: row.name ?? null, reply: row.reply ?? null, dismissedAt: row.dismissed_at ?? null,
    leftToDo: row.left_to_do ?? null, done: ((row.done ?? []) as Row[]).map(asAction),
  }) as ClaudeRequest;

// ── the requests ─────────────────────────────────────────────────────────────────────

let requests: ClaudeRequest[] = [];
/** Whether the list was read, or couldn't be. */
let isRead = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const show = (now: ClaudeRequest[]) => {
  requests = now;
  isRead = true;
  for (const listener of listeners) listener();
};

/** Reads the requests that still have something waiting, and the answers this person hasn't closed, newest first. */
async function readRequests(): Promise<void> {
  const { data, error } = await supabase.rpc('claude_current');
  fail("Reading Claude's requests", error);
  show(((data ?? []) as Record<string, unknown>[]).map(asRequest));
}

/** Keeps the requests up to date. Once, for the whole panel. */
export function useClaudeNews() {
  // Without them the panel only doesn't say that Claude is at work.
  const read = () => void readRequests().catch(() => show(requests));
  useNews('claude', read);
  useEffect(read, []);
}

export const useRequests = () => useSyncExternalStore(subscribe, () => requests);
export const useIsRead = () => useSyncExternalStore(subscribe, () => isRead);

/** A request with what Claude did for it, also once nothing of it is waiting anymore. */
export async function loadRequest(id: string): Promise<ClaudeRequest | null> {
  const [request, actions] = await Promise.all([
    supabase.from('claude_requests').select(COLUMNS).eq('id', id).maybeSingle(),
    supabase.from('claude_actions').select(ACTION).eq('request_id', id).order('id'),
  ]);
  fail('Reading what Claude did', request.error ?? actions.error);
  return request.data && asRequest({ ...request.data, done: actions.data });
}

/** Everything Claude did, the newest requests first, a page at a time. */
export async function loadHistory(olderThan: string | null, many: number): Promise<ClaudeRequest[]> {
  const { data, error } = await supabase.rpc('claude_history', { older_than: olderThan, many });
  fail('Reading what Claude did', error);
  return ((data ?? []) as Row[]).map(asRequest);
}

/** Saves a request, to be opened in Claude by its id. */
export async function ask(id: string, subject: Subject, instructions: string, files: SentFile[]): Promise<void> {
  const { error } = await supabase.from('claude_requests').insert({ id, document_id: subject.documentId ?? null, game: subject.game ?? null, instructions, files });
  fail('Saving the request', error);
  await readRequests().catch(() => {});
}

/** Refuses whatever Claude would still save for a request, until it's reopened. What it saved stays. */
export async function stop(id: string): Promise<void> {
  fail('Stopping Claude', (await supabase.from('claude_requests').update({ stopped_at: new Date().toISOString() }).eq('id', id)).error);
  await readRequests().catch(() => {});
}

/** Lets Claude save for a stopped request again, to go on with it. */
export async function reopen(id: string): Promise<void> {
  fail('Going on with the request', (await supabase.from('claude_requests').update({ stopped_at: null }).eq('id', id)).error);
  await readRequests().catch(() => {});
}

/** Closes an answer or a notice for this person, on all of their computers, until Claude is heard from again. */
export async function dismiss(id: string): Promise<void> {
  show(requests.map((request) => (request.id === id ? { ...request, dismissedAt: new Date(Math.max(Date.now(), Date.parse(request.heardAt ?? request.askedAt))).toISOString() } : request)));
  fail('Closing it', (await supabase.rpc('claude_dismiss', { request: id })).error);
}

/** Answers Claude back. It reads that when the request is opened in it again. */
export async function answerBack(id: string, body: string): Promise<void> {
  fail('Saving your reply', (await supabase.rpc('claude_reply', { request: id, body })).error);
  await readRequests().catch(() => {});
}

// ── what Claude did ──────────────────────────────────────────────────────────────────

const idsOf = (actions: Action[]) => actions.map(({ id }) => id);
/** Uploads that no saved change has anymore. One that stays behind only takes up room, and Storage lists it. */
const dropUploads = async (paths: string[]) => void (paths.length && (await supabase.storage.from(MEDIA_BUCKET).remove(paths).catch(() => {})));

/** Lets what Claude did stay, so it doesn't wait for anyone anymore. It's still in the history. */
export async function keep(actions: Action[]): Promise<void> {
  const { data, error } = await supabase.rpc('claude_close', { actions: idsOf(actions) });
  fail('Keeping it', error);
  await dropUploads(data as string[]);
  await readRequests().catch(() => {});
}

/** Something that isn't how Claude left it, so reverting would go over what someone did since. */
export interface Conflict {
  action: number;
  name: string;
  what: Action['action'] | 'content';
  now?: Record<string, unknown>;
}

/** Takes back whole actions, anything but texts. With something in the way it changes nothing and says what, unless it's forced. */
export async function revertWhole(actions: Action[], force = false): Promise<Conflict[]> {
  if (!actions.length) return [];
  const { data, error } = await supabase.rpc('claude_revert', { actions: idsOf(actions), force });
  fail('Reverting it', error);
  const { conflicts, uploads } = data as { conflicts: Conflict[]; uploads: string[] };
  await dropUploads(uploads);
  return conflicts;
}

/** Says that Claude's part of these texts was taken out of them. */
export async function markReverted(actions: Action[]): Promise<void> {
  if (actions.length) fail('Writing down what was reverted', (await supabase.rpc('claude_close', { actions: idsOf(actions), reverted: true })).error);
}

/** The texts of some actions, before and after, oldest first. */
export async function loadTexts(actions: Action[]): Promise<ClaudeEdit[]> {
  const { data, error } = await supabase.from('claude_actions').select('id, before, after').in('id', idsOf(actions)).order('id');
  fail('Reading what Claude wrote', error);
  return (data ?? []).filter(hasText).map(({ before, after }) => ({ before: before.content, after: after.content }));
}

export const readClaude = () => readRequests().catch(() => {});

// ── drawing what Claude saved ────────────────────────────────────────────────────────

/** The CVs Claude just changed, itself or through their layout, that no panel has drawn yet. */
export async function toCheck(): Promise<string[]> {
  const { data, error } = await supabase.rpc('claude_to_check');
  fail('Reading what Claude saved', error);
  return data as string[];
}

/** Leaves how a CV came out, for Claude to read. No pages means that it doesn't compile. */
export async function reportCheck(cv: { id: string; version: number }, layoutVersion: number | null, pages: number | null, problems: string[]): Promise<void> {
  fail('Saving the check', (await supabase.rpc('claude_checked', { doc: cv.id, version: cv.version, layout_version: layoutVersion, pages, problems })).error);
}

// ── where this person works with Claude ──────────────────────────────────────────────

let app: ClaudeApp = 'desktop';
const appListeners = new Set<() => void>();
const subscribeApp = (listener: () => void) => {
  appListeners.add(listener);
  return () => void appListeners.delete(listener);
};
const showApp = (now: ClaudeApp) => {
  app = now;
  for (const listener of appListeners) listener();
};

/** The app this person opens Claude in, kept with their account, and how to change it. */
export function useClaudeApp(): [ClaudeApp, (app: ClaudeApp) => Promise<void>] {
  const me = useAuth().session?.user.id;
  useEffect(() => {
    if (!me) return;
    // Without an answer it stays as it is, and both ways of asking still work.
    void supabase.from('portfolio_members').select('claude_app').eq('user_id', me).maybeSingle().then(({ data }) => data && showApp(data.claude_app as ClaudeApp));
  }, [me]);
  const choose = useCallback(async (next: ClaudeApp) => {
    fail('Saving where you work with Claude', (await supabase.rpc('portfolio_set_claude_app', { new_app: next })).error);
    showApp(next);
  }, []);
  return [useSyncExternalStore(subscribeApp, () => app), choose];
}

// ── the connection ───────────────────────────────────────────────────────────────────

const { oauth } = supabase.auth;
/** Null until it's known. Claude is the only app that can be connected. */
let connected: boolean | null = null;
const connectedListeners = new Set<() => void>();
const subscribeConnected = (listener: () => void) => {
  connectedListeners.add(listener);
  return () => void connectedListeners.delete(listener);
};
const setConnected = (now: boolean) => {
  connected = now;
  for (const listener of connectedListeners) listener();
};

async function lookConnected(): Promise<void> {
  const { data, error } = await oauth.listGrants();
  fail('Looking for the connection', error);
  setConnected(data!.length > 0);
}

/** Whether this person's Claude account is connected to the panel. */
export function useConnection() {
  const now = useSyncExternalStore(subscribeConnected, () => connected);
  const [error, setError] = useState<string | null>(null);
  const look = useCallback(() => lookConnected().then(() => setError(null), (failure: Error) => setError(failure.message)), []);
  useEffect(() => {
    if (connected === null) void look();
  }, [look]);
  /** Ends the connection from this side. The connector stays listed in Claude, and stops working. */
  const disconnect = async () => {
    try {
      const { data, error: failure } = await oauth.listGrants();
      fail('Disconnecting Claude', failure);
      for (const { client } of data!) fail('Disconnecting Claude', (await oauth.revokeGrant({ clientId: client.id })).error);
      setConnected(false);
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  return { connected: now, error, look, disconnect };
}
