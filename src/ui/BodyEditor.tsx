/**
 * A game's write-up as one text box, the way the file is written: Markdown, with <Work>
 * tags around each section and a <Media> tag for each picture or clip. Moving a picture
 * is cutting its tag and pasting it somewhere else.
 *
 * Nobody has to type a tag from memory: the toolbar adds a section or a picture around
 * the selected text (which becomes the text beside the picture). Changing a picture that's
 * already there happens in a popover over the preview, opened from the tag or from the
 * picture itself (GameEditor). Mistakes in the tags are underlined in the text and listed
 * under it, and a click on one goes to its line.
 */
import { openSearchPanel } from '@codemirror/search';
import { useMemo, useRef, useState, type RefObject } from 'react';
import { insertBlock, mediaTag, outlineOf, workTag, type Problem } from '../content/body.ts';
import type { Attr } from '../content/mdx.ts';
import { CodeEditor, MARKDOWN, type CodeEditorHandle } from './CodeEditor.tsx';
import { attrOf, MediaFields } from './MediaFields.tsx';
import { Popover } from './Popover.tsx';
import { GoTo, SEARCH, useTextLook, type TextLook } from './textLook.tsx';

interface Props {
  slug: string;
  value: string;
  onChange: (value: string) => void;
  sections: { id: string; label: string }[];
  problems: Problem[];
  /** Words to avoid, underlined in the text. They're listed above it (WordNotice.tsx). */
  words: Problem[];
  editor: RefObject<CodeEditorHandle | null>;
  onPointer?: (line: number, position: number) => void;
  /** On a phone, popovers are sheets along the bottom of the screen. */
  narrow: boolean;
  look: TextLook;
}

