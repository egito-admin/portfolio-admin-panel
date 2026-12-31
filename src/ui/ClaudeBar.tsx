/**
 * A notice over an open text while Claude works on it, for everyone who has it open. What Claude
 * says once it's done has a place of its own in the page (ClaudeAnswer.tsx).
 */
import { useEffect, useState } from 'react';
import { stop, useRequests } from '../claude.ts';
import { CLAUDE, claudeFor, countActions, isAbout, isAnswered, silence, SILENT, SLOW, standingOf, toShow, type ClaudeRequest, type Subject } from '../content/claude.ts';
import { CLAUDE_COLOR } from '../content/colors.ts';
import { atLeast } from '../content/paths.ts';
import { useAuth } from '../auth.tsx';
import { useWho } from '../useWho.ts';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import type { Peer } from './Peers.tsx';
import { useRequestPath } from './useChangesPath.ts';

/** Redrawn this often, for a Claude that went silent. */
const LOOK = 20_000;

/** The time, now and then, to tell when Claude went silent. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), LOOK);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The requests with where each stands, looked at again as Claude works and in case it went silent. */
function useStandings() {
  const requests = useRequests();
  const now = useNow();
  // A save heard since the last look is newer than `now`.
  const at = Math.max(now, ...requests.map(({ heardAt }) => (heardAt ? Date.parse(heardAt) : 0)));
  return { requests, at };
}

/** Whether Claude is at work on any of these now, so nobody else should change them. */
export function useClaudeWorksOn(subjects: Subject[]): boolean {
  const { requests, at } = useStandings();
  return requests.some((request) => standingOf(request, at) === 'working' && subjects.some((subject) => isAbout(request, subject)));
}

/** The requests to show over a text, or about everything, with where each stands. */
export function useShown(subject: Subject | null) {
  const { requests, at } = useStandings();
  const { me } = useWho();
  return { at, shown: toShow(requests, subject, me, at).map((request) => ({ request, standing: standingOf(request, at) })) };
}

/** The same for an open text, whether Claude is at work on it now, and Claude among the people who have it open. */
export function useClaudeOn(subject: Subject) {
  const { at, shown } = useShown(subject);
  const working = shown.find(({ standing }) => standing === 'working')?.request;
  const here: Peer[] = working ? [{ tab: CLAUDE, user: claudeFor(working.askedBy), name: 'Claude', color: CLAUDE_COLOR }] : [];
  return { shown, isWorking: working !== undefined, silent: working ? silence(working, at) : 0, here };
}

/** Whether Claude is at work on what a card has, or stopped before it finished, so nobody takes half of it for the whole. */
export function useClaudeLeft(subject: Subject | null): 'working' | 'quiet' | null {
  const { requests, at } = useStandings();
  const left = requests.filter((request) => subject && isAbout(request, subject)).map((request) => ({ standing: standingOf(request, at), saves: request.saves }));
  if (left.some(({ standing }) => standing === 'working')) return 'working';
  return left.some(({ standing, saves }) => standing === 'quiet' && saves > 0) ? 'quiet' : null;
}

const minutes = (ms: number) => Math.floor(ms / 60_000);

interface Props {
  on: ReturnType<typeof useClaudeOn>;
  /** The Claude box is open, which says itself that a request waits. */
  isAsking: boolean;
}

export function ClaudeBar({ on, isAsking }: Props) {
  const requestPath = useRequestPath();
  const { role } = useAuth();
  const { me, nameOf } = useWho();
  const [error, setError] = useState<string | null>(null);
  const end = (request: ClaudeRequest) => stop(request.id).catch((failure: Error) => setError(failure.message));
  const shown = on.shown.filter(({ request, standing }) => standing === 'working' || (standing === 'waiting' && !isAnswered(request) && !isAsking));

  return shown.map(({ request, standing }) => {
    const whose = request.askedBy === me ? 'you' : nameOf(request.askedBy);
    const isWorking = standing === 'working';
    const isSlow = isWorking && on.silent >= SLOW;
    return (
      <div key={request.id} className={`notice-bar claude-bar ${standing}`} role="status">
        <ClaudeIcon />
        <span className="claude-said">
          <strong>{!isWorking ? 'Waiting for you to send the request in Claude.' : request.saves ? `Claude is writing, for ${whose}. ${countActions(request.done.length)} saved so far.` : `Claude is reading this, for ${whose}, and will start writing.`}</strong>
          {isWorking && !isSlow && <small>Editing is locked until it's done, so nothing gets in its way.</small>}
          {isSlow && (
            <small>
              Nothing from it for {minutes(on.silent)} minutes. If it reached its limit or stopped, press Stop to edit now. Otherwise this unlocks by itself after {minutes(SILENT)}.
            </small>
          )}
          <small title={request.instructions}>Asked for: {request.instructions}</small>
          {error && <small className="error">{error}</small>}
        </span>
        {request.saves > 0 && (
          <a className="button small" href={`#${requestPath(request)}`} title="Only what Claude changed, before and after, with a button to undo it">
            See what changed
          </a>
        )}
        {atLeast(role, 'admin') && (
          <button type="button" className="small" title={isWorking ? 'Nothing else gets saved. What Claude saved stays.' : 'Forgets the request'} onClick={() => end(request)}>
            {isWorking ? 'Stop' : 'Cancel'}
          </button>
        )}
      </div>
    );
  });
}
