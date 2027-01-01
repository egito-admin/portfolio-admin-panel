/** What sending an application takes, in the job's window: the way to its form, and what every form asks for. The answers to its questions are under the post (AnswersFold). */
import { useState } from 'react';
import { needsYou } from '../jobs/answers.ts';
import type { Work } from '../jobs/application.ts';
import { slotName } from '../jobs/proposals.ts';
import { applyAt, type Posted } from '../jobs/search.ts';
import { DocumentCheck } from './JobVoice.tsx';
import { FormAnswers } from './FormAnswers.tsx';
import { FormDetails } from './FormDetails.tsx';

interface Props {
  job: Posted & { id: string; is_applied: boolean };
  work: Work;
  onChanged: () => Promise<void>;
}

export function JobApply({ job, work, onChanged }: Props) {
  const { documents, answers } = work.drafts;
  const form = applyAt(job);
  return (
    <section>
      <h3>The application</h3>
      {documents.length + answers.length === 0 ? (
        <p className="hint">Nothing is drafted for it yet.</p>
      ) : (
        <div className="job-drafts">
          {form && (
            <div className="row">
              <a className="button primary" href={form.url} target="_blank" rel="noreferrer">
                {form.isForm ? 'Open the form ↗' : 'Open the post to apply ↗'}
              </a>
            </div>
          )}
          <FormDetails />
          {documents.map((document) => (
            <DocumentCheck key={document.id} document={document} name={slotName(document.slot)} work={work} onChanged={onChanged} />
          ))}
        </div>
      )}
    </section>
  );
}

/** The answers to its form, folded until one of them needs someone. */
export function AnswersFold({ job: { id, is_applied }, work, onChanged }: Props) {
  const { answers } = work.drafts;
  const needing = is_applied ? 0 : answers.filter(needsYou).length;
  const [isOpen, setIsOpen] = useState(needing > 0);
  if (!answers.length) return null;
  return (
    <details className="job-text job-fold" open={isOpen} onToggle={(event) => event.target === event.currentTarget && setIsOpen(event.currentTarget.open)}>
      <summary>
        Form answers <small>{answers.length === 1 ? '1 question' : `${answers.length} questions`}</small>
        {needing > 0 && <span className="badge warn">{needing === 1 ? '1 needs you' : `${needing} need you`}</span>}
      </summary>
      {isOpen && <FormAnswers job={id} work={work} onChanged={onChanged} isSent={is_applied} withChanges={false} />}
    </details>
  );
}
