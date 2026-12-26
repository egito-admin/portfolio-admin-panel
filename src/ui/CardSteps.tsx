/**
 * What the board's cards and the comparison screen share: who the members are, running a
 * step with its refusal shown, and a card's buttons. The review ones follow review.ts: one
 * main step per column for whoever may take it, the rest as quiet links, the same for every kind
 * of card (useMoves.ts). Edit goes to where the card's files are edited. Discard throws the
 * whole card away, once confirmed.
 */
import { useMemo, useState } from 'react';
import { faPen } from '@fortawesome/free-solid-svg-icons/faPen';
import { ApiError, type Member } from '../api.ts';
import { usePeople } from '../people.ts';
import { useAuth } from '../auth.tsx';
import { editPath } from '../content/cardRoute.ts';
import { askerOf, detailsOf } from '../content/claude.ts';
import { gameOfCard, isDeletion, strandedBy } from '../content/discard.ts';
import { editOfCard, proposalOfCard, type Group } from '../content/groups.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath, ORDER_PATH } from '../content/paths.ts';
import { columnOf, reviewed } from '../content/review.ts';
import * as context from '../contextApi.ts';
import { undoEdits, type CvEdit } from '../cv/edits.ts';
import { useMoves, type Seen } from '../useMoves.ts';
import { useRevert } from '../useRevert.tsx';
import { useWorkspace } from '../workspace.tsx';
import { useClaudeLeft } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { useConfirm } from './Confirm.tsx';

/** The name a member goes by: their display name, else their email's local part. */
const nameOf = (member: Member | undefined) => member?.displayName.trim() || member?.email?.split('@')[0] || 'someone';

