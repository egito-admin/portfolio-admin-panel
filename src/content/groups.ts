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
 * - The tags and their logos go together, for the same reason.
 * - A game and the tags go together when one can't be built without the other's changes: the
 *   game uses a new tag, or a deleted tag was taken off it. withRequired adds them.
 * - Each of the site's CVs has its own card. The list of CVs goes together with a PDF it
 *   adds, since the site would link to a file it doesn't have. withRequired adds either one.
 * - A game that's new or deleted goes together with the game list (order.json), since the
 *   build checks that the list and the pages match. withRequired adds whichever side is
 *   missing, and says why.
 */
import type { Change } from '../api.ts';
import type { Proposal } from '../contextApi.ts';
import type { CvEdit } from '../cv/edits.ts';
import { detailsOf, kindName, verbOf, type Action } from './claude.ts';
import { cvTitle } from './cvs.ts';
import { named } from './media.ts';
import { BANNER_PATH, CVS_PATH, GAME_PAGE, gameOf, HERO_PATH, isPanelPath, isShared, isTagPath, ORDER_PATH, pagePath, SITE_PATH, TAGS_PATH, THEME_PATH } from './paths.ts';
import { tagProblems, type Tags } from './tags.ts';

export interface Group {
  id: string;
  label: string;
  /** What its colored label says, when its kind alone doesn't tell enough. */
  what?: string;
  changes: Change[];
  /** What the card lists as changed, when that isn't `changes`. */
  files?: CardFile[];
  /** What Claude did to it besides edits to its text, which goes along with it. */
  claude?: Action[];
}

/** One thing a card changes, which opens in its comparison. */
export interface CardFile {
  /** How its address says which one. */
  file: string;
  name: string;
  what: string;
  tone: 'text' | 'file' | 'delete';
}

const KIND = { text: 'Edited', file: 'Uploaded', delete: 'Deleted' };
/** Everything a card changes. */
export const filesOf = ({ files, changes }: Group): CardFile[] => files ?? changes.map(({ path, kind }) => ({ file: path, name: path, what: KIND[kind], tone: kind }));

export const SITE_LABELS: Record<string, string> = {
  [THEME_PATH]: 'Colors',
  [SITE_PATH]: 'Site info',
  [TAGS_PATH]: 'Tags',
  [BANNER_PATH]: 'Header background',
  [ORDER_PATH]: 'Game order',
  [HERO_PATH]: 'Hero games',
  [CVS_PATH]: 'List of CVs',
};

/** The card of a PDF that's one of the site's CVs. */
export const cvCard = (path: string) => `cv:${path}`;

/** The card a file's change goes on. */
export const groupOf = (path: string) => {
  const game = gameOf(path);
  if (game) return `game:${game}`;
  if (isShared(path)) return 'shared';
  if (/^public\/[^/]+\.pdf$/.test(path)) return cvCard(path);
  if (isTagPath(path)) return `file:${TAGS_PATH}`;
  if (!isPanelPath(path)) return 'code';
  return `file:${path}`;
};

const labelOf = (id: string, titleOf: (slug: string) => string) =>
  id.startsWith('game:') ? titleOf(id.slice(5)) : id.startsWith('cv:') ? cvTitle(id) : id === 'shared' ? 'Shared media' : id === 'code' ? 'Code' : SITE_LABELS[id.slice(5)] ?? id.slice(5);

