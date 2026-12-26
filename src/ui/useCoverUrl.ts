/** An address that shows a cover, or null while it isn't known and when there's none. */
import { useEffect, useState } from 'react';
import type { Source } from '../workspace.tsx';

export function useCoverUrl(cover: string | null, urlOf: Source['urlOf']): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    if (cover === null) setUrl(null);
    else urlOf(cover).then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
  }, [cover, urlOf]);
  return url;
}
