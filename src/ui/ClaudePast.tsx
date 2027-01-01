/**
 * What was said with Claude about something, in every request there was for it: a CV, a letter, a game, a job or a file
 * of the context. The newest is over the text itself (ClaudeAnswer.tsx), and closing that one leaves it here.
 */
import { useEffect, useState } from 'react';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { loadPast, useTalk } from '../claude.ts';
import { countDone, isAnswered, type ClaudeRequest, type Subject } from '../content/claude.ts';
import { versionTime } from '../content/time.ts';
import { useNews } from '../news.ts';
import { useWho } from '../useWho.ts';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { Modal } from './Modal.tsx';
import { OutcomeTag } from './OutcomeTag.tsx';
import { Icon } from './Sidebar.tsx';
import { useRequestPath } from './useChangesPath.ts';

export function PastButton({ subject, name, icon }: { subject: Subject; /** What it's about, like "Designer CV". */ name?: string; /** Makes it as big as the buttons it's with. */ icon?: IconDefinition }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" className={icon ? 'ghost with-icon' : 'small ghost'} title="Everything you asked Claude about this, and what it said" onClick={() => setIsOpen(true)}>
        {icon && <Icon of={icon} />}
        Past messages
      </button>
      {isOpen && <Past subject={subject} name={name} onClose={() => setIsOpen(false)} />}
    </>
  );
}

function Past({ subject, name, onClose }: { subject: Subject; name?: string; onClose: () => void }) {
  const [past, setPast] = useState<ClaudeRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = () => void loadPast(subject).then((found) => (setPast(found), setError(null)), (failure: Error) => setError(failure.message));
  // What it's about stays the same while it's open.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(read, []);
  useNews('claude', read);
  return (
    <Modal title={name ? `Messages with Claude about ${name}` : 'Messages with Claude'} wide onClose={onClose}>
      {error && <p className="error">{error}</p>}
      {!past && !error && <p className="hint">Loading…</p>}
      {past?.length === 0 && <p className="empty">Nothing yet. A request that changed nothing stays here for a month.</p>}
      <div className="claude-past">{past?.map((request, index) => <PastRequest key={request.id} request={request} startsOpen={index === 0} />)}</div>
      <div className="row modal-actions">
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

function PastRequest({ request, startsOpen }: { request: ClaudeRequest; startsOpen: boolean }) {
  const requestPath = useRequestPath();
  const [isOpen, setIsOpen] = useState(startsOpen);
  return (
    <details open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>
        <ClaudeIcon />
        <span>
          <span className="claude-asked">{request.instructions}</span>
          <small>
            {versionTime(request.askedAt)}. {countDone(request)}
          </small>
        </span>
        {isAnswered(request) && request.outcome && request.outcome !== 'done' && <OutcomeTag outcome={request.outcome} />}
      </summary>
      {isOpen && (
        <>
          <Talk request={request} />
          {request.saves > 0 && (
            <a className="button small" href={`#${requestPath(request)}`}>
              See what changed
            </a>
          )}
        </>
      )}
    </details>
  );
}

/** What was said for a request, from what was asked on. `isPast` leaves out Claude's last answer and what came after it, where that's shown already. */
export function Talk({ request, isPast = false }: { request: ClaudeRequest; isPast?: boolean }) {
  const { me, nameOf } = useWho();
  const talk = useTalk(request);
  const last = (talk ?? []).findLastIndex(({ outcome }) => outcome !== null);
  const said = [{ outcome: null, body: request.instructions, at: request.askedAt }, ...(talk ?? []).slice(0, isPast ? Math.max(last, 0) : undefined)];
  const asker = request.askedBy === me ? 'You' : nameOf(request.askedBy);
  return (
    <ol className="claude-talk" aria-label="What was said">
      {said.map(({ outcome, body, at }, index) => (
        <li key={index} className={outcome ? 'claude' : undefined}>
          <small>
            {outcome ? 'Claude' : asker}, {versionTime(at)}
          </small>
          <p className="claude-words">{body}</p>
        </li>
      ))}
    </ol>
  );
}
