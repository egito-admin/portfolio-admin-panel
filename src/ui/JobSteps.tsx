/** What Claude and people changed in a document or an answer, each with who did it and the text before and after. What Claude did has its own way back. */
import { useState } from 'react';
import { loadTexts } from '../claude.ts';
import { isCompared, verbOf, type ClaudeEdit } from '../content/claude.ts';
import { actionFile } from '../content/groups.ts';
import { ago } from '../content/time.ts';
import { readable } from '../cv/email.ts';
import type { HandEdit, Step } from '../jobs/application.ts';
import { useWho } from '../useWho.ts';
import { Details } from './ClaudeActions.tsx';
import { TextDiff } from './DiffView.tsx';
import { useChangesPath } from './useChangesPath.ts';

interface Props {
  /** The newest first. */
  steps: (Step | HandEdit)[];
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
      <ChangeLine step={last} {...props} />
      {earlier.length > 0 && (
        <details>
          <summary>{earlier.length === 1 ? '1 earlier change' : `${earlier.length} earlier changes`}</summary>
          {earlier.map((step) => (
            <ChangeLine key={'action' in step ? `claude ${step.action.id}` : `hand ${step.id}`} step={step} {...props} text={undefined} />
          ))}
        </details>
      )}
    </div>
  );
}

const ChangeLine = ({ step, ...props }: Omit<Props, 'steps'> & { step: Step | HandEdit }) => ('action' in step ? <StepLine key={step.action.id} step={step} {...props} /> : <HandLine key={step.id} edit={step} />);

function HandLine({ edit: { madeBy, madeAt, load } }: { edit: HandEdit }) {
  const { nameOf } = useWho();
  const [text, setText] = useState<{ before: string; after: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read again each time it opens, since whoever is writing adds to it.
  const read = () => void load().then((found) => (setText(found), setError(null)), (failure: Error) => setError(failure.message));
  return (
    <div className="job-step">
      <details onToggle={(event) => event.currentTarget.open && read()}>
        <summary>
          <strong>{nameOf(madeBy)}</strong> edited it <small title={new Date(madeAt).toLocaleString()}>{ago(madeAt)}</small> <span className="job-step-open">Before and after</span>
        </summary>
        {error ? <p className="error">{error}</p> : text ? <TextDiff before={readable(text.before)} after={readable(text.after)} isNew={false} /> : <p className="hint">Loading…</p>}
      </details>
    </div>
  );
}

function StepLine({ step, text, name, isBusy, onRevert }: Omit<Props, 'steps'> & { step: Step }) {
  const { action, request } = step;
  const changesPath = useChangesPath();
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
    <div className="job-step" data-file={actionFile(action)}>
      {action.isText ? (
        <details onToggle={(event) => event.currentTarget.open && read()}>
          <summary>
            {title} <span className="job-step-open">Before and after</span>
          </summary>
          {error ? <p className="error">{error}</p> : edit ? <TextDiff before={readable(edit.before)} after={readable(edit.after)} isNew={false} /> : <p className="hint">Loading…</p>}
          {edit && text !== undefined && text !== edit.after && <p className="hint">Someone changed it after Claude, so it says something else now.</p>}
          {isCompared(action) && (
            <a className="button small" href={`#${changesPath(request, action)}`}>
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
