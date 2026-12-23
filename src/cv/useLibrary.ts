/**
 * Every CV, layout, folder and category, how many comments each has, the checks' words and who's who, for the library and the editor. It
 * keeps up with what others add, rename or delete. Their texts are read again only for the
 * documents named with `follow`, since a CV that's open brings its own.
 */
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth.tsx';
import { NOBODY_COLOR } from '../content/colors.ts';
import { readPeople, usePeople } from '../people.ts';
import { loadCategories, loadCv, loadCvs, loadFolders, loadNoteCounts, loadRules, type Category, type CvDocument, type Folder } from './api.ts';
import { enter, type Seat } from './channel.ts';
import type { Rules } from './checks.ts';

/** How often the library is read while the channel is down, and nothing tells it about changes. */
const ASK = 30_000;
const askWhileDown = (seat: Seat, read: () => void) => setInterval(() => !seat.isUp() && !document.hidden && read(), ASK);

export function useLibrary() {
  const { session } = useAuth();
  const [documents, setDocuments] = useState<CvDocument[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [rules, setRules] = useState<Rules>({ never: [], companies: [] });
  const [noteCounts, setNoteCounts] = useState<Record<string, number>>({});
  const people = usePeople();
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    // Someone may have changed their color. Without the list, only names and colors are missing.
    readPeople().catch(() => {});
    try {
      const [cvs, places, kinds, words, counts] = await Promise.all([loadCvs(), loadFolders(), loadCategories(), loadRules(), loadNoteCounts()]);
      setDocuments(cvs);
      setFolders(places);
      setCategories(kinds);
      setRules(words);
      setNoteCounts(counts);
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Several changes in a row, like an upload of five files, are read once.
    const soon = () => void (timer ??= setTimeout(() => ((timer = undefined), reload()), 400));
    let joined = false;
    const seat = enter('cvs', { onMessage: soon, onUp: () => (joined ? soon() : (joined = true)) });
    const asking = askWhileDown(seat, soon);
    return () => {
      clearInterval(asking);
      clearTimeout(timer);
      seat.leave();
    };
  }, [reload]);

  /** Keeps one document's text as it is in the database, until the answer is called. */
  const follow = useCallback((id: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      timer = undefined;
      const fresh = await loadCv(id).catch(() => null);
      if (fresh) setDocuments((all) => all?.map((item) => (item.id === id ? fresh : item)) ?? null);
    };
    const seat = enter(`cv:${id}`, { onMessage: (event) => void (event === 'edit' && (timer ??= setTimeout(read, 300))), onUp: read });
    const asking = askWhileDown(seat, read);
    return () => {
      clearInterval(asking);
      clearTimeout(timer);
      seat.leave();
    };
  }, []);

  /** Takes the text an editor had when it closed, so opening that CV again starts from there. */
  const keep = useCallback((id: string, saved: { content: string; version: number }) => {
    setDocuments((all) => all?.map((item) => (item.id === id && item.version < saved.version ? { ...item, ...saved } : item)) ?? null);
  }, []);

  const me = session?.user.id;
  const nameOf = useCallback(
    (user: string | null) => {
      const member = people.find((item) => item.userId === user);
      return user !== null && user === me ? 'You' : member?.displayName || member?.email || 'Someone';
    },
    [people, me],
  );
  const colorOf = useCallback((user: string | null) => people.find((item) => item.userId === user)?.color ?? NOBODY_COLOR, [people]);
  return { documents, folders, categories, rules, noteCounts, error, reload, follow, keep, nameOf, colorOf, me };
}
