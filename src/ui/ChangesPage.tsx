/**
 * Everything saved and not committed yet, and the button that sends it all to the draft
 * branch as one commit. The draft is where the site gets built and checked. Nothing here
 * touches main or the live site.
 */
import { useCallback, useEffect, useState } from 'react';
import { ApiError, commitChanges, draftStatus, type CommitResult, type Status } from '../api.ts';
import { splitBody, splitMdx } from '../content/mdx.ts';
import { gameOf, GAME_PAGE } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';

const KIND: Record<string, string> = { text: 'Edited', file: 'Uploaded', delete: 'Deleted' };

export function ChangesPage() {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [error, setError] = useState<{ message: string; files?: string[] } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);

  const refreshStatus = useCallback(() => {
    draftStatus().then(setStatus, () => setStatus(null));
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  // While the draft's checks run, look again every so often.
  useEffect(() => {
    if (status?.checks !== 'pending') return;
    const timer = setInterval(refreshStatus, 15000);
    return () => clearInterval(timer);
  }, [status?.checks, refreshStatus]);

  const commit = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const next = await commitChanges();
      setResult(next);
      await ws.reload();
      refreshStatus();
    } catch (failure) {
      const details = failure instanceof ApiError ? (failure.details as { files?: string[] } | undefined) : undefined;
      setError({ message: (failure as Error).message, files: details?.files });
    } finally {
      setBusy(false);
    }
  };

  const sorted = [...ws.changes].sort((a, b) => a.path.localeCompare(b.path));

  // Pages whose tags would stop the site from building. The commit waits until they're
  // fixed, rather than sending a draft that's sure to fail its checks.
  const broken = sorted.flatMap((change) => {
    if (change.kind !== 'text' || !GAME_PAGE.test(change.path)) return [];
    const errors = ws.checkWriteUp(splitBody(splitMdx(change.content ?? '').body).text).filter((problem) => problem.severity === 'error');
    return errors.length ? [{ path: change.path, slug: gameOf(change.path)!, count: errors.length }] : [];
  });

  return (
    <div className="page">
      <div className="page-head">
        <h1>Changes</h1>
        <p>Saved edits wait here. Commit sends all of them to the draft branch at once.</p>
      </div>

      <section className="panel">
        <h2>Saved, not committed ({sorted.length})</h2>
        {sorted.length === 0 ? (
          <p className="hint">Nothing waiting.</p>
        ) : (
          <ul className="plain-list">
            {sorted.map((change) => (
              <li key={change.path}>
                <span>
                  <strong>{KIND[change.kind]}</strong> {change.path}
                  {gameOf(change.path) && <small> · {gameOf(change.path)}</small>}
                  <small> · {new Date(change.updatedAt).toLocaleString()}</small>
                </span>
                <button type="button" className="danger" onClick={() => window.confirm(`Throw away the saved change to ${change.path}?`) && ws.discard(change)}>
                  Discard
                </button>
              </li>
            ))}
          </ul>
        )}
        {broken.length > 0 && (
          <div className="error">
            <p>Fix these pages first. Their tags would stop the site from building:</p>
            <ul>
              {broken.map((page) => (
                <li key={page.path}>
                  <a href={`#/games/${page.slug}`}>{page.slug}</a>: {page.count} problem{page.count === 1 ? '' : 's'}
                </li>
              ))}
            </ul>
          </div>
        )}
        <button type="button" className="primary" disabled={busy || sorted.length === 0 || broken.length > 0} onClick={commit}>
          {busy ? 'Committing…' : 'Commit to draft'}
        </button>
        {error && (
          <div className="error">
            <p>{error.message}</p>
            {error.files && (
              <ul>
                {error.files.map((file) => (
                  <li key={file}>{file}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {result?.commit && (
          <p className="success">
            Committed {result.files.length} file{result.files.length === 1 ? '' : 's'}: “{result.message?.split('\n')[0]}”.
            {result.skipped.length > 0 && ` Skipped, not allowed: ${result.skipped.join(', ')}.`}
          </p>
        )}
      </section>

      <section className="panel">
        <h2>The draft</h2>
        {!status ? (
          <p className="hint">Loading…</p>
        ) : !status.draft ? (
          <p className="hint">There's no draft branch yet. The first commit creates it.</p>
        ) : (
          <>
            <p>
              Checks on the latest commit:{' '}
              <strong className={`checks ${status.checks}`}>
                {status.checks === 'success' ? 'the site builds' : status.checks === 'failure' ? 'the build failed' : status.checks === 'pending' ? 'running…' : 'not run yet'}
              </strong>
              {status.checksUrl && (
                <>
                  {' '}
                  <a href={status.checksUrl} target="_blank" rel="noreferrer">
                    see the log
                  </a>
                </>
              )}
            </p>
            <p className="hint">
              {status.files.length} file{status.files.length === 1 ? '' : 's'} differ from main. To look at the site with them, run <code>git checkout draft</code>, <code>git pull</code> and <code>npm run dev</code> in the portfolio.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
