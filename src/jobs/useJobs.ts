/** The jobs, with what Claude wants to change about them, read again when anyone changes one. */
import { useCallback, useEffect, useState } from 'react';
import { dayHere } from '../content/time.ts';
import { useNews } from '../news.ts';
import { useWorkspace } from '../workspace.tsx';
import { loadJobs } from './api.ts';
import { withProposals, type ShownJob } from './proposals.ts';
import type { Job } from './stats.ts';

export function useJobs(): { jobs: ShownJob[] | null; error: string | null; read: () => Promise<void> } {
  const { jobProposals } = useWorkspace();
  const [saved, setSaved] = useState<Job[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(
    () =>
      loadJobs().then(
        (jobs) => (setSaved(jobs), setError(null)),
        (failure: Error) => setError(failure.message),
      ),
    [],
  );
  useEffect(() => void read(), [read]);
  useNews('jobs', () => void read());
  const jobs = saved && withProposals(saved, jobProposals).map((job) => ({ ...job, posted_at: job.posted_at && dayHere(job.posted_at) }));
  return { jobs, error, read };
}
