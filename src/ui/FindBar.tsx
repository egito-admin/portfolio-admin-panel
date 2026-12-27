/** Find and replace in the Visual editor, under its toolbar, like the search of the Code view. */
import type { Editor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { findPlaces, markFound, replacePlaces, type Place } from '../content/visualFind.ts';
import { useCloseRequest } from './useCloseRequest.ts';
import { useNarrow } from './useNarrow.ts';

interface Props {
  editor: Editor;
  /** What it starts looking for, and how many times it was asked for: each one brings the cursor back to the box. */
  asked: { words: string; count: number };
  onShow: (place: Place) => void;
  onClose: () => void;
  /** Nothing can be replaced for now. */
  isLocked: boolean;
}

export function FindBar({ editor, asked, onShow, onClose, isLocked }: Props) {
  const [words, setWords] = useState(asked.words);
  const [other, setOther] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  // On a computer the cursor can be in the text, so there only an Escape pressed in the boxes is for it.
  useCloseRequest(onClose, useNarrow());
  // The text can change under it, by typing or by someone else's edits.
  const [, setTick] = useState(0);
  useEffect(() => {
    const update = ({ transaction }: { transaction: { docChanged: boolean } }) => transaction.docChanged && setTick((tick) => tick + 1);
    editor.on('transaction', update);
    return () => void editor.off('transaction', update);
  }, [editor]);
  const { doc } = editor.state;
  const places = useMemo(() => findPlaces(doc, words, matchCase), [doc, words, matchCase]);
  const current = Math.min(at, places.length - 1);

  useEffect(() => markFound(editor.view, places, current), [editor, places, current]);
  useEffect(() => () => void (editor.isDestroyed || markFound(editor.view, [], -1)), [editor]);

  const go = (index: number, among = places) => {
    if (!among.length) return;
    const next = (index + among.length) % among.length;
    setAt(next);
    onShow(among[next]!);
  };
  /** The first one from a position on, or the first of all. */
  const goFrom = (position: number, among: Place[]) => go(Math.max(0, among.findIndex(({ from }) => from >= position)), among);
  const look = (next: string, exact: boolean) => {
    setWords(next);
    setMatchCase(exact);
    goFrom(editor.state.selection.from, findPlaces(doc, next, exact));
  };
  useEffect(() => {
    look(asked.words || words, matchCase);
    box.current!.focus();
    box.current!.select();
    // Only when it's asked for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  const replace = (which: Place[]) => {
    if (!which.length) return;
    editor.view.dispatch(replacePlaces(editor.state.tr, which, other));
    // Past what was just written, which can have the same words in it.
    goFrom(which[0]!.from + other.length, findPlaces(editor.state.doc, words, matchCase));
  };
  const keys = (onEnter: (event: KeyboardEvent) => void) => (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onEnter(event);
    }
    if (event.key === 'Escape') onClose();
  };

  return (
    <div
      className="find-bar"
      role="search"
      aria-label="Find and replace in the write-up"
      onKeyDown={(event) => {
        if (event.key.toLowerCase() !== 'f' || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        box.current!.focus();
        box.current!.select();
      }}
    >
      <div>
        <input ref={box} aria-label="Find" placeholder="Find" value={words} onChange={(event) => look(event.target.value, matchCase)} onKeyDown={keys((event) => go(current + (event.shiftKey ? -1 : 1)))} />
        <span className="hint" role="status">
          {words && (places.length ? `${current + 1} of ${places.length}` : 'Not found')}
        </span>
        <span className="toolbar-group">
          <button type="button" aria-label="Previous" title="Previous (Shift+Enter)" disabled={!places.length} onClick={() => go(current - 1)}>
            ↑
          </button>
          <button type="button" aria-label="Next" title="Next (Enter)" disabled={!places.length} onClick={() => go(current + 1)}>
            ↓
          </button>
        </span>
        <label>
          <input type="checkbox" checked={matchCase} onChange={(event) => look(words, event.target.checked)} />
          Match case
        </label>
        <button type="button" className="close" aria-label="Close the search" onClick={onClose}>
          ✕
        </button>
      </div>
      <fieldset className="unboxed" disabled={isLocked}>
        <div>
          <input aria-label="Replace with" placeholder="Replace with" value={other} onChange={(event) => setOther(event.target.value)} onKeyDown={keys(() => replace(places.slice(current, current + 1)))} />
          <button type="button" disabled={!places.length} onClick={() => replace(places.slice(current, current + 1))}>
            Replace
          </button>
          <button type="button" disabled={!places.length} onClick={() => replace(places)}>
            Replace all
          </button>
        </div>
      </fieldset>
    </div>
  );
}
