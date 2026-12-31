/**
 * The comments on a text that's open in its editor (cv/live.ts): their places in it, the one being looked
 * at, and the one being written about some words or about all of it. CVs, emails, form answers and the
 * context's files share it.
 */
import type { EditorView } from '@codemirror/view';
import { useEffect, useRef, useState } from 'react';
import { draftOf, markAt, markOf, setActiveMark, setDraft, setDraftColor, setMarks } from '../content/comments.ts';
import type { NoteColor } from '../content/colors.ts';
import type { Place } from '../cv/api.ts';
import type { LiveText } from '../cv/live.ts';
import { writersOf, type Note, type Written } from '../notes.ts';
import { UNWRITTEN } from './Notes.tsx';

interface Options {
  live: LiveText;
  /** The version of the text on the screen. */
  version: number;
  notes: { notes: Note[]; version: number };
  code: () => EditorView | null;
  nameOf: (user: string | null) => string;
  colorOf: (user: string | null) => string;
  add: (body: string, about: { replyTo?: string; place?: Place; color?: NoteColor | null }) => Promise<void>;
  /** With the comments on the screen, what's selected is what a new one is about. */
  isShown: boolean;
}

export function useTextComments({ live, version, notes: { notes, version: notesVersion }, code, nameOf, colorOf, add, isShown }: Options) {
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraftWords] = useState<string | null>(null);
  const [written, setWritten] = useState<Written>(UNWRITTEN);
  const box = useRef<HTMLTextAreaElement>(null);
  // The comments' places are for one version of the text, which may still be on its way here.
  const arrived = notesVersion <= version;
  useEffect(() => {
    if (!arrived) return;
    const marks = notes
      .filter((note) => !note.replyTo && !note.done && note.quote !== null)
      .flatMap((note) => {
        const place = live.place(notesVersion, note.from, note.to);
        return place ? [{ id: note.id, color: note.color, people: writersOf(note, notes, nameOf, colorOf), ...place }] : [];
      });
    code()?.dispatch({ effects: setMarks.of(marks) });
  }, [notes, notesVersion, arrived, live, code, nameOf, colorOf]);
  useEffect(() => code()?.dispatch({ effects: setActiveMark.of(active) }), [active, code]);
  useEffect(() => code()?.dispatch({ effects: setDraftColor.of(written.color) }), [written.color, code]);

  const dropDraft = () => {
    code()?.dispatch({ effects: setDraft.of(null) });
    setDraftWords(null);
  };
  /** Makes the comment being written one about what's selected, if anything is. */
  const aboutSelection = () => {
    const { state } = code()!;
    const { from, to } = state.selection.main;
    if (from === to) return dropDraft();
    code()!.dispatch({ effects: setDraft.of({ from, to }) });
    setDraftWords(state.sliceDoc(from, to));
  };
  const onSelect = () => {
    if (!isShown) return false;
    // A click in the text, on the way to something else, doesn't change what's already written about some words.
    if (!code()!.state.selection.main.empty || !written.body.trim()) aboutSelection();
    return true;
  };
  const onAdd = async ({ body, color }: Written) => {
    if (draft === null) {
      await add(body, { color });
      return setWritten(UNWRITTEN);
    }
    // Its place is told in a version everyone has, so what's typed here goes out first.
    do await live.flush();
    while (live.status().pending);
    const range = draftOf(code()!);
    if (!range || range.from === range.to) throw new Error("The words you selected aren't in the text anymore. Select others, or comment on all of it.");
    // Never half of an emoji.
    const quote = code()!.state.sliceDoc(range.from, range.to).slice(0, 500).replace(/[\ud800-\udbff]$/, '');
    await add(body, { place: { version: live.version, ...range, quote }, color });
    setWritten(UNWRITTEN);
    dropDraft();
  };
  return {
    setActive,
    aboutSelection,
    onSelect,
    /** Looks at the comment the cursor is in. False when it isn't in one. */
    onPointer: (position: number) => {
      const mark = markAt(code()!, position);
      setActive(mark?.id ?? null);
      return mark !== undefined;
    },
    /** Looks at a comment, and answers with where its words are. Null when they aren't there anymore. */
    find: (id: string) => {
      const mark = markOf(code()!, id);
      if (!mark || mark.from === mark.to) return null;
      setActive(id);
      return mark;
    },
    /** For the list of comments (Notes.tsx). */
    list: { active, draft, onDropDraft: dropDraft, written, onWrite: setWritten, box, onAdd, onAnswer: (to: string, { body, color }: Written) => add(body, { replyTo: to, color }) },
  };
}
