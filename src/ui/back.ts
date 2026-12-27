/** Going back a screen, so a phone's back button and the panel's own arrows agree on where that is. */
import type { MouseEvent } from 'react';

/** To the last screen, or to `otherwise` when the panel was opened on this one. */
export function goBack(otherwise: string) {
  const { navigation } = window as { navigation?: Navigation };
  // Browsers from before 2026 only have the count, which includes other sites.
  if (navigation?.canGoBack ?? window.history.length > 1) window.history.back();
  else window.location.replace(`#${otherwise}`);
}

/** To the screen this one belongs under, without leaving this one in the way of the back button. */
export function leaveTo(path: string) {
  const { navigation } = window as { navigation?: Navigation };
  const last = navigation?.currentEntry && navigation.entries()[navigation.currentEntry.index - 1]?.url;
  if (last && new URL(last).hash === `#${path}`) window.history.back();
  else window.location.replace(`#${path}`);
}

/** For a link that does the same. A new tab or window is the browser's own. */
export const backTo = (path: string) => ({
  href: `#${path}`,
  onClick: (event: MouseEvent) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    leaveTo(path);
  },
});
