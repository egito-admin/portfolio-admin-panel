/**
 * The version history, like Google Docs': an icon in the bar opens a drawer on the right
 * with every commit, newest first. A commit opens to what it changed (the site settings,
 * which game posts, the code), and each of those opens the comparison screen, drawn with
 * the same pieces as the review board's (Compare.tsx).
 *
 * The comparison has two modes. "Compared with now" puts the commit's version beside the
 * site as it is now, saved changes included: what restoring would bring back. "Only this
 * commit's changes" puts the commit beside the one before it: what that person changed.
 * Restore this version saves the left column's files as a change, so it goes through
 * review and publishing like any edit.
 *
 * In a game's editor the icon opens only that game's commits, and a commit opens its
 * comparison straight away. The versions of a CV or a context file aren't commits, so they have
 * a drawer and a comparison of their own (CvHistory.tsx, ContextHistory.tsx), made of the pieces here.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadHistory, loadVersion, type Against, type History, type HistoryEntry, type Version, type VersionFile } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { REPO } from '../config.ts';
import { filesOf, firstPart, historyPath, inPart, rawUrl, versionSide, type Part } from '../content/history.ts';
import { pageTitle } from '../content/mdx.ts';
import { atLeast, gameOf, pagePath, roleFor } from '../content/paths.ts';
import { ago, byMonth, versionTime } from '../content/time.ts';
import { useNews } from '../news.ts';
import { usePeople } from '../people.ts';
import { useWorkspace, type Source } from '../workspace.tsx';
import { useClaudeWorksOn } from './ClaudeBar.tsx';
import { ChangeList, ChangeListButton, CodeDrawer, Comparison, showElement, useListed } from './ChangeList.tsx';
import { GameCompare, isSettingsView, SettingsCompare } from './Compare.tsx';
import { useConfirm } from './Confirm.tsx';
import { MediaPair, TextDiff } from './DiffView.tsx';
import type { PreviewMode } from './Preview.tsx';
import { useCloseRequest } from './useCloseRequest.ts';
import { useNarrow } from './useNarrow.ts';

interface HistoryState {
  /** Whether the drawer is open, and for which game, CV or context file (null for the whole site). */
  open: boolean;
  slug: string | null;
  cv: string | null;
  file: string | null;
  show: (slug: string | null) => void;
  showCv: (id: string) => void;
  showFile: (path: string) => void;
  hide: () => void;
  /** The commits the drawer listed last, so a comparison can name its commit. */
  entries: HistoryEntry[];
  setEntries: (entries: HistoryEntry[]) => void;
  /** Whether the comparison marks what changed, on by default, as in Docs. */
  highlight: boolean;
  setHighlight: (on: boolean) => void;
}

const HistoryContext = createContext<HistoryState | null>(null);

/** What the drawer is about: nothing in particular, so the whole site. */
const OF_SITE: Pick<HistoryState, 'slug' | 'cv' | 'file'> = { slug: null, cv: null, file: null };

export function HistoryProvider({ children }: { children: ReactNode }) {
  const [drawer, setDrawer] = useState({ open: false, ...OF_SITE });
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [highlight, setHighlight] = useState(true);
  const state = useMemo<HistoryState>(
    () => ({ ...drawer, show: (slug) => setDrawer({ open: true, ...OF_SITE, slug }), showCv: (cv) => setDrawer({ open: true, ...OF_SITE, cv }), showFile: (file) => setDrawer({ open: true, ...OF_SITE, file }), hide: () => setDrawer((now) => ({ ...now, open: false })), entries, setEntries, highlight, setHighlight }),
    [drawer, entries, highlight],
  );
  return <HistoryContext.Provider value={state}>{children}</HistoryContext.Provider>;
}

export function useHistory(): HistoryState {
  const state = useContext(HistoryContext);
  if (!state) throw new Error('useHistory needs a HistoryProvider');
  return state;
}

/** Material Symbols' "history" icon (Google, Apache License 2.0), the one Google Docs uses for version history. */
function HistoryIcon() {
  return (
    <svg width="20" height="20" viewBox="0 -960 960 960" aria-hidden="true" fill="currentColor">
      <path d="M480-120q-138 0-240.5-91.5T122-440h82q14 104 92.5 172T480-200q117 0 198.5-81.5T760-480q0-117-81.5-198.5T480-760q-69 0-129 32t-101 88h110v80H120v-240h80v94q51-64 124.5-99T480-840q75 0 140.5 28.5t114 77q48.5 48.5 77 114T840-480q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-120Zm112-192L440-464v-216h80v184l128 128-56 56Z" />
    </svg>
  );
}

