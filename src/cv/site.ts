/** The CVs of the library that the site has, and what a PDF of one was drawn from. */
import { ApiError } from '../api.ts';
import { loadVersions, pastSource, type CvDocument, type CvVersion } from './api.ts';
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

/** A CV as a PDF of it has it: its text, and what it was drawn from. */
export async function asMade(cv: CvDocument, { version, layoutId, layoutVersion }: Made): Promise<{ content: string; load: () => Promise<Source> }> {
  const { content } = await versionOf(cv, version);
  return { content, load: () => pastSource(cv.id, { content, number: version, layoutId, layoutVersion }) };
}
