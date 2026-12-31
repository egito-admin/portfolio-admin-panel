/** What's drafted for one job and what was asked about it, read again as Claude saves and as people type. */
import { useCallback, useEffect, useState } from 'react';
import { enter } from '../channel.ts';
import { useNews } from '../news.ts';
import { loadWork, type Work } from './application.ts';

const SETTLE = 1500;

export function useApplication(job: string) {
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(async () => setWork((await loadWork([job])).get(job)!), [job]);
  useEffect(() => {
    read().catch((failure: Error) => setError(failure.message));
  }, [read]);
  // Claude's saves say so one by one, so its drafts show up while it works.
  useNews('claude', () => void read().catch(() => {}));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Once they stop for a moment, and not on every letter.
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void read().catch(() => {}), SETTLE);
    };
    const seat = enter(`job:${job}`, { onMessage: (event) => (event === 'edit' || event === 'answer') && soon() });
    return () => {
      clearTimeout(timer);
      seat.leave();
    };
  }, [job, read]);
  return { work, read, error };
}
