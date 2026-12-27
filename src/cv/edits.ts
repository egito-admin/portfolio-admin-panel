/**
 * The review of what changes in the library (egito-backend's cv_review and one_workflow
 * migrations). The database puts a card on the board while a CV, a letter or a layout isn't what
 * was published last, or Claude did something else to it. Nothing of it goes to the site or its
 * repo: publishing says that this is the text the next edits are compared with.
 */
import { ApiError } from '../api.ts';
import { supabase } from '../supabase.ts';
import { loadCv, loadCvs, loadFiles, openText, presentSource, removeFile, setFile, type CvDocument, type Purpose } from './api.ts';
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

/** What there is to read on a card: a document as it was published last, and as it is. */
export interface ReadEdits {
  document: CvDocument;
  before: { content: string; load: () => Promise<Source> };
  after: { content: string; load: () => Promise<Source> };
  /** Its changed files, with where each side is stored. */
  files: { path: string; what: FileChange; before: string | null; after: string | null }[];
}

/** `layoutBefore` is the layout it had, when Claude gave it another one. */
export async function readEdits(id: string, layoutBefore?: string | null): Promise<ReadEdits> {
  const documents = await loadCvs();
  const find = (which: string | null) => documents.find((item) => item.id === which);
  const now = find(id);
  if (!now) throw new ApiError("This doesn't exist anymore.");
  const layout = find(now.layoutId);
  const layoutThen = layoutBefore === undefined ? layout : find(layoutBefore);
  const [{ content }, own] = await Promise.all([versionOf(now, now.approvedVersion), loadFiles(id)]);
  const { remove, put } = filesToUndo(own, now.approvedVersion);
  const loadThen = async () => {
    const theirs = layoutThen ? await loadFiles(layoutThen.id) : [];
    return { content, layout: layoutThen?.content ?? null, role: now.role, job: jobLinkOf(now), files: together(filesAt(own, now.approvedVersion), filesAt(theirs)) };
  };
  return {
    document: now,
    before: { content, load: loadThen },
    after: { content: now.content, load: () => presentSource(now, layout) },
    files: [
      ...remove.map(({ path, object }) => ({ path, what: 'Added' as const, before: null, after: object })),
      ...put.map(({ file, replaces }) => ({ path: file.path, what: replaces ? ('Replaced' as const) : ('Removed' as const), before: file.object, after: own.find((item) => item.id === replaces)?.object ?? null })),
    ].sort((a, b) => a.path.localeCompare(b.path)),
  };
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
