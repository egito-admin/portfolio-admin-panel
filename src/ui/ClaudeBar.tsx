/**
 * A notice over an open text while Claude works on it, and after, with what it changed one click
 * away. Everyone with the text open sees it. "Got it" puts it away on this device until Claude is
 * heard from again.
 */
import { useEffect, useState } from 'react';
import { stop, useRequests } from '../claude.ts';
import { CLAUDE, claudeFor, claudePath, isAbout, silence, SILENT, SLOW, standingOf, toShow, type ClaudeRequest, type Subject } from '../content/claude.ts';
import { CLAUDE_COLOR } from '../content/colors.ts';
import { atLeast } from '../content/paths.ts';
import { useAuth } from '../auth.tsx';
import { useWho } from '../useWho.ts';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import type { ClaudeStep } from './ClaudeButton.tsx';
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
  return { shown, isWorking: working !== undefined, silent: working ? silence(working, at) : 0, here };
}

/** Whether Claude is at work on what a card has, or stopped before it finished, so nobody takes half of it for the whole. */
export function useClaudeLeft(subject: Subject | null): 'working' | 'quiet' | null {
  const { requests, at } = useStandings();
  const left = requests.filter((request) => subject && isAbout(request, subject)).map((request) => ({ standing: standingOf(request, at), saves: request.saves }));
  if (left.some(({ standing }) => standing === 'working')) return 'working';
  return left.some(({ standing, saves }) => standing === 'quiet' && saves > 0) ? 'quiet' : null;
}

/** The notices put away on this device. A request that Claude goes on with is news again, also if it then stops before it saves. */
export function useGotIt() {
  const [read, setRead] = useStored<string[]>('claude-read', []);
  const mark = ({ id, heardAt, stoppedAt }: ClaudeRequest) => `${id} ${heardAt}${stoppedAt ? ' stopped' : ''}`;
  return {
    isRead: (request: ClaudeRequest) => read.includes(mark(request)),
    gotIt: (request: ClaudeRequest) => setRead([mark(request), ...read].slice(0, 100)),
  };
}

const edits = (count: number) => `${count} ${count === 1 ? 'edit' : 'edits'}`;
const minutes = (ms: number) => Math.floor(ms / 60_000);

interface Props {
  on: ReturnType<typeof useClaudeOn>;
  /** What the Claude box is open for. It says itself that a request waits, or how to go on with one. */
  step: ClaudeStep | null;
  /** Opens the box that leads back to Claude, for a request it didn't finish. */
  onGoOn: (request: string) => void;
}

export function ClaudeBar({ on, step, onGoOn }: Props) {
  const { role } = useAuth();
  const { me, nameOf } = useWho();
  const { isRead, gotIt } = useGotIt();
  const [error, setError] = useState<string | null>(null);
  const end = (request: ClaudeRequest) => stop(request.id).catch((failure: Error) => setError(failure.message));
  const mayAsk = atLeast(role, 'admin');
  const goOn = typeof step === 'object' ? step?.goOn : undefined;
  const shown = on.shown.filter(({ request, standing }) => standing === 'working' || (standing === 'waiting' || standing === 'unopened' ? step !== 'ask' && request.id !== goOn : request.id !== goOn && !isRead(request)));
  if (!shown.length) return null;

  return (
    <>
      {shown.map(({ request, standing }) => {
        const whose = request.askedBy === me ? 'you' : nameOf(request.askedBy);
        const label = {
          waiting: 'Waiting for you to send the request in Claude.',
          unopened: 'Claude never opened your request.',
          working: request.saves ? `Claude is writing, for ${whose}. ${edits(request.saves)} saved so far.` : `Claude is reading this, for ${whose}, and will start writing.`,
          done: request.saves ? `Claude finished, for ${whose}, with ${edits(request.saves)}.` : `Claude finished, for ${whose}, and changed nothing.`,
          quiet: request.saves ? `Claude stopped before it finished, after ${edits(request.saves)} for ${whose}.` : `Claude stopped before it changed anything, for ${whose}.`,
          stopped: `Claude was stopped, after ${edits(request.saves)} for ${whose}.`,
        }[standing];
        const active = standing === 'working' || standing === 'waiting';
        const isSlow = standing === 'working' && on.silent >= SLOW;
        return (
          <div key={request.id} className={`notice-bar claude-bar ${standing}`} role="status">
            <ClaudeIcon />
            <span className="claude-said">
              <strong>{label}</strong>
              {standing === 'working' && !isSlow && <small>Editing is locked until it's done, so nothing gets in its way.</small>}
              {isSlow && (
                <small>
                  Nothing from it for {minutes(on.silent)} minutes. If it reached its limit or stopped, press Stop to edit now. Otherwise this unlocks by itself after {minutes(SILENT)}.
                </small>
              )}
              {standing === 'unopened' && <small>Its message wasn't sent, or its chat was closed first. Nothing changed here.</small>}
              {standing === 'quiet' && <small>It may have reached its limit, or its chat was closed. {request.saves ? 'What it saved is here, and you can edit again.' : 'You can edit again.'}</small>}
              <small title={request.instructions}>{(standing === 'done' && request.summary) || `Asked for: ${request.instructions}`}</small>
              {error && <small className="error">{error}</small>}
            </span>
            {(standing === 'quiet' || standing === 'stopped' || standing === 'unopened') && request.askedBy === me && mayAsk && !on.isWorking && (
              <button type="button" className="small" title={request.saves ? "Claude sees what it already saved, and does what's left" : 'Sends the same request again'} onClick={() => onGoOn(request.id)}>
                Go on with Claude
              </button>
            )}
            {request.saves > 0 && (
              <a className="button small" href={`#${claudePath(request.id)}`} title="Only what Claude changed, before and after, with a button to undo it">
                {standing === 'quiet' ? 'See or undo it' : 'See what changed'}
              </a>
            )}
            {active && mayAsk && (
              <button type="button" className="small" title={standing === 'waiting' ? 'Forgets the request' : 'Nothing else gets saved. What Claude saved stays.'} onClick={() => end(request)}>
                {standing === 'waiting' ? 'Cancel' : 'Stop'}
              </button>
            )}
            {(standing === 'quiet' || standing === 'unopened') && mayAsk ? (
              // Closed for everyone, so the card doesn't warn about it anymore and an old chat can't go on by surprise.
              <button type="button" className="small ghost" title="Closes the request. What Claude saved stays." onClick={() => (gotIt({ ...request, stoppedAt: 'now' }), void end(request))}>
                {request.saves ? 'Keep it as it is' : 'Forget it'}
              </button>
            ) : (
              !active && (
                <button type="button" className="small ghost" onClick={() => gotIt(request)}>
                  Got it
                </button>
              )
            )}
          </div>
        );
      })}
    </>
  );
}
