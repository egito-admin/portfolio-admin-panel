/**
 * Says when a newer panel was released than the one this tab runs. A tab that stays open keeps the
 * code it was opened with, which may not know what the database does now.
 */
import { useEffect, useState } from 'react';
import { builtAt } from '../content/release.ts';

/** How often to look. Coming back to the tab looks too. */
const LOOK = 10 * 60_000;

export function UpdateNotice() {
  const [isOld, setIsOld] = useState(false);
  useEffect(() => {
    const mine = builtAt(document.documentElement.outerHTML);
    // Only a build says when it was made.
    if (!mine || isOld) return;
    const look = () => {
      if (document.hidden) return;
      // Out of reach, it's asked again later.
      void fetch(import.meta.env.BASE_URL, { cache: 'no-store' }).then((page) => page.text()).then((page) => setIsOld(builtAt(page) > mine), () => {});
    };
    look();
    const timer = setInterval(look, LOOK);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [isOld]);

  if (!isOld) return null;
  return (
    <div className="notice-bar update-notice" role="status">
      <span>The panel was updated since you opened this tab. Reload it to use the new version.</span>
      <button type="button" className="small" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}