/** The bar's history button: the whole site's commits, or in an editor, those of its game, its CV or its context file. */
export function HistoryButton({ slug = null, cv = null, file = null }: { slug?: string | null; cv?: string | null; file?: string | null }) {
  const history = useHistory();
  const on = history.open && history.slug === slug && history.cv === cv && history.file === file;
  const label = slug ? "This game's version history" : cv || file ? 'Its version history' : 'Version history';
  return (
    <button
      type="button"
      className={`icon-button${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => (on ? history.hide() : cv ? history.showCv(cv) : file ? history.showFile(file) : history.show(slug))}
    >
      <HistoryIcon />
    </button>
  );
}

/** For an author who isn't a member of the panel, the same color every time. */
const AUTHOR_COLORS = ['#26a69a', '#9575cd', '#ffa726', '#4fc3f7', '#f06292', '#9ccc65'];
function strangerColor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AUTHOR_COLORS[hash % AUTHOR_COLORS.length];
}

/** The drawer itself, on the right of the page. */
export function HistoryPanel({ title, children }: { title: string; children: ReactNode }) {
  const history = useHistory();
  const { hide } = history;
  const narrow = useNarrow();
  useCloseRequest(hide, narrow);
  // On a phone the drawer covers the version it opens, so it closes once there's one to see.
  useEffect(() => {
    if (!narrow) return;
    window.addEventListener('hashchange', hide);
    return () => window.removeEventListener('hashchange', hide);
  }, [narrow, hide]);
  return (
    <aside className="history-drawer" aria-label="Version history">
      <header>
        <strong>{title}</strong>
        <button type="button" className="close" aria-label="Close the history" onClick={history.hide}>
          ✕
        </button>
      </header>
      {children}
      <label className="history-highlight">
        <input type="checkbox" checked={history.highlight} onChange={(event) => history.setHighlight(event.target.checked)} />
        Highlight changes
      </label>
    </aside>
  );
}

/** Versions under their months' headings, newest first. `children` draws one, as a list item. */
export function HistoryMonths<T extends { date: string }>({ entries, children }: { entries: T[]; children: (entry: T) => ReactNode }) {
  return byMonth(entries).map((group) => (
    <section key={group.month} className="history-month">
      <h3>{group.month}</h3>
      <ol className="history-entries">{group.entries.map(children)}</ol>
    </section>
  ));
}

interface Author {
  name: string;
  color: string;
}

/** What the drawer says about a version: when, what, and who. */
export function HistoryText({ date, current, message, authors }: { date: string; current: boolean; message?: string; authors: Author[] }) {
  return (
    <>
      <strong>{versionTime(date)}</strong>
      {current && <em>Current version</em>}
      {message && <span className="history-message">{message}</span>}
      {authors.map(({ name, color }) => (
        <span key={name} className="history-author">
          <span className="history-dot" style={{ background: color }} />
          {name}
        </span>
      ))}
    </>
  );
}

/** Which two versions a comparison shows, as buttons in its bar. */
export function CompareModes<Mode extends string>({ label, modes, value, onChange }: { label: string; modes: { value: Mode; label: string }[]; value: Mode; onChange: (mode: Mode) => void }) {
  return (
    <div className="preview-modes compare-modes" role="radiogroup" aria-label={label}>
      {modes.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={value === option.value ? 'on' : ''} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The site's drawer: the commits by month, each opening to what it changed. */
export function HistoryDrawer({ hash }: { hash: string }) {
  const ws = useWorkspace();
  const history = useHistory();
  const people = usePeople();
  const { slug, setEntries } = history;
  const [list, setList] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const titleOf = (game: string) => pageTitle(ws.textOf(pagePath(game)) ?? ws.branchText(pagePath(game))) ?? game;

  /** Which read is the newest, since a slower one for another game can still answer. */
  const reads = useRef(0);
  const read = useCallback(() => {
    const turn = ++reads.current;
    loadHistory(slug ?? undefined).then(
      (result) => {
        if (turn !== reads.current) return;
        setList(result);
        setEntries(result.entries);
        setError(null);
      },
      (failure: Error) => turn === reads.current && setError(failure.message),
    );
  }, [slug, setEntries]);
  useEffect(() => {
    setList(null);
    setError(null);
    read();
  }, [read]);
  useNews('site', read);

  const link = (sha: string, part: Part, label: string) => {
    const path = historyPath(sha, part);
    return (
      <a href={`#${path}`} aria-current={hash === path ? 'page' : undefined} className={hash === path ? 'active' : ''}>
        {label}
      </a>
    );
  };
  const olderUrl = list && `https://github.com/${REPO}/commits/${list.branch}${slug ? `/${pagePath(slug)}` : ''}`;

  return (
    <HistoryPanel title={slug ? `History of ${titleOf(slug)}` : 'Version history'}>
      {slug && (
        <button type="button" className="small ghost" onClick={() => history.show(null)}>
          Every change to the site
        </button>
      )}
      {error ? (
        <p className="error">{error}</p>
      ) : !list ? (
        <p className="hint">Loading…</p>
      ) : list.entries.length === 0 ? (
        <p className="hint">No commits yet.</p>
      ) : (
        <HistoryMonths entries={list.entries}>
          {(entry) => {
            const open = expanded === entry.sha;
            const current = hash.startsWith(`/history/${entry.sha}/`);
            const first = slug ? ({ kind: 'game', slug } as const) : firstPart(entry.touched);
            const body = <HistoryText date={entry.date} current={entry === list.entries[0]} message={entry.message.split('\n')[0]} authors={[{ name: entry.author, color: people.find((member) => member.displayName === entry.author)?.color ?? strangerColor(entry.author) }]} />;
            return (
              <li key={entry.sha} className={current ? 'current' : ''}>
                <div className="history-row">
                  {!slug && entry.touched ? (
                    <button type="button" className={`history-chevron${open ? ' open' : ''}`} aria-expanded={open} aria-label="What this version changed" onClick={() => setExpanded(open ? null : entry.sha)}>
                      ›
                    </button>
                  ) : (
                    <span className="history-chevron" />
                  )}
                  {first ? (
                    // Opens the version's first part, and lists the rest under it, like Docs' named versions.
                    <a className="history-entry" href={`#${historyPath(entry.sha, first)}`} title={entry.message} onClick={() => !slug && setExpanded(entry.sha)}>
                      {body}
                    </a>
                  ) : (
                    <div className="history-entry">{body}</div>
                  )}
                </div>
                {open && entry.touched && (
                  <ul className="history-parts">
                    {entry.touched.settings && <li>{link(entry.sha, { kind: 'settings' }, 'Site settings')}</li>}
                    {entry.touched.games.length > 0 && (
                      <li>
                        <span>Game posts</span>
                        <ul>
                          {entry.touched.games.map((game) => (
                            <li key={game}>{link(entry.sha, { kind: 'game', slug: game }, titleOf(game))}</li>
                          ))}
                        </ul>
                      </li>
                    )}
                    {entry.touched.code && <li>{link(entry.sha, { kind: 'code' }, 'Code')}</li>}
                  </ul>
                )}
              </li>
            );
          }}
        </HistoryMonths>
      )}
      {list?.more && olderUrl && (
        <p className="hint">
          Only the latest {list.entries.length} are listed.{' '}
          <a href={olderUrl} target="_blank" rel="noreferrer">
            Older ones are on GitHub
          </a>
          .
        </p>
      )}
    </HistoryPanel>
  );
}

