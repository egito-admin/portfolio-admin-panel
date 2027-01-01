/**
 * What people asked Claude to edit, kept up to date for the whole panel, and whether this
 * person's Claude is connected. Each of Claude's saves announces its request, so the panel sees
 * it at work. Who can ask and who sees what is up to the database (the Claude migration in
 * egito-backend).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import { fileOf, isHeld, type Action, type AskedPdf, type ClaudeApp, type ClaudeEdit, type ClaudeRequest, type Hold, type Proposed, type Said, type SentFile, type Subject, type Text } from './content/claude.ts';
import { SITE_LABELS } from './content/groups.ts';
import { titleLines } from './content/mdx.ts';
import { MEDIA_BUCKET } from './config.ts';
import { useNews } from './news.ts';
import { supabase } from './supabase.ts';

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new ApiError(`${what}: ${error.message}`);
};

const COLUMNS = 'id, document_id, game, job_id, instructions, asked_by, asked_at, started_at, heard_at, finished_at, summary, outcome, saves, stopped_at, replied_at, settled_at, left_to_do, from_chat, chat_url, answer_id, context_path, adds_job';
const ACTION = 'id, action, kind, item, name, affects, made_at, settled_at, reverted_at, reverted_by, before, after';
type Row = Record<string, unknown>;

const hasText = (row: Row) => [row.before, row.after].every((side) => typeof (side as Row | null)?.content === 'string');
/** A setting goes by what the panel calls it, and a game's title can have line breaks. */
const nameOf = (row: Row) => (row.kind === 'site' ? (SITE_LABELS[fileOf(row as Pick<Action, 'kind' | 'item'>) ?? ''] ?? row.name) : row.kind === 'post' ? titleLines(row.name as string).join(' ') : row.name);
/** From claude_done, which leaves the texts out and says so, or as the table has it. */
const asAction = (row: Row) =>
  ({
    id: row.id, action: row.action, kind: row.kind, item: row.item, name: nameOf(row), affects: row.affects, madeAt: row.made_at, settledAt: row.settled_at, revertedAt: row.reverted_at, revertedBy: row.reverted_by,
    isGone: row.is_gone ?? (row.before === null && row.after === null), isText: row.is_text ?? hasText(row), forJob: row.for_job ?? false, purpose: row.purpose ?? null, before: row.before, after: row.after,
  }) as Action;
