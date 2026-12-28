/**
 * What's drafted for a job: the way to its form, its documents, and the answers to it. The questions that Claude
 * couldn't answer come first, ready to be written. Its window has what filling in the form takes: a button that
 * copies each answer, the PDFs, and what every form asks for. Its card in Changes is only to review it. Both show
 * what Claude changed in each document and answer, with a way back, and ask it for a change to one answer.
 */
import { useState } from 'react';
import { useAuth } from '../auth.tsx';
import { ask as askAbout, useRequests } from '../claude.ts';
import { isClosed, standingOf } from '../content/claude.ts';
import { atLeast } from '../content/paths.ts';
import { needsYou, saveAnswer, type Answer } from '../jobs/answers.ts';
import { askAnswer, changesTo, isAtWork, isSaid, isUnchecked, lastAsk, stepsOn, type Step, type Work } from '../jobs/application.ts';
import { slotName } from '../jobs/proposals.ts';
import { applyAt, type Posted } from '../jobs/search.ts';
import { useRevert } from '../useRevert.tsx';
import { useWho } from '../useWho.ts';
import { useNow } from './ClaudeBar.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { CopyButton } from './CopyButton.tsx';
import { FormDetails } from './FormDetails.tsx';
import { GrowingText } from './GrowingText.tsx';
import { Adjust, JobAsk, VoiceCheck } from './JobAsk.tsx';
import { JobSteps } from './JobSteps.tsx';
import { ReadyDocument } from './ReadyDocument.tsx';

/** What someone is writing, by the answer's id. `seen` is the answer they started from. */
type Writing = Map<string, { text: string; seen: Answer }>;
/** Whoever shows the drafts holds this, to ask before they close with something in it. */
export const useWriting = () => useState<Writing>(new Map());

interface Props {
  job: Posted;
  work: Work;
  writing: ReturnType<typeof useWriting>;
  /** Reads it again, after anything that changed or was refused. */
  onChanged: () => Promise<void>;
  /** It was sent, so nothing in it can change. */
  isSent?: boolean;
  /** On its card in Changes, where each answer is folded and there's no form to fill in. */
  isCard?: boolean;
  /** The documents that stay when the card is discarded, on a card that takes the others along. */
  keeping?: { kept: ReadonlySet<string>; onKeep: (id: string, keep: boolean) => void };
}

