/**
 * What the board's cards and the comparison screen share: who the members are, running a
 * step with its refusal shown, and a card's buttons. The review ones follow review.ts: one
 * main step per column for whoever may take it, the rest as quiet links. Edit goes to where the
 * card's files are edited. Discard throws the
 * whole card away, once confirmed. The edits to a CV's code have the same steps, in the
 * library (cv/edits.ts), and approving them is the last one. So do the changes proposed to the
 * career context (contextApi.ts), where only the Owner approves, sends back and declines.
 */
import { useMemo, useState } from 'react';
import { faPen } from '@fortawesome/free-solid-svg-icons/faPen';
import { ApiError, type Member } from '../api.ts';
import { usePeople } from '../people.ts';
import { useAuth } from '../auth.tsx';
import { editPath } from '../content/cardRoute.ts';
import { askerOf } from '../content/claude.ts';
import { gameOfCard, isDeletion, strandedBy } from '../content/discard.ts';
import { editOfCard, proposalOfCard, type Group } from '../content/groups.ts';
import { pageTitle } from '../content/mdx.ts';
import { pagePath, ORDER_PATH } from '../content/paths.ts';
import { canMark, canReview, columnOf, reviewed } from '../content/review.ts';
import * as context from '../contextApi.ts';
import { approveEdits, sendEditsBack, setEditsReady, undoEdits, type CvEdit } from '../cv/edits.ts';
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
  /** The version of a CV's code, or the revision of a proposal, that's on the screen, when it can be older than the card's. */
  seen?: number;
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
  const { role, session } = useAuth();
  /** The note being written, and what it goes with. */
  const [noting, setNoting] = useState<{ to: 'send back' | 'decline'; note: string } | null>(null);
  const column = columnOf(group.changes);
  const paths = group.changes.map((change) => change.path);
  const run = (action: () => Promise<unknown>) => step(group.id, action);
  const proposal = ws.proposals.find((item) => item.id === proposalOfCard(group.id));
  const isOwner = role === 'owner';
  const mayMark = proposal ? isOwner || proposal.author === session?.user.id : canMark(group.changes, role);
  const mayReview = proposal ? isOwner : canReview(role) && mayMark;
  const mayApprove = mayReview && reviewed(group.changes, roles);

  const edit = ws.cvEdits.find((item) => item.id === editOfCard(group.id));
  const game = gameOfCard(group);
  const claude = useClaudeLeft(edit ? { documentId: edit.id } : game ? { game } : null);
  const isWriting = claude === 'working';
  /** Reads the edits to CVs, or the proposals, again after a step, refused or not. */
  const read = (action: Promise<unknown>) => action.finally(proposal ? ws.lookAtContext : ws.lookAtCvs);
  /** The same for a step that takes the card off, so its comparison goes back to the board. */
  const done = (action: Promise<unknown>) => read(action).then(() => void (window.location.hash = '/changes'));
  const seenProposal = proposal && { id: proposal.id, revision: seen ?? proposal.revision };
  const markReady = (ready: boolean) => (proposal ? read(context.markReady(proposal)) : edit ? read(setEditsReady(edit.id, ready)) : ws.markReady(paths, ready));
  const approve = () => (seenProposal ? done(context.approve(seenProposal)) : edit ? done(approveEdits(edit.id, seen ?? edit.version)) : ws.approve(group.changes, true));

  const main =
    column === 'editing' && mayMark
      ? { label: 'Ready for review', act: () => markReady(true) }
      : column === 'review' && mayApprove
        ? { label: 'Approve', act: approve }
        : null;
  const quiet = [
    column === 'editing' && mayApprove && { label: 'Approve', act: approve },
    // A proposal arrives ready, and only a note takes it back.
    column === 'review' && mayMark && !proposal && { label: 'Not ready', act: () => markReady(false) },
    column === 'approved' && mayReview && { label: 'Unapprove', act: () => ws.approve(group.changes, false) },
  ].filter((action): action is { label: string; act: () => Promise<unknown> } => Boolean(action));
  const [confirmDialog, confirm] = useConfirm();

  // The order and the hero's games can hold nothing of their own, only a game another card adds or deletes.
  const list = ws.listAfterRevert(group);
  const saved = group.id === `file:${ORDER_PATH}` ? ws.order() : ws.hero();
  const nothingOwn = list !== null && list.join() === saved.join();
  /** A CV's code goes back to what was approved, and the database takes the card off. */
  const undoCode = async (of: CvEdit) => {
    const yes = await confirm({
      title: `Undo the edits to ${of.name}?`,
      body: (
        <>
          <p>It goes back to the code that was approved last. What it says now stays in its version history.</p>
          {of.kind === 'layout' && <p className="warning">Everything that uses this layout changes with it.</p>}
        </>
      ),
      action: 'Undo the edits',
    });
    if (yes) await run(() => done(undoEdits(of.id)));
  };
  /** Its author takes a proposal back. The Owner declines it, and can say why. */
  const dropProposal = async (of: context.Proposal) => {
    if (isOwner) return setNoting({ to: 'decline', note: '' });
    const yes = await confirm({ title: `Take back the change to ${of.path}?`, body: <p>The file stays as it is, and the proposed text leaves the board.</p>, action: 'Take it back' });
    if (yes) await run(() => done(context.withdraw(of)));
  };
  const discard = async () => {
    if (proposal) return dropProposal(proposal);
    if (edit) return undoCode(edit);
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
            <button type="button" className="ghost small danger board-discard" disabled={busy !== null || nothingOwn || isWriting} title={isWriting ? WRITING : nothingOwn ? 'It only follows a game being added or deleted. Discard that game instead.' : proposal ? 'The file stays as it is, and the proposed text leaves the board' : edit ? 'Undoes the edits made since the code was approved' : 'Throws away every saved change on this card'} onClick={discard}>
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
              if (seenProposal && to === 'decline') return done(context.decline(seenProposal, note));
              await (seenProposal ? read(context.sendBack(seenProposal, note)) : edit ? read(sendEditsBack(edit.id, note)) : ws.sendBack(paths, note));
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
