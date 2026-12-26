/** The CVs of the library that the site has, and what a PDF of one was drawn from. */
import { ApiError } from '../api.ts';
import { loadVersions, pastSource, pinVersions, type CvDocument, type CvVersion } from './api.ts';
import type { Source } from './files.ts';

/** The CV the site has at a path, or undefined when its PDF isn't one of the library's. */
export const onSite = (documents: CvDocument[], path: string) => documents.find((cv) => cv.sitePath === path);

/** The versions a PDF was made from. */
export interface Made {
  version: number;
  layoutId: string | null;
  layoutVersion: number | null;
}

/** One of a document's versions, by its number. */
export async function versionOf(document: CvDocument, number: number): Promise<CvVersion> {
  const version = (await loadVersions(document.id)).find((item) => item.number === number);
  if (!version) throw new ApiError(`Version ${number} of ${document.name} isn't in its history anymore.`);
  return version;
}

/** Keeps the versions a PDF is made from in the history, whatever anyone types while it's being made, and answers with the CV's. */
export async function pinned(cv: Pick<CvDocument, 'id' | 'version'>, layout: Pick<CvDocument, 'id' | 'version'> | null | undefined): Promise<CvVersion> {
  const from = [cv, ...(layout ? [layout] : [])].map(({ id, version }) => ({ id, version }));
  await pinVersions(from);
  const [row, ...rest] = await Promise.all(from.map(async ({ id, version }) => (await loadVersions(id)).find(({ number }) => number === version)));
  if (!row || rest.includes(undefined)) throw new ApiError('Someone changed this CV meanwhile. Look at it again first.');
  return row;
}

/** A CV as a PDF of it has it: its text, and what it was drawn from. */
export async function asMade(cv: CvDocument, { version, layoutId, layoutVersion }: Made): Promise<{ content: string; load: () => Promise<Source> }> {
  const { content } = await versionOf(cv, version);
  return { content, load: () => pastSource(cv, { content, number: version, layoutId, layoutVersion }) };
}
