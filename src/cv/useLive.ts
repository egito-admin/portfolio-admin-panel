/**
 * A text open for live editing, of a CV or of anything else with a channel: whether it's saved, who else
 * is in it and their cursors. The channel brings everything at once. Without it (a blocked network, the
 * free plan's limit) the text still saves, and the news is asked for every few seconds.
 */
import type { EditorView } from '@codemirror/view';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { pullCv, pushCv, type CvDocument } from './api.ts';
import { enter, TAB, type Seat } from '../channel.ts';
import { CLAUDE, claudeFor } from '../content/claude.ts';
import { keepCursors, setCursor } from '../content/cursors.ts';
import { peersOf } from '../ui/Peers.tsx';
import { LiveText, type Announced, type Transport } from './live.ts';

/** How often to ask what's new with the channel down, and how often to make sure with it up. */
const ASK = 5_000;
const MAKE_SURE = 30_000;
/** The least time between two messages about where the cursor is. */
const CURSOR = 330;

interface Spoken {
  tab: string;
  user: string;
  version: number;
  anchor: number;
  head: number;
  answer?: string;
}

/** What the last moment of typing left goes out after the editor closed. Leaving the page before that asks first. */
function finish(live: LiveText) {
  if (!live.status().pending) return;
  window.addEventListener('beforeunload', warn);
  live.finish().finally(() => window.removeEventListener('beforeunload', warn));
}
const warn = (event: BeforeUnloadEvent) => event.preventDefault();

interface Seen {
  me: string | undefined;
  nameOf: (user: string | null) => string;
  colorOf: (user: string | null) => string;
  view: () => EditorView | null;
  onNotes: () => void;
  /** Claude is at work on it, so where it edited last is shown. */
  withClaude: boolean;
}

interface Live extends Seen {
  /** What it starts with. */
  text: { content: string; version: number };
  transport: Transport;
  channel: string;
  /** Which text of the channel it is, where one has several, like the answers of a job. What's said there names it. */
  part?: string;
}

export const useLive = ({ cv, ...seen }: Seen & { cv: CvDocument }) => useLiveText({ ...seen, text: cv, transport: { push: (...edit) => pushCv(cv.id, ...edit), pull: (base) => pullCv(cv.id, base) }, channel: `cv:${cv.id}` });

export function useLiveText({ text: start, transport, channel, part, me, nameOf, colorOf, view, onNotes, withClaude }: Live) {
  const [live] = useState(() => new LiveText({ content: start.content, version: start.version, transport }));
  const status = useSyncExternalStore(live.subscribe, live.status);
  const [text, setText] = useState(start.content);
  const [tabs, setTabs] = useState<Map<string, string>>(new Map());
  const [up, setUp] = useState(true);
  const seat = useRef<Seat | null>(null);
  const latest = useRef({ nameOf, colorOf, onNotes, view, withClaude });
  latest.current = { nameOf, colorOf, onNotes, view, withClaude };
  /** Leaves only the cursors of whoever is here, which may be Claude. */
  const keepThose = (peers: Map<string, string>) => latest.current.view()?.dispatch({ effects: keepCursors.of(new Set([...peers.keys(), ...(latest.current.withClaude ? [CLAUDE] : [])])) });
  const keepNow = useRef(keepThose);
  keepNow.current = keepThose;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => keepNow.current(tabs), [withClaude]);

  useEffect(() => {
    if (!me) return;
    let moves = 0;
    /** A cursor in a version that hasn't arrived here yet, by tab. */
    const early = new Map<string, Spoken>();
    const show = (cursor: Spoken) => {
      const editor = latest.current.view();
      const place = live.place(cursor.version, Math.min(cursor.anchor, cursor.head), Math.max(cursor.anchor, cursor.head));
      if (!editor || !place) return void early.set(cursor.tab, cursor);
      const [anchor, head] = cursor.anchor <= cursor.head ? [place.from, place.to] : [place.to, place.from];
      early.delete(cursor.tab);
      const name = cursor.user === me ? 'You, in another tab' : latest.current.nameOf(cursor.user);
      editor.dispatch({ effects: setCursor.of({ tab: cursor.tab, name, color: latest.current.colorOf(cursor.user), anchor, head, move: ++moves }) });
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const tellCursor = () => {
      timer = undefined;
      const editor = latest.current.view();
      // While something typed is on its way out, nobody could tell where this is. It's said once that's saved.
      if (!editor || live.status().pending) return;
      const { anchor, head } = editor.state.selection.main;
      seat.current?.send('cursor', { tab: TAB, user: me, version: live.version, anchor, head, answer: part } satisfies Spoken);
    };
    const later = () => void (timer ??= setTimeout(tellCursor, CURSOR));
    live.onCursor = later;
    live.onClaude = (version, anchor, head) => show({ tab: CLAUDE, user: claudeFor(null), version, anchor, head });

    const here = enter(
      channel,
      {
        onUp: () => {
          setUp(true);
          live.pull().catch(() => {});
          latest.current.onNotes();
          later();
        },
        onPeers: (peers) => {
          setTabs(peers);
          keepNow.current(peers);
          // Whoever just came hasn't heard where this cursor is.
          later();
        },
        onMessage: (event, payload) => {
          if (payload.answer !== part) return;
          if (event === 'edit') live.hear(payload as unknown as Announced);
          if (event === 'notes') latest.current.onNotes();
          if (event === 'cursor') show(payload as unknown as Spoken);
        },
      },
      me,
    );
    seat.current = here;
    const stopWatching = live.subscribe(() => {
      for (const cursor of early.values()) show(cursor);
      if (!live.status().pending) later();
    });

    let asked = Date.now();
    const look = () => {
      setUp(here.isUp());
      if (document.hidden) return;
      if (live.status().error) live.flush().catch(() => {});
      if (Date.now() - asked < (here.isUp() ? MAKE_SURE : ASK)) return;
      asked = Date.now();
      live.pull().catch(() => {});
      if (!here.isUp()) latest.current.onNotes();
    };
    const back = () => {
      if (!document.hidden) live.pull().catch(() => {});
    };
    const ticking = setInterval(look, ASK);
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(ticking);
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
      stopWatching();
      here.leave();
      live.onCursor = () => {};
      live.onClaude = () => {};
      finish(live);
    };
  }, [channel, part, me, live]);

  useEffect(() => {
    if (!status.pending) return;
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status.pending]);

  const peers = useMemo(() => peersOf(tabs, { me, nameOf, colorOf }), [tabs, me, nameOf, colorOf]);
  return { live, text, setText, ...status, peers, up };
}
