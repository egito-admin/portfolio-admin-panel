/**
 * Everyone with a role in the panel, their names and their colors. One list for the whole
 * panel, so a color changed in one place shows everywhere at once.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { loadMembers, sayOnline, type Member } from './api.ts';
import { useAuth } from './auth.tsx';
import { enter, type Seat } from './channel.ts';
import { useNews } from './news.ts';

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

/** Everyone with the panel on their screen, or null while the channel that says so is down. */
let online: ReadonlySet<string> | null = null;
const onlineListeners = new Set<() => void>();
const subscribeOnline = (listener: () => void) => {
  onlineListeners.add(listener);
  return () => void onlineListeners.delete(listener);
};

/** Whether someone is online right now, or null when it can't be told. */
export const useIsOnline = (user: string | undefined): boolean | null =>
  useSyncExternalStore(subscribeOnline, () => (online && user !== undefined ? online.has(user) : null));

/** How often the database is told, for "Last online". */
const EVERY = 60_000;
/** How long the panel can be out of sight, like during a look at another tab, before it counts as gone. */
const AWAY = 30_000;

/** Keeps everyone's names, colors and roles up to date, and shows the others you're online while the panel is on your screen. */
export function usePresence() {
  const { session, refreshRole } = useAuth();
  // Someone's role can be the one of whoever is looking.
  useNews('people', () => void Promise.all([readPeople(), refreshRole()]).catch(() => {}));

  const me = session?.user.id;
  useEffect(() => {
    if (!me) return;
    let seat: Seat | undefined;
    const here = enter('posts', {
      onMessage: () => {},
      onPeers: (peers) => {
        // Also called by `enter` itself, when the channel is up.
        online = seat?.isUp() !== false ? new Set([me, ...peers.values()]) : null;
        for (const listener of onlineListeners) listener();
      },
    });
    seat = here;
    // One that gets lost is made up for by the next.
    const say = () => void (document.hidden || sayOnline().catch(() => {}));
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(leaving);
      if (document.hidden) leaving = setTimeout(() => here.show(null), AWAY);
      else here.show(me);
      say();
    };
    look();
    const timer = setInterval(say, EVERY);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      clearTimeout(leaving);
      document.removeEventListener('visibilitychange', look);
      here.show(null);
      here.leave();
      online = null;
    };
  }, [me]);
}
