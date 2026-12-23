/** The CV's text box: the toolbar with its blocks, the search, and the code editor with everyone's cursors and comments. */
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { comments } from '../cv/comments.ts';
import { cursors } from '../cv/cursors.ts';
import type { Fix } from '../cv/fixes.ts';
import { typstEditing, type Explain, type Named } from '../cv/language.ts';
import { BLOCKS, blocksFor, blockText, outlineOf, placeBlock, placeBullet } from '../cv/source.ts';
import type { SourceProblem } from '../cv/typst.ts';
import { CodeEditor, type CodeEditorHandle } from './CodeEditor.tsx';
import { Popover } from './Popover.tsx';
import { useNarrow } from './useNarrow.ts';

export interface TextLook {
  /** In pixels. */
  size: number;
  spelling: boolean;
  /** Whether a long line goes on in the next row, or out of sight to the right. */
  wrap: boolean;
}

interface Props {
  editor: RefObject<CodeEditorHandle | null>;
  value: string;
  onChange: (text: string) => void;
  /** What sends and receives everyone's edits (cv/live.ts). */
  live: Extension;
  /** The ones in this text, not in the layout. */
  problems: SourceProblem[];
  /** The fixes that work, by the problem's place in the list. */
  fixes: Map<number, Fix[]>;
  /** What the CV and its layout define, for the autocomplete. */
  names: Named[];
  /** What the help on hover tells. */
  explain: Explain;
  look: TextLook;
  onPointer: (line: number, position: number) => void;
  /** Starts a comment about what's selected. */
  onComment: () => void;
  /** Hears about each selection once it stays still. True when a comment about it is being written. */
  onSelect: () => boolean;
  onOpenComment: (id: string) => void;
  readOnly: boolean;
  /** A layout has no projects or jobs to add. */
  isLayout: boolean;
}

const textLook = ({ size, spelling, wrap }: TextLook) => [wrap ? EditorView.lineWrapping : [], EditorView.theme({ '&': { fontSize: `${size}px` } }), EditorView.contentAttributes.of({ spellcheck: String(spelling) })];

const SEARCH = [
  search({ top: true }),
  keymap.of([...closeBracketsKeymap, ...searchKeymap]),
  closeBrackets(),
  EditorState.allowMultipleSelections.of(true),
  EditorState.phrases.of({ next: '\u2193', previous: '\u2191', all: 'Select all', 'match case': 'Match case', regexp: 'Pattern', 'by word': 'Whole word', replace: 'Replace', 'replace all': 'Replace all', Replace: 'Replace with' }),
];

