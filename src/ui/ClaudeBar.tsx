/**
 * A notice over an open text while Claude works on it, and after, with what it changed one click
 * away. Everyone with the text open sees it. "Got it" puts it away on this device until Claude
 * saves something else.
 */
import { useEffect, useState } from 'react';
import { stop, useRequests } from '../claude.ts';
import { CLAUDE, claudeFor, claudePath, isAbout, standingOf, toShow, type ClaudeRequest, type Subject } from '../content/claude.ts';
import { CLAUDE_COLOR } from '../content/colors.ts';
import { atLeast } from '../content/paths.ts';
import { useAuth } from '../auth.tsx';
import { useWho } from '../useWho.ts';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import type { Peer } from './Peers.tsx';
import { useStored } from './useStored.ts';

/** Redrawn this often, for a Claude that went silent. */
const LOOK = 20_000;

/** The requests with where each stands, looked at again as Claude works and in case it went silent. */
function useStandings() {
  const requests = useRequests();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), LOOK);
    return () => clearInterval(timer);
  }, []);
  // A save heard since the last look is newer than `now`.
  const at = Math.max(now, ...requests.map(({ heardAt }) => (heardAt ? Date.parse(heardAt) : 0)));
  return { requests, at };
}

/** Whether Claude is at work on any of these now, so nobody else should change them. */
export function useClaudeWorksOn(subjects: Subject[]): boolean {
  const { requests, at } = useStandings();
  return requests.some((request) => standingOf(request, at) === 'working' && subjects.some((subject) => isAbout(request, subject)));
}

/** The requests to show over a text, whether Claude is at work on it now, and Claude among the people who have it open. */
export function useClaudeOn(subject: Subject) {
  const { requests, at } = useStandings();
  const { me } = useWho();
  const shown = toShow(requests, subject, me, at).map((request) => ({ request, standing: standingOf(request, at) }));
  const working = shown.find(({ standing }) => standing === 'working')?.request;
  const here: Peer[] = working ? [{ tab: CLAUDE, user: claudeFor(working.askedBy), name: 'Claude', color: CLAUDE_COLOR }] : [];
  return { shown, isWorking: working !== undefined, here };
}

const edits = (count: number) => `${count} ${count === 1 ? 'edit' : 'edits'}`;

export function ClaudeBar({ on, isAsking }: { on: ReturnType<typeof useClaudeOn>; /** The request's own box is open, and says that it waits. */ isAsking: boolean }) {
  const { role } = useAuth();
  const { me, nameOf } = useWho();
  const [read, setRead] = useStored<string[]>('claude-read', []);
  const [error, setError] = useState<string | null>(null);
  /** This request as it is now: another save makes it news again. */
  const mark = ({ id, saves, stoppedAt }: ClaudeRequest) => `${id} ${saves}${stoppedAt ? ' stopped' : ''}`;
  const shown = on.shown.filter(({ request, standing }) => standing === 'working' || (standing === 'waiting' ? !isAsking : !read.includes(mark(request))));
  if (!shown.length) return null;

  return (
    <>
      {shown.map(({ request, standing }) => {
        const whose = request.askedBy === me ? 'you' : nameOf(request.askedBy);
        const label = {
          waiting: 'Waiting for you to send the request in Claude.',
          working: request.saves ? `Claude is writing, for ${whose}. ${edits(request.saves)} saved so far.` : `Claude is reading this, for ${whose}, and will start writing.`,
          done: request.saves ? `Claude finished, for ${whose}, with ${edits(request.saves)}.` : `Claude finished, for ${whose}, and changed nothing.`,
          quiet: `Claude stopped answering, after ${edits(request.saves)} for ${whose}.`,
          stopped: `Claude was stopped, after ${edits(request.saves)} for ${whose}.`,
        }[standing];
        const active = standing === 'working' || standing === 'waiting';
        return (
          <div key={request.id} className={`notice-bar claude-bar ${standing}`} role="status">
            <ClaudeIcon />
            <span className="claude-said">
              <strong>{label}</strong>
              {standing === 'working' && <small>Editing is locked until it's done, so nothing gets in its way.</small>}
              <small title={request.instructions}>{(standing === 'done' && request.summary) || `Asked for: ${request.instructions}`}</small>
              {error && <small className="error">{error}</small>}
            </span>
            {request.saves > 0 && (
              <a className="button small" href={`#${claudePath(request.id)}`} title="Only what Claude changed, before and after, with a button to undo it">
                See what changed
              </a>
            )}
            {active && atLeast(role, 'admin') && (
              <button type="button" className="small" title={standing === 'waiting' ? 'Forgets the request' : 'Nothing else gets saved. What Claude saved stays.'} onClick={() => stop(request.id).catch((failure: Error) => setError(failure.message))}>
                {standing === 'waiting' ? 'Cancel' : 'Stop'}
              </button>
            )}
            {!active && (
              <button type="button" className="small ghost" onClick={() => setRead([mark(request), ...read].slice(0, 100))}>
                Got it
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
