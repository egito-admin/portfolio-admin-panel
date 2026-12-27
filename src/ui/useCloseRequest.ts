/**
 * Closes what's open over the page the way the device does it: Escape on a computer, and the back
 * button or gesture on a phone, which then doesn't leave the page. The browser keeps the order
 * (CloseWatcher), so what opened last closes first.
 */
import { useEffect, useRef } from 'react';

/** TypeScript doesn't have it yet. */
interface CloseWatcher extends EventTarget {
  destroy: () => void;
}
declare global {
  interface Window {
    CloseWatcher?: new () => CloseWatcher;
  }
}

/** `isOn` is whether there's something to close now. */
export function useCloseRequest(onClose: () => void, isOn = true) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!isOn) return;
    const { CloseWatcher } = window;
    // Browsers from before 2026 only have the key.
    if (!CloseWatcher) {
      const onKey = (event: KeyboardEvent) => event.key === 'Escape' && !event.defaultPrevented && close.current();
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }
    let watcher: CloseWatcher;
    const watch = () => {
      watcher = new CloseWatcher();
      watcher.addEventListener('close', () => {
        // Each one hears a single request, and what's busy can stay open after it.
        watch();
        close.current();
      });
    };
    watch();
    return () => watcher.destroy();
  }, [isOn]);
}
