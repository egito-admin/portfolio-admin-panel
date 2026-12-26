/**
 * The comparison screen's addresses: a card on the review board, or one that's going live,
 * and optionally which of its files was clicked, to open on it. And where a card's Edit
 * button leads.
 */
import { gameOfCard, isDeletion } from './discard.ts';
import { cvCard, editOfCard, proposalOfCard, type Group } from './groups.ts';
import { atLeast, BANNER_PATH, CVS_PATH, HERO_PATH, isShared, ORDER_PATH, roleFor, SITE_PATH, TAGS_PATH, THEME_PATH, type Role } from './paths.ts';

export interface CardRoute {
  id: string;
  /** True for a card in Going live, which compares the site with the draft instead of the draft with saved changes. */
  live: boolean;
  file: string | null;
}

const ROUTE = /^\/changes\/(live\/)?([^/?]+)(?:\?file=(.+))?$/;

export const cardPath = ({ id, live, file }: { id: string; live?: boolean; file?: string }) =>
  `/changes/${live ? 'live/' : ''}${encodeURIComponent(id)}${file ? `?file=${encodeURIComponent(file)}` : ''}`;

/** A card's address, read back. */
export function cardRoute(hash: string): CardRoute | null {
  const match = ROUTE.exec(hash);
  return match && { live: match[1] !== undefined, id: decodeURIComponent(match[2]), file: match[3] ? decodeURIComponent(match[3]) : null };
}

/** Where each of the site's own files is edited. */
const EDITORS: Record<string, string> = {
  [THEME_PATH]: '/site?theme',
  [SITE_PATH]: '/site?site',
  [CVS_PATH]: '/site?cvs',
  [BANNER_PATH]: '/site?banner',
  [TAGS_PATH]: '/tags',
  [ORDER_PATH]: '/games',
  [HERO_PATH]: '/games?hero',
};

/** A file of the career context, open on its page to read, or to edit. */
export const contextPath = (file: string, how: 'file' | 'edit' = 'file') => `/context?${how}=${encodeURIComponent(file)}`;
export const contextRoute = (hash: string) => {
  const match = /^\/context(?:\?(file|edit)=(.+))?$/.exec(hash);
  return match && { file: match[2] ? decodeURIComponent(match[2]) : null, isEditing: match[1] === 'edit' };
};

/** Where what's on a card is edited. Null when it can't be: code, a game being deleted, or a file of a higher role. */
export function editPath(group: Group, role: Role | null): string | null {
  // A CV's code, or the CV a PDF was made from.
  const cv = editOfCard(group.id) ?? group.changes.find((change) => change.cv)?.cv?.id;
  if (cv) return atLeast(role, 'admin') ? `/cvs/${cv}` : null;
  if (proposalOfCard(group.id)) return atLeast(role, 'admin') ? contextPath(group.label, 'edit') : null;
  const game = gameOfCard(group);
  if (game) return isDeletion(group) ? null : `/games/${game}`;
  const [{ path }] = group.changes;
  if (!atLeast(role, roleFor(path))) return null;
  if (isShared(path)) return '/media?shared';
  // A PDF uploaded by hand is replaced where the site's CVs are.
  return EDITORS[group.id === cvCard(path) ? CVS_PATH : group.id.replace(/^file:/, '')] ?? null;
}
