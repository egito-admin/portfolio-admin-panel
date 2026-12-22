/**
 * The comparison screen's addresses: a card on the review board, or one that's going live,
 * and optionally which of its files was clicked, to open on it.
 */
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
