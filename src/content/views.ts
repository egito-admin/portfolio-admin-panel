/**
 * Which of the site's pictures are too big for one of Claude's answers, so an open panel makes a
 * small copy of each for it to look at (useClaudeErrands.ts).
 */
import type { Change, RepoMedia } from '../api.ts';
import { BANNER_PATH, folderOf } from './paths.ts';

/** The most an answer takes, in base64, is 120,000 characters (career/requests.ts in egito-backend). That makes 90,000 bytes. */
const MOST_BYTES = 90_000;

/** A picture to copy: the draft's, by its SHA, or the upload saved at that time. */
export interface ToCopy {
  path: string;
  sha: string | null;
  savedAt: string | null;
}

/** A time as the database writes it by itself, the way it names an upload's version, from how it reaches the panel. */
const asStored = (at: string) => at.replace('T', ' ').replace(/([+-]\d\d):00$/, '$1');

const isPicture = (path: string) => path === BANNER_PATH || (folderOf(path) !== null && path.endsWith('.webp'));

/** The ones with no copy of how they are now. `made` has the version each copy is of, and `sizes` the uploads' in bytes. */
export function toCopy(media: RepoMedia[], changes: Pick<Change, 'path' | 'kind' | 'updatedAt'>[], sizes: ReadonlyMap<string, number>, made: Record<string, string>): ToCopy[] {
  const saved = new Set(changes.map(({ path }) => path));
  return [
    ...media.filter(({ path, sha, size = 0 }) => isPicture(path) && !saved.has(path) && size > MOST_BYTES && made[path] !== sha).map(({ path, sha }) => ({ path, sha, savedAt: null })),
    ...changes.filter(({ path, kind, updatedAt }) => kind === 'file' && isPicture(path) && (sizes.get(path) ?? 0) > MOST_BYTES && made[path] !== asStored(updatedAt)).map(({ path, updatedAt }) => ({ path, sha: null, savedAt: updatedAt })),
  ];
}
