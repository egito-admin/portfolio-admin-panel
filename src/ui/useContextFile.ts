/** A context file open in its editor: its text and how it's saved (contextText.ts), and who else has it open (useCursors.ts). */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { loadStanding, saveText } from '../contextApi.ts';
import { ContextText, versionOf } from '../contextText.ts';
import { useNews } from '../news.ts';
import { useWho } from '../useWho.ts';
import { useCursors, type Caret } from './useCursors.ts';

/** The page is made anew for each file, so `path` stays the same. */
export function useContextFile(path: string) {
  const { me } = useWho();
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const latest = useRef(me);
  latest.current = me;
  const [doc] = useState(() => new ContextText(path, { read: loadStanding, save: (...typed) => saveText(...typed, latest.current!) }, redraw));
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => doc.read().then(() => setError(null), (failure: Error) => setError(failure.message)), [doc]);
  useEffect(() => {
    void read();
    // Opening another page right after an edit saves it now.
    return () => void doc.flush().catch(() => {});
  }, [read, doc]);
  useNews('context', () => void read());

  // Leaving before a save is through asks first.
  const isBusy = !doc.isSaved;
  useEffect(() => {
    if (!isBusy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isBusy]);

  return { doc, read, /** It couldn't be read. */ error };
}

/** `onNotes` has to stay the same function. */
export function useContextLive({ doc, read, caret, onNotes, withClaude }: Pick<ReturnType<typeof useContextFile>, 'doc' | 'read'> & { caret: () => Caret | null; onNotes: () => void; withClaude: boolean }) {
  const version = doc.standing ? versionOf(doc.standing) : '';
  const shared = useMemo(() => ({ body: doc.shared, version }), [doc.shared, version]);
  const live = useCursors({
    topic: `context:${doc.path}`,
    body: doc.text,
    shared,
    isSaved: doc.isSaved,
    isClaudes: doc.standing?.waiting?.through_app === true,
    readAgain: read,
    onOther: useCallback((event: string) => void (event === 'notes' && onNotes()), [onNotes]),
    isVisual: false,
    caret,
    withClaude,
  });
  doc.isTogether = live.peers.length > 0 || withClaude;
  return live;
}
