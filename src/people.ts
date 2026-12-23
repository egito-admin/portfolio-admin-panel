/**
 * Everyone with a role in the panel, their names and their colors. One list for the whole
 * panel, so a color changed in one place shows everywhere at once.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { loadMembers, sayOnline, type Member } from './api.ts';

const NONE: Member[] = [];
let people = NONE;
let reading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Reads the list again. */
export async function readPeople(): Promise<void> {
  const fresh = await loadMembers();
  // The same list keeps its identity, so nothing is drawn again for no change.
  if (JSON.stringify(fresh) !== JSON.stringify(people)) people = fresh;
  for (const listener of listeners) listener();
}

export function usePeople(): Member[] {
  const now = useSyncExternalStore(subscribe, () => people);
  useEffect(() => {
    // Without it, names and colors are only missing, and the People page says why.
    if (people === NONE) reading ??= readPeople().catch(() => {}).finally(() => (reading = null));
  }, []);
  return now;
}

/** The database counts someone as online for two minutes after each time. */
const EVERY = 60_000;

/** Tells the others you're online while the panel is on your screen. A tab left open behind others doesn't count. */
export function useSayOnline() {
  useEffect(() => {
    // One that gets lost is made up for by the next.
    const say = () => void (document.hidden || sayOnline().catch(() => {}));
    say();
    const timer = setInterval(say, EVERY);
    document.addEventListener('visibilitychange', say);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', say);
    };
  }, []);
}
