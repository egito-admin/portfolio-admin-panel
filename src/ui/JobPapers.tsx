/** The way from a job to all that was written for it: its CV, letter, email and form answers, and what was said with Claude about it. */
import { slotName, type Drafts } from '../jobs/proposals.ts';
import { answersPath } from '../jobs/route.ts';
import { PastButton } from './ClaudePast.tsx';

export const JobPapers = ({ job, name, drafts, isOnAnswers = false }: { job: string; name: string; drafts: Drafts; /** On the page of the answers themselves. */ isOnAnswers?: boolean }) => (
  <>
    {drafts.documents.map(({ id, slot }) => (
      <a key={id} className="button small" href={`#/cvs/${id}`}>
        {slotName(slot)}
      </a>
    ))}
    {!isOnAnswers && drafts.answers.length > 0 && (
      <a className="button small" href={`#${answersPath(job)}`}>
        Form answers
      </a>
    )}
    <PastButton subject={{ jobId: job }} name={name} />
  </>
);
