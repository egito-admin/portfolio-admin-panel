/**
 * What the CV's text box and the write-up's have in common around the text itself: how it
 * looks (its size, the spelling check, long lines), the search, and the list of its parts.
 */
import { search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { useEffect, useState, type RefObject } from 'react';
import type { CodeEditorHandle } from './CodeEditor.tsx';
import { Popover } from './Popover.tsx';
import { useNarrow } from './useNarrow.ts';

export interface TextLook {
  /** In pixels. */
  size: number;
  spelling: boolean;
  /** Whether a long line goes on in the next row, or out of sight to the right. */
  wrap: boolean;
}

export const LOOK: TextLook = { size: 14, spelling: true, wrap: true };
const SIZES = [12, 13, 14, 16, 18, 20];

const extensionOf = ({ size, spelling, wrap }: TextLook) => [wrap ? EditorView.lineWrapping : [], EditorView.theme({ '&': { fontSize: `${size}px` } }), EditorView.contentAttributes.of({ spellcheck: String(spelling) })];

/** The look as part of the editor's language, changed in place when a setting does. */
export function useTextLook(editor: RefObject<CodeEditorHandle | null>, { size, spelling, wrap }: TextLook): Extension {
  // Made once, like the editor itself.
  const [looks] = useState(() => new Compartment());
  const [extension] = useState(() => looks.of(extensionOf({ size, spelling, wrap })));
  useEffect(() => {
    editor.current?.view()?.dispatch({ effects: looks.reconfigure(extensionOf({ size, spelling, wrap })) });
  }, [editor, looks, size, spelling, wrap]);
  return extension;
}

/** Find and replace, over the text. */
export const SEARCH: Extension = [
  search({ top: true }),
  keymap.of(searchKeymap),
  EditorState.allowMultipleSelections.of(true),
  EditorState.phrases.of({ next: '\u2193', previous: '\u2191', all: 'Select all', 'match case': 'Match case', regexp: 'Pattern', 'by word': 'Whole word', replace: 'Replace', 'replace all': 'Replace all', Replace: 'Replace with' }),
];

/** The settings themselves. The size and long lines are only for text shown as code. */
export function LookFields({ look, onChange, code = true }: { look: TextLook; onChange: (look: TextLook) => void; code?: boolean }) {
  return (
    <>
      {code && (
        <div className="row">
          Text size
          <button type="button" aria-label="Smaller text" disabled={look.size <= SIZES[0]!} onClick={() => onChange({ ...look, size: SIZES.findLast((size) => size < look.size)! })}>
            −
          </button>
          {look.size}
          <button type="button" aria-label="Bigger text" disabled={look.size >= SIZES.at(-1)!} onClick={() => onChange({ ...look, size: SIZES.find((size) => size > look.size)! })}>
            +
          </button>
        </div>
      )}
      <label className="check-field">
        <input type="checkbox" checked={look.spelling} onChange={(event) => onChange({ ...look, spelling: event.target.checked })} />
        Check the spelling
      </label>
      {code && (
        <label className="check-field">
          <input type="checkbox" checked={look.wrap} onChange={(event) => onChange({ ...look, wrap: event.target.checked })} />
          Wrap long lines
        </label>
      )}
    </>
  );
}

/** The button that lists the text's parts, and goes to the one that's picked. */
export function GoTo<Part extends { label: string; level: number }>({ parts, onPick }: { parts: () => Part[]; onPick: (part: Part) => void }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const narrow = useNarrow();
  const close = () => setAnchor(null);
  const list = anchor ? parts() : [];
  return (
    <>
      <button type="button" title="Go to a part of the text" onClick={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}>
        Go to
      </button>
      {anchor && (
        <Popover title="Go to" anchor={anchor} sheet={narrow} onClose={close}>
          {list.length > 0 ? (
            <ul className="outline">
              {list.map((part, index) => (
                <li key={index} style={{ paddingLeft: `${(part.level - 1) * 1.1}rem` }}>
                  <button type="button" className="ghost" onClick={() => (close(), onPick(part))}>
                    {part.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">The text has no headings to go to yet.</p>
          )}
        </Popover>
      )}
    </>
  );
}
