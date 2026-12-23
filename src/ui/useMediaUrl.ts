/** An address that shows one of the site's pictures or clips, or null until it's known. */
import { useCallback, useEffect, useState } from 'react';
import { rawUrl } from '../content/history.ts';
import { useWorkspace } from '../workspace.tsx';

/** Finds a file's address. The workspace only knows the files the panel edits. The site's others are read from the same commit. */
export function useFindUrl() {
  const { content, urlOf } = useWorkspace();
  return useCallback(async (path: string) => (await urlOf(path)) ?? (content ? rawUrl(content.sha, path) : null), [content, urlOf]);
}

export function useMediaUrl(path: string): string | null {
  const find = useFindUrl();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    find(path).then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
  }, [path, find]);
  return url;
}
