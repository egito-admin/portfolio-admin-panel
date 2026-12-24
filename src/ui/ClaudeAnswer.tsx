/**
 * What Claude left for the person: its whole answer, a question to answer right there, or the
 * news that it stopped halfway. It has a place of its own at the top of what it's about, and on
 * the Changes page for everything at once, and stays until the person closes it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { answerBack, dismiss, reopen, stop } from '../claude.ts';
import { claudePath, countActions, isAnswered, type ClaudeRequest, type Outcome, type Standing, type Subject } from '../content/claude.ts';
import { pageTitle } from '../content/mdx.ts';
import { atLeast, pagePath } from '../content/paths.ts';
import { ago } from '../content/time.ts';
import { useAuth } from '../auth.tsx';
import { useWho } from '../useWho.ts';
import { useWorkspace } from '../workspace.tsx';
import { ActionList } from './ClaudeActions.tsx';
import { useShown } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { SendButtons } from './ClaudeSend.tsx';

/** How a request went, in a word or two. */
export const OUTCOME: Record<Outcome, string> = { done: 'Done', partly: 'Partly done', blocked: 'Blocked', question: 'Question' };
export const OutcomeTag = ({ outcome }: { outcome: Outcome }) => <span className={`claude-outcome ${outcome}`}>{OUTCOME[outcome]}</span>;

/** Whether Claude can't go on without the person. */
export const needsYou = ({ outcome, repliedAt }: Pick<ClaudeRequest, 'outcome' | 'repliedAt'>) => (outcome === 'blocked' || outcome === 'question') && repliedAt === null;

const TITLE: Record<Outcome, string> = { done: 'Claude finished', partly: 'Claude did part of it', blocked: "Claude couldn't go on", question: 'Claude has a question' };

interface Props {
  /** What's open. Without it, the answers about everything show, each saying what it's about. */
  subject?: Subject;
}

