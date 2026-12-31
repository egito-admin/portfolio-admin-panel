/**
 * A write-up's or a CV's text, in CodeMirror: the language it's given, the panel's own undo
 * history, problems underlined in the text, and the calls the rest of the editor needs to move the cursor and change text from outside (the toolbar, the popovers, a
 * click in the preview).
 *
 * The editor keeps its own copy of the text. Every change is reported through onChange,
 * and a change from outside goes in as the smallest edits that turn one text into the
 * other, so the cursor stays put. Ctrl+Z takes back the ones made here (setText), and not
 * the ones that come in with a new value, which can be another person's.
 */
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { closeSearchPanel, searchPanelOpen } from '@codemirror/search';
import { Compartment, EditorSelection, EditorState, Transaction, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, keymap, lineNumbers, type Command, type KeyBinding } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { Problem } from '../content/body.ts';
import { editsBetween } from '../content/diff.ts';
import { useCloseRequest } from './useCloseRequest.ts';
import { useNarrow } from './useNarrow.ts';

export interface CodeEditorHandle {
  text: () => string;
  selection: () => { start: number; end: number };
  /** Replaces a range and selects part of the new text, given relative to its start. */
  replace: (from: number, to: number, insert: string, select?: [number, number]) => void;
  /** Turns the text into `next` with the smallest edits, keeping the cursor where it was. */
  setText: (next: string) => void;
  /** Puts the cursor at a position, in the middle of the box, and focuses it. */
  goTo: (position: number) => void;
  /** Selects a range in the middle of the box, without taking the focus. */
  select: (from: number, to: number) => void;
  /** Where a 1-based line starts. */
  lineStart: (line: number) => number;
  focus: () => void;
  /** Runs one of CodeMirror's own commands, like opening the search. */
  run: (command: Command) => void;
  view: () => EditorView | null;
}

interface Props {
  ref?: Ref<CodeEditorHandle>;
  value: string;
  onChange: (value: string) => void;
  problems: Problem[];
  /** The cursor landed somewhere by a click or a tap: its 1-based line and position. */
  onPointer?: (line: number, position: number) => void;
  /** The cursor was put somewhere, by a click, the keys or typing. */
  onCursor?: () => void;
  /** Extra keys, like Ctrl+B for bold. */
  keys?: KeyBinding[];
  /** The language, its colors and helpers, and how the text looks (textLook.tsx). */
  language: Extension;
  label: string;
  /** The text can be read, selected and copied. It still takes in what changes it from outside. */
  readOnly?: boolean;
  /**
   * The text also changes from inside, by what others type (cv/live.ts), so `value` is only
   * what it starts with.
   */
  live?: boolean;
  /** Words to read and not code: no line numbers, the page's own letters, and as tall as what's in it. */
  isProse?: boolean;
}

const NO_KEYS: KeyBinding[] = [];

/** Markdown's colors on the panel's dark background. Tags stand out from text, and Markdown marks fade. */
const highlight = HighlightStyle.define([
  { tag: tags.heading, color: '#ffffff', fontWeight: '700' },
  { tag: tags.strong, color: '#ffffff', fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.link, color: '#78a9ff' },
  { tag: tags.url, color: '#6f8fbf' },
  { tag: tags.processingInstruction, color: '#7a7a7a' },
  { tag: tags.list, color: '#e4e4e4' },
  { tag: tags.tagName, color: '#78a9ff', fontWeight: '600' },
  { tag: tags.angleBracket, color: '#5b7bb0' },
  { tag: tags.attributeName, color: '#d4a6ff' },
  { tag: tags.attributeValue, color: '#9ccc8a' },
  { tag: tags.string, color: '#9ccc8a' },
  { tag: tags.keyword, color: '#d4a6ff' },
  { tag: tags.comment, color: '#7a7a7a', fontStyle: 'italic' },
]);
export const MARKDOWN: Extension = [markdown(), syntaxHighlighting(highlight)];

