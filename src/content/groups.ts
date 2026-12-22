/**
 * Saved changes in groups that can be committed on their own without breaking the site's
 * build. Committing only some of them is fine as long as nothing committed points at
 * something left behind:
 *
 * - A game's files go together. Its page names its pictures, and a picture missing from
 *   the commit would stop the build.
 * - A page that names a new file from another folder, like the shared media, goes with
 *   that folder's changes, for the same reason. withRequired adds them.
 * - The shared media go together, on their own card.
 * - The CV list and the CV files go together, for the same reason.
 * - A game that's new or deleted goes together with the game list (order.json), since the
 *   build checks that the list and the pages match. withRequired adds whichever side is
 *   missing, and says why.
 */
import type { Change } from '../api.ts';
import { named } from './media.ts';
import { BANNER_PATH, CVS_PATH, GAME_PAGE, gameOf, HERO_PATH, isPanelPath, isShared, ORDER_PATH, SITE_PATH, THEME_PATH } from './paths.ts';

export interface Group {
  id: string;
  label: string;
  changes: Change[];
}

const SITE_LABELS: Record<string, string> = {
  [THEME_PATH]: 'Colors',
  [SITE_PATH]: 'Site info',
  [BANNER_PATH]: 'Header background',
  [ORDER_PATH]: 'Game order',
  [HERO_PATH]: 'Hero games',
};

const groupOf = (path: string) => {
  const game = gameOf(path);
  if (game) return `game:${game}`;
  if (isShared(path)) return 'shared';
  if (path === CVS_PATH || /^public\/[^/]+\.pdf$/.test(path)) return 'cvs';
  if (!isPanelPath(path)) return 'code';
  return `file:${path}`;
};

const labelOf = (id: string, path: string, titleOf: (slug: string) => string) =>
  id.startsWith('game:') ? titleOf(id.slice(5)) : id === 'cvs' ? 'CVs' : id === 'shared' ? 'Shared media' : id === 'code' ? 'Code' : SITE_LABELS[path] ?? path;

/** Items in groups: games by title, then the site's own files, then code, each sorted. */
function grouped<T>(items: T[], pathOf: (item: T) => string, titleOf: (slug: string) => string): { id: string; label: string; items: T[] }[] {
  const groups = new Map<string, { id: string; label: string; items: T[] }>();
  for (const item of [...items].sort((a, b) => pathOf(a).localeCompare(pathOf(b)))) {
    const id = groupOf(pathOf(item));
    if (!groups.has(id)) groups.set(id, { id, label: labelOf(id, pathOf(item), titleOf), items: [] });
    groups.get(id)!.items.push(item);
  }
  const all = [...groups.values()];
  const games = all.filter((group) => group.id.startsWith('game:')).sort((a, b) => a.label.localeCompare(b.label));
  return [...games, ...all.filter((group) => !group.id.startsWith('game:') && group.id !== 'code'), ...all.filter((group) => group.id === 'code')];
}

/** The changes in groups: games by title, then the site's own files, each sorted. */
export function groupChanges(changes: Change[], titleOf: (slug: string) => string): Group[] {
  return grouped(changes, (change) => change.path, titleOf).map(({ id, label, items }) => ({ id, label, changes: items }));
}

/** What a card is about, for its colored label. */
export type CardKind = 'game' | 'settings' | 'cvs' | 'code';
export const kindOf = (id: string): CardKind => (id.startsWith('game:') ? 'game' : id === 'cvs' || id === 'code' ? id : 'settings');

/** Files on the draft but not live yet, in the same groups, with whatever isn't the panel's as Code. */
export function groupPaths(paths: string[], titleOf: (slug: string) => string): { id: string; label: string; paths: string[] }[] {
  return grouped(paths, (path) => path, titleOf).map(({ id, label, items }) => ({ id, label, paths: items }));
}

const ORDER_GROUP = `file:${ORDER_PATH}`;
const HERO_GROUP = `file:${HERO_PATH}`;

/**
 * The chosen groups plus the ones they can't go without, and for each one added, why.
 * `listChanges` are the games the saved game list adds or drops compared to the branch,
 * and `heroChanges` the same for the hero's games.
 */
export function withRequired(chosen: Set<string>, groups: Group[], listChanges: string[], heroChanges: string[] = []): { ids: Set<string>; forced: Map<string, string> } {
  const ids = new Set(chosen);
  const forced = new Map<string, string>();
  const has = (id: string) => groups.some((group) => group.id === id);
  const listed = listChanges.filter((slug) => has(`game:${slug}`));
  // The groups holding a new file one of this group's pages names.
  const newFilesFor = (group: Group) => {
    const names = new Set(group.changes.filter((change) => change.kind === 'text' && GAME_PAGE.test(change.path)).flatMap((change) => named(change.content ?? '')));
    return groups.filter((other) => other !== group && other.changes.some((change) => change.kind === 'file' && change.baseSha === null && names.has(change.path)));
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const group of groups.filter((candidate) => ids.has(candidate.id))) {
      for (const needed of newFilesFor(group)) {
        if (ids.has(needed.id)) continue;
        ids.add(needed.id);
        forced.set(needed.id, `${group.label} uses a new picture or clip from it.`);
        changed = true;
      }
    }
    // A new or deleted game needs the list that adds or drops it.
    const needing = listed.find((slug) => ids.has(`game:${slug}`));
    if (needing && has(ORDER_GROUP) && !ids.has(ORDER_GROUP)) {
      ids.add(ORDER_GROUP);
      forced.set(ORDER_GROUP, 'It adds or drops a game that goes in this commit.');
      changed = true;
    }
    // The list needs every game it adds or drops.
    if (ids.has(ORDER_GROUP)) {
      for (const slug of listed) {
        if (ids.has(`game:${slug}`)) continue;
        ids.add(`game:${slug}`);
        forced.set(`game:${slug}`, 'The game order in this commit adds or drops this game.');
        changed = true;
      }
    }
    // A deleted game needs the hero list that takes it out, or the hero would name a game the site no longer has.
    const unheroed = listed.find((slug) => heroChanges.includes(slug) && ids.has(`game:${slug}`));
    if (unheroed && has(HERO_GROUP) && !ids.has(HERO_GROUP)) {
      ids.add(HERO_GROUP);
      forced.set(HERO_GROUP, 'It takes a game deleted in this commit out of the hero.');
      changed = true;
    }
  }
  return { ids, forced };
}

/** The games a saved game list adds or drops, compared to the branch's. */
export function listDifference(before: string | undefined, after: string | undefined): string[] {
  const parse = (text: string | undefined) => {
    try {
      return text ? (JSON.parse(text) as string[]) : [];
    } catch {
      return [];
    }
  };
  const a = new Set(parse(before));
  const b = new Set(parse(after));
  return [...[...b].filter((slug) => !a.has(slug)), ...[...a].filter((slug) => !b.has(slug))];
}
