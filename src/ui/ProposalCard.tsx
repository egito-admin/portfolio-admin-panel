/**
 * The board's card of a change proposed to the career context: the file as it is against
 * the proposed one, and why. It stays as it was opened while someone edits on, and only that can
 * be approved, since the database compares the revisions.
 */
import { useCallback, useEffect, useState } from 'react';
import { saverOf } from '../content/claude.ts';
import { contextCards } from '../content/groups.ts';
import { columnOf, sendBackOf } from '../content/review.ts';
import { ago } from '../content/time.ts';
import { loadContextFile, type Proposal } from '../contextApi.ts';
import { useWorkspace } from '../workspace.tsx';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { ChangeList, ChangeListButton, Comparison } from './ChangeList.tsx';
import { Label } from './ChangesPage.tsx';
import { COLUMN_NAME, sidesOf, useFileFocus } from './Compare.tsx';
import { TextDiff } from './DiffView.tsx';
import { DiffLegend } from './History.tsx';

export function ProposalPage({ id, file }: { id: string; file: string | null }) {
  const { proposals, loading } = useWorkspace();
  const proposal = proposals.find((item) => item.id === id);
  if (proposal) return <Reading newest={proposal} file={file} />;
  if (loading) return <p className="hint compare-loading">Loading…</p>;
  return (
    <div className="page">
      <p className="empty">
        This change isn't on the board anymore. It was published or discarded. <a href="#/changes">Back to the board</a>
      </p>
    </div>
  );
}

function Reading({ newest, file }: { newest: Proposal; file: string | null }) {
  const { roles, who } = useMembers();
  const { busy, error, step } = useStep();
  const [read, setRead] = useState<{ proposal: Proposal; before: string | null } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const load = useCallback(
    (proposal: Proposal) =>
      loadContextFile(proposal.path).then(
        (file) => (setRead({ proposal, before: file?.content ?? null }), setFailure(null)),
        (problem: Error) => setFailure(problem.message),
      ),
    [],
  );
  useEffect(() => {
    load(newest);
    // Only when it opens. A newer one waits to be asked for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const body = useFileFocus(file, read !== null);

  const [group] = contextCards([newest]);
  const column = columnOf(group.changes);
  const sent = sendBackOf(group.changes);
  const saver = who(saverOf(group.changes[0]));

  return (
    <Comparison>
      <header className="compare-bar">
        <a className="compare-back" href="#/changes" aria-label="Back to the board">
          ←
        </a>
        <Label kind="context" title={group.label} />
        <strong className="compare-title">{group.label}</strong>
        <span className={`compare-state ${column}`}>{COLUMN_NAME[column]}</span>
        <span className="compare-spacer" />
        <ChangeListButton />
        <EditButton group={group} />
        <div className="compare-steps">{read && <CardSteps group={group} roles={roles} busy={busy} step={step} seen={{ version: read.proposal.revision }} />}</div>
      </header>
      <RefusalBox error={error} />
      {read && newest.revision > read.proposal.revision && (
        <p className="notice-bar compare-newer" role="status">
          <span>{saver} changed this while you were reading it. What you see is the version from before.</span>
          <button type="button" className="small" onClick={() => step(group.id, () => load(newest))}>
            Show the new version
          </button>
        </p>
      )}
      {sent && (
        <p className="board-note compare-note">
          <strong>{who(sent.by)} sent this back</strong>
          <span>{sent.note ? `: ${sent.note}` : '.'}</span>
        </p>
      )}
      <div className="compare-body" ref={body}>
        <ChangeList />
        <div className="compare-main">
          {failure ? (
            <p className="error">{failure}</p>
          ) : !read ? (
            <p className="hint compare-loading">Loading…</p>
          ) : (
            <div className="compare-files">
              <p className="proposal-why">{read.proposal.note}</p>
              <p className="hint">
                Proposed by {saver}, {ago(read.proposal.updated_at)}.{read.proposal.content === null ? ' This deletes the file.' : read.before === null ? ' This is a new file.' : ''}
              </p>
              <DiffLegend labels={sidesOf(column)} />
              <section data-file={read.proposal.path}>
                <h3>
                  <code>{read.proposal.path}</code>
                </h3>
                <TextDiff before={read.before ?? ''} after={read.proposal.content ?? ''} isNew={read.before === null} />
              </section>
            </div>
          )}
        </div>
      </div>
    </Comparison>
  );
}
