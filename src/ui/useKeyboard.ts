/**
 * A phone's keyboard. The page shrinks when it opens (interactive-widget in index.html), and that's
 * the only sign of it a page gets.
 */
import { useEffect, useState } from 'react';
import { useCloseRequest } from './useCloseRequest.ts';

/** In pixels. The browser's own bars come and go too, and take less than this. */
const LEAST = 150;

/** What has the focus, also inside a shadow root, like the Visual editor's page. */
function focused() {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element as HTMLElement | null;
}

/** Whether the keyboard is open. */
function useKeyboard() {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    const touch = window.matchMedia('(pointer: coarse)');
    let [width, tallest] = [window.innerWidth, window.innerHeight];
    const onResize = () => {
      // Turned on its side, it's another height to compare with.
      tallest = window.innerWidth === width ? Math.max(tallest, window.innerHeight) : window.innerHeight;
      width = window.innerWidth;
      setIsOpen(touch.matches && tallest - window.innerHeight > LEAST);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isOpen;
}

/** The back button puts the keyboard away before it closes or leaves anything. When Android does that by itself, there's nothing left to do here, and the next press is for the page. */
export function useKeyboardClose() {
  useCloseRequest(() => focused()?.blur(), useKeyboard());
}
