/**
 * Everything saved and not committed yet, what each change does (a diff, a click away),
 * and the button that sends the chosen ones to the draft branch as one commit. The draft
 * is where the site gets built and checked. Nothing here touches main or the live site.
 *
 * Editors and Moderators mark their changes ready for review, and an Admin or the Owner
 * commits them (review.ts). For them, what's ready or their own starts ticked.
 *
 * Changes are chosen by group (groups.ts): a game's files go together, and a new or
 * deleted game goes with the game list, so a commit of only some changes still builds.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, commitChanges, draftStatus, loadMembers, type Change, type CommitResult, type Member, type Status } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { groupChanges, listDifference, withRequired, type Group } from '../content/groups.ts';
import type { Role } from '../content/paths.ts';
import { canCommit, canMark, isReady, reviewed } from '../content/review.ts';
import { hasOtherMarkup, LINE_BREAK_FIELDS, pageTitle, readFields, splitBody, splitMdx } from '../content/mdx.ts';
import { gameOf, GAME_PAGE, GAMES_DIR, ORDER_PATH, pagePath } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useConfirm } from './Confirm.tsx';
import { DiffView } from './DiffView.tsx';

const KIND: Record<string, string> = { text: 'Edited', file: 'Uploaded', delete: 'Deleted' };

/** The name a member goes by: their display name, else their email's local part. */
const nameOf = (member: Member | undefined) => member?.displayName.trim() || member?.email?.split('@')[0] || 'someone';

