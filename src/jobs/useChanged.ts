/** What Claude and people changed in a job's drafts, for its history, read again with them. */
import { useEffect, useState } from 'react';
import type { Work } from './application.ts';
import { groupChanges, loadClaudeChanges, type Changed } from './changes.ts';

export function useChanged(work: Work | null) {
  const [changed, setChanged] = useState<Changed[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!work) return;
    let isHere = true;
    const { drafts, edits } = work;
    loadClaudeChanges([...drafts.documents, ...drafts.answers].map(({ id }) => id)).then(
      (claudes) => isHere && (setChanged(groupChanges(drafts, claudes, edits)), setError(null)),
      (failure: Error) => isHere && setError(failure.message),
    );
    return () => {
      isHere = false;
    };
  }, [work]);
  return { changed, error };
}
