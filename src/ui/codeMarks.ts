/**
 * What the write-up's box and a context file's have in common: the comments and the others'
 * cursors drawn over the text, and the toolbar's Markdown.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { aboutSource, lettersOfSource, placeOf } from '../content/anchors.ts';
import { comments, markAt, setActiveMark, setDraft, setDraftColor, setMarks } from '../content/comments.ts';
import { cursors, keepCursors, setCursor, type Cursor } from '../content/cursors.ts';
import { MARKDOWN, type CodeEditorHandle } from './CodeEditor.tsx';
import { SEARCH, useTextLook, type TextLook } from './textLook.tsx';
import type { PostComments } from './usePostComments.ts';

interface Options {
  editor: RefObject<CodeEditorHandle | null>;
  value: string;
  look: TextLook;
  notes: PostComments;
  /** Everyone else's cursors, by their places in `value`. */
  others: Cursor[];
}

/** What the box needs to be made with, how a comment is started, and what a click at a place in the text picks. */
export function useCodeMarks({ editor, value, look, notes, others }: Options) {
  const code = () => editor.current!;
  const looks = useTextLook(editor, look);
  // Made once, like the editor itself.
  const latest = useRef(notes);
  latest.current = notes;
  /** What's selected, as what a comment would be about. */
  const about = () => {
    const { start, end } = code().selection();
    return start === end ? null : aboutSource(code().text(), { from: start, to: end });
  };
  const comment = () => latest.current.start(about());
  const [language] = useState(() => [MARKDOWN, SEARCH, looks, cursors, comments((id) => latest.current.open(id), comment, () => latest.current.selected(about()))]);

  const { marks, active, draft, draftColor } = notes.shown;
  useEffect(() => {
    // The box may be a letter ahead of the last render. The next one brings it here again.
    if (!marks.length && !draft) return editor.current?.view()?.dispatch({ effects: [setMarks.of([]), setDraft.of(null)] });
    const letters = lettersOfSource(code().text());
    const placed = marks.flatMap((mark) => {
      const place = placeOf(letters, mark.anchor);
      return place ? [{ ...mark, ...place }] : [];
    });
    code().view()?.dispatch({ effects: [setMarks.of(placed), setDraft.of(draft && placeOf(letters, draft)), setActiveMark.of(active), setDraftColor.of(draftColor)] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, active, draft, draftColor, value]);
  useEffect(() => {
    const view = editor.current!.view()!;
    const end = view.state.doc.length;
    view.dispatch({ effects: [keepCursors.of(new Set(others.map(({ tab }) => tab))), ...others.map((cursor) => setCursor.of({ ...cursor, anchor: Math.min(cursor.anchor, end), head: Math.min(cursor.head, end) }))] });
  }, [others, editor]);

  return { language, comment, onPick: (position: number) => notes.pick(markAt(code().view()!, position)?.id ?? null) };
}

/** The toolbar's Markdown, on what's selected. */
export const formatIn = (code: () => CodeEditorHandle) => ({
  wrap: (mark: string, fallback: string) => {
    const value = code().text();
    const { start, end } = code().selection();
    const inner = value.slice(start, end) || fallback;
    code().replace(start, end, `${mark}${inner}${mark}`, [mark.length, mark.length + inner.length]);
    return true;
  },
  /** Puts a prefix in front of every line the selection touches, or takes it off them all. */
  prefixLines: (prefix: string) => {
    const value = code().text();
    const { start, end } = code().selection();
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const nextBreak = value.indexOf('\n', end);
    const lineEnd = nextBreak === -1 ? value.length : nextBreak;
    const lines = value.slice(lineStart, lineEnd).split('\n');
    const already = lines.every((line) => line.startsWith(prefix));
    const replaced = lines.map((line) => (already ? line.slice(prefix.length) : prefix + line)).join('\n');
    code().replace(lineStart, lineEnd, replaced, [0, replaced.length]);
  },
  link: () => {
    const value = code().text();
    const { start, end } = code().selection();
    const url = window.prompt('Link address (https://...)');
    if (!url) return;
    const inner = value.slice(start, end) || 'link text';
    code().replace(start, end, `[${inner}](${url})`, [1, 1 + inner.length]);
  },
});
