/** What was asked about an application or one of its answers: where that stands, all that was said, and asking for more. */
import { useState } from 'react';
import { stop } from '../claude.ts';
import { standingOf, type ClaudeRequest } from '../content/claude.ts';
import { atLeast } from '../content/paths.ts';
import { askAnswer, isSaid } from '../jobs/application.ts';
import type { Answer as FormAnswer } from '../jobs/answers.ts';
import { useAuth } from '../auth.tsx';
import { useWho } from '../useWho.ts';
import { Answer } from './ClaudeAnswer.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { SendButtons } from './ClaudeSend.tsx';
import { GrowingText } from './GrowingText.tsx';

export function JobAsk({ request, now, onDone }: { request: ClaudeRequest; now: number; onDone: () => Promise<void> }) {
  const { role } = useAuth();
  const { me, nameOf } = useWho();
  const [copied, onCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const standing = standingOf(request, now);
  if (isSaid(request, standing)) return <Answer request={request} standing={standing} isNamed={false} hasTalk />;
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
      <p className="claude-words">{request.instructions}</p>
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
