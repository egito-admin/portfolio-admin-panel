/**
 * The review of what changes in the library (egito-backend's cv_review and one_workflow
 * migrations). The database puts a card on the board while a CV, a letter or a layout isn't what
 * was published last, or Claude did something else to it. Nothing of it goes to the site or its
 * repo: publishing says that this is the text the next edits are compared with.
 */
import { ApiError } from '../api.ts';
import { loadRequest, loadTexts } from '../claude.ts';
import { isCompared, undoClaude, type ClaudeRequest } from '../content/claude.ts';
import type { HandEdit } from '../jobs/application.ts';
import { supabase } from '../supabase.ts';
import { loadCv, loadCvs, loadFiles, loadVersions, openText, pastSource, presentSource, removeFile, setFile, type CvDocument, type Purpose } from './api.ts';
import { filesAt, together, type CvFile, type Source } from './files.ts';
import { jobLinkOf } from './jobLinks.ts';
import { versionOf } from './site.ts';

type FileChange = 'Added' | 'Replaced' | 'Removed';

/** What waits on the board for one CV, letter or layout. */
export interface CvEdit {
  /** The CV's or the layout's. */
  id: string;
  name: string;
  kind: 'cv' | 'layout';
  purpose: Purpose;
  /** A letter that's only words. */
  isText: boolean;
  isCodeChanged: boolean;
  files: { path: string; what: FileChange }[];
  /** The version it was at when this was read. */
  version: number;
  updatedBy: string | null;
  updatedAt: string;
  /** Claude made the last ones, for that person. */
  throughClaude?: boolean;
  readyAt: string | null;
  readyBy: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  goingLiveAt: string | null;
  reviewNote: string | null;
  notedBy: string | null;
  notedAt: string | null;
}

const step = async (what: string, name: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new ApiError(`${what}: ${error.message}`);
  return data;
};

export async function loadEdits(): Promise<CvEdit[]> {
  const rows = (await step('Reading the CVs being edited', 'cv_waiting')) as Record<string, unknown>[];
  return rows.map(
    (row) =>
      ({
        id: row.document_id,
        name: row.name,
        kind: row.kind,
        purpose: row.purpose,
        isText: row.is_text,
        isCodeChanged: row.is_code_changed,
        files: row.files,
        version: row.version,
        updatedBy: row.updated_by,
        updatedAt: row.updated_at,
        throughClaude: row.through_claude,
        readyAt: row.ready_at,
        readyBy: row.ready_by,
        approvedAt: row.approved_at,
        approvedBy: row.approved_by,
        goingLiveAt: row.going_live_at,
        reviewNote: row.review_note,
        notedBy: row.noted_by,
        notedAt: row.noted_at,
      }) as CvEdit,
  );
}

export const setEditsReady = (id: string, ready: boolean) => step(ready ? 'Marking it ready' : 'Taking the ready mark off', 'cv_set_ready', { doc: id, ready });
/** Approves the version that was read, with those of Claude's actions. Anything newer is refused. */
export const approveEdits = (id: string, seen: number, claude: number[]) => step('Approving it', 'cv_approve', { doc: id, seen, claude });
export const unapproveEdits = (id: string) => step('Taking the approval off', 'cv_unapprove', { doc: id });
export const moveEditsToLive = (id: string) => step('Moving it to Going live', 'cv_go_live', { doc: id });
export const publishEdits = (id: string) => step('Publishing it', 'cv_publish', { doc: id });
export const sendEditsBack = (id: string, note: string) => step('Sending it back', 'cv_send_back', { doc: id, note });

/** A text to compare a document with: the one it was copied from, itself as it was published last, or itself without what Claude did for a request. */
export interface Base {
  /** "original", "published" or a request's id. */
  id: string;
  /** What the menu calls it. */
  name: string;
  content: string;
  load: () => Promise<Source>;
}

/** What there is to read on a card: a document as it is, and what it can be compared with. */
export interface ReadEdits {
  document: CvDocument;
  /** It was never published. */
  isNew: boolean;
  /** The first is what it's compared with unless someone picks another. None when it was written from nothing. */
  bases: Base[];
  after: { content: string; load: () => Promise<Source> };
  /** Its changed files, with where each side is stored. */
  files: { path: string; what: FileChange; before: string | null; after: string | null }[];
}

/** The document it was copied from, as it was then. Null when it wasn't, or that one is gone. */
async function originalOf({ copiedFrom, copiedVersion }: CvDocument, documents: CvDocument[]): Promise<Base | null> {
  const original = documents.find((item) => item.id === copiedFrom);
  const version = original && (await loadVersions(original.id)).find(({ number }) => number === copiedVersion);
  return version ? { id: 'original', name: `${original.name}, the original`, content: version.content, load: () => pastSource(original, version) } : null;
}

const short = (words: string) => (words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words);

/** It without what Claude did for each of these requests. */
const withoutEach = (now: CvDocument, layout: CvDocument | undefined, requests: ClaudeRequest[]): Promise<Base[]> =>
  Promise.all(
    requests.map(async ({ id, instructions, done }) => {
      const content = undoClaude(now.content, await loadTexts(done.filter((action) => action.item === now.id && isCompared(action) && action.revertedAt === null))).text;
      return { id, name: `Without Claude's edits for "${short(instructions)}"`, content, load: async () => ({ ...(await presentSource(now, layout)), content }) };
    }),
  );

