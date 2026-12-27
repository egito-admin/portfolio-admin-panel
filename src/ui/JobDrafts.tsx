/**
 * What's drafted for a job: its documents, the way to its form, and the answers to it. The questions
 * that Claude couldn't answer come first, ready to be written. On the job's card in Changes and in its window.
 */
import { useState } from 'react';
import { needsYou, saveAnswer, type Answer } from '../jobs/answers.ts';
import { slotName, type Drafts } from '../jobs/proposals.ts';
import { applyAt, type Posted } from '../jobs/search.ts';

/** What someone is writing, by the answer's id. `seen` is the answer they started from. */
type Writing = Map<string, { text: string; seen: Answer }>;
/** Whoever shows the drafts holds this, to ask before they close with something in it. */
export const useWriting = () => useState<Writing>(new Map());

interface Props {
  job: Posted;
  drafts: Drafts;
  writing: ReturnType<typeof useWriting>;
  /** After a save, and after one that was refused. */
  onSaved: () => Promise<void>;
  /** It was sent, so nothing in it can change. */
  isSent?: boolean;
  /** The documents that stay when the card is discarded, on a card that takes the others along. */
  keeping?: { kept: ReadonlySet<string>; onKeep: (id: string, keep: boolean) => void };
}

export function JobDrafts({ job, drafts: { documents, answers }, writing: [writing, setWriting], onSaved, isSent = false, keeping }: Props) {
  const form = applyAt(job);
  const write = (id: string, now: { text: string; seen: Answer } | null) =>
    setWriting((before) => {
      const next = new Map(before);
      if (now) next.set(id, now);
      else next.delete(id);
      return next;
    });
  // One that's being written stays where it is, even if someone else answers it meanwhile.
  const isOpen = (answer: Answer) => !isSent && needsYou(writing.get(answer.id)?.seen ?? answer);
  const [open, rest] = [answers.filter(isOpen), answers.filter((answer) => !isOpen(answer))];
  const field = (answer: Answer) => (
    <AnswerField key={answer.id} answer={answer} written={writing.get(answer.id)} onWrite={(text) => write(answer.id, text === null ? null : { text, seen: writing.get(answer.id)?.seen ?? answer })} onSaved={onSaved} />
  );
  return (
    <div className="job-drafts">
      {(documents.length > 0 || (form && !isSent)) && (
        <div className="row">
          {documents.map(({ id, slot }) => {
            const link = (
              <a key={id} className="button small" href={`#/cvs/${id}`}>
                {slotName(slot)}
              </a>
            );
            if (!keeping) return link;
            return (
              <span key={id} className="job-document">
                <input type="checkbox" className="tick" aria-label={`Discard the ${slotName(slot)} too`} title="Ticked: discarding this card throws it away too. Unticked: it stays in the library." checked={!keeping.kept.has(id)} onChange={(event) => keeping.onKeep(id, !event.target.checked)} />
                {link}
              </span>
            );
          })}
          {form && !isSent && (
            <a className="button small" href={form.url} target="_blank" rel="noreferrer">
              {form.isForm ? 'Open the form ↗' : 'Open the post to apply ↗'}
            </a>
          )}
        </div>
      )}
      {keeping && documents.length > 0 && <p className="hint">Discarding this throws away what's ticked. The rest stays in the library.</p>}
      {open.length > 0 && (
        <section className="job-needs">
          <h4>{open.length === 1 ? '1 question needs you' : `${open.length} questions need you`}</h4>
          {open.map(field)}
        </section>
      )}
      {rest.length > 0 && (
        <details className="job-text">
          <summary>
            {rest.length} {rest.length === 1 ? 'answer' : 'answers'}
          </summary>
          {rest.map((answer) =>
            writing.has(answer.id) ? (
              field(answer)
            ) : (
              <div key={answer.id} className="job-answer">
                <strong>{answer.question}</strong>
                <p>{answer.answer || 'Left blank.'}</p>
                {!isSent && (
                  <button type="button" className="ghost small" aria-label={`Edit the answer to ${answer.question}`} onClick={() => write(answer.id, { text: answer.answer, seen: answer })}>
                    Edit
                  </button>
                )}
              </div>
            ),
          )}
        </details>
      )}
    </div>
  );
}

interface FieldProps {
  answer: Answer;
  written: { text: string; seen: Answer } | undefined;
  /** Null leaves the answer as it was. */
  onWrite: (text: string | null) => void;
  onSaved: () => Promise<void>;
}

function AnswerField({ answer, written, onWrite, onSaved }: FieldProps) {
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
    <form className="job-answer" onSubmit={(event) => (event.preventDefault(), void save())}>
      <label>
        <strong>{question}</strong>
        {needs_input && <small className="warning">{needs_input}</small>}
        <textarea rows={3} maxLength={20_000} value={text} disabled={saving} onChange={(event) => onWrite(event.target.value)} />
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