/** The members' roles by id, and their names. */
export function useMembers() {
  const members = usePeople();
  return useMemo(() => {
    const byId = new Map(members.map((member) => [member.userId, member]));
    return {
      roles: new Map(members.map((member) => [member.userId, member.role])),
      who: (id: string | null) => {
        const asker = askerOf(id);
        const named = (user: string | null) => (user ? nameOf(byId.get(user)) : 'someone');
        return asker === undefined ? named(id) : asker === null ? 'Claude' : `Claude, for ${named(asker)}`;
      },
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
  /** What's on the screen, when it can be older than the card's. */
  seen?: Seen;
}

/** Leads to where a card's files are edited. Nothing when they can't be (editPath). */
export function EditButton({ group }: { group: Group }) {
  const { role } = useAuth();
  const to = editPath(group, role);
  if (!to) return null;
  const isPdf = group.changes.some((change) => change.cv);
  const [width, height, , , path] = faPen.icon;
  return (
    <a className="button small" href={`#${to}`} title={isPdf ? 'Opens the CV this PDF was made from. The PDF stays the same until a new one is made.' : `Edit ${group.label}`}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <path fill="currentColor" d={path as string} />
      </svg>
      Edit
    </a>
  );
}

const WRITING = "Claude is writing here. Wait until it's done, or press Stop in the editor.";

/** A card's review buttons and Discard, and the note box Send back opens. */
export function CardSteps({ group, roles, busy, step, seen }: Props) {
  const ws = useWorkspace();
  const { role } = useAuth();
  /** The note being written, and what it goes with. */
  const [noting, setNoting] = useState<{ to: 'send back' | 'decline'; note: string } | null>(null);
  const [confirmDialog, confirm] = useConfirm();
  const { dialog: revertDialog, error: revertError, revert, takeBack } = useRevert();
  const column = columnOf(group.changes);
  const run = (action: () => Promise<unknown>) => step(group.id, action);
  const { mayMark, mayReview, ...moves } = useMoves().movesOf(group);
  const mayApprove = mayReview && reviewed(group.changes, roles);

  const proposal = ws.proposals.find((item) => item.id === proposalOfCard(group.id));
  const isOwner = role === 'owner';
  const edit = ws.cvEdits.find((item) => item.id === editOfCard(group.id));
  const game = gameOfCard(group);
  const claude = useClaudeLeft(edit ? { documentId: edit.id } : game ? { game } : null);
  const isWriting = claude === 'working';
  /** Its comparison has nothing left to show, so it goes back to the board. */
  const leave = () => void (window.location.hash = '/changes');
  const approve = () => moves.approve(seen);

  const main =
    column === 'editing' && mayMark
      ? { label: 'Ready for review', act: () => moves.markReady(true) }
      : column === 'review' && mayApprove
        ? { label: 'Approve', act: approve }
        : null;
  const quiet = [
    column === 'editing' && mayApprove && { label: 'Approve', act: approve },
    // A proposal arrives ready, and only a note takes it back.
    column === 'review' && mayMark && !proposal && { label: 'Not ready', act: () => moves.markReady(false) },
    column === 'approved' && mayReview && { label: 'Unapprove', act: moves.unapprove },
  ].filter((action): action is { label: string; act: () => Promise<unknown> } => Boolean(action));

  // The order and the hero's games can hold nothing of their own, only a game another card adds or deletes.
  const list = ws.listAfterRevert(group);
  const saved = group.id === `file:${ORDER_PATH}` ? ws.order() : ws.hero();
  const nothingOwn = list !== null && list.join() === saved.join();
  /** A document goes back to what was published last, with its name and everything else Claude changed. */
  const undoEdit = async (of: CvEdit) => {
    const did = group.claude ?? [];
    // A job's texts are Claude's to take back too, around what people wrote.
    if (did.some(({ isText }) => isText)) return void revert(did);
    const isNew = did.some(({ action }) => action === 'create');
    const isDeleted = did.some(({ action }) => action === 'delete');
    const isTextBack = !isNew && (of.isCodeChanged || of.files.length > 0);
    // Each one as it was before the first time it changed.
    const details = new Map(did.flatMap(({ before }) => detailsOf(before)).reverse().map(({ label, value }) => [label, value]));
    const yes = await confirm({
      title: isNew ? `Discard the new ${of.name}?` : isDeleted ? `Keep ${of.name}?` : `Discard the changes to ${of.name}?`,
      body: (
        <>
          {isDeleted && <p>It was going to be deleted. It goes back to where it was in the library.</p>}
          {isNew && <p>It goes to the trash, where you can still restore it.</p>}
          {isTextBack && <p>Its text goes back to what was published last. What it says now stays in its version history.</p>}
          {!isNew && details.size > 0 && <ul>{[...details].map(([label, value]) => <li key={label}>{label}: back to "{value}"</li>)}</ul>}
          {of.kind === 'layout' && isTextBack && <p className="warning">Everything that uses this layout changes with it.</p>}
        </>
      ),
      action: isDeleted ? 'Keep it' : 'Discard',
    });
    if (!yes) return;
    await run(async () => {
      try {
        if (did.length && !(await takeBack(did))) return;
        if (isTextBack) await undoEdits(of.id);
        leave();
      } finally {
        await ws.lookAtCvs();
      }
    });
  };
  const drop = (action: Promise<unknown>) => action.finally(ws.lookAtContext).then(leave);
  /** Its author takes a proposal back. The Owner declines it, and can say why. */
  const dropProposal = async (of: context.Proposal) => {
    if (isOwner) return setNoting({ to: 'decline', note: '' });
    const yes = await confirm({ title: `Take back the change to ${of.path}?`, body: <p>The file stays as it is, and the proposed text leaves the board.</p>, action: 'Take it back' });
    if (yes) await run(() => drop(context.withdraw(of)));
  };
  const discard = async () => {
    if (proposal) return dropProposal(proposal);
    if (edit) return undoEdit(edit);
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
      leave();
    });
  };
  // In Going live only the board's Publish is left. An edit takes the card back from there.
  if (column === 'live') return null;
  const canSendBack = column !== 'editing' && mayReview && noting === null;

  return (
    <>
      {confirmDialog}
      {revertDialog}
      {revertError && <p className="error">{revertError}</p>}
      {claude && (
        <p className="claude-left">
          <ClaudeIcon />
          {isWriting ? 'Claude is still writing here.' : 'Claude stopped before it finished, so something may be missing.'}
        </p>
      )}
      {(main || quiet.length > 0 || canSendBack || mayMark) && (
        <div className="board-actions">
          {main && (
            <button type="button" className="primary small" disabled={busy !== null || isWriting} title={isWriting ? WRITING : undefined} onClick={() => run(main.act)}>
              {busy === group.id ? 'Saving…' : main.label}
            </button>
          )}
          {quiet.map((action) => (
            <button key={action.label} type="button" className="ghost small" disabled={busy !== null || isWriting} title={isWriting ? WRITING : undefined} onClick={() => run(action.act)}>
              {action.label}
            </button>
          ))}
          {canSendBack && (
            <button type="button" className="ghost small" disabled={busy !== null} onClick={() => setNoting({ to: 'send back', note: '' })}>
              Send back
            </button>
          )}
          {mayMark && (
            <button type="button" className="ghost small danger board-discard" disabled={busy !== null || nothingOwn || isWriting} title={isWriting ? WRITING : nothingOwn ? 'It only follows a game being added or deleted. Discard that game instead.' : proposal ? 'The file stays as it is, and the proposed text leaves the board' : edit ? 'Goes back to what was published last' : 'Throws away every saved change on this card'} onClick={discard}>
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
              const { to, note } = noting;
              if (proposal && to === 'decline') return drop(context.decline({ id: proposal.id, revision: seen?.version ?? proposal.revision }, note));
              await moves.sendBack(note, seen);
              setNoting(null);
            });
          }}
        >
          <textarea
            value={noting.note}
            maxLength={1000}
            rows={3}
            autoFocus
            aria-label="Note for the author (optional)"
            onChange={(event) => setNoting({ ...noting, note: event.target.value })}
            placeholder={noting.to === 'decline' ? "Why it isn't going in (optional). They and Claude see it." : proposal ? 'What to change (optional). They and Claude see it.' : "What to change before it's ready (optional)"}
          />
          <div className="board-actions">
            <button type="submit" className={`small ${noting.to === 'decline' ? 'danger' : 'primary'}`} disabled={busy !== null}>
              {noting.to === 'decline' ? 'Discard' : 'Send back'}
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
