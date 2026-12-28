/** What Claude changed in a document or an answer of an application, each with the text before and after and its own way back. */
import { useState } from 'react';
import { loadTexts } from '../claude.ts';
import { claudePath, isCompared, textKey, verbOf, type ClaudeEdit } from '../content/claude.ts';
import { ago } from '../content/time.ts';
import type { Step } from '../jobs/application.ts';
import { Details } from './ClaudeActions.tsx';
import { TextDiff } from './DiffView.tsx';

interface Props {
  /** The newest first. */
  steps: Step[];
  /** What the text says now, when that's known. */
  text?: string;
  /** What it's called, for who only hears the buttons. */
  name: string;
  isBusy: boolean;
  onRevert: (step: Step) => void;
}

export function JobSteps({ steps: [last, ...earlier], ...props }: Props) {
  if (!last) return null;
  return (
    <div className="job-steps">
      <StepLine key={last.action.id} step={last} {...props} />
      {earlier.length > 0 && (
        <details>
          <summary>{earlier.length === 1 ? '1 earlier change' : `${earlier.length} earlier changes`}</summary>
          {earlier.map((step) => (
            <StepLine key={step.action.id} step={step} {...props} text={undefined} />
          ))}
        </details>
      )}
    </div>
  );
}

function StepLine({ step, text, name, isBusy, onRevert }: Omit<Props, 'steps'> & { step: Step }) {
  const { action, request } = step;
  const [edit, setEdit] = useState<ClaudeEdit | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read again each time it opens, since Claude can add to its last change while it works.
  const read = () => void loadTexts([action]).then(([found]) => (setEdit(found ?? null), setError(null)), (failure: Error) => setError(failure.message));
  const title = (
    <>
      <span className={`claude-verb ${action.action}`}>{verbOf(action)}</span> <small title={new Date(action.madeAt).toLocaleString()}>{ago(action.madeAt)}</small>
    </>
  );
  return (
    <div className="job-step">
      {action.isText ? (
        <details onToggle={(event) => event.currentTarget.open && read()}>
          <summary>
            {title} <span className="job-step-open">Before and after</span>
          </summary>
          {error ? <p className="error">{error}</p> : edit ? <TextDiff before={edit.before} after={edit.after} isNew={false} /> : <p className="hint">Loading…</p>}
          {edit && text !== undefined && text !== edit.after && <p className="hint">Someone changed it after Claude, so it says something else now.</p>}
          {isCompared(action) && (
            <a className="button small" href={`#${claudePath(request)}?${textKey(action)}`}>
              {action.kind === 'answer' ? 'See it side by side' : 'See its pages'}
            </a>
          )}
        </details>
      ) : (
        <div>
          {title} <Details action={action} />
        </div>
      )}
      <button type="button" className="small" disabled={isBusy} aria-label={`Revert: ${verbOf(action)} ${name}`} onClick={() => onRevert(step)}>
        Revert
      </button>
    </div>
  );
}
