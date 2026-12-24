/**
 * What Claude did for a request, one line per action, with what it touched along the way and the
 * buttons that take it back or let it stay. The history page has every request there was.
 */
import { useCallback, useEffect, useState } from 'react';
import { keep, loadHistory, useRequests } from '../claude.ts';
import { CLAUDE_HISTORY, claudeFor, claudePath, countActions, detailsOf, isAnswered, isRevertible, isUndecided, itemPath, namesInRow, verbOf, type Action, type ClaudeRequest } from '../content/claude.ts';
import { atLeast } from '../content/paths.ts';
import { ago } from '../content/time.ts';
import { useAuth } from '../auth.tsx';
import { useNews } from '../news.ts';
import { useRevert } from '../useRevert.tsx';
import { useWho } from '../useWho.ts';
import { useClaudeWorksOn, useShown } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { OutcomeTag } from './ClaudeAnswer.tsx';

const KIND_LABEL: Record<Action['kind'], string> = { cv: 'CV', layout: 'Layout', post: 'Game' };

/** What a detail was and is, for the actions that change one. */
function Details({ action }: { action: Action }) {
  if (action.isText) return null;
  const [before, after] = [detailsOf(action.before), detailsOf(action.after)];
  if (action.action === 'create') {
    const from = (action.after as { copy_of?: string } | null)?.copy_of;
    return from ? <small>A copy of "{from}"</small> : null;
  }
  return after.map(({ label, value }, index) => (
    <small key={label}>
      {label}: <del>{before[index]?.value}</del> → <ins>{value}</ins>
    </small>
  ));
}

function Line({ action, request, busy, revert, onKeep }: { action: Action; request: ClaudeRequest; busy: boolean; revert: () => void; onKeep: () => void }) {
  const { me, nameOf } = useWho();
  const by = (id: string | null) => (id === null ? '' : ` by ${id === me ? 'you' : nameOf(id)}`);
  const state = action.revertedAt
    ? `Reverted${by(action.revertedBy)}, ${ago(action.revertedAt)}`
    : action.isGone
      ? 'Deleted for good since'
      : isUndecided(action)
        ? null
        : action.settledAt
          ? 'Kept'
          : 'Waiting in its card';
  return (
    <li className={action.revertedAt ? 'reverted' : undefined}>
      <span className={`claude-verb ${action.action}`}>{verbOf(action)}</span>
      <span className="claude-what">
        <span>
          {KIND_LABEL[action.kind]} {action.isGone ? <strong>{action.name}</strong> : <a href={`#${itemPath(action)}`}>{action.name}</a>}
        </span>
        <Details action={action} />
        {action.affects.length > 0 && (
          <small>
            Used by {action.affects.length} {action.affects.length === 1 ? 'CV' : 'CVs'}: {namesInRow(action.affects)}
          </small>
        )}
        <small title={new Date(action.madeAt).toLocaleString()}>
          {ago(action.madeAt)}
          {state && `. ${state}`}
        </small>
      </span>
      <span className="claude-line-end">
        {action.isText && !action.isGone && (
          <a className="button small" href={`#${claudePath(request.id)}?${action.item}`} title="Only what Claude changed, before and after">
            See it
          </a>
        )}
        {isUndecided(action) && (
          <button type="button" className="small" disabled={busy} title="It stays as Claude left it, and doesn't wait here anymore" onClick={onKeep}>
            Keep
          </button>
        )}
        {isRevertible(action) && (
          <button type="button" className="small" disabled={busy} onClick={revert}>
            Revert
          </button>
        )}
      </span>
    </li>
  );
}

