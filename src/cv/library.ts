/** The CV library's lists: what to show, where each CV is used, and the files of a download. */
import { orderBy } from '../content/order.ts';
import type { Category, CvDocument, Folder } from './api.ts';
import { readable } from './email.ts';
import { filesAt, together, type CvFile } from './files.ts';
import { stamp } from './source.ts';
import { fileNames } from './zip.ts';

/** The library's lists. A layout is in its own, whatever it's for. */
export type List = 'cv' | 'letter' | 'email' | 'dm' | 'layout';
export const listOf = ({ kind, purpose }: Pick<CvDocument, 'kind' | 'purpose'>): List => (kind === 'layout' ? 'layout' : purpose);
/** What one is called in a sentence. */
export const nounOf = (cv: Pick<CvDocument, 'kind' | 'purpose'>) => ({ cv: 'CV', letter: 'cover letter', email: 'email', dm: 'direct message', layout: 'layout' })[listOf(cv)];
/** Whether it has a page of its own to draw. */
export const hasPage = ({ kind, isText }: Pick<CvDocument, 'kind' | 'isText'>) => kind === 'cv' && !isText;

/** What the page shows: every active one, those in no folder, the archive, the trash, or a folder's id. */
export type Place = 'all' | 'none' | 'archived' | 'trashed' | (string & {});

/** The way to a folder, from the top one down to it. */
export function pathOf(folders: Folder[], id: string | null): Folder[] {
  const folder = folders.find((item) => item.id === id);
  return folder ? [...pathOf(folders, folder.parentId), folder] : [];
}

export const pathName = (folders: Folder[], id: string | null) =>
  pathOf(folders, id)
    .map((folder) => folder.name)
    .join(' / ') || 'No folder';

/** `deep` counts what's in the folders inside it too. */
export function isIn(cv: CvDocument, place: Place, folders: Folder[], deep: boolean): boolean {
  if (place === 'archived' || place === 'trashed') return cv.status === place;
  if (cv.status !== 'active') return false;
  if (place === 'all') return true;
  if (place === 'none') return cv.folderId === null;
  return cv.folderId === place || (deep && pathOf(folders, cv.folderId).some((folder) => folder.id === place));
}

/** Who did something, for the end of a sentence. */
export const byWhom = (name: string) => (name === 'You' ? 'you' : name);

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Whether every word of a search is somewhere in a text, whatever its accents and capitals. */
export function hasWords(text: string, search: string): boolean {
  const all = plain(text);
  return plain(search).split(/\s+/).every((word) => all.includes(word));
}

/** Every word of the search has to be somewhere in the name, the category, the tags, who it went to or the text. A short list leaves its text out, since most CVs share their words. */
export function matches(cv: CvDocument, search: string, category = '', text = cv.content): boolean {
  return hasWords([cv.name, category, ...cv.tags, cv.sentTo ?? '', text].join('\n'), search);
}

/** The library's name for a file: "Roger_Egito_CV_Designer.typ" is "Roger Egito CV Designer". */
export const nameOfFile = (file: string) =>
  file
    .replace(/\.(typ|txt)$/i, '')
    .replace(/_/g, ' ')
    .slice(0, 120)
    .trim() || 'Untitled';

/** The category a file's name says, or General for my CV with nothing after its name. */
export function categoryOfFile(file: string, categories: Category[]): Category | undefined {
  const name = nameOfFile(file).replace(/^Roger Egito CV$/i, 'General');
  return categories.find((category) => ` ${plain(name)} `.includes(` ${plain(category.name)} `));
}

export type SortBy = 'name' | 'category' | 'folder' | 'layout' | 'edited' | 'created';
/** `down` is from Z to A, and the newest first. */
export type Sort = { by: SortBy; down: boolean };

