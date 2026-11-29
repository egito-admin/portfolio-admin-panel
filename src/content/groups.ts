/**
 * Saved changes in groups that can be committed on their own without breaking the site's
 * build. Committing only some of them is fine as long as nothing committed points at
 * something left behind:
 *
 * - A game's files go together. Its page names its pictures, and a picture missing from
 *   the commit would stop the build.
 * - The CV list and the CV files go together, for the same reason.
 * - A game that's new or deleted goes together with the game list (order.json), since the
 *   build checks that the list and the pages match. withRequired adds whichever side is
 *   missing, and says why.
 */
import type { Change } from '../api.ts';
import { BANNER_PATH, CVS_PATH, gameOf, ORDER_PATH, SITE_PATH, THEME_PATH } from './paths.ts';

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
};

const groupOf = (path: string) => {
  const game = gameOf(path);
  if (game) return `game:${game}`;
  if (path === CVS_PATH || /^public\/[^/]+\.pdf$/.test(path)) return 'cvs';
  return `file:${path}`;
};

/** The changes in groups: games by title, then the site's own files, each sorted. */
export function groupChanges(changes: Change[], titleOf: (slug: string) => string): Group[] {
  const groups = new Map<string, Group>();
  for (const change of [...changes].sort((a, b) => a.path.localeCompare(b.path))) {
    const id = groupOf(change.path);
    if (!groups.has(id)) {
      const label = id.startsWith('game:') ? titleOf(id.slice(5)) : id === 'cvs' ? 'CVs' : SITE_LABELS[change.path] ?? change.path;
      groups.set(id, { id, label, changes: [] });
    }
    groups.get(id)!.changes.push(change);
  }
  const games = [...groups.values()].filter((group) => group.id.startsWith('game:')).sort((a, b) => a.label.localeCompare(b.label));
  const rest = [...groups.values()].filter((group) => !group.id.startsWith('game:'));
  return [...games, ...rest];
}

const ORDER_GROUP = `file:${ORDER_PATH}`;

/**
 * The chosen groups plus the ones they can't go without, and for each one added, why.
 * `listChanges` are the games the saved game list adds or drops compared to the branch.
 */
export function withRequired(chosen: Set<string>, groups: Group[], listChanges: string[]): { ids: Set<string>; forced: Map<string, string> } {
  const ids = new Set(chosen);
  const forced = new Map<string, string>();
  const has = (id: string) => groups.some((group) => group.id === id);
  const listed = listChanges.filter((slug) => has(`game:${slug}`));
  for (let changed = true; changed; ) {
    changed = false;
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
