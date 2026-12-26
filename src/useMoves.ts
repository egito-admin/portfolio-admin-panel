/**
 * What moves a card along the board, the same for every kind (groups.ts): a game or a setting is
 * saved changes, committed to the draft and merged into main. A CV, a letter or a layout moves in
 * the library (cv/edits.ts), and a file of the career context in its own tables (contextApi.ts).
 */
import { commitChanges, publishDraft } from './api.ts';
import { useAuth } from './auth.tsx';
import { editOfCard, isSiteCard, proposalOfCard, type Group } from './content/groups.ts';
import { canMark, canPublish, canReview } from './content/review.ts';
import * as context from './contextApi.ts';
import * as edits from './cv/edits.ts';
import { useWorkspace } from './workspace.tsx';

/** What was on the screen, when that can be older than the card: a CV's version or a proposal's revision, and what Claude did. */
export interface Seen {
  version: number;
  claude?: number[];
}

export interface Moves {
  /** Marks it ready and discards it. */
  mayMark: boolean;
  /** Approves it and sends it back. */
  mayReview: boolean;
  markReady: (ready: boolean) => Promise<unknown>;
  approve: (seen?: Seen) => Promise<unknown>;
  unapprove: () => Promise<unknown>;
  sendBack: (note: string, seen?: Seen) => Promise<unknown>;
}

export function useMoves() {
  const ws = useWorkspace();
  const { role, session } = useAuth();
  const paths = (groups: Group[]) => groups.flatMap(({ changes }) => changes.map(({ path }) => path));
  const editOf = ({ id }: Group) => ws.cvEdits.find((edit) => edit.id === editOfCard(id));
  const proposalOf = ({ id }: Group) => ws.proposals.find((proposal) => proposal.id === proposalOfCard(id));
  // Read again after a step, refused or not.
  const readCvs = (action: Promise<unknown>) => action.finally(ws.lookAtCvs);
  const readContext = (action: Promise<unknown>) => action.finally(ws.lookAtContext);

  const movesOf = (group: Group): Moves => {
    const edit = editOf(group);
    const proposal = proposalOf(group);
    if (proposal) {
      const at = (seen?: Seen) => ({ id: proposal.id, revision: seen?.version ?? proposal.revision });
      return {
        mayMark: role === 'owner' || proposal.author === session?.user.id,
        mayReview: role === 'owner',
        markReady: () => readContext(context.markReady(proposal)),
        approve: (seen) => readContext(context.approve(at(seen))),
        unapprove: () => readContext(context.unapprove(at())),
        sendBack: (note, seen) => readContext(context.sendBack(at(seen), note)),
      };
    }
    const mayMark = canMark(group.changes, role);
    const may = { mayMark, mayReview: canReview(role) && mayMark };
    if (edit) {
      return {
        ...may,
        markReady: (ready) => readCvs(edits.setEditsReady(edit.id, ready)),
        approve: (seen = { version: edit.version, claude: (group.claude ?? []).map(({ id }) => id) }) => readCvs(edits.approveEdits(edit.id, seen.version, seen.claude ?? [])),
        unapprove: () => readCvs(edits.unapproveEdits(edit.id)),
        sendBack: (note) => readCvs(edits.sendEditsBack(edit.id, note)),
      };
    }
    return {
      ...may,
      markReady: (ready) => ws.markReady(paths([group]), ready),
      approve: () => ws.approve(group.changes, true),
      unapprove: () => ws.approve(group.changes, false),
      sendBack: (note) => ws.sendBack(paths([group]), note),
    };
  };

  /** The same step for cards that aren't the site's, one after the other. */
  const each = async (groups: Group[], ofEdit: (id: string) => Promise<unknown>, ofProposal: (proposal: context.Proposal) => Promise<unknown>) => {
    try {
      for (const group of groups) {
        const edit = editOf(group);
        const proposal = proposalOf(group);
        if (edit) await ofEdit(edit.id);
        else if (proposal) await ofProposal(proposal);
      }
    } finally {
      await Promise.all([ws.lookAtCvs(), ws.lookAtContext()]);
    }
  };

  return {
    movesOf,
    mayPublish: (id: string) => canPublish(role, id),
    /** Moves approved cards to Going live. The site's go as one commit, so its pages never miss a picture. */
    goLive: async (groups: Group[]) => {
      const site = groups.filter(({ id }) => isSiteCard(id));
      if (site.length) {
        await commitChanges(paths(site));
        await ws.reload();
      }
      await each(groups.filter(({ id }) => !isSiteCard(id)), edits.moveEditsToLive, context.goLive);
    },
    /** Publishes cards of Going live, and with `isSite` everything on the draft, which goes together. */
    publish: async (groups: Group[], isSite: boolean) => {
      if (isSite) await publishDraft();
      await each(groups, edits.publishEdits, context.publish);
    },
  };
}