/** Everything done for one request. While Claude is still at it, there's nothing to decide yet. */
export function ActionList({ request }: { request: ClaudeRequest }) {
  const { role } = useAuth();
  const { dialog, busy, error, revert } = useRevert();
  const [keeping, setKeeping] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const isWorking = useClaudeWorksOn([request.game ? { game: request.game } : { documentId: request.documentId ?? '' }, ...request.done.map((action) => (action.kind === 'post' ? { game: action.item } : { documentId: action.item }))]);
  if (!request.done.length) return null;
  const undecided = request.done.filter(isUndecided);
  const left = request.done.filter(isRevertible);
  const isBusy = busy || keeping.busy || isWorking;
  const stay = (actions: Action[]) => {
    setKeeping({ busy: true });
    void keep(actions).then(() => setKeeping({ busy: false }), (failure: Error) => setKeeping({ busy: false, error: failure.message }));
  };
  return (
    <div className="claude-done">
      {dialog}
      <ul>
        {request.done.map((action) => (
          <Line key={action.id} action={action} request={request} busy={isBusy} revert={() => void revert([action])} onKeep={() => stay([action])} />
        ))}
      </ul>
      {(left.length > 1 || undecided.length > 1) && atLeast(role, 'editor') && (
        <div className="row claude-done-all">
          {undecided.length > 1 && (
            <button type="button" className="small" disabled={isBusy} title="Everything here without a card of its own stays as Claude left it" onClick={() => stay(undecided)}>
              Keep all {undecided.length}
            </button>
          )}
          {left.length > 1 && (
            <button type="button" className="small" disabled={isBusy} title="Takes back everything Claude did for this request" onClick={() => void revert(left)}>
              {busy ? 'Reverting…' : 'Revert everything'}
            </button>
          )}
        </div>
      )}
      {isWorking && <p className="hint">Claude is still working. You can revert once it's done, or after you press Stop.</p>}
      {(error ?? keeping.error) && <p className="error">{error ?? keeping.error}</p>}
    </div>
  );
}

/** A request with what was done for it, folded until it's opened unless something waits for a decision. */
export function RequestCard({ request, isOpen }: { request: ClaudeRequest; isOpen: boolean }) {
  const { nameOf } = useWho();
  const undecided = request.done.filter(isUndecided).length;
  return (
    <details className="claude-request" open={isOpen}>
      <summary>
        <ClaudeIcon />
        <span className="claude-request-title">
          <strong>{request.instructions}</strong>
          <small title={new Date(request.askedAt).toLocaleString()}>
            {nameOf(claudeFor(request.askedBy))}, {ago(request.askedAt)}. {countActions(request.done.length)}
            {undecided > 0 && `, ${undecided} to decide`}
          </small>
        </span>
        {isAnswered(request) && request.outcome && request.outcome !== 'done' && <OutcomeTag outcome={request.outcome} />}
      </summary>
      {isAnswered(request) && request.summary && <p className="claude-words">{request.summary}</p>}
      <ActionList request={request} />
    </details>
  );
}

/** On the Changes page: what has no card there and nobody decided about, unless an answer above has it already. */
export function ClaudeUndecided() {
  const requests = useRequests();
  const { shown } = useShown(null);
  const answered = new Set(shown.filter(({ request, standing }) => standing !== 'working' && (standing !== 'waiting' || isAnswered(request))).map(({ request }) => request.id));
  const left = requests.filter((request) => !answered.has(request.id) && request.done.some(isUndecided));
  if (!left.length) return null;
  return (
    <section className="claude-undecided" aria-label="Done by Claude, to decide">
      <h2>Done by Claude, for you to keep or revert</h2>
      {left.map((request) => (
        <RequestCard key={request.id} request={request} isOpen />
      ))}
    </section>
  );
}

const PAGE = 30;

export function ClaudeHistoryPage() {
  const [requests, setRequests] = useState<ClaudeRequest[] | null>(null);
  const [isMore, setIsMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(async (many: number) => {
    try {
      const next = await loadHistory(null, many);
      setRequests(next);
      setIsMore(next.length === many);
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);
  useEffect(() => void read(PAGE), [read]);
  // As many as are open, so nothing someone is looking at goes away.
  useNews('claude', () => void read(Math.max(PAGE, requests?.length ?? 0)));
  const more = async () => {
    try {
      const next = await loadHistory(requests!.at(-1)!.askedAt, PAGE);
      setRequests([...requests!, ...next]);
      setIsMore(next.length === PAGE);
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  return (
    <div className="page claude-history">
      <div className="page-head">
        <h1>Claude's history</h1>
        <p>Everything Claude did, the newest request first. Each thing can be reverted, also after it was approved. Claude can't change or clear this list.</p>
        <a className="button small" href="#/changes">
          Back to Changes
        </a>
      </div>
      {error && <p className="error">{error}</p>}
      {!requests && !error && <p className="hint">Loading…</p>}
      {requests?.length === 0 && <p className="empty">Claude hasn't changed anything yet.</p>}
      {requests?.map((request, index) => <RequestCard key={request.id} request={request} isOpen={index === 0 || request.done.some(isUndecided)} />)}
      {isMore && (
        <button type="button" onClick={() => void more()}>
          Show older ones
        </button>
      )}
    </div>
  );
}

export const HistoryLink = () => (
  <a className="button small" href={`#${CLAUDE_HISTORY}`} title="Everything Claude did, with a way to revert it">
    Claude's history
  </a>
);
