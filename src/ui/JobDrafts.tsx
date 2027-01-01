/**
 * What's drafted for a job on its card in Changes, to review it: its documents with what was changed in each and a way
 * back, and the way to the answers of its form, which have a page of their own (AnswersPage.tsx).
 */
import { standingOf } from '../content/claude.ts';
import { needsYou, type Answer } from '../jobs/answers.ts';
import { changesTo, isAtWork, isSaid, lastAsk, stepsOn, type Step, type Work } from '../jobs/application.ts';
import { namesOfAll } from '../jobs/proposals.ts';
import { answersPath, jobPath } from '../jobs/route.ts';
import { applyAt, type Posted } from '../jobs/search.ts';
import { useRevert } from '../useRevert.tsx';
import { useNow } from './ClaudeBar.tsx';
import { JobSteps } from './JobSteps.tsx';
import { DocumentCheck } from './JobVoice.tsx';

interface Props {
  job: Posted & { id: string };
  work: Work;
  /** Reads it again, after anything that changed or was refused. */
  onChanged: () => Promise<void>;
  /** The documents that stay when the card is discarded, on a card that takes the others along. */
  keeping?: { kept: ReadonlySet<string>; onKeep: (id: string, keep: boolean) => void };
}

export function JobDrafts({ job, work, onChanged, keeping }: Props) {
  const { drafts, requests } = work;
  const { documents } = drafts;
  const now = useNow();
  const reverting = useRevert();
  const form = applyAt(job);
  const names = namesOfAll(documents);
  const revert = (step: Step) => void reverting.revert([step.action]).then(onChanged).catch(() => {});
  return (
    <div className="job-drafts">
      {reverting.dialog}
      <div className="row">
        {form && (
          <a className="button small" href={form.url} target="_blank" rel="noreferrer">
            {form.isForm ? 'Open the form ↗' : 'Open the post to apply ↗'}
          </a>
        )}
        <a className="button small" href={`#${jobPath(job.id)}`}>
          Its job
        </a>
      </div>
      {documents.map((document) => {
        const { id } = document;
        const name = names.get(id)!;
        return (
          <div key={id} className="job-item">
            <span className="job-document">
              {keeping && <input type="checkbox" className="tick" aria-label={`Discard the ${name} too`} title="Ticked: discarding this card throws it away too. Unticked: it stays in the library." checked={!keeping.kept.has(id)} onChange={(event) => keeping.onKeep(id, !event.target.checked)} />}
              <a className="button small" href={`#/cvs/${id}`}>
                {name}
              </a>
            </span>
            <JobSteps steps={changesTo(work, id)} name={`the ${name}`} isBusy={reverting.busy || isAtWork(requests, now, id)} onRevert={revert} />
            <DocumentCheck document={document} name={name} work={work} onChanged={onChanged} />
          </div>
        );
      })}
      {keeping && documents.length > 0 && <p className="hint">Discarding this throws away what's ticked. The rest stays in the library.</p>}
      {reverting.error && <p className="error">{reverting.error}</p>}
      {drafts.answers.length > 0 && <AnswersLine job={job.id} work={work} />}
    </div>
  );
}

/** The form's answers on its card: the way to them, and what's there to look at. */
function AnswersLine({ job, work }: { job: string; work: Work }) {
  const { answers } = work.drafts;
  const now = useNow();
  const count = (is: (answer: Answer) => boolean) => answers.filter(is).length;
  const needing = count(needsYou);
  const said = count(({ id }) => {
    const ask = lastAsk(work.requests, id);
    return ask !== null && isSaid(ask, standingOf(ask, now));
  });
  const changed = count(({ id }) => stepsOn(work.requests, id).length > 0);
  return (
    <div className="job-item job-answers">
      <a className="button small" href={`#${answersPath(job)}`}>
        Form answers
      </a>
      <small>{[answers.length === 1 ? '1 question' : `${answers.length} questions`, changed > 0 && `${changed} by Claude`].filter(Boolean).join(', ')}</small>
      {needing > 0 && <span className="badge warn">{needing === 1 ? '1 needs you' : `${needing} need you`}</span>}
      {said > 0 && <span className="badge info">{said === 1 ? 'Claude answered 1' : `Claude answered ${said}`}</span>}
    </div>
  );
}
