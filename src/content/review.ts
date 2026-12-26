/**
 * The review board. Editors and Moderators mark their saved changes ready, an Admin approves
 * them or sends them back with a note, and what's approved is moved to Going live and published
 * (egito-backend's review, board and one_workflow migrations). A mark or an approval belongs to a change as it was marked:
 * saving the change again takes it off. A send-back note stays until it's marked ready.
 */
import type { Change } from '../api.ts';
import { kindOf } from './groups.ts';
import { atLeast, roleFor, type Role } from './paths.ts';

/** Approves changes and sends them back. */
export const canReview = (role: Role | null) => atLeast(role, 'admin');

/** Moves a card to Going live and publishes it: the Owner, or an Admin too for what never leaves the panel's library. */
export const canPublish = (role: Role | null, card: string) => role === 'owner' || (kindOf(card) === 'edit' && canReview(role));

/** The board's columns. The site's files are in Going live once they're on the draft, which its status tells. */
export type Column = 'editing' | 'review' | 'approved' | 'live';

/** Where a card goes: as far as every change in it is. */
export function columnOf(changes: Change[]): Column {
  if (changes.every((change) => change.goingLiveAt)) return 'live';
  if (changes.every((change) => change.approvedAt !== null)) return 'approved';
  if (changes.every((change) => change.readyAt !== null || change.approvedAt !== null)) return 'review';
  return 'editing';
}

/** The send-back on a card, if any change in it carries one: the note (null without one) and who sent it back. */
export function sendBackOf(changes: Change[]): { note: string | null; by: string } | null {
  const sent = changes.find((change) => change.notedBy !== null);
  return sent ? { note: sent.reviewNote, by: sent.notedBy! } : null;
}

/** True when every change is marked ready. */
export const isReady = (changes: Change[]) => changes.length > 0 && changes.every((change) => change.readyAt !== null);

/** True when the role may save, and so mark, every one of the changes. */
export const canMark = (changes: Change[], role: Role | null) => changes.every((change) => atLeast(role, roleFor(change.path)));

/**
 * Changes an Admin can commit without a review: each one is marked ready, or was saved
 * last by an Admin or the Owner, who commit their own work.
 */
export function reviewed(changes: Change[], roles: Map<string, Role>): boolean {
  return changes.every((change) => change.readyAt !== null || (change.updatedBy !== null && atLeast(roles.get(change.updatedBy) ?? null, 'admin')));
}
