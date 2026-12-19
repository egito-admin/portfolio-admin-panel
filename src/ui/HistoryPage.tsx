/**
 * Every commit that changed a game, or with no game the whole site's games and settings,
 * newest first, like a document's version history. Each one opens to show what it
 * changed, and a text file can go back to how that commit left it. A restore is a saved
 * change like any edit, so it goes through review and commit too.
 *
 * Saves between commits replace each other (one saved change per file), so history goes
 * commit by commit.
 */
import { useEffect, useState } from 'react';
import { loadHistory, loadVersion, type History, type HistoryEntry, type Version, type VersionFile } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { REPO } from '../config.ts';
import { pageTitle } from '../content/mdx.ts';
import { atLeast, GAMES_DIR, gameOf, pagePath, roleFor } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';
import { MediaPair, TextDiff } from './DiffView.tsx';

const STATUS: Record<VersionFile['status'], string> = { added: 'Added', modified: 'Edited', removed: 'Deleted' };
const raw = (sha: string, path: string) => `https://raw.githubusercontent.com/${REPO}/${sha}/${path}`;
const shortPath = (path: string) => (path.startsWith(`${GAMES_DIR}/`) ? path.slice(GAMES_DIR.length + 1) : path);

export function HistoryPage({ slug }: { slug?: string }) {
  const ws = useWorkspace();
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setHistory(null);
    setError(null);
    loadHistory(slug).then(setHistory, (failure: Error) => setError(failure.message));
  }, [slug]);

  const title = slug ? (pageTitle(ws.textOf(pagePath(slug)) ?? '') ?? slug) : null;
  const olderUrl = history && `https://github.com/${REPO}/commits/${history.branch}${slug ? `/${pagePath(slug)}` : ''}`;

  return (
    <div className="page">
      <div className="page-head">
        <h1>{title ? `History of ${title}` : 'Site history'}</h1>
        <p>
          Every commit that changed {title ? 'this game' : 'a game or the site settings'}, newest first. Click one to see what it changed. Restoring a version saves it as a change, which
          gets committed like any other edit.
        </p>
        {slug && <a href={`#/games/${slug}`}>Back to the editor</a>}
      </div>

      <section className="panel">
        {error ? (
          <p className="error">{error}</p>
        ) : !history ? (
          <p className="hint">Loading…</p>
        ) : history.entries.length === 0 ? (
          <p className="hint">No commits yet.</p>
        ) : (
          <ul className="history-list">
            {history.entries.map((entry) => (
              <li key={entry.sha}>
                <button type="button" className="change-open" aria-expanded={open === entry.sha} onClick={() => setOpen(open === entry.sha ? null : entry.sha)}>
                  <span className="chevron">{open === entry.sha ? '▾' : '▸'}</span>
                  <strong>{entry.message.split('\n')[0]}</strong>
                  <small>
                    {' '}
                    · {entry.author} · {new Date(entry.date).toLocaleString()}
                  </small>
                </button>
                {open === entry.sha && <VersionView entry={entry} slug={slug} />}
              </li>
            ))}
          </ul>
        )}
        {history?.more && olderUrl && (
          <p className="hint">
            Only the latest {history.entries.length} are listed.{' '}
            <a href={olderUrl} target="_blank" rel="noreferrer">
              Older ones are on GitHub
            </a>
            .
          </p>
        )}
      </section>
    </div>
  );
}

/** What one commit changed, file by file, read when it's opened. */
function VersionView({ entry, slug }: { entry: HistoryEntry; slug?: string }) {
  const [version, setVersion] = useState<Version | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadVersion(entry.sha, slug).then(setVersion, (failure: Error) => setError(failure.message));
  }, [entry.sha, slug]);

  if (error) return <p className="error">{error}</p>;
  if (!version) return <p className="hint">Loading…</p>;
  return (
    <div className="version">
      {version.files.length === 0 && <p className="hint">This commit changed none of the files the panel edits.</p>}
      {version.files.map((file) => (
        <div key={file.path} className="version-file">
          <p>
            <strong>{STATUS[file.status]}</strong> <code>{shortPath(file.path)}</code>
          </p>
          {file.after !== null || file.before !== null ? (
            <>
              <TextDiff before={file.before ?? ''} after={file.after ?? ''} isNew={file.status === 'added'} />
              <RestoreButton file={file} entry={entry} />
            </>
          ) : (
            <MediaPair
              path={file.path}
              before={{ url: version.parent && file.status !== 'added' ? raw(version.parent, file.path) : null, label: 'Before' }}
              after={{ url: file.status !== 'removed' ? raw(version.sha, file.path) : null, label: file.status === 'removed' ? 'Deleted' : 'After' }}
            />
          )}
        </div>
      ))}
      <a href={entry.url} target="_blank" rel="noreferrer">
        See this commit on GitHub
      </a>
    </div>
  );
}

/**
 * Saves a text file as this commit left it. Only for files that still exist (a deleted
 * game comes back through the Games page instead) and that the role may change.
 */
function RestoreButton({ file, entry }: { file: VersionFile; entry: HistoryEntry }) {
  const ws = useWorkspace();
  const { role } = useAuth();
  const [confirmDialog, confirm] = useConfirm();
  const [state, setState] = useState<'idle' | 'saving' | 'done' | string>('idle');
  const current = ws.textOf(file.path);
  if (file.after === null || current === undefined || !atLeast(role, roleFor(file.path))) return null;

  const game = gameOf(file.path);
  const restore = async () => {
    const pending = ws.changeOf(file.path);
    const yes = await confirm({
      title: 'Restore this version?',
      body: (
        <p>
          <code>{shortPath(file.path)}</code> goes back to how “{entry.message.split('\n')[0]}” left it. It's saved as a change, so it still has to be committed.
          {pending && ' The change already saved to this file is replaced.'}
        </p>
      ),
      action: 'Restore',
    });
    if (!yes) return;
    setState('saving');
    try {
      await ws.saveText(file.path, file.after!);
      setState('done');
    } catch (failure) {
      setState((failure as Error).message);
    }
  };

  return (
    <div className="restore">
      {confirmDialog}
      {current === file.after ? (
        <small className="hint">This is how the file is now.</small>
      ) : (
        <button type="button" disabled={state === 'saving'} onClick={restore}>
          {state === 'saving' ? 'Restoring…' : 'Restore this version'}
        </button>
      )}
      {state === 'done' && (
        <small className="success">
          Restored as a saved change. {game ? <a href={`#/games/${game}`}>Open the editor</a> : <a href="#/changes">See the changes</a>}
        </small>
      )}
      {state !== 'idle' && state !== 'saving' && state !== 'done' && <small className="error">{state}</small>}
    </div>
  );
}
