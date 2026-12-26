/**
 * The board's card of edits to a CV's or a layout's code: what was approved last against what
 * it says now. It stays as it was opened while someone edits on, and only that can be approved.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { saverOf } from '../content/claude.ts';
import { editCards } from '../content/groups.ts';
import { columnOf, sendBackOf } from '../content/review.ts';
import { readEdits, type ReadEdits } from '../cv/edits.ts';
import { useWorkspace } from '../workspace.tsx';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { ChangeList, ChangeListButton, Comparison, showElement, useListed } from './ChangeList.tsx';
import { Label } from './ChangesPage.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { COLUMN_NAME } from './Compare.tsx';
import { TextDiff } from './DiffView.tsx';
import { DiffLegend } from './History.tsx';

function FileEdits({ files }: Pick<ReadEdits, 'files'>) {
  const box = useRef<HTMLParagraphElement>(null);
  useListed(files.map(({ path, what }) => ({ group: 'Files', label: path, what, go: () => showElement(box.current) })));
  return <p ref={box}>Files: {files.map(({ path, what }) => `${path} (${what.toLowerCase()})`).join(', ')}</p>;
}

export function CvEditPage({ id }: { id: string }) {
  const ws = useWorkspace();
  const { roles, who } = useMembers();
  const { busy, error, step } = useStep();
  const [read, setRead] = useState<ReadEdits | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const load = useCallback(() => readEdits(id).then((next) => (setRead(next), setFailure(null)), (problem: Error) => setFailure(problem.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const edit = ws.cvEdits.find((item) => item.id === id);
  if (!edit) {
    return (
      <div className="page">
        <p className="empty">
          These edits aren't on the board anymore. They were approved or undone. <a href="#/changes">Back to the board</a>
        </p>
      </div>
    );
  }
  const [group] = editCards([edit]);
  const column = columnOf(group.changes);
  const sent = sendBackOf(group.changes);

  return (
    <Comparison>
      <header className="compare-bar">
        <a className="compare-back" href="#/changes" aria-label="Back to the board">
          ←
        </a>
        <Label kind="edit" title={group.label} what={group.what} />
        <strong className="compare-title">{group.label}</strong>
        <span className={`compare-state ${column}`}>{COLUMN_NAME[column]}</span>
        <span className="compare-spacer" />
        <ChangeListButton />
        <EditButton group={group} />
        <div className="compare-steps">{read && <CardSteps group={group} roles={roles} busy={busy} step={step} seen={read.version} />}</div>
      </header>
      <RefusalBox error={error} />
      {read && edit.version > read.version && (
        <p className="notice-bar compare-newer" role="status">
          <span>{who(saverOf(edit))} changed this while you were reading it. What you see is the version from before.</span>
          <button type="button" className="small" onClick={() => step(group.id, load)}>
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
      <ClaudeAnswers subject={{ documentId: id }} />
      <div className="compare-body">
        <ChangeList />
        <div className="compare-main">
          {failure ? (
            <p className="error">{failure}</p>
          ) : !read ? (
            <p className="hint compare-loading">Loading…</p>
          ) : (
            <div className="compare-files">
              <DiffLegend labels={['Approved before', 'With these edits']} />
              {read.files.length > 0 && <FileEdits files={read.files} />}
              {read.before === read.after ? <p className="hint">The code is the same. Only its files changed.</p> : <TextDiff before={read.before} after={read.after} isNew={false} />}
            </div>
          )}
        </div>
      </div>
    </Comparison>
  );
}