export function BodyEditor({ slug, value, onChange, sections, problems, words, editor, onPointer, narrow, look }: Props) {
  const [adding, setAdding] = useState<{ anchor: DOMRect; start: number; end: number } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const code = () => editor.current!;
  const looks = useTextLook(editor, look);
  // Made once, like the editor itself.
  const [language] = useState(() => [MARKDOWN, SEARCH, looks]);
  const underlined = useMemo(() => [...problems, ...words], [problems, words]);

  const wrap = (mark: string, fallback: string) => {
    const value = code().text();
    const { start, end } = code().selection();
    const inner = value.slice(start, end) || fallback;
    code().replace(start, end, `${mark}${inner}${mark}`, [mark.length, mark.length + inner.length]);
    return true;
  };

  /** Puts a prefix in front of every line the selection touches, or takes it off them all. */
  const prefixLines = (prefix: string) => {
    const value = code().text();
    const { start, end } = code().selection();
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const nextBreak = value.indexOf('\n', end);
    const lineEnd = nextBreak === -1 ? value.length : nextBreak;
    const lines = value.slice(lineStart, lineEnd).split('\n');
    const already = lines.every((line) => line.startsWith(prefix));
    const replaced = lines.map((line) => (already ? line.slice(prefix.length) : prefix + line)).join('\n');
    code().replace(lineStart, lineEnd, replaced, [0, replaced.length]);
  };

  const link = () => {
    const value = code().text();
    const { start, end } = code().selection();
    const url = window.prompt('Link address (https://...)');
    if (!url) return;
    const inner = value.slice(start, end) || 'link text';
    code().replace(start, end, `[${inner}](${url})`, [1, 1 + inner.length]);
  };

  /** Adds a section or a picture as a block of its own, around the selected lines. */
  const addBlock = (make: (inner: string) => string, range: { start: number; end: number }) => {
    const insertion = insertBlock(code().text(), range.start, range.end, make);
    code().replace(insertion.from, insertion.to, insertion.text);
  };

  const errors = problems.filter((problem) => problem.severity === 'error');

  return (
    <div className="body-editor">
      <div className="toolbar" role="toolbar" aria-label="Write-up formatting">
        <button type="button" title="Bold (Ctrl+B)" onClick={() => wrap('**', 'bold text')}>
          <b>B</b>
        </button>
        <button type="button" title="Italic (Ctrl+I)" onClick={() => wrap('*', 'italic text')}>
          <i>I</i>
        </button>
        <button type="button" title="Heading" onClick={() => prefixLines('### ')}>
          H
        </button>
        <button type="button" title="Bullet list (shown with gamepad bullets)" onClick={() => prefixLines('- ')}>
          • List
        </button>
        <button type="button" title="Link" onClick={link}>
          Link
        </button>
        <span className="toolbar-gap" />
        <select
          aria-label="Add a section"
          value=""
          title="Puts the selected text in a section. With nothing selected, adds an empty one."
          onChange={(event) => {
            if (event.target.value) addBlock(workTag(event.target.value), code().selection());
          }}
        >
          <option value="">+ Section…</option>
          {sections.map((section) => (
            <option key={section.id} value={section.id}>
              {section.label}
            </option>
          ))}
        </select>
        <button
          ref={addButton}
          type="button"
          className={adding ? 'on' : ''}
          title="Adds a picture or clip. Selected text becomes the text beside it."
          onClick={() => setAdding({ anchor: addButton.current!.getBoundingClientRect(), ...code().selection() })}
        >
          + Picture or clip
        </button>
        <span className="toolbar-gap" />
        <span className="toolbar-group">
          <GoTo parts={() => outlineOf(value, (id) => sections.find((section) => section.id === id)?.label ?? id)} onPick={(part) => code().goTo(code().lineStart(part.line))} />
          <button type="button" title="Find and replace (Ctrl+F)" onClick={() => code().run(openSearchPanel)}>
            Find
          </button>
        </span>
      </div>

      {adding && (
        <NewPicture
          slug={slug}
          anchor={adding.anchor}
          narrow={narrow}
          hasText={adding.start !== adding.end}
          onClose={() => setAdding(null)}
          onAdd={(attrs) => {
            setAdding(null);
            addBlock(mediaTag(attrs), adding);
          }}
        />
      )}

      <CodeEditor
        ref={editor}
        value={value}
        onChange={onChange}
        problems={underlined}
        language={language}
        label="Write-up"
        onPointer={onPointer}
        keys={[
          { key: 'Mod-b', run: () => wrap('**', 'bold text') },
          { key: 'Mod-i', run: () => wrap('*', 'italic text') },
        ]}
      />

      {problems.length > 0 && (
        <ul className="problems" aria-label="Problems in the write-up">
          {problems.map((problem, index) => (
            <li key={index} className={problem.severity}>
              <button type="button" onClick={() => code().goTo(code().lineStart(problem.line))}>
                Line {problem.line}
              </button>{' '}
              {problem.message}
            </li>
          ))}
        </ul>
      )}
      {errors.length > 0 && <p className="hint">Saved as you type, but it can't be committed until the problems in red are fixed.</p>}
    </div>
  );
}

function NewPicture({ slug, anchor, narrow, hasText, onAdd, onClose }: { slug: string; anchor: DOMRect; narrow: boolean; hasText: boolean; onAdd: (attrs: Attr[]) => void; onClose: () => void }) {
  const [attrs, setAttrs] = useState<Attr[]>([
    { name: 'image', value: '' },
    { name: 'alt', value: '' },
  ]);
  const chosen = attrOf(attrs, 'image') || attrOf(attrs, 'video');
  return (
    <Popover title="New picture or clip" anchor={anchor} sheet={narrow} onClose={onClose}>
      <MediaFields slug={slug} attrs={attrs} onChange={setAttrs} />
      <p className="hint">{hasText ? 'The text you selected goes beside it.' : 'Nothing was selected, so it goes in on its own. Select text first to put it beside the picture.'}</p>
      <div className="row">
        <button type="button" className="primary" disabled={!chosen} onClick={() => onAdd(attrs)}>
          Add it
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Popover>
  );
}
