/** A document's files, read again whenever `stamp` changes. Null until they're read the first time. */
import { useCallback, useEffect, useState } from 'react';
import { loadFiles } from './api.ts';
import type { CvFile } from './files.ts';

const NONE: CvFile[] = [];

export function useFiles(id: string | undefined, stamp: unknown): { files: CvFile[] | null; error: string | null; reload: () => Promise<void> } {
  const [read, setRead] = useState<{ id: string; files: CvFile[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!id) return;
    try {
      const files = await loadFiles(id);
      // The same list stays the same object, so what's drawn from it isn't drawn again.
      setRead((before) => (before?.id === id && JSON.stringify(before.files) === JSON.stringify(files) ? before : { id, files }));
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [id]);
  useEffect(() => {
    reload();
  }, [reload, stamp]);
  return { files: !id ? NONE : read?.id === id ? read.files : null, error, reload };
}