/** The CVs by one of the table's columns. `names` reads the ones a CV only has the id of. Those with none go last either way. */
export function inOrder(cvs: CvDocument[], { by, down }: Sort, names: Record<'category' | 'folder' | 'layout', (cv: CvDocument) => string | undefined>): CvDocument[] {
  const valueOf = { ...names, name: (cv: CvDocument) => cv.name, edited: (cv: CvDocument) => cv.updatedAt, created: (cv: CvDocument) => cv.createdAt }[by];
  return orderBy(cvs, down, valueOf);
}

/** "unity, game design" as tags: trimmed, lowercase, each once. */
export const readTags = (text: string) => [...new Set(text.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))];

/** True when the site has an older text or another layout than this CV has now. */
export const siteIsBehind = (cv: CvDocument, layout: CvDocument | undefined) =>
  cv.sitePath !== null && (cv.siteVersion !== cv.version || cv.siteLayoutId !== cv.layoutId || (layout !== undefined && cv.siteLayoutVersion !== layout.version));

/** A file of a download: its text, or the stored file it's a copy of. */
export type Exported = { name: string; data: string } | { name: string; object: string };

/**
 * The library as files that build on a computer as they are: a folder for each layout, with
 * the layout, its files and its CVs in it. A CV that was sent, has files of its own or uses
 * no layout gets a folder to itself. The letters that are only text share one, and so do the emails and the direct messages.
 */
export function libraryFiles(documents: CvDocument[], files: CvFile[]): Exported[] {
  const kept = documents.filter((cv) => cv.status !== 'trashed');
  const layouts = documents.filter((cv) => cv.kind === 'layout' && (cv.status !== 'trashed' || kept.some((other) => other.layoutId === cv.id)));
  const filesOf = (id: string | null, version?: number) => filesAt(files.filter((file) => file.documentId === id), version);
  const alone = kept.filter((cv) => hasPage(cv) && (cv.frozenAt !== null || cv.layoutId === null || filesOf(cv.id).length > 0));
  const folders = fileNames(['Sent', 'Text letters', 'Emails', 'Direct messages', ...[...layouts, ...alone.filter((cv) => !cv.frozenAt)].map((cv) => cv.name)], '');
  const sentFolders = fileNames(alone.filter((cv) => cv.frozenAt).map((cv) => cv.name), '');
  const inside = (folder: string, list: { path: string; object: string }[]) => list.map(({ path, object }) => ({ name: `${folder}/${path}`, object }));
  let [open, sent] = [4 + layouts.length, 0];
  return [
    ...layouts.flatMap((layout, index) => {
      const cvs = kept.filter((cv) => cv.layoutId === layout.id && !alone.includes(cv));
      const names = fileNames(['layout', ...cvs.map((cv) => cv.name)], '.typ');
      return [...[layout, ...cvs].map((cv, at) => ({ name: `${folders[index + 4]}/${names[at]}`, data: stamp(cv) })), ...inside(folders[index + 4]!, filesOf(layout.id))];
    }),
    ...alone.flatMap((cv) => {
      const folder = cv.frozenAt ? `Sent/${sentFolders[sent++]}` : folders[open++]!;
      const layout = cv.frozenAt ? cv.frozenLayout : documents.find((other) => other.id === cv.layoutId)?.content;
      return [
        { name: `${folder}/cv.typ`, data: stamp(cv) },
        ...(layout ? [{ name: `${folder}/layout.typ`, data: layout }] : []),
        ...inside(folder, together(filesOf(cv.id), filesOf(cv.layoutId, cv.frozenAt ? (cv.frozenLayoutVersion ?? 0) : undefined))),
      ];
    }),
    // Without the line that says which one it is, since they're for pasting as they are.
    ...(['letter', 'email', 'dm'] as const).flatMap((purpose) => {
      const texts = kept.filter((cv) => cv.isText && cv.purpose === purpose);
      const names = fileNames(texts.map((cv) => cv.name), '.txt');
      return texts.map((cv, index) => ({ name: `${{ letter: 'Text letters', email: 'Emails', dm: 'Direct messages' }[purpose]}/${names[index]}`, data: readable(cv.content) }));
    }),
  ];
}
