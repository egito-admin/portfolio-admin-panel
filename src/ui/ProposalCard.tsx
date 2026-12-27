/**
 * The board's card of a change proposed to the career context: the file as it is against
 * the proposed one, formatted or as its plain text's diff, and why. It stays as it was opened while someone edits on, and only that can
 * be approved, since the database compares the revisions.
 */
import { useCallback, useEffect, useState } from 'react';
import { claudePath, saverOf } from '../content/claude.ts';
import { contextCards } from '../content/groups.ts';
import { columnOf, sendBackOf } from '../content/review.ts';
import { ago } from '../content/time.ts';
import { loadContextFile, type Proposal } from '../contextApi.ts';
import { useWorkspace } from '../workspace.tsx';
import { backTo } from './back.ts';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { ChangeList, ChangeListButton, Comparison } from './ChangeList.tsx';
import { Label } from './ChangesPage.tsx';
import { COLUMN_NAME, sidesOf } from './Compare.tsx';
import { TextDiff } from './DiffView.tsx';
import { DiffLegend } from './History.tsx';
import { MarkdownCompare, TextTabs, useTextView } from './Markdown.tsx';

export function ProposalPage({ id }: { id: string }) {
  const { proposals, loading } = useWorkspace();
  const proposal = proposals.find((item) => item.id === id);
  if (proposal) return <Reading newest={proposal} />;
  if (loading) return <p className="hint compare-loading">Loading…</p>;
  return (
    <div className="page">
      <p className="empty">
        This change isn't on the board anymore. It was published or discarded. <a href="#/changes">Back to the board</a>
      </p>
    </div>
  );
}

function Reading({ newest }: { newest: Proposal }) {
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

  const [view, setView] = useTextView();

  const [group] = contextCards([newest]);
  const column = columnOf(group.changes);
  const sent = sendBackOf(group.changes);
  const saver = who(saverOf(group.changes[0]));

  return (
    <Comparison>
      <header className="compare-bar">
        <a className="compare-back" {...backTo('/changes')} aria-label="Back to the board">
          ←
        </a>
        <Label kind="context" title={group.label} />
        <strong className="compare-title">{group.label}</strong>
        <span className={`compare-state ${column}`}>{COLUMN_NAME[column]}</span>
        <span className="compare-spacer" />
        <TextTabs view={view} setView={setView} />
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
      <div className="compare-body">
        <ChangeList />
        <div className="compare-main">
          {failure ? (
            <p className="error">{failure}</p>
          ) : !read ? (
            <p className="hint compare-loading">Loading…</p>
          ) : (
            <>
              <p className="proposal-why">{read.proposal.note}</p>
              <p className="hint">
                Proposed by {saver}, {ago(read.proposal.updated_at)}.{read.proposal.content === null ? ' This deletes the file.' : read.before === null ? ' This is a new file.' : ''}
                {newest.request_ids.length > 0 && (
                  <>
                    {' '}
                    It's part of a request to Claude. <a href={`#${claudePath(newest.request_ids.at(-1)!)}`}>See everything done for it</a>
                  </>
                )}
              </p>
              {view === 'formatted' ? (
                <MarkdownCompare path={read.proposal.path} before={read.before} after={read.proposal.content} labels={sidesOf(column)} />
              ) : (
                <div className="compare-files">
                  <DiffLegend labels={sidesOf(column)} />
                  <TextDiff before={read.before ?? ''} after={read.proposal.content ?? ''} isNew={read.before === null} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Comparison>
  );
}
