/**
 * What's drafted for a job: the way to its form, its documents, and the answers to it.
 * Its window has what filling in the form takes: a button that copies each answer, the PDFs, and what every form asks
 * for, and the answers (FormAnswers.tsx). Its card in Changes is only to review it, so the answers are one more document
 * there, with a page of their own (AnswersPage.tsx). Both show what Claude changed in each document, with a way back.
 */
import { useAuth } from '../auth.tsx';
import { ask as askAbout, useRequests } from '../claude.ts';
import { isClosed, standingOf } from '../content/claude.ts';
import { needsYou, type Answer } from '../jobs/answers.ts';
import { changesTo, isAtWork, isSaid, isUnchecked, lastAsk, stepsOn, type Step, type Work } from '../jobs/application.ts';
import { detachDocument } from '../jobs/attach.ts';
import { slotName } from '../jobs/proposals.ts';
import { answersPath, jobPath } from '../jobs/route.ts';
import { applyAt, type Posted } from '../jobs/search.ts';
import { useRevert } from '../useRevert.tsx';
import { useWho } from '../useWho.ts';
import { useNow } from './ClaudeBar.tsx';
import { FormAnswers } from './FormAnswers.tsx';
import { FormDetails } from './FormDetails.tsx';
import { JobAsk, VoiceCheck } from './JobAsk.tsx';
import { JobSteps } from './JobSteps.tsx';
import { ReadyDocument } from './ReadyDocument.tsx';

interface Props {
  job: Posted & { id: string };
  work: Work;
  /** Reads it again, after anything that changed or was refused. */
  onChanged: () => Promise<void>;
  /** It was sent, so nothing in it can change. */
  isSent?: boolean;
  /** On its card in Changes, where there's no form to fill in. */
  isCard?: boolean;
  /** The documents that stay when the card is discarded, on a card that takes the others along. */
  keeping?: { kept: ReadonlySet<string>; onKeep: (id: string, keep: boolean) => void };
}

export function JobDrafts({ job, work, onChanged, isSent = false, isCard = false, keeping }: Props) {
  const { drafts, requests, edits } = work;
  const { documents } = drafts;
  const { role } = useAuth();
  const { me } = useWho();
  /** A request about a CV or a letter isn't one of the job's. */
  const onDocuments = useRequests();
  const now = useNow();
  const reverting = useRevert();
  const form = applyAt(job);
  const revert = (step: Step) => void reverting.revert([step.action]).then(onChanged).catch(() => {});
  const stepsOf = (id: string, name: string) => <JobSteps steps={changesTo(work, id)} name={name} isBusy={reverting.busy || isAtWork(requests, now, id)} onRevert={revert} />;
  /** The Owner's own words are the voice, so only an Admin's are checked. */
  const canCheck = (id: string) => !isSent && role === 'admin' && isUnchecked(edits, id, me);
  /** Checking how a CV or a letter sounds, and that request while it's on its way. Its answer is over the text and on the Changes page. */
  const checkOf = (id: string, name: string) => {
    const request = onDocuments.find((one) => one.documentId === id && !one.stoppedAt && !isClosed(one) && !isSaid(one, standingOf(one, now)));
    if (request) return <JobAsk request={request} now={now} onDone={onChanged} />;
    return canCheck(id) && <VoiceCheck name={name} make={(words) => saveCheck(id, words)} onAsked={onChanged} />;
  };
  const toForm = form && !isSent && (
    <a className={`button ${isCard ? 'small' : 'primary'}`} href={form.url} target="_blank" rel="noreferrer">
      {form.isForm ? 'Open the form ↗' : 'Open the post to apply ↗'}
    </a>
  );
  return (
    <div className="job-drafts">
      {reverting.dialog}
      {(toForm || isCard) && (
        <div className="row">
          {toForm}
          {isCard && (
            <a className="button small" href={`#${jobPath(job.id)}`}>
              Its job
            </a>
          )}
        </div>
      )}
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
            <ReadyDocument document={document} onTakeOff={isSent || isAtWork(requests, now, document.id) ? undefined : () => detachDocument(document.id).then(onChanged)} />
          )}
          {stepsOf(document.id, `the ${slotName(document.slot)}`)}
          {checkOf(document.id, `the ${slotName(document.slot)}`)}
        </div>
      ))}
      {keeping && documents.length > 0 && <p className="hint">Discarding this throws away what's ticked. The rest stays in the library.</p>}
      {reverting.error && <p className="error">{reverting.error}</p>}
      {isCard ? drafts.answers.length > 0 && <AnswersLine job={job.id} work={work} /> : <FormAnswers job={job.id} work={work} onChanged={onChanged} isSent={isSent} />}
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

/** Asks about a CV or a letter, which goes by its document and not by the job. */
async function saveCheck(documentId: string, words: string): Promise<string> {
  const id = crypto.randomUUID();
  await askAbout(id, { documentId }, words, []);
  return id;
}
