/**
 * A CV's version history, in the panel's own drawer and comparison screen (History.tsx). A
 * version is one editing session, or one that someone named. The comparison shows it beside
 * the CV as it is now, or beside the version before it, as pages with the changed words
 * marked (CvCompare.tsx). A copy can also be compared with the CV it came from.
 */
import { useCallback, useEffect, useState } from 'react';
import { claudeFor } from '../content/claude.ts';
import { cvHistoryPath } from '../content/history.ts';
import { ago, versionTime } from '../content/time.ts';
import { labelVersion, loadVersions, openText, pastSource, type CvDocument, type CvVersion } from '../cv/api.ts';
import { hasPage, nounOf } from '../cv/library.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useConfirm } from './Confirm.tsx';
import { useClaudeWorksOn } from './ClaudeBar.tsx';
import { CvSides, PAIR_HINT, sideNow, type Side } from './CvCompare.tsx';
import { CompareModes, HistoryMonths, HistoryPanel, HistoryText } from './History.tsx';

/** The versions are read again this long after an edit, so it isn't on every letter. */
const SETTLE = 1500;

/** One CV and its versions, newest first, kept up to date while someone types in it. */
function useVersions(id: string) {
  const library = useLibrary();
  const { documents, follow } = library;
  const cv = documents?.find((item) => item.id === id);
  const [versions, setVersions] = useState<CvVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      loadVersions(id).then(
        (loaded) => (setVersions(loaded), setError(null)),
        (failure: Error) => setError(failure.message),
      ),
    [id],
  );
  useEffect(() => follow(id), [follow, id]);
  const read = versions !== null;
  const version = cv?.version;
  useEffect(() => {
    const timer = setTimeout(reload, read ? SETTLE : 0);
    return () => clearTimeout(timer);
    // Not when the first read ends, or it would be read twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, version]);
  return { ...library, cv, versions, reload, error: error ?? library.error, canEdit: cv !== undefined && cv.frozenAt === null && cv.status !== 'trashed' };
}

const approved = (day: string) => `Approved in writing on ${new Date(`${day}T00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`;

export function CvHistoryDrawer({ id, hash }: { id: string; hash: string }) {
  const { cv, documents, versions, error, reload, canEdit, nameOf, colorOf } = useVersions(id);
  const [naming, setNaming] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const original = documents?.find((item) => item.id === cv?.copiedFrom);

  const nameNow = async () => {
    try {
      await labelVersion((await loadVersions(id))[0]!.id, { label: naming.trim() });
      setNaming('');
      setFailure(null);
      await reload();
    } catch (problem) {
      setFailure((problem as Error).message);
    }
  };

  return (
    <HistoryPanel title={cv ? `History of ${cv.name}` : 'Version history'}>
      {(failure ?? error) && <p className="error">{failure ?? error}</p>}
      {original && (
        <a className="small" href={`#${cvHistoryPath(id, 'original')}`}>
          Compare with {original.name}, which it was copied from
        </a>
      )}
      {canEdit && versions && (
        <form className="note-form" onSubmit={(event) => (event.preventDefault(), nameNow())}>
          <input aria-label="A name for the version as it is now" placeholder="Name the current version" maxLength={200} value={naming} onChange={(event) => setNaming(event.target.value)} />
          <button type="submit" disabled={!naming.trim()}>
            Save it
          </button>
        </form>
      )}
      {!versions ? (
        !error && <p className="hint">Loading…</p>
      ) : (
        <HistoryMonths entries={versions.map((item) => ({ ...item, date: item.savedAt }))}>
          {(item) => {
            const path = cvHistoryPath(id, item.id);
            return (
              <li key={item.id} className={hash === path ? 'current' : ''}>
                <div className="history-row">
                  <span className="history-chevron" />
                  <a className="history-entry" href={`#${path}`}>
                    <HistoryText date={item.date} current={item.id === versions[0]!.id} message={[item.label, item.approvedOn && approved(item.approvedOn)].filter(Boolean).join(' · ')} authors={[...new Set(item.authors)].map((author) => (item.throughClaude ? claudeFor(author) : author)).map((author) => ({ name: nameOf(author), color: colorOf(author) }))} />
                  </a>
                </div>
              </li>
            );
          }}
        </HistoryMonths>
      )}
    </HistoryPanel>
  );
}

type Mode = 'now' | 'before';
const MODES: { value: Mode; label: string }[] = [
  { value: 'now', label: 'Compared with now' },
  { value: 'before', label: "Only this version's changes" },
];
const ORIGINAL_MODES: { value: Mode; label: string }[] = [
  { value: 'before', label: 'As it was when copied' },
  { value: 'now', label: 'As it is now' },
];

