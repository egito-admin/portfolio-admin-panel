/**
 * Two drawn sides that scroll together, by how far down each is, since they differ in length.
 * `boxes` gives the ones that scroll, read again whenever something in `drawn` changes. What it
 * returns wraps going to a change: while both sides go to theirs, neither takes the other along.
 */
import { useEffect, useRef } from 'react';

export function useScrollTogether(boxes: () => (HTMLElement | null | undefined)[], drawn: unknown[]) {
  const going = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const [a, b] = boxes();
    if (!a || !b) return;
    let leader: HTMLElement | null = null;
    const follow = (from: HTMLElement, to: HTMLElement) => () => {
      if (going.current || (leader && leader !== from)) return;
      leader = from;
      const ratio = from.scrollTop / Math.max(1, from.scrollHeight - from.clientHeight);
      to.scrollTop = ratio * (to.scrollHeight - to.clientHeight);
      requestAnimationFrame(() => (leader = null));
    };
    const onA = follow(a, b);
    const onB = follow(b, a);
    a.addEventListener('scroll', onA);
    b.addEventListener('scroll', onB);
    return () => {
      a.removeEventListener('scroll', onA);
      b.removeEventListener('scroll', onB);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, drawn);
  return (show: () => void) => () => {
    clearTimeout(going.current);
    going.current = setTimeout(() => (going.current = undefined), 1200);
    show();
  };
}
