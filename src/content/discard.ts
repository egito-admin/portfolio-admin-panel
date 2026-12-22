/**
 * What throwing away one card's changes means for the others. A game's card and the two
 * lists that name games (the order and the hero's) are saved apart, but the site only
 * builds when they agree, so discarding one keeps the lists matching the games.
 */
import type { Change } from '../api.ts';
import type { Group } from './groups.ts';
import { named } from './media.ts';
import { GAME_PAGE, gameOf, pagePath, TAGS_PATH } from './paths.ts';
import { readTags, tagProblems } from './tags.ts';

/** The list with a game back where the branch has it: after the closest game above it that's still listed. */
export function putBack(list: string[], branch: string[], slug: string): string[] {
  if (list.includes(slug) || !branch.includes(slug)) return list;
  const above = branch.slice(0, branch.indexOf(slug)).findLast((other) => list.includes(other));
  return list.toSpliced(above === undefined ? 0 : list.indexOf(above) + 1, 0, slug);
}

/**
 * The game order without its own changes: the branch's, still without the games being
 * deleted and with the new ones where they are. Those two belong to the games' own cards.
 */
export function orderWithoutMoves(saved: string[], branch: string[]): string[] {
  let list = branch.filter((slug) => saved.includes(slug));
  saved.forEach((slug, index) => {
    if (!branch.includes(slug)) list = list.toSpliced(index, 0, slug);
  });
  return list;
}

/** The hero's games without their own changes: the branch's, still without the games being deleted. */
export const heroWithoutChanges = (branch: string[], exists: (slug: string) => boolean) => branch.filter(exists);

/**
 * The games that couldn't be published once this card is gone, since they'd have a tag or
 * a picture the site doesn't: another game's saved page when the tags or the shared media
 * go, or this game when the tag it goes back to is being deleted.
 */
export function strandedBy(group: Group, changes: Change[], textOf: (path: string) => string | undefined, branchText: (path: string) => string | undefined): string[] {
  const mine = new Set(group.changes.map((change) => change.path));
  const left = (path: string) => (mine.has(path) ? branchText(path) : textOf(path));
  const tags = readTags(left(TAGS_PATH));
  const newFiles = new Set(group.changes.filter((change) => change.kind === 'file' && change.baseSha === null).map((change) => change.path));
  const pages = [...new Set([...changes, ...group.changes].map((change) => change.path))].filter((path) => GAME_PAGE.test(path));
  return pages
    .filter((path) => {
      const text = left(path);
      if (text === undefined) return false;
      const wasFine = textOf(path);
      const now = tags ? tagProblems(text, tags).length : 0;
      const savedTags = readTags(textOf(TAGS_PATH));
      const before = wasFine !== undefined && savedTags ? tagProblems(wasFine, savedTags).length : 0;
      return now > before || (!mine.has(path) && named(text).some((file) => newFiles.has(file)));
    })
    .map((path) => gameOf(path)!);
}

/** The game a card is about, or null. */
export const gameOfCard = (group: Group) => (group.id.startsWith('game:') ? group.id.slice(5) : null);

/** Whether a game's card deletes it. */
export const isDeletion = (group: Group) => {
  const slug = gameOfCard(group);
  return slug !== null && group.changes.some((change) => change.kind === 'delete' && change.path === pagePath(slug));
};
