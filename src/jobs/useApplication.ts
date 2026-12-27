/** What's drafted for one job and what Claude was last asked about it, read again as Claude saves. */
import { useCallback, useEffect, useState } from 'react';
import type { ClaudeRequest } from '../content/claude.ts';
import { useNews } from '../news.ts';
import { loadAsk } from './draft.ts';
import { loadDrafts, type Drafts } from './proposals.ts';

/** `isSaved` is false for a job that only waits to be added, which has none of it. */
export function useApplication(job: string, isSaved = true) {
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [ask, setAsk] = useState<ClaudeRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const readDrafts = useCallback(async () => setDrafts((await loadDrafts([job])).get(job)!), [job]);
  const readAsk = useCallback(async () => setAsk(await loadAsk(job)), [job]);
  useEffect(() => {
    if (isSaved) Promise.all([readDrafts(), readAsk()]).catch((failure: Error) => setError(failure.message));
  }, [isSaved, readDrafts, readAsk]);
  // Claude's saves say so one by one, so its drafts show up while it works.
  useNews('claude', () => isSaved && void Promise.all([readAsk(), readDrafts()]).catch(() => {}));
  return { drafts, readDrafts, ask, error };
}
