/**
 * The answers to a job's form, each folded under its question until someone opens it. The ones that need a person
 * come first. A job's window and the page of its answers show the same ones, with what Claude did to each and a way
 * to ask it for a change.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth.tsx';
import { standingOf } from '../content/claude.ts';
import { atLeast } from '../content/paths.ts';
import { needsYou, type Answer } from '../jobs/answers.ts';
import { askAnswer, changesTo, isAtWork, isSaid, isUnchecked, lastAsk, stepsOn, type Step, type Work } from '../jobs/application.ts';
import { useRevert } from '../useRevert.tsx';
import { useWho } from '../useWho.ts';
import { AnswerEditor } from './AnswerEditor.tsx';
import { useNow } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { CopyButton } from './CopyButton.tsx';
import { Adjust, JobAsk, VoiceCheck } from './JobAsk.tsx';
import { JobSteps } from './JobSteps.tsx';

interface Props {
  job: string;
  work: Work;
  /** Reads it again, after anything that changed or was refused. */
  onChanged: () => Promise<void>;
  /** It was sent, so nothing in it can change. */
  isSent?: boolean;
  /** The one to open at first. */
  at?: string | null;
  /** Shows what was changed in each. A job's window has that in its history. */
  withChanges?: boolean;
}

export function FormAnswers({ job, work, onChanged, isSent = false, at = null, withChanges = true }: Props) {
  const { answers } = work.drafts;
  /** The open ones, and whether each needed someone when it was opened: it stays in its place while it's being written. */
  const [open, setOpen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const isWaiting = (answer: Answer) => !isSent && (open.get(answer.id) ?? needsYou(answer));
  const toggle = (answer: Answer) =>
    setOpen((before) => {
      const next = new Map(before);
      if (!next.delete(answer.id)) next.set(answer.id, needsYou(answer));
      return next;
    });
  const asked = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const answer = answers.find(({ id }) => id === at);
    if (!answer) return;
    setOpen(new Map([[answer.id, needsYou(answer)]]));
    requestAnimationFrame(() => asked.current?.scrollIntoView({ block: 'center' }));
    // Only the first time, and not after each change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  const [waiting, rest] = [answers.filter(isWaiting), answers.filter((answer) => !isWaiting(answer))];
  const left = waiting.filter(needsYou).length;
  const item = (answer: Answer): ReactNode => (
    <div key={answer.id} ref={answer.id === at ? asked : undefined}>
      <AnswerItem job={job} answer={answer} work={work} onChanged={onChanged} isSent={isSent} withChanges={withChanges} isOpen={open.has(answer.id)} onToggle={() => toggle(answer)} />
    </div>
  );
  return (
    <>
      {waiting.length > 0 && (
        <section className="answers job-needs">
          <h4>{left === 0 ? 'Nothing here needs you anymore' : left === 1 ? '1 question needs you' : `${left} questions need you`}</h4>
          {waiting.map(item)}
        </section>
      )}
      {rest.length > 0 && <div className="answers">{rest.map(item)}</div>}
    </>
  );
}

function AnswerItem({ job, answer, work, onChanged, isSent, withChanges, isOpen, onToggle }: Omit<Required<Props>, 'at'> & { answer: Answer; isOpen: boolean; onToggle: () => void }) {
  const { id, question } = answer;
  const { requests, edits } = work;
  const { role } = useAuth();
  const { me } = useWho();
  const now = useNow();
  const reverting = useRevert();
  const [isAsking, setIsAsking] = useState(false);
  const ask = lastAsk(requests, id);
  const isAsked = ask !== null && !isSaid(ask, standingOf(ask, now));
  const isBusy = isAtWork(requests, now, id);
  const badge = ask ? (isAsked ? 'Asked Claude' : 'Claude answered') : withChanges && stepsOn(requests, id).length > 0 && 'Changed';
  const revert = (step: Step) => void reverting.revert([step.action]).then(onChanged).catch(() => {});
  /** The Owner's own words are the voice, so only an Admin's are checked. */
  const canCheck = !isSent && role === 'admin' && isUnchecked(edits, id, me);
  return (
    <div className={`answer${isOpen ? ' open' : ''}`}>
      {reverting.dialog}
      <div className="answer-top">
        <button type="button" className="answer-toggle" aria-expanded={isOpen} onClick={onToggle}>
          <span className={`history-chevron${isOpen ? ' open' : ''}`}>›</span>
          <span>
            <strong>{question}</strong> {badge && <span className={`badge ${ask ? 'info' : ''}`}>{badge}</span>}
            {!isOpen && <small>{answer.answer.trim() || (needsYou(answer) ? 'Not answered yet' : 'Left blank')}</small>}
          </span>
        </button>
        {answer.answer.trim() && <CopyButton text={answer.answer.trim()} about={`the answer to ${question}`} />}
      </div>
      {isOpen && (
        <div className="answer-body">
          {isSent ? <p>{answer.answer || 'Left blank.'}</p> : <AnswerEditor job={job} answer={answer} isLocked={isBusy} onChanged={onChanged} />}
          {withChanges && <JobSteps steps={changesTo(work, id)} name={`the answer to ${question}`} text={answer.answer} isBusy={reverting.busy || isBusy} onRevert={revert} />}
          {reverting.error && <p className="error">{reverting.error}</p>}
          {ask && <JobAsk request={ask} now={now} onDone={onChanged} />}
          {!isAsked && !isAsking && canCheck && !isBusy && <VoiceCheck name={`the answer to ${question}`} make={(words) => askAnswer(id, words)} onAsked={onChanged} />}
          {!isSent &&
            atLeast(role, 'admin') &&
            !isAsked &&
            (isAsking ? (
              <Adjust answer={answer} onAsked={() => onChanged().finally(() => setIsAsking(false))} onClose={() => setIsAsking(false)} />
            ) : (
              <button type="button" className="claude-button small" aria-label={`Ask Claude to adjust the answer to ${question}`} disabled={isBusy} onClick={() => setIsAsking(true)}>
                <ClaudeIcon />
                Ask Claude to adjust
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