export function JobDrafts({ job, work, writing: [writing, setWriting], onChanged, isSent = false, isCard = false, keeping }: Props) {
  const { drafts, requests, edits } = work;
  const { documents, answers } = drafts;
  const { role } = useAuth();
  const { me } = useWho();
  /** A request about a CV or a letter isn't one of the job's. */
  const onDocuments = useRequests();
  const now = useNow();
  const reverting = useRevert();
  /** The answers Claude is being asked about, by id. */
  const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
  const form = applyAt(job);
  const write = (id: string, now: { text: string; seen: Answer } | null) =>
    setWriting((before) => {
      const next = new Map(before);
      if (now) next.set(id, now);
      else next.delete(id);
      return next;
    });
  const setIsAsking = (id: string, isAsking: boolean) =>
    setAsking((before) => {
      const next = new Set(before);
      if (isAsking) next.add(id);
      else next.delete(id);
      return next;
    });
  const revert = (step: Step) => void reverting.revert([step.action]).then(onChanged).catch(() => {});
  const stepsOf = (id: string, name: string, text?: string) => <JobSteps steps={changesTo(work, id)} name={name} text={text} isBusy={reverting.busy || isAtWork(requests, now, id)} onRevert={revert} />;
  /** The Owner's own words are the voice, so only an Admin's are checked. */
  const canCheck = (id: string) => !isSent && role === 'admin' && isUnchecked(edits, id, me);
  /** Checking how a CV or a letter sounds, and that request while it's on its way. Its answer is over the text and on the Changes page. */
  const checkOf = (id: string, name: string) => {
    const request = onDocuments.find((one) => one.documentId === id && !one.stoppedAt && !isClosed(one) && !isSaid(one, standingOf(one, now)));
    if (request) return <JobAsk request={request} now={now} onDone={onChanged} />;
    return canCheck(id) && <VoiceCheck name={name} make={(words) => saveCheck(id, words)} onAsked={onChanged} />;
  };
  // One that's being written stays where it is, even if someone else answers it meanwhile.
  const isOpen = (answer: Answer) => !isSent && needsYou(writing.get(answer.id)?.seen ?? answer);
  const [open, rest] = [answers.filter(isOpen), answers.filter((answer) => !isOpen(answer))];
  const field = (answer: Answer, isTitled = true) => (
    <AnswerField answer={answer} isTitled={isTitled} written={writing.get(answer.id)} onWrite={(text) => write(answer.id, text === null ? null : { text, seen: writing.get(answer.id)?.seen ?? answer })} onSaved={onChanged} />
  );
  /** Asking Claude about one answer, and what it did to it. */
  const claudes = (answer: Answer) => {
    const { id } = answer;
    const ask = lastAsk(requests, id);
    const isAsked = ask !== null && !isSaid(ask, standingOf(ask, now));
    return (
      <>
        {stepsOf(id, `the answer to ${answer.question}`, answer.answer)}
        {ask && <JobAsk request={ask} now={now} onDone={onChanged} />}
        {!isAsked && !writing.has(id) && !asking.has(id) && canCheck(id) && !isAtWork(requests, now, id) && <VoiceCheck name={`the answer to ${answer.question}`} make={(words) => askAnswer(id, words)} onAsked={onChanged} />}
        {!isSent && atLeast(role, 'admin') && !isAsked && !writing.has(id) &&
          (asking.has(id) ? (
            <Adjust answer={answer} onAsked={() => onChanged().finally(() => setIsAsking(id, false))} onClose={() => setIsAsking(id, false)} />
          ) : (
            <button type="button" className="claude-button small" aria-label={`Ask Claude to adjust the answer to ${answer.question}`} disabled={isAtWork(requests, now, id)} onClick={() => setIsAsking(id, true)}>
              <ClaudeIcon />
              Ask Claude to adjust
            </button>
          ))}
      </>
    );
  };
  const read = (answer: Answer) => (
    <>
      <p>{answer.answer || 'Left blank.'}</p>
      <div className="row">
        {answer.answer && !isCard && <CopyButton text={answer.answer} about={`the answer to ${answer.question}`} />}
        {!isSent && (
          <button type="button" className="ghost small" aria-label={`Edit the answer to ${answer.question}`} onClick={() => write(answer.id, { text: answer.answer, seen: answer })}>
            Edit
          </button>
        )}
      </div>
    </>
  );
  const written = (answer: Answer) => {
    const isWriting = writing.has(answer.id);
    if (!isCard)
      return (
        <div key={answer.id} className="job-answer">
          {isWriting ? (
            field(answer)
          ) : (
            <>
              <strong>{answer.question}</strong>
              {read(answer)}
            </>
          )}
          {claudes(answer)}
        </div>
      );
    const ask = lastAsk(requests, answer.id);
    const badge = ask ? (isSaid(ask, standingOf(ask, now)) ? 'Claude answered' : 'Asked Claude') : stepsOn(requests, answer.id).length > 0 && 'Changed';
    return (
      <details key={answer.id} className="job-folded" open={ask !== null && ask.settledAt === null}>
        <summary>
          <strong>{answer.question}</strong> {badge && <span className={`badge ${ask ? 'info' : ''}`}>{badge}</span>}
        </summary>
        <div className="job-answer">
          {isWriting ? field(answer, false) : read(answer)}
          {claudes(answer)}
        </div>
      </details>
    );
  };
  const toForm = form && !isSent && (
    <a className={`button ${isCard ? 'small' : 'primary'}`} href={form.url} target="_blank" rel="noreferrer">
      {form.isForm ? 'Open the form ↗' : 'Open the post to apply ↗'}
    </a>
  );
  return (
    <div className="job-drafts">
      {reverting.dialog}
      {toForm && <div className="row">{toForm}</div>}
      {!isSent && !isCard && <FormDetails />}
      {documents.map((document) => (
        <div key={document.id} className="job-item">
          {isCard ? (
            <span className="job-document">
              {keeping && <input type="checkbox" className="tick" aria-label={`Discard the ${slotName(document.slot)} too`} title="Ticked: discarding this card throws it away too. Unticked: it stays in the library." checked={!keeping.kept.has(document.id)} onChange={(event) => keeping.onKeep(document.id, !event.target.checked)} />}
              <a className="button small" href={`#/cvs/${document.id}`}>
                {slotName(document.slot)}
              </a>
            </span>
          ) : (
            <ReadyDocument document={document} />
          )}
          {stepsOf(document.id, `the ${slotName(document.slot)}`)}
          {checkOf(document.id, `the ${slotName(document.slot)}`)}
        </div>
      ))}
      {keeping && documents.length > 0 && <p className="hint">Discarding this throws away what's ticked. The rest stays in the library.</p>}
      {reverting.error && <p className="error">{reverting.error}</p>}
      {open.length > 0 && (
        <section className="job-needs">
          <h4>{open.length === 1 ? '1 question needs you' : `${open.length} questions need you`}</h4>
          {open.map((answer) => (
            <div key={answer.id} className="job-answer">
              {field(answer)}
              {claudes(answer)}
            </div>
          ))}
        </section>
      )}
      {rest.length > 0 &&
        (isCard ? (
          <div className="job-text">{rest.map(written)}</div>
        ) : (
          <details className="job-text" open>
            <summary>
              {rest.length} {rest.length === 1 ? 'answer' : 'answers'}
            </summary>
            {rest.map(written)}
          </details>
        ))}
    </div>
  );
}

/** Asks about a CV or a letter, which goes by its document and not by the job. */
async function saveCheck(documentId: string, words: string): Promise<string> {
  const id = crypto.randomUUID();
  await askAbout(id, { documentId }, words, []);
  return id;
}

interface FieldProps {
  answer: Answer;
  /** Whether to show the question, where nothing above it does. */
  isTitled: boolean;
  written: { text: string; seen: Answer } | undefined;
  /** Null leaves the answer as it was. */
  onWrite: (text: string | null) => void;
  onSaved: () => Promise<void>;
}

function AnswerField({ answer, isTitled, written, onWrite, onSaved }: FieldProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { question, needs_input, max_length, is_required } = answer;
  const text = written?.text ?? answer.answer;
  const length = text.trim().length;
  const isTooLong = max_length !== null && length > max_length;
  const isChanged = !saving && written !== undefined && written.seen.version !== answer.version;
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveAnswer(answer, text);
      await onSaved();
      onWrite(null);
    } catch (failure) {
      setError((failure as Error).message);
      // It can be refused because someone changed the answer, which then shows.
      await onSaved().catch(() => {});
    }
    setSaving(false);
  };
  return (
    <form className="job-field" onSubmit={(event) => (event.preventDefault(), void save())}>
      <label>
        {isTitled && <strong>{question}</strong>}
        {needs_input && <small className="warning">{needs_input}</small>}
        <GrowingText aria-label={question} maxLength={20_000} value={text} disabled={saving} onChange={(event) => onWrite(event.target.value)} />
      </label>
      {isChanged && (
        <div className="board-callout warn">
          <p>Someone changed this meanwhile. It says now: {answer.answer || '(nothing)'}</p>
          <p>Saving puts yours in its place.</p>
        </div>
      )}
      {error && !isChanged && <p className="error">{error}</p>}
      <div className="row">
        <button type="submit" className="small" disabled={saving || (is_required && !length)}>
          {saving ? 'Saving…' : length || is_required ? 'Save' : 'Leave it blank'}
        </button>
        {written && (
          <button type="button" className="ghost small" disabled={saving} onClick={() => onWrite(null)}>
            {isChanged ? 'Use theirs' : 'Undo'}
          </button>
        )}
        {max_length !== null && (
          <small className={isTooLong ? 'warning' : 'hint'}>
            {length} of {max_length} characters
          </small>
        )}
      </div>
    </form>
  );
}
