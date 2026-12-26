/**
 * A game's cover is the picture its page names in `img`, the field the site draws it from.
 * Any picture of the games' or the shared ones can be a cover. One uploaded in the panel is
 * saved under the game's own name (ownCoverPath), and `img` points at it.
 */
import { readFields, splitMdx } from './mdx.ts';
import { folderOf, GAMES_DIR, inGames } from './paths.ts';

/** The picture an `img` field names, as a path in the repo. Null when it's none the panel can have. */
export function coverFrom(img: unknown): string | null {
  if (typeof img !== 'string' || !/^\.\/.+\.webp$/.test(img)) return null;
  const path = `${GAMES_DIR}/${img.slice(2)}`;
  return folderOf(path) === null ? null : path;
}

/** The cover of a page, from its whole text. */
export const coverOf = (page: string | undefined) => (page === undefined ? null : coverFrom(readFields(splitMdx(page).frontmatter).img));

/** What `img` says for a picture, relative to the page. */
export const imgOf = (path: string) => `./${inGames(path)}`;