/** `which` is a version's id, or "original" for the CV this one was copied from. */
export function CvComparePage({ id, which }: { id: string; which: string }) {
  const { cv, documents, versions, error, canEdit, follow } = useVersions(id);
  const [mode, setMode] = useState<Mode>(which === 'original' ? 'before' : 'now');
  const [originals, setOriginals] = useState<CvVersion[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const layoutId = cv?.layoutId;
  const from = which === 'original' ? cv?.copiedFrom : null;
  useEffect(() => (layoutId ? follow(layoutId) : undefined), [layoutId, follow]);
  useEffect(() => {
    if (from) loadVersions(from).then(setOriginals, (problem: Error) => setFailure(problem.message));
  }, [from]);

  if (failure ?? error) return <p className="error">{failure ?? error}</p>;
  if (!documents || !versions || (from && !originals)) return <p className="hint compare-loading">Loading…</p>;
  const find = (other: string | null | undefined) => documents.find((item) => item.id === other);
  const at = versions.findIndex((item) => item.id === which);
  const picked = versions[at];
  const original = find(from);
  if (!cv || !(which === 'original' ? original : picked)) return <p className="empty">This version isn't in the history anymore.</p>;

  const present = (document: CvDocument, label: string) => sideNow(document, label, documents);
  const past = (document: CvDocument, version: CvVersion, label: string): Side => ({ key: version.id, label, content: version.content, load: () => pastSource(document, version) });
  const copied = originals?.find((item) => item.number === cv.copiedVersion);
  const earlier = versions[at + 1];
  const [left, right] = original
    ? [mode === 'before' && copied ? past(original, copied, `${original.name}, when copied`) : present(original, `${original.name}, now`), present(cv, `${cv.name}, now`)]
    : mode === 'now'
      ? [past(cv, picked!, `Then, ${ago(picked!.savedAt)}`), present(cv, 'Now')]
      : [earlier ? past(cv, earlier, 'Before this version') : null, past(cv, picked!, 'After this version')];
  const labels: [string, string] = [left?.label ?? 'Before this version', right.label];
  const title = original ? `compared with ${original.name}` : `in “${picked!.label || versionTime(picked!.savedAt)}”`;

  return (
    <CvSides
      isDrawn={hasPage(cv) && (!original || hasPage(original))}
      name={cv.name}
      title={title}
      left={left}
      right={right}
      labels={labels}
      apart={original !== undefined}
      hint={original ? PAIR_HINT : 'Each side is drawn with the layout and the files it had at that moment.'}
      controls={
        <>
          {(!original || copied) && <CompareModes label="Compare" modes={original ? ORIGINAL_MODES : MODES} value={mode} onChange={setMode} />}
          <a className="button small" href={`#/cvs/${id}`}>
            Open the {nounOf(cv)}
          </a>
        </>
      }
    >
      {canEdit && !original && left && <RestoreBar cv={cv} side={left} />}
    </CvSides>
  );
}

/** Restore this version: puts the left column's text back as one more edit, for everyone who has the CV open. */
function RestoreBar({ cv, side }: { cv: CvDocument; side: Side }) {
  const [confirmDialog, confirm] = useConfirm();
  const [state, setState] = useState<'idle' | 'saving' | 'done' | string>('idle');
  const isLocked = useClaudeWorksOn([{ documentId: cv.id }]);
  const restore = async () => {
    const yes = await confirm({
      title: 'Restore this version?',
      body: <p>The text goes back to the “{side.label}” side, as a new version, so the one it has now stays in the history. Its files, its layout and its comments aren't changed.</p>,
      action: 'Restore',
    });
    if (!yes) return;
    setState('saving');
    try {
      await (await openText(cv)).replace(side.content);
      setState('done');
    } catch (failure) {
      setState((failure as Error).message);
    }
  };
  return (
    <div className="history-restore">
      {confirmDialog}
      {side.content !== cv.content ? (
        <button type="button" className="small" disabled={state === 'saving' || isLocked} title={isLocked ? "Claude is writing in this CV. You can restore it once it's done." : undefined} onClick={restore}>
          {state === 'saving' ? 'Restoring…' : 'Restore this version'}
        </button>
      ) : (
        state !== 'done' && <small className="hint">Nothing to restore: the left side is how it is now.</small>
      )}
      {state === 'done' && <small className="success">Restored.</small>}
      {state !== 'idle' && state !== 'saving' && state !== 'done' && <small className="error">{state}</small>}
    </div>
  );
}
