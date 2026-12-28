/**
 * What Claude did for a request, one line per action, with what it touched along the way and the
 * buttons that take it back. The history page has every request there was.
 */
import { useCallback, useEffect, useState } from 'react';
import { loadHistory } from '../claude.ts';
import { CLAUDE_HISTORY, claudeFor, claudePath, countDone, detailsOf, isAnswered, isCompared, isRevertible, itemPath, kindName, namesInRow, subjectOf, textKey, verbOf, type Action, type ClaudeRequest, type Proposed } from '../content/claude.ts';
import { cardPath, contextPath } from '../content/cardRoute.ts';
import { cardOf } from '../content/claudeCards.ts';
import { contextCard } from '../content/groups.ts';
import { atLeast } from '../content/paths.ts';
import { ago } from '../content/time.ts';
import { useAuth } from '../auth.tsx';
import { useNews } from '../news.ts';
import { useRevert } from '../useRevert.tsx';
import { useWho } from '../useWho.ts';
import { useClaudeWorksOn } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { OutcomeTag } from './ClaudeAnswer.tsx';

/** Whether it's still on the board. */
const isWaiting = ({ settledAt, revertedAt, isGone }: Action) => settledAt === null && revertedAt === null && !isGone;

/** What an action changed besides a text, and what else that reaches. */
export const Details = ({ action }: { action: Action }) => (
  <>
    <Changed action={action} />
    {action.affects.length > 0 && (
      <small>
        Used by {action.affects.length}: {namesInRow(action.affects)}
      </small>
    )}
  </>
);

/** An answer to a job's form, or a message for it, as Claude wrote it. */
const Written = ({ before, after }: { before: unknown; after: unknown }) => (
  <>
    {typeof after === 'string' && <p className="claude-words">{after || '(nothing)'}</p>}
    {typeof before === 'string' && (
      <details>
        <summary>What it said before</summary>
        <p className="claude-words">{before || '(nothing)'}</p>
      </details>
    )}
  </>
);

/** What a detail was and is, for the actions that change one. */
function Changed({ action }: { action: Action }) {
  if (action.kind === 'answer') return <Written before={action.before?.content} after={action.after?.content} />;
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

function Line({ action, request, busy, revert }: { action: Action; request: ClaudeRequest; busy: boolean; revert: () => void }) {
  const { me, nameOf } = useWho();
  const kind = kindName(action);
  const what = `${kind[0]!.toUpperCase()}${kind.slice(1)}`;
  const by = (id: string | null) => (id === null ? '' : ` by ${id === me ? 'you' : nameOf(id)}`);
  const state = action.revertedAt
    ? `Reverted${by(action.revertedBy)}, ${ago(action.revertedAt)}`
    : action.isGone
      ? 'Deleted for good since'
      : action.settledAt
        ? 'Kept'
        : null;
  return (
    <li className={action.revertedAt ? 'reverted' : undefined}>
      <span className={`claude-verb ${action.action}`}>{verbOf(action)}</span>
      <span className="claude-what">
        <span>
          {what} {action.isGone ? <strong>{action.name}</strong> : <a href={`#${itemPath(action)}`}>{action.name}</a>}
        </span>
        <Details action={action} />
        <small title={new Date(action.madeAt).toLocaleString()}>
          {ago(action.madeAt)}
          {state ? `. ${state}` : request.jobId ? <>. <a href="#/changes">Waiting in its job's card</a></> : <>. <a href={`#${cardPath({ id: cardOf(subjectOf(action)) })}`}>Waiting in its card</a></>}
        </small>
      </span>
      <span className="claude-line-end">
        {isCompared(action) && (
          <a className="button small" href={`#${claudePath(request.id)}?${textKey(action)}`} title="Only what Claude changed, before and after">
            See it
          </a>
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

const PROPOSED: Record<Proposed['what'], string> = { edit: 'Proposed', create: 'Proposed new', delete: 'Proposed to delete' };

/** A change to the career context, which only the Owner decides about, on its own card. */
const ProposedLine = ({ one }: { one: Proposed }) => (
  <li>
    <span className="claude-verb">{PROPOSED[one.what]}</span>
    <span className="claude-what">
      <span>
        Context file <a href={`#${one.status === 'pending' ? cardPath({ id: contextCard(one.id) }) : contextPath(one.path)}`}>{one.path}</a>
      </span>
      <small title={new Date(one.updatedAt).toLocaleString()}>
        {ago(one.updatedAt)}.{' '}
        {one.status === 'pending' ? <a href={`#${cardPath({ id: contextCard(one.id) })}`}>Waiting in its card</a> : { approved: 'Published', declined: 'Declined', withdrawn: 'Taken back' }[one.status]}
      </small>
    </span>
  </li>
);

/** Everything done for one request. While Claude is still at it, there's nothing to decide yet. */
export function ActionList({ request }: { request: ClaudeRequest }) {
  const { role } = useAuth();
  const { dialog, busy, error, revert } = useRevert();
  const isWorking = useClaudeWorksOn([request.game ? { game: request.game } : { documentId: request.documentId ?? '' }, ...request.done.map(subjectOf)]);
  if (!request.done.length && !request.proposed.length) return null;
  const left = request.done.filter(isRevertible);
  const isBusy = busy || isWorking;
  return (
    <div className="claude-done">
      {dialog}
      <ul>
        {request.done.map((action) => (
          <Line key={action.id} action={action} request={request} busy={isBusy} revert={() => void revert([action])} />
        ))}
        {request.proposed.map((one) => (
          <ProposedLine key={one.id} one={one} />
        ))}
      </ul>
      {left.length > 1 && atLeast(role, 'editor') && (
        <div className="row claude-done-all">
          <button type="button" className="small" disabled={isBusy} title="Takes back everything Claude did for this request" onClick={() => void revert(left)}>
            {busy ? 'Reverting…' : 'Revert everything'}
          </button>
        </div>
      )}
      {isWorking && <p className="hint">Claude is still working. You can revert once it's done, or after you press Stop.</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** A request with what was done for it, folded until it's opened unless something of it still waits. */
export function RequestCard({ request, isOpen }: { request: ClaudeRequest; isOpen: boolean }) {
  const { nameOf } = useWho();
  const waiting = request.done.filter(isWaiting).length;
  return (
    <details className="claude-request" open={isOpen}>
      <summary>
        <ClaudeIcon />
        <span className="claude-request-title">
          <strong>{request.instructions}</strong>
          <small title={new Date(request.askedAt).toLocaleString()}>
            {nameOf(claudeFor(request.askedBy))}, {request.fromChat && 'asked in a chat '}{ago(request.askedAt)}. {countDone(request)}
            {waiting > 0 && `, ${waiting} waiting in Changes`}
          </small>
        </span>
        {isAnswered(request) && request.outcome && request.outcome !== 'done' && <OutcomeTag outcome={request.outcome} />}
      </summary>
      {isAnswered(request) && request.summary && <p className="claude-words">{request.summary}</p>}
      <ActionList request={request} />
    </details>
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
      {requests?.map((request, index) => <RequestCard key={request.id} request={request} isOpen={index === 0 || request.done.some(isWaiting)} />)}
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
