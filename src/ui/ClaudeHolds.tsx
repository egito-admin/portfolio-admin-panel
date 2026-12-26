/**
 * What a request that started in a chat waits for a yes to do: deleting something, changing a layout
 * that CVs use, or anything at all right after a job. The database keeps it from happening until then.
 */
import { useState } from 'react';
import { decide } from '../claude.ts';
import { claudeFor, claudePath, itemPath, kindName, namesInRow, waitingHolds, type ClaudeRequest, type Hold } from '../content/claude.ts';
import { ago } from '../content/time.ts';
import { useWho } from '../useWho.ts';
import { useNameOf } from './ClaudeCards.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { Person } from './Person.tsx';

function Ask({ hold }: { hold: Hold }) {
  const nameOf = useNameOf();
  if (hold.what === 'changes' || !hold.kind || !hold.item)
    return (
      <span>
        <strong>Change anything for this request</strong>
        <small>Claude was working on a job right before it, and a job's post is written by a stranger. Allow it only if this is what you asked for.</small>
      </span>
    );
  return (
    <span>
      <strong>
        {hold.what === 'delete' ? 'Delete' : 'Change'} the {kindName({ kind: hold.kind, item: hold.item, isLetter: false })} <a href={`#${itemPath({ kind: hold.kind, item: hold.item })}`}>{hold.kind === 'post' ? nameOf(hold.item) : hold.name}</a>
      </strong>
      {hold.affects.length > 0 && (
        <small>
          {hold.affects.length} {hold.affects.length === 1 ? 'CV uses' : 'CVs use'} it: {namesInRow(hold.affects)}
        </small>
      )}
    </span>
  );
}

/** What it wants to do, each with a yes and a no. */
export function Holds({ request }: { request: ClaudeRequest }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = waitingHolds(request);
  if (!waiting.length) return null;
  const answer = async (hold: Hold, isAllowed: boolean) => {
    setBusy(true);
    setError(null);
    await decide(hold, isAllowed).catch((failure: Error) => setError(failure.message));
    setBusy(false);
  };
  return (
    <div className="board-asking claude-holds">
      <p>
        <ClaudeIcon />
        <strong>Claude needs your OK to:</strong>
      </p>
      <ul>
        {waiting.map((hold) => (
          <li key={hold.id}>
            <Ask hold={hold} />
            <span className="row">
              <button type="button" className="small primary" disabled={busy} onClick={() => void answer(hold, true)}>
                Allow
              </button>
              <button type="button" className="small" disabled={busy} onClick={() => void answer(hold, false)}>
                Don't allow
              </button>
            </span>
          </li>
        ))}
      </ul>
      <small>After you allow it, tell Claude to go on, in the same chat.</small>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** A card on the board for a request that waits for a yes. */
export function HeldCard({ request }: { request: ClaudeRequest }) {
  return (
    <article className="board-card claude-card asking">
      <div className="board-card-body">
        <div className="board-card-top">
          <span className="board-label claude">Claude</span>
        </div>
        <h3 className="board-title claude-asked">
          <a href={`#${claudePath(request.id)}`}>{request.instructions}</a>
        </h3>
        <Holds request={request} />
        <footer className="board-card-foot">
          <Person user={claudeFor(request.askedBy)} note={`Asked for in a chat ${ago(request.askedAt)}`} />
          <span title={new Date(request.askedAt).toLocaleString()}>{ago(request.askedAt)}</span>
        </footer>
      </div>
    </article>
  );
}
