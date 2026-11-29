import { useEffect, useState } from 'react';

/** Under this width the editor and the preview don't fit side by side, so they become tabs. */
const NARROW = '(max-width: 899px)';

/** Whether the window is phone-sized, kept up to date as it's resized or turned. */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
}
