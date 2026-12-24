/**
 * What people asked Claude to edit, kept up to date for the whole panel, and whether this
 * person's Claude is connected. Each of Claude's saves announces its request, so the panel sees
 * it at work. Who can ask and who sees what is up to the database (the Claude migration in
 * egito-backend).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import type { ClaudeApp, ClaudeEdit, ClaudeRequest, SentFile, Subject } from './content/claude.ts';
import { useNews } from './news.ts';
import { supabase } from './supabase.ts';

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new ApiError(`${what}: ${error.message}`);
};

const COLUMNS = 'id, document_id, game, instructions, asked_by, asked_at, started_at, heard_at, finished_at, summary, saves, stopped_at';
const asRequest = (row: Record<string, unknown>) =>
  ({
    id: row.id, documentId: row.document_id, game: row.game, instructions: row.instructions, askedBy: row.asked_by, askedAt: row.asked_at,
    startedAt: row.started_at, heardAt: row.heard_at, finishedAt: row.finished_at, summary: row.summary, saves: row.saves, stoppedAt: row.stopped_at,
  }) as ClaudeRequest;

// ── the requests ─────────────────────────────────────────────────────────────────────

let requests: ClaudeRequest[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Reads the requests whose edits are still waiting, newest first. */
async function readRequests(): Promise<void> {
  const { data, error } = await supabase.from('claude_requests').select(COLUMNS).is('settled_at', null).order('asked_at', { ascending: false }).limit(50);
  fail("Reading Claude's requests", error);
  requests = (data ?? []).map(asRequest);
  for (const listener of listeners) listener();
}

/** Keeps the requests up to date. Once, for the whole panel. */
export function useClaudeNews() {
  // Without them the panel only doesn't say that Claude is at work.
  const read = () => void readRequests().catch(() => {});
  useNews('claude', read);
  useEffect(read, []);
}

export const useRequests = () => useSyncExternalStore(subscribe, () => requests);

/** A request with what Claude did for it, also once its edits aren't waiting anymore. */
export async function loadRequest(id: string): Promise<{ request: ClaudeRequest; edits: ClaudeEdit[] } | null> {
  const { data, error } = await supabase.from('claude_requests').select(`${COLUMNS}, claude_edits (id, before, after)`).eq('id', id).maybeSingle();
  fail('Reading what Claude did', error);
  if (!data) return null;
  const edits = data.claude_edits as (ClaudeEdit & { id: number })[];
  return { request: asRequest(data), edits: edits.sort((a, b) => a.id - b.id) };
}

/** Saves a request, to be opened in Claude by its id. `original` is a game's page on the draft branch, with its SHA. */
export async function ask(id: string, subject: Subject, instructions: string, files: SentFile[], original: { content: string; sha: string } | null): Promise<void> {
  const { error } = await supabase.from('claude_requests').insert({ id, document_id: subject.documentId ?? null, game: subject.game ?? null, instructions, files, original: original?.content ?? null, original_sha: original?.sha ?? null });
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
