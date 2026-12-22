/**
 * What the board's cards and the comparison screen share: who the members are, running a
 * step with its refusal shown, and a card's buttons. The review ones follow review.ts: one
 * main step per column for whoever may take it, the rest as quiet links. Discard throws the
 * whole card away, once confirmed.
 */
import { useEffect, useMemo, useState } from 'react';
import { ApiError, loadMembers, type Member } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { gameOfCard, isDeletion, strandedBy } from '../content/discard.ts';
import type { Group } from '../content/groups.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath, ORDER_PATH } from '../content/paths.ts';
import { canMark, canReview, columnOf, reviewed } from '../content/review.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';

/** The name a member goes by: their display name, else their email's local part. */
const nameOf = (member: Member | undefined) => member?.displayName.trim() || member?.email?.split('@')[0] || 'someone';

/** The members' roles by id, and their names. */
export function useMembers() {
  const [members, setMembers] = useState<Member[]>([]);
  useEffect(() => {
    loadMembers().then(setMembers, () => setMembers([]));
  }, []);
  return useMemo(() => {
    const byId = new Map(members.map((member) => [member.userId, member]));
    return {
      roles: new Map(members.map((member) => [member.userId, member.role])),
      who: (id: string | null) => (id ? nameOf(byId.get(id)) : 'someone'),
    };
  }, [members]);
}

export interface Refusal {
  message: string;
  files?: string[];
}

/** Runs one step at a time, saying which is running and keeping its refusal to show. */
export function useStep() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Refusal | null>(null);
  const step = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await run();
    } catch (failure) {
      const details = failure instanceof ApiError ? (failure.details as { files?: string[] } | undefined) : undefined;
      setError({ message: (failure as Error).message, files: details?.files });
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, step };
}

/** A refusal, with the files it names. */
export function RefusalBox({ error }: { error: Refusal | null }) {
  if (!error) return null;
  return (
    <div className="error">
      <p>{error.message}</p>
      {error.files && (
        <ul>
          {error.files.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Props {
  group: Group;
  roles: Map<string, Member['role']>;
  busy: string | null;
  step: (id: string, run: () => Promise<unknown>) => Promise<void>;
}

/** A card's review buttons and Discard, and the note box Send back opens. */
export function CardSteps({ group, roles, busy, step }: Props) {
  const ws = useWorkspace();
  const { role } = useAuth();
  const [noting, setNoting] = useState<string | null>(null);
  const column = columnOf(group.changes);
  const paths = group.changes.map((change) => change.path);
  const run = (action: () => Promise<unknown>) => step(group.id, action);
  const mayMark = canMark(group.changes, role);
  const mayReview = canReview(role) && mayMark;
  const mayApprove = mayReview && reviewed(group.changes, roles);

  const main =
    column === 'editing' && mayMark
      ? { label: 'Ready for review', act: () => ws.markReady(paths, true) }
      : column === 'review' && mayApprove
        ? { label: 'Approve', act: () => ws.approve(paths, true) }
        : null;
  const quiet = [
    column === 'editing' && mayApprove && { label: 'Approve', act: () => ws.approve(paths, true) },
    column === 'review' && mayMark && { label: 'Not ready', act: () => ws.markReady(paths, false) },
    column === 'approved' && mayReview && { label: 'Unapprove', act: () => ws.approve(paths, false) },
  ].filter((action): action is { label: string; act: () => Promise<void> } => Boolean(action));
  const [confirmDialog, confirm] = useConfirm();

  // The order and the hero's games can hold nothing of their own, only a game another card adds or deletes.
  const list = ws.listAfterRevert(group);
  const saved = group.id === `file:${ORDER_PATH}` ? ws.order() : ws.hero();
  const nothingOwn = list !== null && list.join() === saved.join();
  const discard = async () => {
    const isNew = gameOfCard(group) !== null && ws.branchText(pagePath(gameOfCard(group)!)) === undefined;
    const stranded = strandedBy(group, ws.changes, ws.textOf, ws.branchText).map((slug) => pageTitle(ws.textOf(pagePath(slug)) ?? ws.branchText(pagePath(slug))) ?? slug);
    const yes = await confirm({
      title: isNew ? `Discard the new game ${group.label}?` : isDeletion(group) ? `Keep ${group.label}?` : `Discard the changes to ${group.label}?`,
      body: (
        <>
          <p>
            {isNew
              ? 'It was never published, so its page and files are gone for good.'
              : isDeletion(group)
                ? 'It stops being deleted, and goes back to how the draft branch has it.'
                : `${group.changes.length === 1 ? 'The saved change is' : `All ${group.changes.length} saved changes are`} thrown away, and it goes back to how the draft branch has it.`}{' '}
            This can't be undone.
          </p>
          {stranded.length > 0 && (
            <p className="warning">
              {stranded.join(', ')} would be left with a tag or picture the site doesn't have, so {stranded.length === 1 ? "it can't" : "they can't"} be published until that's fixed.
            </p>
          )}
        </>
      ),
      action: isDeletion(group) ? 'Keep game' : 'Discard',
    });
    if (!yes) return;
    run(async () => {
      await ws.revertCard(group);
      // The comparison screen has nothing left to show, so it goes back to the board.
      window.location.hash = '/changes';
    });
  };
  const canSendBack = column !== 'editing' && mayReview && noting === null;

  return (
    <>
      {confirmDialog}
      {(main || quiet.length > 0 || canSendBack || mayMark) && (
        <div className="board-actions">
          {main && (
            <button type="button" className="primary small" disabled={busy !== null} onClick={() => run(main.act)}>
              {busy === group.id ? 'Saving…' : main.label}
            </button>
          )}
          {quiet.map((action) => (
            <button key={action.label} type="button" className="ghost small" disabled={busy !== null} onClick={() => run(action.act)}>
              {action.label}
            </button>
          ))}
          {canSendBack && (
            <button type="button" className="ghost small" disabled={busy !== null} onClick={() => setNoting('')}>
              Send back
            </button>
          )}
          {mayMark && (
            <button type="button" className="ghost small danger board-discard" disabled={busy !== null || nothingOwn} title={nothingOwn ? 'It only follows a game being added or deleted. Discard that game instead.' : 'Throws away every saved change on this card'} onClick={discard}>
              Discard
            </button>
          )}
        </div>
      )}

      {noting !== null && (
        <form
          className="board-send-back"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              await ws.sendBack(paths, noting);
              setNoting(null);
            });
          }}
        >
          <textarea
            value={noting}
            maxLength={1000}
            rows={3}
            autoFocus
            aria-label="Note for the author (optional)"
            onChange={(event) => setNoting(event.target.value)}
            placeholder="What to change before it's ready (optional)"
          />
          <div className="board-actions">
            <button type="submit" className="primary small" disabled={busy !== null}>
              Send back
            </button>
            <button type="button" className="ghost small" onClick={() => setNoting(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </>
  );
}
