/** What's drafted for one job and what was asked about it, read again as Claude saves. */
import { useCallback, useEffect, useState } from 'react';
import { useNews } from '../news.ts';
import { loadWork, type Work } from './application.ts';

/** `isSaved` is false for a job that only waits to be added, which has none of it. */
export function useApplication(job: string, isSaved = true) {
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(async () => setWork((await loadWork([job])).get(job)!), [job]);
  useEffect(() => {
    if (isSaved) read().catch((failure: Error) => setError(failure.message));
  }, [isSaved, read]);
  // Claude's saves say so one by one, so its drafts show up while it works.
  useNews('claude', () => isSaved && void read().catch(() => {}));
  return { work, read, error };
}
