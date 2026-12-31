/**
 * The board's card of a CV, a letter, an email or a layout: what it's compared with beside how it is
 * now, drawn as its pages with the words that changed marked, and its code in the drawer, like a
 * game's card (Compare.tsx). A new copy is compared with what it was copied from, anything else with how
 * it was published last, and a menu has the others, like itself without what Claude did for a request.
 * Who changed what and the files that changed stand over the pages. It stays as it was opened while
 * someone edits on, and only that can be approved.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsRead, useRequests } from '../claude.ts';
import { claudePath, saverOf, verbOf, type Action } from '../content/claude.ts';
import { undecidedOn } from '../content/claudeCards.ts';
import { actionFile, CODE, editCard, editCards } from '../content/groups.ts';
import { columnOf, sendBackOf } from '../content/review.ts';
import { readObject } from '../cv/api.ts';
import { readable } from '../cv/email.ts';
import { readEdits, type Base, type ReadEdits } from '../cv/edits.ts';
import { isImage, isText } from '../cv/files.ts';
import { hasPage, nounOf } from '../cv/library.ts';
import { useWorkspace } from '../workspace.tsx';
import { backTo } from './back.ts';
import { CardSteps, EditButton, RefusalBox, useMembers, useStep } from './CardSteps.tsx';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison, showElement, Unlisted, useListed } from './ChangeList.tsx';
import { Label } from './ChangesPage.tsx';
import { ClaudeAnswers } from './ClaudeAnswer.tsx';
import { COLUMN_NAME, sidesOf, useFileFocus } from './Compare.tsx';
import { CvPages, type Side } from './CvCompare.tsx';
import { MediaPair, TextDiff } from './DiffView.tsx';
import { DocumentSteps } from './DocumentSteps.tsx';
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

/** Who changed it and how, and what Claude did besides edits to the text in the list of what changed too. */
function Steps({ id, name, actions, onReverted }: { id: string; name: string; actions: Action[]; onReverted: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const show = (action: Action) => {
    const line = box.current?.querySelector(`[data-file="${actionFile(action)}"]`);
    // An earlier change is folded.
    line?.parentElement?.closest('details')?.setAttribute('open', '');
    showElement(line ?? box.current);
  };
  useListed(actions.map((action) => ({ label: action.name, what: verbOf(action), go: () => show(action) })));
  return (
    <div ref={box}>
      <Unlisted>
        <DocumentSteps id={id} name={name} onReverted={onReverted} />
      </Unlisted>
    </div>
  );
}

export function CvEditPage({ id, file, request }: { id: string; file: string | null; /** The one whose edits to show at first. */ request: string | null }) {
  const ws = useWorkspace();
  const requests = useRequests();
  const { roles, who } = useMembers();
  const { busy, error, step } = useStep();
  const [read, setRead] = useState<Read | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [code, setCode] = useState(file === CODE);
  const [picked, setPicked] = useState(request);
  const claude = undecidedOn(requests, editCard(id));
  const newest = useRef({ claude, requests });
  newest.current = { claude, requests };
  const edit = ws.cvEdits.find((item) => item.id === id);

  const load = useCallback(async () => {
    const { claude: did, requests } = newest.current;
    const layout = did.find(({ action }) => action === 'layout')?.before as { layout?: string | null } | null | undefined;
    const isNew = did.some(({ action }) => action === 'create');
    await readEdits(id, { isNew, layoutBefore: layout ? (layout.layout ?? null) : undefined, requests, request }).then((next) => (setRead({ ...next, claude: did }), setFailure(null)), (problem: Error) => setFailure(problem.message));
  }, [id, request]);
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

  const base = read ? (read.bases.find((one) => one.id === picked) ?? read.bases[0] ?? null) : null;
  const sides: [string, string] = !base || base.id === 'published' ? labels : [base.name, 'Now'];
  const isDeleted = read?.document.status === 'trashed';
  const isCodeChanged = read !== null && (!base || isDeleted || base.content !== read.after.content);
  const isRequest = base !== null && base.id !== 'original' && base.id !== 'published';
  // One that's being deleted has no page to come, so its text says it all.
  const isDrawn = read !== null && hasPage(read.document) && !isDeleted;
  const side = (which: string, label: string, { content, load }: Pick<Base, 'content' | 'load'>): Side => ({ key: `${id} ${which} ${read!.document.version}`, label, content, load });
  const shown = (text: string) => (read?.document.purpose === 'email' ? readable(text) : text);
  const diff = read && (
    <section data-file={CODE}>
      {base && <DiffLegend labels={sides} />}
      {isCodeChanged ? <TextDiff before={base ? shown(base.content) : ''} after={isDeleted ? '' : shown(read.after.content)} isNew={!base} /> : <p className="hint">The text is the same.</p>}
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
        {read?.isNew && <span className="badge info">New</span>}
        {read && read.bases.length > 1 && (
          <label className="compare-with">
            Compare with
            <select value={base!.id} onChange={(event) => setPicked(event.target.value)}>
              {read.bases.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {isRequest && (
          <a className="button small" href={`#${claudePath(base.id)}`} title="What was asked, what Claude said and everything it did">
            See the whole request
          </a>
        )}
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
              <div className="compare-files compare-besides">
                <Steps id={id} name={group!.label} actions={read.claude} onReverted={() => void load()} />
                {read.files.map((one) => (
                  <FileCompare key={one.path} file={one} labels={labels} />
                ))}
              </div>
              {isDrawn ? (
                <CvPages
                  left={base && side(base.id, sides[0], base)}
                  right={side('after', sides[1], read.after)}
                  labels={sides}
                  hint={base && `Words only one side has are marked.${isRequest ? ' What people changed is the same on both.' : ''}`}
                  empty={`This ${nounOf(read.document)} is new, and it isn't a copy of another one.`}
                />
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
