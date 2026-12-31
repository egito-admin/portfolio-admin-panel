/**
 * A text open in several places at once: who else has it open, and where their cursors are.
 * The text itself comes and goes as saved versions, which the database announces.
 * A cursor is said as a place in the write-up of one saved version, so it waits for that
 * version to arrive here, and then moves along with what's typed.
 *
 * Without the channel (a blocked network, the free plan's limit) there are no cursors, and the
 * others' edits are asked for every few seconds.
 *
 * A game's page uses it through usePostLive.ts, and a context file through useContextFile.ts.
 */
import { ChangeSet } from '@codemirror/state';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { enter, TAB, type Seat } from '../channel.ts';
import { CLAUDE, claudeFor } from '../content/claude.ts';
import type { Cursor } from '../content/cursors.ts';
import { editsBetween } from '../content/diff.ts';
import { useWho } from '../useWho.ts';
import { peersOf } from './Peers.tsx';

/** How often to ask what's new with the channel down, and how often to make sure with it up. */
const ASK = 5_000;
const MAKE_SURE = 30_000;
/** The least time between two messages about where the cursor is. */
const CURSOR = 330;

/** Where a cursor is in the write-up, as positions in its text. */
export interface Caret {
  anchor: number;
  head: number;
}

interface Spoken extends Caret {
  tab: string;
  user: string;
  version: string;
}

const NOBODY = new Map<string, string>();

interface Options {
  /** The channel it's on. */
  topic: string;
  /** The text as it's on the screen. */
  body: string;
  /** The last version that came: its text, and what everyone calls it. */
  shared: { body: string; version: string };
  /** Everything on the screen is in that version. */
  isSaved: boolean;
  /** Claude wrote that version. */
  isClaudes: boolean;
  /** Reads what's there now. It has to stay the same function. */
  readAgain: () => Promise<unknown>;
  /** Hears whatever else is said on the channel. It has to stay the same function. */
  onOther?: (event: string) => void;
  /** Which editor it's in. Another one opens with the cursor at the start, where nobody put it. */
  isVisual: boolean;
  /** Where this person's cursor is in `body`, or null when it isn't in the text. */
  caret: () => Caret | null;
  /** Claude is at work on it, so where it edited last is shown. */
  withClaude: boolean;
}

