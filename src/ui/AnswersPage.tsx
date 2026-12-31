/** The answers to one job's form, on a page of their own: to write them, copy them into the form, and see them again later. */
import { useCallback, useEffect, useState } from 'react';
import { jobOfAnswer } from '../jobs/answers.ts';
import { lastAsk } from '../jobs/application.ts';
import { loadJobs, type Now } from '../jobs/proposals.ts';
import type { AnswersPlace } from '../jobs/route.ts';
import { applyAt } from '../jobs/search.ts';
import { useApplication } from '../jobs/useApplication.ts';
import { useNews } from '../news.ts';
import { backTo } from './back.ts';
import { useNow } from './ClaudeBar.tsx';
import { FormAnswers } from './FormAnswers.tsx';
import { FormDetails } from './FormDetails.tsx';
import { JobAsk } from './JobAsk.tsx';
import { JobButton } from './JobButton.tsx';
import { JobPapers } from './JobPapers.tsx';

export function AnswersPage({ job, answer }: AnswersPlace) {
  const [found, setFound] = useState<string | null | undefined>(job ?? undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (answer) jobOfAnswer(answer).then(setFound, (failure: Error) => setError(failure.message));
  }, [answer]);
  if (error) return <p className="error">{error}</p>;
  if (found === undefined) return <p className="empty">Opening…</p>;
  if (found === null) return <Gone />;
  return <Answers job={found} at={answer} />;
}

const Gone = () => (
  <p className="empty">
    These answers don't exist anymore. <a href="#/cvs">Back to the documents</a>
  </p>
);

function Answers({ job: id, at }: { job: string; at: string | null }) {
  const [job, setJob] = useState<Now | null | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const { work, read, error } = useApplication(id);
  const now = useNow();
  const load = useCallback(() => loadJobs([id]).then((jobs) => (setJob(jobs.get(id) ?? null), setFailure(null)), (problem: Error) => setFailure(problem.message)), [id]);
  useEffect(() => void load(), [load]);
  useNews('jobs', () => void load());
  if (failure ?? error) return <p className="error">{failure ?? error}</p>;
  if (job === undefined || !work) return <p className="empty">Opening…</p>;
  if (job === null) return <Gone />;
  const form = applyAt(job);
  const ask = lastAsk(work.requests, null);
  return (
    <div className="page answers-page">
      <div className="page-head">
        <a className="small" {...backTo('/cvs')}>
          ← Form answers
        </a>
        <h1>{job.title}</h1>
        <p>
          {job.company}
          {job.is_applied && '. It was sent, so these stay as they are.'}
        </p>
        <div className="row job-papers">
          <JobButton job={id} isSmall />
          <JobPapers job={id} name={job.title} drafts={work.drafts} isOnAnswers />
          {form && !job.is_applied && (
            <a className="button small primary" href={form.url} target="_blank" rel="noreferrer">
              {form.isForm ? 'Open the form ↗' : 'Open the post to apply ↗'}
            </a>
          )}
        </div>
      </div>
      {ask && !job.is_applied && <JobAsk request={ask} now={now} onDone={read} />}
      {!job.is_applied && <FormDetails />}
      {work.drafts.answers.length ? <FormAnswers job={id} work={work} onChanged={read} isSent={job.is_applied} at={at} /> : <p className="empty">This job has no form answers yet. Claude writes them when you ask it to draft the application.</p>}
    </div>
  );
}
