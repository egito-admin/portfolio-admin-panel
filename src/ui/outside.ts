/**
 * When a pop-up closes by itself: on a press anywhere outside of it, the pages shown inside
 * frames included. What opened it is the exception. A click on that closes it too, and is
 * used up by that, so it doesn't open it again.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

interface PopUp {
  panel: RefObject<HTMLElement | null>;
  opener: Element | null;
  close: () => void;
}

const popUps = new Set<PopUp>();
const watched = new WeakSet<Document>();

/** What a click is on: the whole button, not the icon in it. */
const CONTROLS = 'button, a, summary, figure, select, label';
/** What was just clicked, only until whatever that click opens is on the page. */
let clicked: Element | null = null;

/** Its place in the page, also when it's in a shadow root. */
const isIn = (event: Event, element: Element | null) => element !== null && event.composedPath().includes(element);

const onDown = (event: Event) => {
  for (const popUp of popUps) if (!isIn(event, popUp.panel.current) && !isIn(event, popUp.opener)) popUp.close();
};

const onClick = (event: Event) => {
  for (const popUp of popUps) {
    if (!isIn(event, popUp.opener) || isIn(event, popUp.panel.current)) continue;
    event.stopPropagation();
    event.preventDefault();
    popUp.close();
    return;
  }
  const target = event.composedPath()[0] as Element;
  clicked = target.closest?.(CONTROLS) ?? target;
  setTimeout(() => (clicked = null));
};

/** Presses inside a frame never reach the page around it, so a frame's own page is given here once it's loaded. */
export function watchPresses(page: Document) {
  if (watched.has(page)) return;
  watched.add(page);
  page.addEventListener('pointerdown', onDown, true);
  page.addEventListener('click', onClick, true);
}
watchPresses(document);

// Another site's page, like a trailer, can't be listened to. Pressing it takes the focus there, which shows from here.
window.addEventListener('blur', () =>
  setTimeout(() => {
    let frame = document.activeElement;
    while (frame?.shadowRoot?.activeElement) frame = frame.shadowRoot.activeElement;
    if (!(frame instanceof HTMLIFrameElement) || (frame.contentDocument && watched.has(frame.contentDocument))) return;
    for (const popUp of popUps) if (!popUp.panel.current?.contains(frame)) popUp.close();
  }),
);

export function useCloseOutside(panel: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const popUp: PopUp = { panel, opener: clicked, close: () => close.current() };
    popUps.add(popUp);
    return () => void popUps.delete(popUp);
  }, [panel]);
}
