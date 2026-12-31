/**
 * The board's card of a CV, a letter, an email or a layout: how it was published last beside how it is
 * now, drawn as its pages with the words that changed marked, and its code in the drawer, like a
 * game's card (Compare.tsx). What Claude did besides, like a new name, and files that changed
 * stand over the pages. It stays as it was opened while someone edits on, and only that can be
 * approved.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsRead, useRequests } from '../claude.ts';
import { kindName, saverOf, verbOf, type Action } from '../content/claude.ts';
import { undecidedOn } from '../content/claudeCards.ts';
import { CODE, editCard, editCards } from '../content/groups.ts';
import { columnOf, sendBackOf } from '../content/review.ts';
import { readObject } from '../cv/api.ts';
import { readable } from '../cv/email.ts';
import { readEdits, type ReadEdits } from '../cv/edits.ts';
import { isImage, isText } from '../cv/files.ts';
import { hasPage, nounOf } from '../cv/library.ts';
import { useWorkspace } from '../workspace.tsx';
import { backTo } from './back.ts';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison, showElement, useListed } from './ChangeList.tsx';
import { Label } from './ChangesPage.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { DoneList } from './ClaudeCards.tsx';
import { COLUMN_NAME, sidesOf, useFileFocus } from './Compare.tsx';
import { CvPages, type Side } from './CvCompare.tsx';
import { MediaPair, TextDiff } from './DiffView.tsx';
import { DiffLegend } from './History.tsx';

interface Read extends ReadEdits {
  claude: Action[];
}

type FileEdit = ReadEdits['files'][number];

/** A changed file, before and after: a picture as itself, a text as its diff. */
function FileCompare({ file: { path, what, before, after }, labels }: { file: FileEdit; labels: [string, string] }) {
  const [sides, setSides] = useState<[string | null, string | null] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLElement>(null);
  const isShown = isImage(path) || isText(path);
  useListed(isShown ? [] : [{ group: 'Files', label: path, what, go: () => showElement(box.current) }]);
  useEffect(() => {
    if (!isShown) return;
    let here = true;
    const urls: string[] = [];
    const read = async (object: string | null) => {
      if (!object) return null;
      const bytes = await readObject(object);
      if (!isImage(path)) return new TextDecoder().decode(bytes);
      const url = URL.createObjectURL(new Blob([bytes], path.toLowerCase().endsWith('.svg') ? { type: 'image/svg+xml' } : {}));
      urls.push(url);
      return url;
    };
    Promise.all([read(before), read(after)]).then(
      (next) => here && setSides(next),
      (failure: Error) => here && setError(failure.message),
    );
    return () => {
      here = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [path, before, after, isShown]);
  return (
    <section ref={box} data-file={path}>
      <h3>
        <small>{what}</small> <code>{path}</code>
      </h3>
      {error && <p className="error">{error}</p>}
      {!isShown ? (
        <p className="hint">This kind of file can't be shown here.</p>
      ) : !sides ? (
        !error && <p className="hint">Loading…</p>
      ) : isImage(path) ? (
        <MediaPair path={path} before={{ url: sides[0], label: labels[0] }} after={{ url: sides[1], label: labels[1] }} />
      ) : (
        <TextDiff path={path} before={sides[0] ?? ''} after={sides[1] ?? ''} isNew={sides[0] === null} />
      )}
    </section>
  );
}

/** What Claude did besides edits to the text, in the list of what changed too. */
function Besides({ actions }: { actions: Action[] }) {
  const box = useRef<HTMLDivElement>(null);
  useListed(actions.map((action) => ({ label: `The ${kindName(action)}`, what: verbOf(action), go: () => showElement(box.current) })));
  return (
    <div ref={box}>
      <DoneList actions={actions} />
    </div>
  );
}

export function CvEditPage({ id, file }: { id: string; file: string | null }) {
  const ws = useWorkspace();
  const requests = useRequests();
  const { roles, who } = useMembers();
  const { busy, error, step } = useStep();
  const [read, setRead] = useState<Read | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [code, setCode] = useState(file === CODE);
  const claude = undecidedOn(requests, editCard(id));
  const newest = useRef(claude);
  newest.current = claude;
  const edit = ws.cvEdits.find((item) => item.id === id);

  const load = useCallback(async () => {
    const did = newest.current;
    const layout = did.find(({ action }) => action === 'layout')?.before as { layout?: string | null } | null | undefined;
    await readEdits(id, layout ? (layout.layout ?? null) : undefined).then((next) => (setRead({ ...next, claude: did }), setFailure(null)), (problem: Error) => setFailure(problem.message));
  }, [id]);
  // What Claude did is part of what's read here, so it waits for that list.
  const isClaudeRead = useIsRead();
  useEffect(() => void (isClaudeRead && load()), [isClaudeRead, load]);
  const seenAll = read !== null && claude.every((action) => read.claude.some((one) => one.id === action.id));
  const body = useFileFocus(file, read !== null);

  if (!edit) {
    if (ws.loading) return <p className="hint compare-loading">Loading…</p>;
    return (
      <div className="page">
        <p className="empty">
          This card isn't on the board anymore. It was published or discarded. <a href="#/changes">Back to the board</a>
        </p>
      </div>
    );
  }
  const [group] = editCards([edit], () => read?.claude ?? claude);
  const column = columnOf(group!.changes);
  const labels = sidesOf(column);
  const sent = sendBackOf(group!.changes);

  const isNew = read !== null && read.claude.some(({ action }) => action === 'create');
  const isDeleted = read?.document.status === 'trashed';
  const isCodeChanged = read !== null && (isNew || isDeleted || read.before.content !== read.after.content);
  // One that's being deleted has no page to come, so its text says it all.
  const isDrawn = read !== null && hasPage(read.document) && !isDeleted;
  const side = (which: 'before' | 'after', label: string): Side => ({ key: `${id} ${which} ${read!.document.version}`, label, ...read![which] });
  const shown = (text: string) => (read?.document.purpose === 'email' ? readable(text) : text);
  const diff = read && (
    <section data-file={CODE}>
      <DiffLegend labels={labels} />
      {isCodeChanged ? <TextDiff before={isNew ? '' : shown(read.before.content)} after={isDeleted ? '' : shown(read.after.content)} isNew={isNew} /> : <p className="hint">The text is the same.</p>}
    </section>
  );

  return (
    <Comparison>
      <header className="compare-bar">
        <a className="compare-back" {...backTo('/changes')} aria-label="Back to the board">
          ←
        </a>
        <Label kind="edit" title={group!.label} what={group!.what} />
        <strong className="compare-title">{group!.label}</strong>
        <span className={`compare-state ${column}`}>{COLUMN_NAME[column]}</span>
        <span className="compare-spacer" />
        <ChangeListButton />
        {isDrawn && (
          <button type="button" className={`small ${code ? 'on' : ''}`} aria-pressed={code} onClick={() => setCode(!code)}>
            Code
          </button>
        )}
        <EditButton group={group!} />
        <div className="compare-steps">
          {read && <CardSteps group={group!} roles={roles} busy={busy} step={step} seen={{ version: read.document.version, claude: read.claude.map((action) => action.id) }} />}
        </div>
      </header>
      <RefusalBox error={error} />
      {read && (edit.version > read.document.version || !seenAll) && (
        <p className="notice-bar compare-newer" role="status">
          <span>{who(saverOf(edit))} changed this while you were reading it. What you see is the version from before.</span>
          <button type="button" className="small" onClick={() => step(group!.id, load)}>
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
      <div className="compare-body" ref={body}>
        <ChangeList />
        {code && isDrawn && <CodeDrawer onClose={() => setCode(false)}>{diff}</CodeDrawer>}
        <div className="compare-main">
          {failure ? (
            <p className="error">{failure}</p>
          ) : !read ? (
            <p className="hint compare-loading">Loading…</p>
          ) : (
            <>
              {(read.claude.length > 0 || read.files.length > 0) && (
                <div className="compare-files compare-besides">
                  {read.claude.length > 0 && <Besides actions={read.claude} />}
                  {read.files.map((one) => (
                    <FileCompare key={one.path} file={one} labels={labels} />
                  ))}
                </div>
              )}
              {isDrawn ? (
                <CvPages left={isNew ? null : side('before', labels[0])} right={side('after', labels[1])} labels={labels} hint="Words only one side has are marked." empty={`This ${nounOf(read.document)} is new.`} />
              ) : (
                <div className="compare-files">{diff}</div>
              )}
            </>
          )}
        </div>
      </div>
    </Comparison>
  );
}