/** Items in groups: games by title, then the site's own files, then code, each sorted. */
function grouped<T>(items: T[], pathOf: (item: T) => string, titleOf: (slug: string) => string): { id: string; label: string; items: T[] }[] {
  const groups = new Map<string, { id: string; label: string; items: T[] }>();
  for (const item of [...items].sort((a, b) => pathOf(a).localeCompare(pathOf(b)))) {
    const id = groupOf(pathOf(item));
    if (!groups.has(id)) groups.set(id, { id, label: labelOf(id, titleOf), items: [] });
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

/** The card of the edits to a CV's or a layout's code, and which one a card is about. */
export const editCard = (id: string) => `edit:${id}`;
export const editOfCard = (card: string) => (card.startsWith('edit:') ? card.slice(5) : null);

/** How a card's address says that it opens on a CV's code, or on something Claude did. */
export const CODE = 'code';
export const actionFile = ({ id }: Pick<Action, 'id'>) => `claude/${id}`;

/** What a card of the library lists: its code, its files, and what Claude did besides. */
const editFiles = ({ kind, isText, isCodeChanged, files }: CvEdit, claude: Action[]): CardFile[] => [
  ...(isCodeChanged ? [{ file: CODE, name: isText ? 'Text' : kind === 'layout' ? 'layout.typ' : 'main.typ', what: 'Edited', tone: 'text' as const }] : []),
  ...files.map(({ path, what }) => ({ file: path, name: path, what, tone: what === 'Removed' ? ('delete' as const) : ('file' as const) })),
  ...claude.map((action) => ({
    file: actionFile(action),
    name: detailsOf(action.after).map(({ label }) => label).join(', ') || action.name,
    what: verbOf(action),
    tone: action.action === 'create' ? ('file' as const) : action.action === 'delete' ? ('delete' as const) : ('text' as const),
  })),
];

/**
 * What's being changed in the library as cards of the board. They only look like saved changes:
 * each has a path that no file has, and they're never among what gets committed. `claudeOn`
 * gives what Claude did to a card's document besides edits to its text.
 */
export const editCards = (edits: CvEdit[], claudeOn: (card: string) => Action[] = () => []): Group[] =>
  edits.map((edit) => {
    const { id, name, kind, purpose, updatedBy, updatedAt, throughClaude, readyAt, readyBy, approvedAt, approvedBy, goingLiveAt, reviewNote, notedBy, notedAt } = edit;
    const claude = claudeOn(editCard(id));
    return {
      id: editCard(id),
      label: name,
      what: kind === 'layout' ? 'Layout' : { cv: 'CV', letter: 'Cover letter', email: 'Email', dm: 'Direct message' }[purpose],
      changes: [{ path: `cvs/${id}`, kind: 'text', content: null, baseSha: null, updatedBy, updatedAt, throughClaude, readyAt, readyBy, approvedAt, approvedBy, goingLiveAt, reviewNote, notedBy, notedAt }],
      files: editFiles(edit, claude),
      claude,
    };
  });

/** The card of a change proposed to the career context, and which one a card is about. */
export const contextCard = (id: string) => `context:${id}`;
export const proposalOfCard = (card: string) => (card.startsWith('context:') ? card.slice(8) : null);

/**
 * The proposed changes to the career context as cards of the board, made like the ones of CVs.
 * One arrives in review, and it's only in Editing while it's sent back.
 */
export const contextCards = (proposals: Proposal[]): Group[] =>
  proposals.map(({ id, path, content, base_version, author, through_app, is_draft, updated_at, returned_at, returned_by, return_note, approved_at, approved_by, going_live_at }) => ({
    id: contextCard(id),
    label: path,
    files: [{ file: path, name: path, ...(content === null ? { what: 'Deleted', tone: 'delete' } : base_version === 0 ? { what: 'Added', tone: 'file' } : { what: 'Edited', tone: 'text' }) }],
    changes: [{ path: `context/${id}`, kind: 'text', content: null, baseSha: null, updatedBy: author, updatedAt: updated_at, throughClaude: through_app, readyAt: returned_at === null && !is_draft ? updated_at : null, readyBy: null, approvedAt: approved_at, approvedBy: approved_by, goingLiveAt: going_live_at, reviewNote: return_note, notedBy: returned_by, notedAt: returned_at }],
  }));

/** Whether a card is about the site, whose files go through the draft branch. */
export const isSiteCard = (id: string) => editOfCard(id) === null && proposalOfCard(id) === null;

/** What a card is about, for its colored label. */
export type CardKind = 'game' | 'settings' | 'cv' | 'edit' | 'context' | 'code';
export const kindOf = (id: string): CardKind => (id.startsWith('game:') ? 'game' : id.startsWith('cv:') ? 'cv' : editOfCard(id) ? 'edit' : proposalOfCard(id) ? 'context' : id === 'code' ? 'code' : 'settings');

/** Files on the draft but not live yet, in the same groups, with whatever isn't the panel's as Code. */
export function groupPaths(paths: string[], titleOf: (slug: string) => string): { id: string; label: string; paths: string[] }[] {
  return grouped(paths, (path) => path, titleOf).map(({ id, label, items }) => ({ id, label, paths: items }));
}

const ORDER_GROUP = `file:${ORDER_PATH}`;
const HERO_GROUP = `file:${HERO_PATH}`;
const TAGS_GROUP = `file:${TAGS_PATH}`;
const CVS_GROUP = `file:${CVS_PATH}`;

/** The tags and the pages, as the branch has them and with every saved change. */
export interface TagSides {
  before: Tags;
  after: Tags;
  /** A page on the branch: undefined when it isn't there. */
  branchText: (path: string) => string | undefined;
}

/**
 * The chosen groups plus the ones they can't go without, and for each one added, why.
 * `listChanges` are the games the saved game list adds or drops compared to the branch,
 * and `heroChanges` the same for the hero's games. `tags` is left out when the tags didn't change.
 * `newCvs` are the PDFs the saved list of CVs adds.
 */
export function withRequired(chosen: Set<string>, groups: Group[], listChanges: string[], heroChanges: string[] = [], tags?: TagSides, newCvs: string[] = []): { ids: Set<string>; forced: Map<string, string> } {
  const ids = new Set(chosen);
  const forced = new Map<string, string>();
  const has = (id: string) => groups.some((group) => group.id === id);
  const listed = listChanges.filter((slug) => has(`game:${slug}`));
  const added = newCvs.map(cvCard).filter(has);
  // The groups holding a new file one of this group's pages names.
  const newFilesFor = (group: Group) => {
    const names = new Set(group.changes.filter((change) => change.kind === 'text' && GAME_PAGE.test(change.path)).flatMap((change) => named(change.content ?? '')));
    return groups.filter((other) => other !== group && other.changes.some((change) => change.kind === 'file' && change.baseSha === null && names.has(change.path)));
  };
  // The games whose saved page only builds with the saved tags, and the ones whose page on
  // the branch doesn't build with them, which need their own saved change to go along.
  const usesNewTag: string[] = [];
  const losesTag: string[] = [];
  for (const group of tags && has(TAGS_GROUP) ? groups.filter((candidate) => candidate.id.startsWith('game:')) : []) {
    const path = pagePath(group.id.slice(5));
    const page = group.changes.find((change) => change.path === path);
    if (!page) continue;
    const fewer = (a: string[], b: string[]) => a.length < b.length;
    const saved = page.kind === 'text' ? (page.content ?? '') : null;
    const committed = tags!.branchText(path);
    if (saved !== null && fewer(tagProblems(saved, tags!.after), tagProblems(saved, tags!.before))) usesNewTag.push(group.id);
    if (committed !== undefined && fewer(saved === null ? [] : tagProblems(saved, tags!.after), tagProblems(committed, tags!.after))) losesTag.push(group.id);
  }
  for (let changed = true; changed; ) {
    changed = false;
    const newTag = usesNewTag.find((id) => ids.has(id));
    if (newTag && !ids.has(TAGS_GROUP)) {
      ids.add(TAGS_GROUP);
      forced.set(TAGS_GROUP, `${groups.find((group) => group.id === newTag)!.label} uses a tag changed in it.`);
      changed = true;
    }
    for (const id of ids.has(TAGS_GROUP) ? losesTag : []) {
      if (ids.has(id)) continue;
      ids.add(id);
      forced.set(id, 'The tags in this commit drop or change a tag this game has on the site.');
      changed = true;
    }
    for (const group of groups.filter((candidate) => ids.has(candidate.id))) {
      for (const needed of newFilesFor(group)) {
        if (ids.has(needed.id)) continue;
        ids.add(needed.id);
        forced.set(needed.id, `${group.label} uses a new picture or clip from it.`);
        changed = true;
      }
    }
    // A CV the site didn't have needs the list that adds it, and the other way around.
    const adding = added.find((id) => ids.has(id));
    if (adding && has(CVS_GROUP) && !ids.has(CVS_GROUP)) {
      ids.add(CVS_GROUP);
      forced.set(CVS_GROUP, 'It adds a CV that goes in this commit.');
      changed = true;
    }
    for (const id of ids.has(CVS_GROUP) ? added : []) {
      if (ids.has(id)) continue;
      ids.add(id);
      forced.set(id, 'The list of CVs in this commit adds it.');
      changed = true;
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