const theme = EditorView.theme(
  {
    '&': { height: '100%', backgroundColor: '#0e0e0e', color: '#e4e4e4', fontSize: '14px' },
    '.cm-scroller': { fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, monospace", lineHeight: '1.6' },
    '.cm-content': { padding: '0.5rem 0', caretColor: '#78a9ff' },
    '.cm-gutters': { backgroundColor: '#0e0e0e', color: '#555', border: 'none' },
    '&.cm-focused': { outline: '2px solid #78a9ff', outlineOffset: '-1px' },
    '&.cm-focused .cm-cursor': { borderLeftColor: '#78a9ff' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'rgb(120 169 255 / 0.28) !important' },
  },
  { dark: true },
);

/** Its colors come from what it's in, like the white page of an email. */
const prose = EditorView.theme({
  '&': { color: 'inherit', fontSize: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0', caretColor: 'currentColor' },
  '.cm-line': { padding: '0' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none' },
  '.cm-cursor': { borderLeftColor: 'currentColor' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'rgb(120 169 255 / 0.35) !important' },
});

const toDiagnostics = (state: EditorState, problems: Problem[]): Diagnostic[] =>
  problems
    .filter((problem) => problem.line <= state.doc.lines)
    .map((problem) => {
      const line = problem.span ?? state.doc.line(problem.line);
      return { from: line.from, to: line.to, severity: problem.severity, message: problem.message };
    });

export function CodeEditor({ ref, value, onChange, problems, onPointer, onCursor, keys = NO_KEYS, language, label, readOnly = false, live = false, isProse = false }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [lock] = useState(() => new Compartment());
  const [isSearching, setSearching] = useState(false);
  useCloseRequest(() => closeSearchPanel(view.current!), useNarrow() && isSearching);
  // The latest callbacks, read by the editor's listeners, which are set up once.
  const latest = useRef({ onChange, onPointer, onCursor });
  latest.current = { onChange, onPointer, onCursor };

  useEffect(() => {
    const editor = new EditorView({
      parent: holder.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          isProse ? EditorView.lineWrapping : lineNumbers(),
          history(),
          drawSelection(),
          language,
          lock.of(EditorState.readOnly.of(readOnly)),
          isProse ? prose : theme,
          keymap.of([...keys, ...defaultKeymap, ...historyKeymap]),
          EditorView.contentAttributes.of({ 'aria-label': label, autocapitalize: 'sentences' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) latest.current.onChange(update.state.doc.toString());
            if (update.selectionSet) latest.current.onCursor?.();
            setSearching(searchPanelOpen(update.state));
            if (update.selectionSet && update.transactions.some((transaction) => transaction.isUserEvent('select.pointer'))) {
              const head = update.state.selection.main.head;
              latest.current.onPointer?.(update.state.doc.lineAt(head).number, head);
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
    // The editor is made once. Later values come in through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => view.current?.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(readOnly)) }), [lock, readOnly]);

  const setText = (next: string, undoable = true) => {
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === next) return;
    editor.dispatch({ changes: editsBetween(editor.state.doc.toString(), next), annotations: Transaction.addToHistory.of(undoable) });
  };

  // A value from outside that isn't what the editor holds, like a page opened again or someone else's
  // edits. At once: a letter typed before it's in would be the old text's.
  useLayoutEffect(() => {
    if (!live) setText(value, false);
  }, [value, live]);

  useEffect(() => {
    const editor = view.current;
    if (editor) editor.dispatch(setDiagnostics(editor.state, toDiagnostics(editor.state, problems)));
  }, [problems]);

  useImperativeHandle(ref, () => ({
    text: () => view.current?.state.doc.toString() ?? '',
    selection: () => {
      const main = view.current!.state.selection.main;
      return { start: main.from, end: main.to };
    },
    replace: (from, to, insert, select) => {
      const editor = view.current!;
      if (editor.state.readOnly) return;
      const [start, end] = select ?? [insert.length, insert.length];
      editor.dispatch({ changes: { from, to, insert }, selection: EditorSelection.range(from + start, from + end), scrollIntoView: true, userEvent: 'input' });
      editor.focus();
    },
    setText: (next) => {
      if (!view.current?.state.readOnly) setText(next);
    },
    goTo: (position) => {
      const editor = view.current!;
      const at = Math.min(position, editor.state.doc.length);
      editor.dispatch({ selection: EditorSelection.cursor(at), effects: EditorView.scrollIntoView(at, { y: 'center' }) });
      editor.focus();
    },
    select: (from, to) => {
      view.current!.dispatch({ selection: EditorSelection.range(from, to), effects: EditorView.scrollIntoView(from, { y: 'center' }) });
    },
    lineStart: (line) => {
      const doc = view.current!.state.doc;
      return doc.line(Math.max(1, Math.min(line, doc.lines))).from;
    },
    focus: () => view.current?.focus(),
    run: (command) => void (view.current && command(view.current)),
    view: () => view.current,
  }));

  return <div ref={holder} className={isProse ? 'prose-editor' : 'code-editor'} />;
}