const changed = ({ done }: ClaudeRequest, id: string) => done.some((action) => action.item === id && isCompared(action) && action.revertedAt === null);

interface Asked {
  /** It's Claude's, and nobody published it yet. */
  isNew: boolean;
  /** The layout it had, when Claude gave it another one. */
  layoutBefore?: string | null;
  /** What was asked of Claude lately, the newest first. */
  requests: ClaudeRequest[];
  /** One to compare with too, which can be an old one. */
  request: string | null;
}

export async function readEdits(id: string, { isNew, layoutBefore, requests, request }: Asked): Promise<ReadEdits> {
  const documents = await loadCvs();
  const find = (which: string | null) => documents.find((item) => item.id === which);
  const now = find(id);
  if (!now) throw new ApiError("This doesn't exist anymore.");
  const layout = find(now.layoutId);
  const layoutThen = layoutBefore === undefined ? layout : find(layoutBefore);
  const older = request && !requests.some((one) => one.id === request) ? await loadRequest(request) : null;
  const [{ content }, own, original, edits] = await Promise.all([
    versionOf(now, now.approvedVersion),
    loadFiles(id),
    originalOf(now, documents),
    withoutEach(now, layout, [...requests, ...(older ? [older] : [])].filter((one) => changed(one, id))),
  ]);
  const { remove, put } = filesToUndo(own, now.approvedVersion);
  const loadThen = async () => {
    const theirs = layoutThen ? await loadFiles(layoutThen.id) : [];
    return { content, layout: layoutThen?.content ?? null, role: now.role, job: jobLinkOf(now), files: together(filesAt(own, now.approvedVersion), filesAt(theirs)) };
  };
  // Its first version is how it was made, which for a copy is the text of the original.
  const isFirst = isNew || now.approvedVersion === 1;
  const published: Base[] = isNew ? [] : [{ id: 'published', name: isFirst ? 'Its first version' : 'What was published last', content, load: loadThen }];
  return {
    document: now,
    isNew,
    bases: [...(original && isFirst ? [original] : published), ...(original && !isFirst ? [original] : []), ...edits],
    after: { content: now.content, load: () => presentSource(now, layout) },
    files: [
      ...remove.map(({ path, object }) => ({ path, what: 'Added' as const, before: null, after: object })),
      ...put.map(({ file, replaces }) => ({ path: file.path, what: replaces ? ('Replaced' as const) : ('Removed' as const), before: file.object, after: own.find((item) => item.id === replaces)?.object ?? null })),
    ].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/** What people changed in a document by hand since it was published last, one for each time they sat down to it, the newest first. */
export async function loadHandEdits(id: string): Promise<HandEdit[]> {
  const fail = (error: { message: string } | null) => {
    if (error) throw new ApiError(`Reading who edited it: ${error.message}`);
  };
  const [document, versions] = await Promise.all([
    supabase.from('cv_documents').select('approved_version').eq('id', id).maybeSingle(),
    supabase.from('cv_versions').select('id, number, authors, through_claude, saved_at').eq('document_id', id).order('number', { ascending: false }),
  ]);
  fail(document.error ?? versions.error);
  const [since, rows] = [document.data?.approved_version ?? 0, versions.data ?? []];
  return rows.flatMap(({ id: version, number, authors, through_claude, saved_at }, index) => {
    const earlier = rows[index + 1];
    if (number <= since || through_claude || !earlier) return [];
    const load = async () => {
      const { data, error } = await supabase.from('cv_versions').select('id, content').in('id', [version, earlier.id]);
      fail(error);
      const textOf = (which: string) => data?.find((row) => row.id === which)?.content ?? '';
      return { before: textOf(earlier.id), after: textOf(version) };
    };
    return [{ id: number, item: id, madeBy: authors.at(-1) ?? null, madeAt: saved_at, checkedAt: null, load }];
  });
}

/** What has to happen to a document's files so it has the ones it had at a version. */
export function filesToUndo(files: CvFile[], version: number): { remove: CvFile[]; put: { file: CvFile; replaces?: string }[] } {
  const [then, now] = [filesAt(files, version), filesAt(files)];
  const at = (list: CvFile[], path: string) => list.find((file) => file.path === path);
  return {
    remove: now.filter((file) => !at(then, file.path)),
    put: then.filter((file) => at(now, file.path)?.object !== file.object).map((file) => ({ file, replaces: at(now, file.path)?.id })),
  };
}

/** Puts the published code and files back, as edits like any other. The database takes the card off. */
export async function undoEdits(id: string): Promise<void> {
  const document = await loadCv(id);
  if (!document) throw new ApiError("This CV doesn't exist anymore.");
  const { content } = await versionOf(document, document.approvedVersion);
  const { remove, put } = filesToUndo(await loadFiles(id), document.approvedVersion);
  for (const file of remove) await removeFile(file);
  for (const { file, replaces } of put) await setFile(id, file.path, file.object, file.size, replaces);
  const now = await loadCv(id);
  if (now && now.content !== content) await (await openText(now)).replace(content);
}