const asHold = (row: Row) => ({ id: row.id, what: row.what, kind: row.kind, item: row.item, name: row.name, affects: row.affects, decidedAt: row.decided_at }) as Hold;
const asProposed = (row: Row) => ({ id: row.id, path: row.path, status: row.status, what: row.what, updatedAt: row.updated_at }) as Proposed;
/** A request as the database gives it. */
export const asRequest = (row: Row) =>
  ({
    id: row.id, documentId: row.document_id, game: row.game, jobId: row.job_id ?? null, answerId: row.answer_id ?? null, contextPath: row.context_path ?? null, addsJob: row.adds_job ?? false, instructions: row.instructions, askedBy: row.asked_by, askedAt: row.asked_at,
    startedAt: row.started_at, heardAt: row.heard_at, finishedAt: row.finished_at, summary: row.summary, outcome: row.outcome, saves: row.saves, stoppedAt: row.stopped_at,
    repliedAt: row.replied_at, settledAt: row.settled_at, name: row.name ?? null, reply: row.reply ?? null, dismissedAt: row.dismissed_at ?? null,
    leftToDo: row.left_to_do ?? null, done: ((row.done ?? []) as Row[]).map(asAction), proposed: ((row.proposed ?? []) as Row[]).map(asProposed), fromChat: row.from_chat ?? false, holds: ((row.holds ?? []) as Row[]).map(asHold), chatUrl: row.chat_url ?? null,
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
/** The ones that wait for someone to allow something. */
export const useHeld = () => useRequests().filter(isHeld);
export const useIsRead = () => useSyncExternalStore(subscribe, () => isRead);

/** A request with what Claude did for it, also once nothing of it is waiting anymore. */
export async function loadRequest(id: string): Promise<ClaudeRequest | null> {
  const [request, actions, holds, proposed] = await Promise.all([
    supabase.from('claude_requests').select(COLUMNS).eq('id', id).maybeSingle(),
    supabase.from('claude_actions').select(ACTION).eq('request_id', id).order('id'),
    supabase.from('claude_holds').select('id, what, kind, item, name, affects, decided_at').eq('request_id', id).order('id'),
    supabase.rpc('claude_proposed', { request: id }),
  ]);
  fail('Reading what Claude did', request.error ?? actions.error ?? holds.error ?? proposed.error);
  return request.data && asRequest({ ...request.data, done: actions.data, holds: holds.data, proposed: proposed.data });
}

/** Everything Claude did, the newest requests first, a page at a time. */
export async function loadHistory(olderThan: string | null, many: number): Promise<ClaudeRequest[]> {
  const { data, error } = await supabase.rpc('claude_history', { older_than: olderThan, many });
  fail('Reading what Claude did', error);
  return ((data ?? []) as Row[]).map(asRequest);
}

/** How many of its requests something's past messages go back. */
const PAST = 30;

/** What was ever asked about something, or changed it on the way, the newest first. */
export async function loadPast(subject: Subject): Promise<ClaudeRequest[]> {
  const [column, id] = subject.documentId ? ['document_id', subject.documentId] : subject.game ? ['game', subject.game] : subject.contextPath ? ['context_path', subject.contextPath] : ['job_id', subject.jobId!];
  const read = () => supabase.from('claude_requests').select(COLUMNS).order('asked_at', { ascending: false }).limit(PAST);
  const [asked, touched] = await Promise.all([
    read().eq(column, id),
    subject.contextPath ? supabase.from('context_proposals').select('request_ids').eq('path', id) : supabase.from('claude_actions').select('request_id').eq('item', id),
  ]);
  fail("Reading what was said with Claude", asked.error ?? touched.error);
  const known = new Set((asked.data ?? []).map((row) => row.id));
  const others = [...new Set((touched.data as Row[]).flatMap((row) => (row.request_ids ?? [row.request_id]) as string[]))].filter((other) => !known.has(other));
  const more = others.length ? await read().in('id', others) : null;
  fail("Reading what was said with Claude", more?.error ?? null);
  const rows = [...(asked.data ?? []), ...(more?.data ?? [])];
  const done = rows.length ? await supabase.from('claude_actions').select(`request_id, ${ACTION}`).in('request_id', rows.map((row) => row.id)).order('id') : null;
  fail("Reading what was said with Claude", done?.error ?? null);
  return rows
    .map((row) => asRequest({ ...row, done: ((done?.data ?? []) as Row[]).filter((action) => action.request_id === row.id) }))
    .sort((a, b) => Date.parse(b.askedAt) - Date.parse(a.askedAt));
}

/** Saves a request, to be opened in Claude by its id. */
export async function ask(id: string, subject: Subject, instructions: string, files: SentFile[]): Promise<void> {
  const { error } = await supabase.from('claude_requests').insert({ id, document_id: subject.documentId ?? null, game: subject.game ?? null, context_path: subject.contextPath ?? null, instructions, files });
  fail('Saving the request', error);
  await readRequests().catch(() => {});
}

/** Saves a request to add a job, which is about that job once Claude added it. */
export async function askToAdd(id: string, instructions: string, files: SentFile[]): Promise<void> {
  fail('Saving the request', (await supabase.from('claude_requests').insert({ id, adds_job: true, instructions, files })).error);
  await readRequests().catch(() => {});
}

/** What came along with a request, in the order Claude has it. */
export async function loadFiles(id: string): Promise<Pick<SentFile, 'name' | 'type'>[]> {
  const { data, error } = await supabase.rpc('claude_files', { request: id });
  fail("Reading the request's files", error);
  return data as Pick<SentFile, 'name' | 'type'>[];
}

/** Adds a file to a request that started in a chat, where Claude can't get at what was sent to it. */
export async function attach(id: string, file: SentFile): Promise<void> {
  fail(`Adding ${file.name}`, (await supabase.rpc('claude_attach', { request: id, file })).error);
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

/** Says yes or no to something Claude asked to be allowed. */
export async function decide(hold: Hold, isAllowed: boolean): Promise<void> {
  fail('Saving your answer', (await supabase.rpc('claude_decide', { holds: [hold.id], allow: isAllowed })).error);
  await readRequests().catch(() => {});
}

/** Closes an answer or a notice for this person, on all of their computers, until Claude is heard from again. */
export async function dismiss(id: string): Promise<void> {
  show(requests.map((request) => (request.id === id ? { ...request, dismissedAt: new Date(Math.max(Date.now(), Date.parse(request.heardAt ?? request.askedAt))).toISOString() } : request)));
  fail('Closing it', (await supabase.rpc('claude_dismiss', { request: id })).error);
}

/** Answers Claude back about some texts, which are all it then loads. It reads that when the request is opened in it again. */
export async function answerBack(id: string, body: string, about: Text[]): Promise<void> {
  fail('Saving your reply', (await supabase.rpc('claude_reply', { request: id, body, about: about.map(({ kind, item }) => ({ kind, item })) })).error);
  await readRequests().catch(() => {});
}

/** Keeps the link of the chat a request is worked on in, or takes it out. */
export async function setChat(id: string, url: string | null): Promise<void> {
  fail("Saving the chat's link", (await supabase.rpc('claude_set_chat', { request: id, url })).error);
  await readRequests().catch(() => {});
}

/** All that was said for a request, oldest first. Null until it's read. */
export function useTalk({ id, repliedAt, finishedAt }: Pick<ClaudeRequest, 'id' | 'repliedAt' | 'finishedAt'>): Said[] | null {
  const [talk, setTalk] = useState<Said[] | null>(null);
  useEffect(() => {
    let current = true;
    const read = async () => {
      const { data } = await supabase.from('claude_messages').select('outcome, body, said_at').eq('request_id', id).order('id');
      // Without it a reply still works, and only ticks what Claude did last.
      if (current) setTalk((data ?? []).map((row) => ({ outcome: row.outcome, body: row.body, at: row.said_at }) as Said));
    };
    void read();
    return () => {
      current = false;
    };
  }, [id, repliedAt, finishedAt]);
  return talk;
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
  what: Action['action'] | 'content' | 'file';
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

/** One action with its texts, or null once its request was deleted. */
export async function loadAction(id: number): Promise<Action | null> {
  const { data, error } = await supabase.from('claude_actions').select(ACTION).eq('id', id).maybeSingle();
  fail('Reading what Claude wrote', error);
  return data && asAction(data);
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

// ── what only a panel can make for Claude ────────────────────────────────────────────

/** The PDFs a request asked for, oldest first. */
export async function loadAskedPdfs(id: string): Promise<AskedPdf[]> {
  const { data, error } = await supabase.from('claude_pdfs').select('id, document_id, role, path, asked_at, done_at, problem, notes').eq('request_id', id).order('asked_at');
  fail('Reading the PDFs Claude asked for', error);
  return (data ?? []).map((row) => ({ id: row.id, documentId: row.document_id, role: row.role, path: row.path, askedAt: row.asked_at, doneAt: row.done_at, problem: row.problem, notes: row.notes }) as AskedPdf);
}

/** What the checks want a person to look at in a PDF Claude put in review. Empty for one that a person put there. */
export async function loadPdfNotes(path: string, { id, version }: { id: string; version: number }): Promise<string> {
  const { data, error } = await supabase.from('claude_pdfs').select('notes').eq('path', path).eq('document_id', id).eq('version', version).order('done_at', { ascending: false }).limit(1).maybeSingle();
  fail("Reading the PDF's checks", error);
  return (data?.notes as string | undefined) ?? '';
}

/** Takes one that waits for this person's panel, so no other tab makes it too. */
export async function takePdf(): Promise<{ id: string; documentId: string; path: string } | null> {
  const { data, error } = await supabase.rpc('claude_pdf_take');
  fail('Looking for a PDF to make', error);
  return data && { id: data.id, documentId: data.document_id, path: data.path };
}

/** Refuses when what waits at its path isn't Claude's, which the upload would go over. */
export async function checkPdfFree(pdf: string): Promise<void> {
  fail('Putting the PDF on the site', (await supabase.rpc('claude_pdf_free', { pdf })).error);
}

/** Says how one went: made, uploaded and in review, or why it couldn't be. */
export async function tellPdf(pdf: string, made: { version: number; layoutVersion: number | null; base: string | null; notes: string } | { problem: string }): Promise<void> {
  const args = 'problem' in made ? { version: null, layout_version: null, base: null, problem: made.problem.slice(0, 4000) } : { version: made.version, layout_version: made.layoutVersion, base: made.base, notes: made.notes.slice(0, 4000) };
  fail('Putting the PDF on the site', (await supabase.rpc('claude_pdf_made', { pdf, ...args })).error);
}

/** The pictures that have a small copy for Claude to look at, each with the version it's of. */
export async function loadViews(): Promise<Record<string, string>> {
  const { data, error } = await supabase.rpc('claude_views_made');
  fail("Reading the pictures' copies", error);
  return data as Record<string, string>;
}

/** Keeps the small copy of a picture: of the draft's file with that SHA, or of the upload saved then. */
export async function keepView(path: string, of: { sha: string | null; savedAt: string | null }, { type, content }: SentFile): Promise<void> {
  fail(`Keeping a copy of ${path}`, (await supabase.rpc('claude_keep_view', { path, sha: of.sha, saved_at: of.savedAt, type, content })).error);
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

/** Ends the connection from this side. The connector stays listed in Claude, and stops working. */
export async function disconnectClaude(): Promise<void> {
  const { data, error } = await oauth.listGrants();
  fail('Disconnecting Claude', error);
  for (const { client } of data!) fail('Disconnecting Claude', (await oauth.revokeGrant({ clientId: client.id })).error);
  setConnected(false);
}

/** Whether this person's Claude account is connected to the panel. */
export function useConnection() {
  const now = useSyncExternalStore(subscribeConnected, () => connected);
  const [error, setError] = useState<string | null>(null);
  const look = useCallback(() => lookConnected().then(() => setError(null), (failure: Error) => setError(failure.message)), []);
  useEffect(() => {
    if (connected === null) void look();
  }, [look]);
  const disconnect = () => disconnectClaude().catch((failure: Error) => setError(failure.message));
  return { connected: now, error, look, disconnect };
}