/** The answers and leftovers to read, newest first, with a way back to them from further down the page. */
export function ClaudeAnswers({ subject }: Props) {
  const { shown } = useShown(subject ?? null);
  const box = useRef<HTMLDivElement>(null);
  const [isAway, setIsAway] = useState(false);
  const left = shown.filter(({ request, standing }) => standing !== 'working' && (standing !== 'waiting' || isAnswered(request)));
  const count = left.length;
  useEffect(() => {
    if (!box.current || !count) return setIsAway(false);
    const watch = new IntersectionObserver(([entry]) => setIsAway(!entry!.isIntersecting));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [count]);
  if (!count) return null;
  const unread = left.some(({ request }) => needsYou(request));
  return (
    <div ref={box} className="claude-answers">
      {left.map(({ request, standing }) => (
        <Answer key={request.id} request={request} standing={standing} isAll={!subject} isNamed={!subject || !(subject.documentId ? request.documentId === subject.documentId : request.game === subject.game)} />
      ))}
      {isAway && (
        <button type="button" className={`claude-jump${unread ? ' needs-you' : ''}`} onClick={() => box.current!.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
          <ClaudeIcon />
          {unread ? 'Claude needs an answer' : "Read Claude's answer"} ↑
        </button>
      )}
    </div>
  );
}

function Answer({ request, standing, isAll, isNamed }: { request: ClaudeRequest; standing: Standing; /** With all that was done, and not only for what's open. */ isAll: boolean; /** Whether to say what it was asked about. */ isNamed: boolean }) {
  const { role } = useAuth();
  const { me, nameOf } = useWho();
  const { textOf } = useWorkspace();
  const [isWriting, setIsWriting] = useState(false);
  const [copied, onCopied] = useState(false);
  const copying = { copied, onCopied };
  const [error, setError] = useState<string | null>(null);
  const isMine = request.askedBy === me;
  const canSend = isMine && atLeast(role, 'admin');
  const outcome = isAnswered(request) ? (request.outcome ?? 'done') : null;
  const isAsking = outcome !== null && needsYou(request);
  const run = (work: () => Promise<unknown>) => work().then(() => setError(null), (failure: Error) => setError(failure.message));

  const about = request.game ? (pageTitle(textOf(pagePath(request.game)) ?? '') ?? request.game) : request.name;
  const title = outcome ? TITLE[outcome] : { quiet: 'Interrupted', stopped: 'Claude was stopped', unopened: 'Claude never opened the request' }[standing as 'quiet' | 'stopped' | 'unopened'];
  const more: ReactNode = outcome
    ? null
    : {
        quiet: `Claude stopped before it finished. It may have reached its limit, or its chat was closed. ${request.saves ? 'What it saved is here, and you can edit again.' : 'Nothing was changed, and you can edit again.'}`,
        stopped: 'What it saved until then is here.',
        unopened: "Its message wasn't sent, or its chat was closed first. Nothing changed here.",
      }[standing as 'quiet' | 'stopped' | 'unopened'];

  return (
    <section className={`claude-answer ${isAsking ? 'needs-you' : (outcome ?? standing)}`} aria-label={title}>
      <header>
        <ClaudeIcon />
        <strong role="status">
          {title}
          {isNamed && about && (
            <>
              {' '}
              in <a href={request.game ? `#/games/${request.game}` : `#/cvs/${request.documentId}`}>{about}</a>
            </>
          )}
          {!isMine && `, for ${nameOf(request.askedBy)}`}
        </strong>
        {outcome && outcome !== 'done' && <OutcomeTag outcome={outcome} />}
        <small title={request.heardAt ? new Date(request.heardAt).toLocaleString() : undefined}>
          {countActions(request.done.length)}
          {request.heardAt && `, ${ago(request.heardAt)}`}
        </small>
        <span className="claude-answer-end">
          {request.saves > 0 && !isAll && (
            <a className="button small" href={`#${claudePath(request.id)}`} title="Only what Claude changed, before and after, with a button to undo it">
              See what changed
            </a>
          )}
          {!outcome && canSend && !isWriting && (
            <button type="button" className="small" title={request.saves ? "Claude sees what it already saved, and does what's left" : 'Sends the same request again'} onClick={() => setIsWriting(true)}>
              Continue
            </button>
          )}
          {(standing === 'quiet' || standing === 'unopened') && !outcome && atLeast(role, 'admin') ? (
            // Closed for everyone, so the card doesn't warn about it anymore and an old chat can't go on by surprise.
            <button type="button" className="small ghost" title="Closes the request. What Claude saved stays." onClick={() => run(async () => (await stop(request.id), await dismiss(request.id)))}>
              {request.saves ? 'Keep it as it is' : 'Forget it'}
            </button>
          ) : (
            <button type="button" className="small ghost" title="It stays in the history of what Claude did" onClick={() => run(() => dismiss(request.id))}>
              Close
            </button>
          )}
        </span>
      </header>
      <div className="claude-answer-body">
        <div>
          <p className="claude-words">{outcome ? request.summary : more}</p>
          {request.leftToDo && outcome !== 'done' && (
            <p className="claude-words">
              <strong>Left to do, as Claude wrote it at its last save:</strong> {request.leftToDo}
            </p>
          )}
          <details>
            <summary>What {isMine ? 'you' : nameOf(request.askedBy)} asked for</summary>
            <p className="claude-words">{request.instructions}</p>
          </details>
        </div>
        <div className="claude-reply">
          {outcome && request.repliedAt && (
            <>
              <p className="claude-words">
                <strong>{isMine ? 'You' : nameOf(request.askedBy)} answered:</strong> {request.reply}
              </p>
              {canSend && !isWriting && (
                <>
                  <p>It's saved. Claude reads it once you send the request again, in the same chat or a new one.</p>
                  <SendButtons {...copying} id={request.id} />
                </>
              )}
            </>
          )}
          {outcome && canSend && (isWriting || isAsking ? <Reply request={request} copying={copying} onClose={isAsking ? undefined : () => setIsWriting(false)} /> : <button type="button" className="small" onClick={() => setIsWriting(true)}>{request.repliedAt ? 'Change your reply' : 'Reply'}</button>)}
          {outcome && isAsking && !canSend && <p className="hint">Only {nameOf(request.askedBy)} can answer it, since it's their Claude.</p>}
          {!outcome && canSend && isWriting && (
            <>
              <p>{request.saves ? "Send it again, in the same chat or a new one. Claude sees what it already saved, and does only what's left." : 'Send it again, in the same chat or a new one.'}</p>
              <SendButtons {...copying} id={request.id} save={request.stoppedAt ? () => reopen(request.id) : undefined} />
              <p className="hint">If Claude reached its limit, it says there when you can use it again. It all waits here until then.</p>
            </>
          )}
        </div>
      </div>
      {isAll && <ActionList request={request} />}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** Writing back, and taking that to Claude in one go. */
function Reply({ request, copying, onClose }: { request: ClaudeRequest; copying: { copied: boolean; onCopied: (copied: boolean) => void }; onClose?: () => void }) {
  const [words, setWords] = useState('');
  return (
    <>
      <textarea aria-label="Your reply to Claude" rows={3} maxLength={4000} value={words} onChange={(event) => setWords(event.target.value)} placeholder={request.outcome === 'question' ? 'Your answer' : 'What Claude should do now'} />
      <SendButtons {...copying} isReply id={request.id} disabled={!words.trim()} save={async () => (await answerBack(request.id, words.trim()), onClose?.())} />
      <p className="hint">
        Your reply is saved here, and Claude reads it when it gets the message. That can go in the same chat, or in a new one.{' '}
        {onClose && (
          <button type="button" className="small ghost" onClick={onClose}>
            Cancel
          </button>
        )}
      </p>
    </>
  );
}
