/**
 * Every picture and clip in the games' folders and the shared one, and which games use
 * each one, for the Media page. A page uses a file by naming it anywhere in its text: a <Media> tag's path,
 * or the cover in its front matter. The text is searched rather than parsed, because
 * calling a used file unused gets it deleted, while the other mistake only keeps it.
 */
import type { Change, Content } from '../api.ts';
import { HEAVY_CLIP_BYTES, HEAVY_PICTURE_BYTES } from '../config.ts';
import { folderOf, GAME_PAGE, GAMES_DIR, gameOf, hoverClipPath, inGames, pagePath, SHARED } from './paths.ts';

export interface MediaFile {
  /** Its path in the repo. */
  path: string;
  /** The game whose folder it's in, or SHARED. */
  folder: string;
  /** Its size in bytes, when it's known. */
  size: number | undefined;
  /** The games that use it. */
  usedBy: string[];
  /** The saved change waiting to be committed, if any. */
  waiting: 'added' | 'replaced' | 'deleted' | null;
}

const NAMED = /(?:[a-z0-9-]+\/)?[a-z0-9_-]+\.(?:webp|mp4)/g;

/** The files a page names, as paths in the repo. */
export const named = (text: string | undefined) => (text?.match(NAMED) ?? []).map((name) => `${GAMES_DIR}/${name}`);

/** The library, sorted by path. A deleted file stays listed until its deletion is committed. `uploadSizes` has the saved uploads' sizes, by path. */
export function mediaLibrary(content: Pick<Content, 'files' | 'media'>, changes: Pick<Change, 'path' | 'kind' | 'content'>[], uploadSizes: ReadonlyMap<string, number> = new Map()): MediaFile[] {
  const committed = new Map(content.files.filter((file) => GAME_PAGE.test(file.path)).map((file) => [file.path, file.content]));
  const saved = new Map<string, string | undefined>(committed);
  for (const change of changes) if (GAME_PAGE.test(change.path)) saved.set(change.path, change.kind === 'delete' ? undefined : change.content ?? '');

  const users = new Map<string, Set<string>>();
  const use = (path: string, slug: string) => users.set(path, (users.get(path) ?? new Set()).add(slug));
  for (const [page, text] of saved) {
    if (text === undefined) continue;
    const slug = gameOf(page)!;
    for (const path of named(text)) use(path, slug);
    // The hover clip plays just by having the game's name.
    use(hoverClipPath(slug), slug);
  }
  // Two folders' changes can be committed apart, so a file another game's committed page
  // names is needed until that page's own change is committed too.
  for (const [page, text] of committed) {
    const slug = gameOf(page)!;
    for (const path of named(text)) if (folderOf(path) !== slug) use(path, slug);
  }

  const media = new Map(content.media.map((file) => [file.path, file]));
  const uploads = new Map(changes.filter((change) => folderOf(change.path) && !GAME_PAGE.test(change.path)).map((change) => [change.path, change.kind]));
  return [...new Set([...media.keys(), ...uploads.keys()])]
    .filter((path) => folderOf(path) !== null)
    .sort((a, b) => inGames(a).localeCompare(inGames(b)))
    .map((path) => {
      const change = uploads.get(path);
      return {
        path,
        folder: folderOf(path)!,
        size: change === 'file' ? uploadSizes.get(path) : media.get(path)?.size,
        usedBy: [...(users.get(path) ?? [])].sort(),
        waiting: change === 'delete' ? 'deleted' : change ? (media.has(path) ? 'replaced' : 'added') : null,
      };
    });
}

/** The pictures and clips of a game that others use too, which would lose them if it was deleted. */
export const usedByOthers = (library: MediaFile[], slug: string) =>
  library.filter((file) => file.folder === slug && file.waiting !== 'deleted').flatMap(({ path, usedBy }) => usedBy.filter((user) => user !== slug).map((user) => ({ path, user })));

/** True for a file no game uses, so deleting it breaks nothing. */
export const isUnused = (file: MediaFile) => file.usedBy.length === 0 && file.waiting !== 'deleted';

export const isClip = (path: string) => path.endsWith('.mp4');

/** True for a picture or clip much bigger than the site's usual ones. False while its size isn't known. */
export function isHeavy({ path, size }: { path: string; size?: number }): boolean {
  if (size === undefined) return false;
  if (isClip(path)) return size > HEAVY_CLIP_BYTES;
  return /\.(?:webp|png|jpe?g)$/.test(path) && size > HEAVY_PICTURE_BYTES;
}

/** True for a deletion that can be put back on its own: its game's page isn't being deleted too. */
export const canPutBack = (file: MediaFile, pageExists: (path: string) => boolean) => file.waiting === 'deleted' && (file.folder === SHARED || pageExists(pagePath(file.folder)));

/** "340 kB", "3.9 MB". Only nothing at all is "0 kB". */
export const sizeLabel = (bytes: number) => (bytes < 1e6 ? `${Math.round(bytes / 1000) || Number(bytes > 0)} kB` : `${(bytes / 1e6).toFixed(1)} MB`);