const OMITTED: Record<NonNullable<VersionFile['omitted']>, string> = {
  lock: 'A lock file, written by the package manager, so its text is left out.',
  binary: 'Not a text file, so there is nothing to read here.',
  large: 'Too large to show here. GitHub has it.',
  many: 'Too many files changed to show them all here. GitHub has the rest.',
};
const STATUS: Record<VersionFile['status'], string> = { added: 'Added', modified: 'Edited', removed: 'Deleted', unchanged: 'Same' };

/** A file that changed and can't be shown here, and why. */
function OmittedFile({ file, commitUrl }: { file: VersionFile; commitUrl: string }) {
  const box = useRef<HTMLParagraphElement>(null);
  useListed([{ label: file.path, what: STATUS[file.status], go: () => showElement(box.current) }]);
  return (
    <p ref={box} className="hint">
      {OMITTED[file.omitted!]}{' '}
      <a href={commitUrl} target="_blank" rel="noreferrer">
        See it on GitHub
      </a>
    </p>
  );
}

/** Each file's diff, left to right, or why it has none. */
export function FileDiffs({ files, version, labels, commitUrl }: { files: VersionFile[]; version: Version; labels: [string, string]; commitUrl: string }) {
  if (files.length === 0) return <p className="hint">Nothing here.</p>;
  return (
    <>
      {files.map((file) => (
        <section key={file.path} data-file={file.path}>
          <h3>
            <small>{STATUS[file.status]}</small> <code>{file.path}</code>
          </h3>
          {file.omitted ? (
            <OmittedFile file={file} commitUrl={commitUrl} />
          ) : file.before !== null || file.after !== null ? (
            file.status === 'unchanged' ? (
              <p className="hint">The same on both sides.</p>
            ) : (
              <TextDiff path={file.path} before={file.before ?? ''} after={file.after ?? ''} isNew={file.before === null} />
            )
          ) : (
            <MediaPair
              path={file.path}
              before={{ url: version.base && file.status !== 'added' ? rawUrl(version.base, file.path) : null, label: labels[0] }}
              after={{ url: file.status !== 'removed' ? rawUrl(version.head, file.path) : null, label: labels[1] }}
            />
          )}
        </section>
      ))}
    </>
  );
}

