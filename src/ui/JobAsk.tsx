/** What was asked about an application or one of its answers: where that stands, all that was said, and asking for more. */
import { useState } from 'react';
import { stop } from '../claude.ts';
import { standingOf, type ClaudeRequest } from '../content/claude.ts';
import { atLeast } from '../content/paths.ts';
import { askAnswer, isSaid } from '../jobs/application.ts';
import type { Answer as FormAnswer } from '../jobs/answers.ts';
import { useAuth } from '../auth.tsx';
import { usePeople } from '../people.ts';
import { useWho } from '../useWho.ts';
import { Answer } from './ClaudeAnswer.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { SendButtons } from './ClaudeSend.tsx';
import { GrowingText } from './GrowingText.tsx';

export function JobAsk({ request, now, isOnCard, onDone }: { request: ClaudeRequest; now: number; /** On a card, where what Claude said is a line until someone opens it. */ isOnCard?: boolean; onDone: () => Promise<void> }) {
  const { role } = useAuth();
  const { me, nameOf } = useWho();
  const [copied, onCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const standing = standingOf(request, now);
  if (isSaid(request, standing)) return <Answer request={request} standing={standing} isNamed={false} isOnCard={isOnCard} />;
  const isWorking = standing === 'working';
  const isMine = request.askedBy === me;
  const canSend = isMine && atLeast(role, 'admin');
  const end = () => stop(request.id).then(onDone, (failure: Error) => setError(failure.message));
  return (
    <section className="claude-answer" aria-label="Asked Claude">
      <header>
        <ClaudeIcon />
        <strong role="status">
          {isWorking ? 'Claude is working on it' : 'Waiting for Claude'}
          {!isMine && `, for ${nameOf(request.askedBy)}`}
        </strong>
        {atLeast(role, 'admin') && (
          <span className="claude-answer-end">
            <button type="button" className="small" title={isWorking ? 'What Claude saved stays' : undefined} onClick={() => void end()}>
              {isWorking ? 'Stop' : 'Forget it'}
            </button>
          </span>
        )}
      </header>
      <details>
        <summary>What was asked</summary>
        <p className="claude-words">{request.instructions}</p>
      </details>
      {!isWorking && canSend && (
        <div className="claude-reply">
          <SendButtons id={request.id} copied={copied} onCopied={onCopied} />
          {!copied && <p className="hint">It starts once you send its message in Claude.</p>}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/**
 * For someone who changed a text by hand and isn't the Owner, whose voice it has to keep: Claude says where it
 * moves away from that. `make` saves the request with these words.
 */
export function VoiceCheck({ name, make, onAsked }: { name: string; make: (words: string) => Promise<string>; onAsked: () => Promise<void> }) {
  const owner = usePeople().find(({ role }) => role === 'owner')?.displayName || 'the Owner';
  const words = `Does what I changed here still sound like ${owner}? Say what doesn't, why, and how ${owner} would put it. Don't change anything.`;
  return (
    <section className="claude-answer" aria-label={`Check the voice of ${name}`}>
      <header>
        <ClaudeIcon />
        <strong>Does it still sound like {owner}?</strong>
      </header>
      <div className="claude-reply">
        <p className="hint">You changed this by hand. Claude can tell you where it moves away from how {owner} writes. Nothing changes, and you have the last word.</p>
        <SendButtons id={() => make(words)} copied={false} onCopied={() => void onAsked()} />
      </div>
    </section>
  );
}

/** Asks for a change to one answer. */
export function Adjust({ answer, onAsked, onClose }: { answer: FormAnswer; onAsked: () => Promise<void>; onClose: () => void }) {
  const [words, setWords] = useState('');
  return (
    <div className="claude-reply job-adjust">
      <GrowingText aria-label={`What Claude should change in the answer to ${answer.question}`} placeholder="What should change in this answer" maxLength={4000} value={words} autoFocus onChange={(event) => setWords(event.target.value)} />
      <SendButtons id={() => askAnswer(answer.id, words.trim())} disabled={!words.trim()} copied={false} onCopied={() => void onAsked()} />
      <p className="hint">
        Claude gets this answer as it is now, and can't change anything else.{' '}
        <button type="button" className="small ghost" onClick={onClose}>
          Cancel
        </button>
      </p>
    </div>
  );
}
