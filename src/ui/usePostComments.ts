/**
 * The comments on an open game: which one is being looked at, the one being written, and what
 * the Visual and Code editors have to show and tell. A comment's words are kept as what finds
 * them in the text (content/anchors.ts), so changing the view in the middle of one is fine.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { lettersOfSource, placeOf, type About } from '../content/anchors.ts';
import type { ShownComments } from '../content/visualComments.ts';
import { writersOf, type Written } from '../notes.ts';
import { addPostNote, loadPostNotes, useNotesHeard } from '../postNotes.ts';
import { useWho } from '../useWho.ts';
import { UNWRITTEN, useNotes } from './Notes.tsx';

export interface PostComments {
  shown: ShownComments;
  /** Starts a comment about these words, or about the whole post when it's null. */
  start: (about: About | null) => void;
  /** Hears about each selection once it stays still. True when a comment about it is being written. */
  selected: (about: About | null) => boolean;
  /** A circle in the margin was clicked. */
  open: (id: string) => void;
  /** A comment's words were clicked, or some without a comment (null). */
  pick: (id: string | null) => void;
}

/** `showing` is whether the comments are on the screen, and `show` brings them there. */
export function usePostComments({ slug, body, showing, narrow, show }: { slug: string; body: string; showing: boolean; narrow: boolean; show: () => void }) {
  const state = useNotes(useCallback(() => loadPostNotes(slug), [slug]));
  useNotesHeard(state.reload, slug);
  const { me, nameOf, colorOf } = useWho();
  const [active, setActive] = useState<string | null>(null);
  const [about, setAbout] = useState<About | null>(null);
  const [written, setWritten] = useState<Written>(UNWRITTEN);
  const box = useRef<HTMLTextAreaElement>(null);

  const letters = useMemo(() => lettersOfSource(body), [body]);
  const { notes } = state;
  // In the order of the text now. One whose words are gone goes last.
  const placed = useMemo(
    () =>
      notes.map((note) => {
        const place = note.anchor && placeOf(letters, note.anchor);
        return { ...note, from: note.anchor && !place ? Infinity : (place?.from ?? 0), to: place?.to ?? 0 };
      }),
    [notes, letters],
  );
  const marks = useMemo(
    () => notes.flatMap((note) => (note.anchor && !note.done ? [{ id: note.id, anchor: note.anchor, color: note.color, people: writersOf(note, notes, nameOf, colorOf) }] : [])),
    [notes, nameOf, colorOf],
  );
  const shown = useMemo<ShownComments>(() => ({ marks, active, draft: about?.anchor ?? null, draftColor: written.color }), [marks, active, about, written.color]);

  const editors: PostComments = {
    shown,
    start: (next) => {
      setAbout(next);
      show();
      // Once the panel is on the screen.
      requestAnimationFrame(() => requestAnimationFrame(() => box.current?.focus()));
    },
    selected: (next) => {
      if (!showing) return false;
      // A click in the text, on the way to something else, doesn't change what's already written about some words.
      if (next || !written.body.trim()) setAbout(next);
      return true;
    },
    open: (id) => {
      setActive(id);
      show();
    },
    pick: (id) => {
      setActive(id);
      // On a phone the comments would take the text's place.
      if (id && !narrow) show();
    },
  };

  const add = async (next: Written) => {
    if (about && !placeOf(letters, about.anchor)) throw new Error("The words you selected aren't in the text anymore. Select others, or comment on the whole post.");
    await addPostNote(slug, next, { about });
    setWritten(UNWRITTEN);
    setAbout(null);
  };

  return {
    editors,
    /** What the panel (Notes.tsx) needs, besides how to show a comment's words. */
    panel: {
      thing: 'post' as const,
      me,
      nameOf,
      colorOf,
      state: { ...state, notes: placed },
      onAnswer: (to: string, answer: Written) => addPostNote(slug, answer, { replyTo: to }),
      draft: about?.quote ?? null,
      onDropDraft: () => setAbout(null),
      written,
      onWrite: setWritten,
      box,
      onAdd: add,
      active,
    },
    openCount: state.open,
    setActive,
    /** Where a comment's words are, for either editor to go to. Null when they aren't there anymore. */
    find: (id: string) => {
      const note = placed.find((item) => item.id === id);
      return note?.anchor && note.to > 0 ? { anchor: note.anchor, from: note.from, to: note.to } : null;
    },
  };
}