/** Which side each line color stands for, in the colors of the columns' headings. */
export function DiffLegend({ labels }: { labels: [string, string] }) {
  return (
    <p className="diff-legend">
      <span className="gone">
        <span className="board-dot" />− {labels[0]}
      </span>
      <span className="new">
        <span className="board-dot" />+ {labels[1]}
      </span>
    </p>
  );
}

const MODES: { value: Against; label: string }[] = [
  { value: 'head', label: 'Compared with now' },
  { value: 'parent', label: "Only this commit's changes" },
];

const WIDTHS: { value: PreviewMode; label: string }[] = [
  { value: 'desktop', label: 'Desktop' },
  { value: 'phone', label: 'Phone' },
];

/** One commit's part (site settings, a game post, or the code), compared then and now, or before and after. */
export function HistoryComparePage({ sha, part }: { sha: string; part: Part }) {
  const ws = useWorkspace();
  const history = useHistory();
  const narrow = useNarrow();
  const [against, setAgainst] = useState<Against>('head');
  const [mode, setMode] = useState<PreviewMode>(narrow ? 'phone' : 'desktop');
  const [code, setCode] = useState(part.kind === 'code');
  const [version, setVersion] = useState<Version | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slug = part.kind === 'game' ? part.slug : undefined;

  useEffect(() => {
    setVersion(null);
    setError(null);
    loadVersion(sha, against, slug).then(setVersion, (failure: Error) => setError(failure.message));
  }, [sha, against, slug]);

  // "Now" is the site with every saved change, as the editor shows it. Code has none.
  const now = useMemo<Source>(() => ({ textOf: ws.textOf, urlOf: ws.urlOf }), [ws.textOf, ws.urlOf]);
  const sides = useMemo(() => {
    if (!version) return null;
    const left = versionSide(version, 'before', ws.branch);
    const right = against === 'head' && part.kind !== 'code' ? now : versionSide(version, 'after', ws.branch);
    return [left, right] as const;
  }, [version, against, part.kind, ws.branch, now]);

  const entry = history.entries.find((candidate) => candidate.sha === sha);
  const message = entry?.message.split('\n')[0] ?? `Commit ${sha.slice(0, 7)}`;
  const commitUrl = entry?.url ?? `https://github.com/${REPO}/commit/${sha}`;
  const files = version ? filesOf(version, part) : [];
  const saved = ws.changes.filter((change) => inPart(change.path, part)).length;
  const labels: [string, string] =
    against === 'head'
      ? [entry ? `Then, ${ago(entry.date)}` : 'Then', part.kind !== 'code' && saved ? 'Now, with saved changes' : 'Now']
      : ['Before this commit', 'After this commit'];
  const title = part.kind === 'game' ? (pageTitle(ws.textOf(pagePath(part.slug)) ?? ws.branchText(pagePath(part.slug))) ?? part.slug) : part.kind === 'settings' ? 'Site settings' : 'Code';
  const settingsPaths = files.map((file) => file.path).filter(isSettingsView);
  const otherSettings = files.filter((file) => !isSettingsView(file.path));

  let main: ReactNode = null;
  if (error) main = <p className="error">{error}</p>;
  else if (!version || !sides) main = <p className="hint compare-loading">Loading…</p>;
  else if (part.kind === 'game') {
    main = (
      <GameCompare
        slug={part.slug}
        mode={mode}
        before={sides[0]}
        after={sides[1]}
        replaced={[
          ...files.filter((file) => file.before === null && file.after === null && file.status !== 'unchanged').map((file) => file.path),
          ...(against === 'head' ? ws.changes.filter((change) => change.kind === 'file' && inPart(change.path, part)).map((change) => change.path) : []),
        ]}
        labels={labels}
        highlight={history.highlight}
        missing={against === 'head' ? ['This commit deleted the game.', 'The game has been deleted since.'] : ["The game didn't exist before this commit.", 'This commit deleted the game.']}
      />
    );
  } else if (part.kind === 'settings') {
    main = (
      <>
        {settingsPaths.length > 0 && (
          <>
            <p className="compare-hint">Both copies are the site's code as it is today, with the settings of each side. A layout that changed since shows today's layout.</p>
            <SettingsCompare paths={settingsPaths} before={sides[0]} after={sides[1]} labels={labels} highlight={history.highlight} />
          </>
        )}
        {otherSettings.length > 0 && (
          <div className="compare-files">
            <FileDiffs files={otherSettings} version={version} labels={labels} commitUrl={commitUrl} />
          </div>
        )}
      </>
    );
  } else {
    main = (
      <div className="compare-files">
        <DiffLegend labels={labels} />
        <FileDiffs files={files} version={version} labels={labels} commitUrl={commitUrl} />
      </div>
    );
  }

  return (
    <Comparison>
      <header className="compare-bar">
        <strong className="compare-title" title={message}>
          {title}
          <small> in “{message}”</small>
        </strong>
        <span className="compare-spacer" />
        <CompareModes label="Compare" modes={MODES} value={against} onChange={setAgainst} />
        {part.kind === 'game' && (
          <CompareModes label="Page width" modes={WIDTHS} value={mode} onChange={setMode} />
        )}
        <ChangeListButton />
        {part.kind !== 'code' && (
          <button type="button" className={`small ${code ? 'on' : ''}`} aria-pressed={code} onClick={() => setCode(!code)}>
            Code
          </button>
        )}
        <a className="bar-link" href={commitUrl} target="_blank" rel="noreferrer">
          On GitHub ↗
        </a>
      </header>
      {version && sides && part.kind !== 'code' && <RestoreBar files={files} source={sides[0]} label={labels[0]} />}
      <div className="compare-body">
        <ChangeList />
        {code && part.kind !== 'code' && version && (
          <CodeDrawer onClose={() => setCode(false)}>
            <DiffLegend labels={labels} />
            <FileDiffs files={files} version={version} labels={labels} commitUrl={commitUrl} />
          </CodeDrawer>
        )}
        <div className="compare-main">{main}</div>
      </div>
    </Comparison>
  );
}

