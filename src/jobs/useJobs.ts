/** The jobs, with what Claude wants to change about them and what it was asked to draft, read again when anyone changes one. */
import { useCallback, useEffect, useState } from 'react';
import { dayHere } from '../content/time.ts';
import { useNews } from '../news.ts';
import { useWorkspace } from '../workspace.tsx';
import { loadJobs } from './api.ts';
import { askOf, loadAsks, type JobAsk } from './draft.ts';
import { withProposals, type ShownJob } from './proposals.ts';
import type { Job } from './stats.ts';

/** How often to look whether a Claude at work went silent. */
const LOOK = 20_000;

/** Where each job is with Claude, by the job. Only the ones that wait for it or for a person. */
export function useAsks(): { asks: Map<string, JobAsk>; readAsks: () => Promise<void> } {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof loadAsks>>>(new Map());
  const [now, setNow] = useState(Date.now);
  // Without them the list only doesn't say which ones Claude has.
  const readAsks = useCallback(() => loadAsks().then((read) => (setRows(read), setNow(Date.now())), () => {}), []);
  useEffect(() => void readAsks(), [readAsks]);
  useNews('claude', () => void readAsks());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), LOOK);
    return () => clearInterval(timer);
  }, []);
  const asks = new Map([...rows].flatMap(([job, row]) => { const ask = askOf(row, now); return ask ? [[job, ask] as const] : []; }));
  return { asks, readAsks };
}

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
