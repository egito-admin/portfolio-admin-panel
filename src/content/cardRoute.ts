/**
 * The comparison screen's addresses: a card on the review board, or one that's going live,
 * and optionally which of its files was clicked, to open on it. And where a card's Edit
 * button leads.
 */
import { gameOfCard, isDeletion } from './discard.ts';
import { cvCard, editOfCard, proposalOfCard, type Group } from './groups.ts';
import { atLeast, CVS_PATH, EDITORS, isShared, roleFor, type Role } from './paths.ts';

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

/** A file of the career context in its editor, or one of its versions beside the text it has now. */
export const contextPath = (file: string, version?: number) => `/context?file=${encodeURIComponent(file)}${version === undefined ? '' : `&version=${version}`}`;
/** The list, open on one of its folders. */
export const contextFolderPath = (folder: string) => `/context?folder=${encodeURIComponent(folder)}`;

/** Where one of those leads. All are null on the list as it opens. */
export function contextRoute(hash: string): { file: string | null; version: number | null; folder: string | null } | null {
  const match = /^\/context(?:\?(?:file=([^&]+)(?:&version=(\d+))?|folder=([^&]*)))?$/.exec(hash);
  if (!match) return null;
  const [, file, version, folder] = match;
  return { file: file ? decodeURIComponent(file) : null, version: version ? Number(version) : null, folder: folder === undefined ? null : decodeURIComponent(folder) };
}

/** Where what's on a card is edited. Null when it can't be: code, a game being deleted, or a file of a higher role. */
export function editPath(group: Group, role: Role | null): string | null {
  // A CV's code, or the CV a PDF was made from.
  const cv = editOfCard(group.id) ?? group.changes.find((change) => change.cv)?.cv?.id;
  if (cv) return atLeast(role, 'admin') ? `/cvs/${cv}` : null;
  if (proposalOfCard(group.id)) return atLeast(role, 'admin') ? contextPath(group.label) : null;
  const game = gameOfCard(group);
  if (game) return isDeletion(group) ? null : `/games/${game}`;
  const [{ path }] = group.changes;
  if (!atLeast(role, roleFor(path))) return null;
  if (isShared(path)) return '/media?shared';
  // A PDF uploaded by hand is replaced where the site's CVs are.
  return EDITORS[group.id === cvCard(path) ? CVS_PATH : group.id.replace(/^file:/, '')] ?? null;
}