/**
 * Restore this version: saves the left column's text files as changes, so they go through
 * review and publishing like any edit. Pictures and clips aren't restored (they'd need
 * uploading again), and neither is a file this person's role can't change.
 */
function RestoreBar({ files, source, label }: { files: VersionFile[]; source: Source; label: string }) {
  const ws = useWorkspace();
  const { role } = useAuth();
  const [confirmDialog, confirm] = useConfirm();
  const [state, setState] = useState<'idle' | 'saving' | 'done' | string>('idle');
  const text = files.filter((file) => file.before !== null || file.after !== null);
  const restorable = text.filter((file) => {
    const then = source.textOf(file.path);
    return then !== undefined && ws.textOf(file.path) !== undefined && then !== ws.textOf(file.path) && atLeast(role, roleFor(file.path));
  });
  const pictures = files.length - text.length;
  const isLocked = useClaudeWorksOn(files.flatMap(({ path }) => gameOf(path) ?? []).map((game) => ({ game })));

  const restore = async () => {
    const replaced = restorable.filter((file) => ws.changeOf(file.path)).length;
    const yes = await confirm({
      title: 'Restore this version?',
      body: (
        <p>
          {restorable.map((file) => file.path).join(', ')} {restorable.length === 1 ? 'goes' : 'go'} back to the “{label}” side. It's saved as a change, so it still goes through review and publishing.
          {replaced > 0 && ' The changes already saved to these files are replaced.'}
          {pictures > 0 && " Pictures and clips aren't restored."}
        </p>
      ),
      action: 'Restore',
    });
    if (!yes) return;
    setState('saving');
    try {
      for (const file of restorable) await ws.saveText(file.path, source.textOf(file.path)!);
      setState('done');
    } catch (failure) {
      setState((failure as Error).message);
    }
  };

  return (
    <div className="history-restore">
      {confirmDialog}
      {restorable.length > 0 ? (
        <button type="button" className="small" disabled={state === 'saving' || isLocked} title={isLocked ? "Claude is writing in this game. You can restore it once it's done." : undefined} onClick={restore}>
          {state === 'saving' ? 'Restoring…' : 'Restore this version'}
        </button>
      ) : (
        state !== 'done' && <small className="hint">{text.length ? 'Nothing to restore: the left side is how it is now.' : "Pictures and clips can't be restored from here."}</small>
      )}
      {state === 'done' && (
        <small className="success">
          Restored as a saved change. <a href="#/changes">See the changes</a>
        </small>
      )}
      {state !== 'idle' && state !== 'saving' && state !== 'done' && <small className="error">{state}</small>}
    </div>
  );
}