export function ChangesPage() {
  const ws = useWorkspace();
  const { role } = useAuth();
  const committer = canCommit(role);
  const [members, setMembers] = useState<Member[]>([]);
  const [marking, setMarking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [error, setError] = useState<{ message: string; files?: string[] } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [confirmDialog, confirm] = useConfirm();
  /** Groups ticked or unticked by hand. The rest start ticked when they're reviewed. */
  const [picked, setPicked] = useState<Map<string, boolean>>(new Map());
  const [openPath, setOpenPath] = useState<string | null>(null);

  const refreshStatus = useCallback(() => {
    draftStatus().then(setStatus, () => setStatus(null));
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    loadMembers().then(setMembers, () => setMembers([]));
  }, []);
  const roles = useMemo(() => new Map(members.map((member): [string, Role] => [member.userId, member.role])), [members]);
  const byId = useMemo(() => new Map(members.map((member) => [member.userId, member])), [members]);

  // While the draft's checks run, look again every so often.
  useEffect(() => {
    if (status?.checks !== 'pending') return;
    const timer = setInterval(refreshStatus, 15000);
    return () => clearInterval(timer);
  }, [status?.checks, refreshStatus]);

  const groups = useMemo(() => groupChanges(ws.changes, (slug) => pageTitle(ws.textOf(pagePath(slug)) ?? ws.branchText(pagePath(slug))) ?? slug), [ws]);
  const listChanges = listDifference(ws.branchText(ORDER_PATH), ws.textOf(ORDER_PATH));
  const chosen = new Set(groups.filter((group) => picked.get(group.id) ?? reviewed(group.changes, roles)).map((group) => group.id));
  const { ids, forced } = withRequired(chosen, groups, listChanges);
  const committing = groups.filter((group) => ids.has(group.id)).flatMap((group) => group.changes);

  // Pages whose tags would stop the site from building. The commit waits until they're
  // fixed, rather than sending a draft that's sure to fail its checks.
  const broken = committing.flatMap((change) => {
    if (change.kind !== 'text' || !GAME_PAGE.test(change.path)) return [];
    const page = splitMdx(change.content ?? '');
    const errors = ws.checkWriteUp(splitBody(page.body).text).filter((problem) => problem.severity === 'error');
    const fields = readFields(page.frontmatter);
    const markup = LINE_BREAK_FIELDS.filter((field) => hasOtherMarkup(fields[field])).length;
    const count = errors.length + markup;
    return count ? [{ path: change.path, slug: gameOf(change.path)!, count }] : [];
  });

  const toggle = (id: string) => setPicked((current) => new Map(current).set(id, !ids.has(id)));

  const mark = async (group: Group, ready: boolean) => {
    setMarking(group.id);
    setError(null);
    try {
      await ws.markReady(group.changes.map((change) => change.path), ready);
    } catch (failure) {
      setError({ message: (failure as Error).message });
    } finally {
      setMarking(null);
    }
  };

  /** Whether a group is marked ready, and by whom, or what it still waits for. */
  const reviewNote = (group: Group) => {
    if (isReady(group.changes)) {
      const by = [...new Set(group.changes.map((change) => change.readyBy))].map((id) => (id ? nameOf(byId.get(id)) : 'someone'));
      return <small className="ready-note ready">Ready for review, marked by {by.join(', ')}</small>;
    }
    if (group.changes.some((change) => change.readyAt !== null)) return <small className="ready-note">Changed since it was marked ready</small>;
    if (committer && !reviewed(group.changes, roles)) return <small className="ready-note">Not marked ready yet</small>;
    return null;
  };

  const commit = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const all = committing.length === ws.changes.length;
      const next = await commitChanges(all ? undefined : committing.map((change) => change.path));
      setResult(next);
      setPicked(new Map());
      await ws.reload();
      refreshStatus();
    } catch (failure) {
      const details = failure instanceof ApiError ? (failure.details as { files?: string[] } | undefined) : undefined;
      setError({ message: (failure as Error).message, files: details?.files });
    } finally {
      setBusy(false);
    }
  };

  const discard = async (change: Change) => {
    const yes = await confirm({ title: 'Discard this change?', body: <p>The saved change to <code>{change.path}</code> is thrown away, and the file goes back to how the draft branch has it. This can't be undone.</p>, action: 'Discard' });
    if (yes) ws.discard(change);
  };

  return (
    <div className="page">
      {confirmDialog}
      <div className="page-head">
        <h1>Changes</h1>
        {committer ? (
          <p>Saved edits wait here. Click one to see what it changes. Commit sends the ticked ones to the draft branch as one commit. What's ready for review, or saved by an Admin, starts ticked.</p>
        ) : (
          <p>Saved edits wait here. Click one to see what it changes. When a game is done, mark it ready for review, and an Admin will commit it to the draft branch.</p>
        )}
      </div>

      <section className="panel">
        <h2>Saved, not committed ({ws.changes.length})</h2>
        {groups.length === 0 ? (
          <p className="hint">Nothing waiting.</p>
        ) : (
          groups.map((group) => (
            <div key={group.id} className="change-group">
              <div className="change-group-head">
                {committer ? (
                  <label>
                    <input type="checkbox" checked={ids.has(group.id)} disabled={forced.has(group.id)} onChange={() => toggle(group.id)} />
                    <strong>{group.label}</strong>
                  </label>
                ) : (
                  <strong>{group.label}</strong>
                )}
                {reviewNote(group)}
                {committer && forced.has(group.id) && <small className="warning">{forced.get(group.id)}</small>}
                {!committer && canMark(group.changes, role) && (
                  <button type="button" className={isReady(group.changes) ? undefined : 'primary'} disabled={marking !== null} onClick={() => mark(group, !isReady(group.changes))}>
                    {marking === group.id ? 'Saving…' : isReady(group.changes) ? 'Not ready yet' : 'Ready for review'}
                  </button>
                )}
              </div>
              <ul className="change-list">
                {group.changes.map((change) => (
                  <li key={change.path}>
                    <div className="change-row">
                      <button type="button" className="change-open" aria-expanded={openPath === change.path} onClick={() => setOpenPath(openPath === change.path ? null : change.path)}>
                        <span className="chevron">{openPath === change.path ? '▾' : '▸'}</span>
                        <strong>{KIND[change.kind]}</strong> <code>{change.path.startsWith(`${GAMES_DIR}/`) ? change.path.slice(GAMES_DIR.length + 1) : change.path}</code>
                        <small> · {new Date(change.updatedAt).toLocaleString()}</small>
                      </button>
                      <button type="button" className="danger" onClick={() => discard(change)}>
                        Discard
                      </button>
                    </div>
                    {openPath === change.path && <DiffView change={change} />}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
        {committer && broken.length > 0 && (
          <div className="error">
            <p>Fix these pages first. Their tags, or HTML in their title or descriptions, would stop the site from building:</p>
            <ul>
              {broken.map((page) => (
                <li key={page.path}>
                  <a href={`#/games/${page.slug}`}>{page.slug}</a>: {page.count} problem{page.count === 1 ? '' : 's'}
                </li>
              ))}
            </ul>
          </div>
        )}
        {committer && (
          <button type="button" className="primary" disabled={busy || committing.length === 0 || broken.length > 0} onClick={commit}>
            {busy ? 'Committing…' : committing.length === ws.changes.length ? `Commit all ${committing.length} to draft` : `Commit ${committing.length} of ${ws.changes.length} to draft`}
          </button>
        )}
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
            {result.skipped.length > 0 && ` Skipped, not allowed: ${result.skipped.join(', ')}.`} The draft builds it in about a minute: until then its check shows as running, and the panel's tags and write-up styles are the previous ones.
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