export function useCursors({ topic, body, shared, isSaved, isClaudes, readAgain, onOther, isVisual, caret, withClaude }: Options) {
  const who = useWho();
  const sharedBody = shared.body;
  const [tabs, setTabs] = useState(NOBODY);
  const [placed, setPlaced] = useState<(Caret & { tab: string; user: string; move: number })[]>([]);

  /** What each tab last said about its cursor, until the version it's about is here. */
  const early = useRef(new Map<string, Spoken>());
  const moves = useRef(0);
  /** The text `placed` is about. */
  const about = useRef(body);
  const seat = useRef<Seat | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Whether this person has put the cursor in the text yet. An editor that was only opened has it at the start. */
  const isIn = useRef(false);
  useLayoutEffect(() => {
    isIn.current = false;
  }, [topic, isVisual]);

  /** The text in the last version that came. */
  const came = useRef({ topic, body: sharedBody, version: shared.version });
  useLayoutEffect(() => {
    const before = came.current;
    came.current = { topic, body: sharedBody, version: shared.version };
    if (!isClaudes || before.topic !== topic || before.version === shared.version) return;
    const wrote = editsBetween(before.body, sharedBody).at(-1);
    if (!wrote) return;
    // The last edit's end is as far from the text's end as it was before.
    const head = sharedBody.length - (before.body.length - wrote.to);
    early.current.set(CLAUDE, { tab: CLAUDE, user: claudeFor(null), version: shared.version, anchor: head - wrote.insert.length, head });
  }, [topic, sharedBody, shared.version, isClaudes]);

  /** Moves the cursors shown along with the text, and shows the ones whose version is here. */
  const settle = () => {
    const now = [...early.current.values()].filter((cursor) => cursor.version === shared.version);
    if (about.current === body && !now.length) return;
    // What someone typed goes before their cursor, and what's typed here at the same place after it.
    const typed = ChangeSet.of(editsBetween(about.current, body), about.current.length);
    const side = isSaved ? 1 : -1;
    const unsent = now.length ? ChangeSet.of(editsBetween(sharedBody, body), sharedBody.length) : null;
    const place = (at: number) => unsent!.mapPos(Math.min(at, sharedBody.length));
    about.current = body;
    for (const { tab } of now) early.current.delete(tab);
    setPlaced((before) => [
      ...before.filter(({ tab }) => !now.some((cursor) => cursor.tab === tab)).map((cursor) => ({ ...cursor, anchor: typed.mapPos(cursor.anchor, side), head: typed.mapPos(cursor.head, side) })),
      ...now.map(({ tab, user, anchor, head }) => ({ tab, user, anchor: place(anchor), head: place(head), move: ++moves.current })),
    ]);
  };
  // The cursors go with this very text, before the editor shows it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(settle, [body, sharedBody, shared.version]);

  const tell = () => {
    timer.current = undefined;
    // Nobody else could tell where it is before what's typed around it is saved. It's said then.
    const at = isSaved && isIn.current && tabs.size ? caret() : null;
    if (at && who.me) seat.current?.send('cursor', { tab: TAB, user: who.me, version: shared.version, anchor: at.anchor, head: at.head } satisfies Spoken);
  };
  const latest = useRef({ settle, tell });
  latest.current = { settle, tell };
  const later = useCallback(() => void (timer.current ??= setTimeout(() => latest.current.tell(), CURSOR)), []);
  useEffect(later, [later, isSaved, shared.version, tabs]);

  const { me } = who;
  useEffect(() => {
    if (!me) return;
    const here = enter(
      topic,
      {
        onUp: () => void readAgain().catch(() => {}),
        onPeers: (peers) => {
          setTabs(new Map(peers));
          for (const tab of early.current.keys()) if (!peers.has(tab) && tab !== CLAUDE) early.current.delete(tab);
          setPlaced((before) => before.filter(({ tab }) => peers.has(tab) || tab === CLAUDE));
        },
        onMessage: (event, payload) => {
          if (event !== 'cursor') return onOther?.(event);
          const cursor = payload as unknown as Spoken;
          early.current.set(cursor.tab, cursor);
          latest.current.settle();
        },
      },
      me,
    );
    seat.current = here;
    const spoken = early.current;
    let asked = Date.now();
    const asking = setInterval(() => {
      if (document.hidden || Date.now() - asked < (here.isUp() ? MAKE_SURE : ASK)) return;
      asked = Date.now();
      readAgain().catch(() => {});
    }, ASK);
    return () => {
      clearInterval(asking);
      clearTimeout(timer.current);
      timer.current = undefined;
      here.leave();
      spoken.clear();
      setTabs(NOBODY);
      setPlaced([]);
    };
  }, [topic, me, readAgain, onOther]);

  const { nameOf, colorOf } = who;
  const peers = useMemo(() => peersOf(tabs, { me, nameOf, colorOf }), [tabs, me, nameOf, colorOf]);
  const cursors = useMemo(
    () => placed.flatMap(({ tab, user, anchor, head, move }): Cursor[] => {
      if (tab === CLAUDE) return withClaude ? [{ tab, name: nameOf(user), color: colorOf(user), anchor, head, move }] : [];
      const peer = peers.find((item) => item.tab === tab);
      return peer ? [{ tab, name: peer.name, color: peer.color, anchor, head, move }] : [];
    }),
    [placed, peers, withClaude, nameOf, colorOf],
  );
  /** Tells the others that the cursor moved. */
  const onCursor = useCallback(() => {
    isIn.current = true;
    later();
  }, [later]);
  return { peers, cursors, onCursor };
}