export function CvText({ editor, value, onChange, live, problems, fixes, names, explain, look, onPointer, onComment, onSelect, onOpenComment, readOnly, isLayout }: Props) {
  const [parts, setParts] = useState<DOMRect | null>(null);
  const narrow = useNarrow();
  const code = () => editor.current!;
  const latest = useRef({ names, explain, onComment, onSelect, onOpenComment });
  latest.current = { names, explain, onComment, onSelect, onOpenComment };

  // Made once, like the editor itself.
  const [looks] = useState(() => new Compartment());
  const [extensions] = useState(() => [live, cursors, comments((id) => latest.current.onOpenComment(id), () => latest.current.onComment(), () => latest.current.onSelect()), typstEditing(() => latest.current.names, { define: (name) => latest.current.explain.define(name), styles: (...place) => latest.current.explain.styles(...place) }), SEARCH, looks.of(textLook(look))]);
  const { size, spelling, wrap } = look;
  useEffect(() => {
    editor.current?.view()?.dispatch({ effects: looks.reconfigure(textLook({ size, spelling, wrap })) });
  }, [editor, looks, size, spelling, wrap]);

  const bold = () => {
    const { start, end } = code().selection();
    const chosen = code().text().slice(start, end);
    if (chosen.length > 2 && chosen.startsWith('*') && chosen.endsWith('*')) code().replace(start, end, chosen.slice(1, -1), [0, chosen.length - 2]);
    else code().replace(start, end, `*${chosen || 'bold text'}*`, [1, 1 + (chosen.length || 9)]);
    return true;
  };

  const add = (name: string) => {
    const block = BLOCKS.find((item) => item.name === name)!;
    const { start, end } = code().selection();
    if (block.name === 'link' && start !== end) return code().replace(start, end, `#link("https://")[${value.slice(start, end)}]`, [7, 15]);
    if (block.name === 'box' && start !== end) return code().replace(start, end, `#box[${value.slice(start, end)}]`);
    const { text, select } = blockText(block.code);
    if (!text.endsWith('\n')) return code().replace(start, end, text, select);
    const at = placeBlock(value, end);
    const lead = value.slice(0, at).endsWith('\n\n') || at === 0 ? '' : value.slice(0, at).endsWith('\n') ? '\n' : '\n\n';
    code().replace(at, at, `${lead}${text}\n`, [lead.length + select[0], lead.length + select[1]]);
  };

  const bullet = () => {
    const { at, indent } = placeBullet(value, code().selection().end);
    code().replace(at, at, `\n${indent}- `);
  };

  const blocks = blocksFor(names.map((item) => item.name));
  const tools = (
    <>
      <button type="button" title="Go to a part of the text" onClick={(event) => setParts(event.currentTarget.getBoundingClientRect())}>
        Go to
      </button>
      <button type="button" title="Find and replace (Ctrl+F)" onClick={() => code().run(openSearchPanel)}>
        Find
      </button>
      <button type="button" title="A comment about the selected words (Ctrl+Alt+M), or about the whole CV" onClick={onComment}>
        Comment
      </button>
    </>
  );

  return (
    <div className="body-editor cv-text">
      {!readOnly && (
        <div className="toolbar" role="toolbar" aria-label="CV formatting">
          {!isLayout && (
            <>
              <button type="button" title="Bold (Ctrl+B)" onClick={bold}>
                <b>B</b>
              </button>
              <button type="button" title="A link around the selected words" onClick={() => add('link')}>
                Link
              </button>
              <button type="button" title="A new bullet under this line" onClick={bullet}>
                • Bullet
              </button>
              {blocks
                .filter((block) => block.name === 'project' || block.name === 'job')
                .map((block) => (
                  <button key={block.name} type="button" title="After the entry the cursor is in" onClick={() => add(block.name)}>
                    + {block.label}
                  </button>
                ))}
              <select aria-label="Add something else" value="" onChange={(event) => event.target.value && add(event.target.value)}>
                <option value="">+ More…</option>
                {blocks.filter((block) => !['project', 'job', 'link'].includes(block.name)).map((block) => (
                  <option key={block.name} value={block.name} title={block.help}>
                    {block.label}
                  </option>
                ))}
              </select>
              <span className="toolbar-gap" />
            </>
          )}
          {tools}
        </div>
      )}
      {readOnly && (
        <div className="toolbar" role="toolbar" aria-label="CV text">
          {tools}
        </div>
      )}
      {parts && (
        <Popover title="Go to" anchor={parts} sheet={narrow} onClose={() => setParts(null)}>
          <ul className="cv-outline">
            {outlineOf(value, isLayout).map((item) => (
              <li key={item.line} style={{ paddingLeft: `${(item.level - 1) * 1.1}rem` }}>
                <button type="button" className="ghost" onClick={() => (setParts(null), code().goTo(code().lineStart(item.line)))}>
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
        </Popover>
      )}
      <CodeEditor
        ref={editor}
        value={value}
        onChange={onChange}
        problems={problems}
        onPointer={onPointer}
        language={extensions}
        live
        label="CV text"
        readOnly={readOnly}
        keys={[{ key: 'Mod-Alt-m', run: () => (latest.current.onComment(), true) }, ...(readOnly ? [] : [{ key: 'Mod-b', run: bold }])]}
      />
      {problems.length > 0 && (
        <ul className="problems" aria-label="Problems in the text">
          {problems.map((problem, index) => (
            <li key={index} className={problem.severity}>
              <button type="button" onClick={() => code().goTo(code().lineStart(problem.line) + problem.column)}>
                Line {problem.line}
              </button>{' '}
              {problem.message}
              {!readOnly &&
                fixes.get(index)?.map((fix) => (
                  <button key={fix.label} type="button" className="cv-fix" onClick={() => code().replace(fix.from, fix.to, fix.insert)}>
                    {fix.label}
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
