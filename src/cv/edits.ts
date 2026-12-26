/**
 * The review of edits to a CV's or a layout's code (egito-backend's cv_review migration). The
 * database puts a card on the board while the code isn't what was approved last, and approving
 * it is the last step: nothing of it goes to the site or its repo.
 */
import { ApiError } from '../api.ts';
import { supabase } from '../supabase.ts';
import { loadCv, loadFiles, openText, removeFile, setFile, type Purpose } from './api.ts';
import { filesAt, type CvFile } from './files.ts';
import { versionOf } from './site.ts';

/** Edits waiting for a review. */
export interface CvEdit {
  /** The CV's or the layout's. */
  id: string;
  name: string;
  kind: 'cv' | 'layout';
  purpose: Purpose;
  /** The version it was at when this was read. */
  version: number;
  updatedBy: string | null;
  updatedAt: string;
  /** Claude made the last ones, for that person. */
  throughClaude?: boolean;
  readyAt: string | null;
  readyBy: string | null;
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
        version: row.version,
        updatedBy: row.updated_by,
        updatedAt: row.updated_at,
        throughClaude: row.through_claude,
        readyAt: row.ready_at,
        readyBy: row.ready_by,
        reviewNote: row.review_note,
        notedBy: row.noted_by,
        notedAt: row.noted_at,
      }) as CvEdit,
  );
}

export const setEditsReady = (id: string, ready: boolean) => step(ready ? 'Marking it ready' : 'Taking the ready mark off', 'cv_set_ready', { doc: id, ready });
/** Approves the edits as of the version that was read. A newer one is refused. */
export const approveEdits = (id: string, seen: number) => step('Approving the edits', 'cv_approve', { doc: id, seen });
export const sendEditsBack = (id: string, note: string) => step('Sending it back', 'cv_send_back', { doc: id, note });

/** What there is to read on a card. */
export interface ReadEdits {
  version: number;
  before: string;
  after: string;
  files: { path: string; what: 'Added' | 'Replaced' | 'Removed' }[];
}

export async function readEdits(id: string): Promise<ReadEdits> {
  const now = await loadCv(id);
  if (!now) throw new ApiError("This CV doesn't exist anymore.");
  const [{ content }, files] = await Promise.all([versionOf(now, now.approvedVersion), loadFiles(id)]);
  const { remove, put } = filesToUndo(files, now.approvedVersion);
  return {
    version: now.version,
    before: content,
    after: now.content,
    files: [
      ...remove.map(({ path }) => ({ path, what: 'Added' as const })),
      ...put.map(({ file, replaces }) => ({ path: file.path, what: replaces ? ('Replaced' as const) : ('Removed' as const) })),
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

/** Puts the approved code and files back, as edits like any other. The database takes the card off. */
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
