/** The addresses of a job and of the answers to its form. A job opens in the list it's in: the new ones or the applications (JobsPage.tsx). */
import { useEffect } from 'react';

export const jobPath = (id: string) => `/jobs?job=${id}`;
/** The job in an address of the Jobs page. */
export const jobIn = (path: string) => /\?job=([0-9a-f-]{36})$/.exec(path)?.[1] ?? null;

/** The job a link asked for. `onOpened` forgets it, so it doesn't open again with the next list. */
export interface AskedJob {
  id: string | null;
  onOpened: () => void;
}
export function useAskedJob({ id, onOpened }: AskedJob, open: (job: string) => void) {
  useEffect(() => {
    if (!id) return;
    open(id);
    onOpened();
    // Both are made anew on each draw, and it opens once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}

/** Where the answers to a job's form open: by the job, or by one of its answers. */
export const answersPath = (job: string) => `/answers/${job}`;
export const answerPath = (answer: string) => `/answers?answer=${answer}`;
export interface AnswersPlace {
  job: string | null;
  answer: string | null;
}
export function answersRoute(path: string): AnswersPlace | null {
  const [, job, answer] = /^\/answers(?:\/([0-9a-f-]{36})|\?answer=([0-9a-f-]{36}))$/.exec(path) ?? [];
  return job || answer ? { job: job ?? null, answer: answer ?? null } : null;
}
