/**
 * The review step. Editors and Moderators mark their saved changes ready, and an Admin or
 * the Owner commits them (egito-backend's portfolio_review migration). A mark belongs to
 * a change as it was marked: saving the change again takes it off.
 */
import type { Change } from '../api.ts';
import { atLeast, roleFor, type Role } from './paths.ts';

/** Commits the saved changes to the draft. */
export const canCommit = (role: Role | null) => atLeast(role, 'admin');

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
