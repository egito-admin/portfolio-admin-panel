/**
 * A context file's published versions, in the panel's own drawer and comparison screen
 * (History.tsx). The comparison shows one beside the text as it is now, or beside the version
 * before it, and can bring it back as an edit, which waits in Changes like any other.
 */
import { useCallback, useEffect, useState } from 'react';
import { contextPath } from '../content/cardRoute.ts';
import { folderOf, titleOf } from '../content/contextFiles.ts';
import { ago, versionTime } from '../content/time.ts';
import { loadContextVersions, loadStanding, saveText, type ContextVersion } from '../contextApi.ts';
import { textIn, type Standing } from '../contextText.ts';
import { useNews } from '../news.ts';
import { useWho } from '../useWho.ts';
import { backTo } from './back.ts';
import { ChangeList, ChangeListButton, Comparison } from './ChangeList.tsx';
import { useClaudeWorksOn } from './ClaudeBar.tsx';
import { useConfirm } from './Confirm.tsx';
import { TextDiff } from './DiffView.tsx';
import { CompareModes, DiffLegend, HistoryMonths, HistoryPanel, HistoryText } from './History.tsx';
import { MarkdownCompare, TextTabs, useTextView } from './Markdown.tsx';
import { SidebarButton } from './Sidebar.tsx';

function useVersions(path: string) {
  const [versions, setVersions] = useState<ContextVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => loadContextVersions(path).then((loaded) => (setVersions(loaded), setError(null)), (failure: Error) => setError(failure.message)), [path]);
  useEffect(() => void read(), [read]);
  useNews('context', () => void read());
  return { versions, error };
}

export function ContextHistoryDrawer({ path, hash }: { path: string; hash: string }) {
  const { versions, error } = useVersions(path);
  const { nameOf, colorOf } = useWho();
  return (
    <HistoryPanel title={`History of ${titleOf(path)}`}>
      {error && <p className="error">{error}</p>}
      {!versions ? (
        !error && <p className="hint">Loading…</p>
      ) : versions.length ? (
        <HistoryMonths entries={versions.map((item) => ({ ...item, date: item.saved_at }))}>
          {(item) => {
            const to = contextPath(path, item.version);
            return (
              <li key={item.version} className={hash === to ? 'current' : ''}>
                <div className="history-row">
                  <span className="history-chevron" />
                  <a className="history-entry" href={`#${to}`} title={item.note}>
                    <HistoryText date={item.date} current={item === versions[0] || item.version === versions[0]!.version} message={item.content === null ? 'Deleted' : item.note.split('\n')[0]} authors={[{ name: nameOf(item.author), color: colorOf(item.author) }]} />
                  </a>
                </div>
              </li>
            );
          }}
        </HistoryMonths>
      ) : (
        <p className="hint">It was never published. Each time it is, that version shows up here.</p>
      )}
    </HistoryPanel>
  );
}

type Mode = 'now' | 'before';
const MODES: { value: Mode; label: string }[] = [
  { value: 'now', label: 'Compared with now' },
  { value: 'before', label: "Only this version's changes" },
];

export function ContextVersionPage({ path, version }: { path: string; version: number }) {
  const { versions, error } = useVersions(path);
  const { me } = useWho();
  const [now, setNow] = useState<Standing | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('now');
  const [view, setView] = useTextView();
  const [confirmDialog, confirm] = useConfirm();
  const [isRestoring, setIsRestoring] = useState(false);
  const isLocked = useClaudeWorksOn([{ contextPath: path }]);
  const read = useCallback(() => loadStanding(path).then(setNow, (problem: Error) => setFailure(problem.message)), [path]);
  useEffect(() => void read(), [read]);
  useNews('context', () => void read());

  if (!versions || !now) return failure ?? error ? <p className="error">{failure ?? error}</p> : <p className="hint compare-loading">Loading…</p>;
  const at = versions.findIndex((item) => item.version === version);
  const picked = versions[at];
  if (!picked) return <p className="empty">This version isn't in the history.</p>;
  const isThere = now.file !== null || now.waiting !== null;
  const text = isThere ? textIn(now) : null;
  const [before, after, labels]: [string | null, string | null, [string, string]] =
    mode === 'now' ? [picked.content, text, [`Then, ${ago(picked.saved_at)}`, now.waiting ? 'Now, with the change that waits' : 'Now']] : [versions[at + 1]?.content ?? null, picked.content, ['Before this version', 'After this version']];

  const restore = async () => {
    const yes = await confirm({
      title: 'Restore this version?',
      body: <p>The text goes back to how it was then, as an edit that waits in Changes. Claude keeps seeing the published file until it's approved there.</p>,
      action: 'Restore',
    });
    if (!yes) return;
    setIsRestoring(true);
    try {
      const saved = await saveText(path, now.file?.version ?? 0, picked.content!, now.waiting?.revision ?? 0, me!);
      if (saved.isLate) throw new Error('Someone changed this file just now. Look at it again before you restore it.');
      window.location.hash = contextPath(path);
    } catch (problem) {
      setFailure((problem as Error).message);
      await read();
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <Comparison>
      {confirmDialog}
      <header className="compare-bar">
        <a className="compare-back" {...backTo(contextPath(path))} aria-label="Back to the file">
          ←
        </a>
        <SidebarButton list="context" />
        <strong className="compare-title">
          {titleOf(path)}
          <small>
            {' '}
            {folderOf(path)}, {versionTime(picked.saved_at)}
          </small>
        </strong>
        <span className="compare-spacer" />
        <TextTabs view={view} setView={setView} />
        <ChangeListButton />
        <CompareModes label="Compare" modes={MODES} value={mode} onChange={setMode} />
        {picked.content !== null && (
          <button type="button" className="small" disabled={isRestoring || isLocked || picked.content === text} title={isLocked ? "Claude is writing in this file. You can restore it once it's done." : picked.content === text ? "It's what the file says now" : undefined} onClick={restore}>
            {isRestoring ? 'Restoring…' : 'Restore this version'}
          </button>
        )}
      </header>
      {failure && <p className="error">{failure}</p>}
      <div className="compare-body">
        <ChangeList />
        <div className="compare-main">
          <p className="proposal-why">{picked.note}</p>
          {view === 'formatted' ? (
            <MarkdownCompare path={path} before={before} after={after} labels={labels} />
          ) : (
            <div className="compare-files">
              <DiffLegend labels={labels} />
              {before === after ? <p className="hint">The text is the same on both sides.</p> : <TextDiff before={before ?? ''} after={after ?? ''} isNew={before === null} />}
            </div>
          )}
        </div>
      </div>
    </Comparison>
  );
}
