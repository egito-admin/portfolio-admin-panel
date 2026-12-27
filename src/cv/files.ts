/**
 * The files a CV or its layout uses beside its text, and everything Typst needs to draw it.
 * Every change of the files makes a new version of the document, so what it had at any
 * version can be told.
 */
import type { JobLink } from './jobLinks.ts';

export interface CvFile {
  id: string;
  documentId: string;
  /** As the text names it, like "photo.png" or "parts/skills.typ". */
  path: string;
  /** Its name in storage, which never gets other content. */
  object: string;
  size: number;
  addedIn: number;
  addedAt: string;
  addedBy: string | null;
  removedIn: number | null;
}

/** A CV as Typst takes it. */
export interface Source {
  content: string;
  /** Null for a CV that uses no layout. */
  layout: string | null;
  /** The site's role page its links open, like developer, or null for the homepage. The layout reads it as sys.inputs.role. */
  role: string | null;
  /** The job it's for, which its links to the site say. Null for one that isn't for a job. */
  job: JobLink | null;
  files: { path: string; object: string }[];
}

/** The same for two lists with the same files. */
export const filesKey = (files: Source['files']) => files.map(({ path, object }) => `${path}\n${object}`).join('\n');

/** The largest file the bucket takes. */
export const LARGEST = 5 * 1024 * 1024;

const PACKAGES = '@packages/';
/** A package kept with a sent CV, as a file among the others. The worker looks for the name. */
export const packagePath = (name: string) => `${PACKAGES}${name}`;
export const packageName = (path: string) => (path.startsWith(PACKAGES) ? path.slice(PACKAGES.length) : null);

/** The files a document has now, or had at one of its versions. */
export const filesAt = (files: CvFile[], version?: number) =>
  files.filter((file) => (version === undefined ? file.removedIn === null : file.addedIn <= version && (file.removedIn === null || file.removedIn > version)));

/** A CV's files with its layout's. When both have a path, the CV's is used. */
export const together = (own: CvFile[], layouts: CvFile[]) => [...own, ...layouts.filter((file) => !own.some((mine) => mine.path === file.path))].map(({ path, object }) => ({ path, object }));

export const isFont = (path: string) => /\.(ttf|otf|ttc|otc)$/i.test(path);
export const isImage = (path: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(path);
export const isText = (path: string) => /\.(typ|csv|json|toml|ya?ml|txt|md|bib|xml|svg)$/i.test(path);

/** Why a path can't be used, or null. The database refuses the same ones. */
export function pathProblem(path: string): string | null {
  if (!path.trim()) return 'Give it a name.';
  if (path.length > 200) return 'That name is too long.';
  if (/(^|\/)\.{0,2}(\/|$)/.test(path) || /[\\\p{Cc}]/u.test(path)) return 'A name can have folders, like "parts/skills.typ", but no "..", "\\" or empty parts.';
  if (/^(main|layout|\.plain-text|\.layout)\.typ$/i.test(path)) return 'That name is taken by the CV or its layout.';
  return null;
}

/** How the text uses a file. */
export function useOf(path: string): string {
  const name = JSON.stringify(path);
  if (isImage(path)) return `#image(${name}, width: 3cm)`;
  if (/\.typ$/i.test(path)) return `#include ${name}`;
  if (/\.bib$/i.test(path)) return `#bibliography(${name})`;
  const reader = /\.(csv|json|toml|xml|yaml|yml)$/i.exec(path)?.[1]?.toLowerCase();
  return `#${reader === undefined ? 'read' : reader === 'yml' ? 'yaml' : reader}(${name})`;
}

export const sizeLabel = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
