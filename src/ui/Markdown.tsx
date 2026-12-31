/**
 * The files of the career context as they read: one on its own, or before and after beside each
 * other with the words that changed marked. The tabs switch to the plain text, where each page
 * has its own: the one to write in, or the lines that changed.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { isReformatted, renderMarkdown } from '../content/markdown.ts';
import { useListed, type ListedChange } from './ChangeList.tsx';
import { Column } from './Compare.tsx';
import { markPages, MARK_CSS } from './compareMarks.ts';
import { useScrollTogether } from './useScrollTogether.ts';
import { useStored } from './useStored.ts';

type TextView = 'formatted' | 'plain';
const VIEWS: { id: TextView; label: string }[] = [
  { id: 'formatted', label: 'Formatted' },
  { id: 'plain', label: 'Plain text' },
];

/** The tab picked last, on either page. `first` is for a file that has to open on a certain one, which doesn't change that. */
export function useTextView(first?: TextView): [TextView, (view: TextView) => void] {
  const [kept, keep] = useStored<TextView>('text-view', 'formatted');
  const [opened, setOpened] = useState(first);
  return [opened ?? kept, (view) => (setOpened(undefined), keep(view))];
}

export const TextTabs = ({ view, setView }: { view: TextView; setView: (view: TextView) => void }) => (
  <div className="preview-modes text-tabs" role="tablist" aria-label="How to show the file">
    {VIEWS.map(({ id, label }) => (
      <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>
        {label}
      </button>
    ))}
  </div>
);

/** `path` is the file's, which its links start from. `withLines` is for finding the lines of the text in it. */
export function Markdown({ ref, text, path, withLines = false }: { ref?: Ref<HTMLDivElement>; text: string; path: string; withLines?: boolean }) {
  const html = useMemo(() => renderMarkdown(text, path, withLines), [text, path, withLines]);
  return <div ref={ref} className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Words as they are, in the paragraphs they have. */
const Plain = ({ ref, text }: { ref: Ref<HTMLDivElement>; text: string }) => (
  <div ref={ref} className="markdown plain">
    {text.split(/\n{2,}/).map((paragraph, index) => (
      <p key={index}>{paragraph}</p>
    ))}
  </div>
);

interface SidesProps {
  /** Null for a text that's new. */
  before: string | null;
  /** Null for one that's being deleted. */
  after: string | null;
  labels: [string, string];
}

/** Both texts beside each other with the words that changed marked. `note` says what the marks can't, when it's called with whether there are any. */
function SideBySide({ before, after, labels, missing, note, draw }: SidesProps & { missing: [string, string]; note: (isMarked: boolean) => string | null; draw: (text: string, ref: Ref<HTMLDivElement>) => ReactNode }) {
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const [edits, setEdits] = useState<ListedChange[]>([]);
  const goTo = useScrollTogether(() => [left.current?.parentElement, right.current?.parentElement], [before, after]);
  useEffect(() => {
    if (!left.current || !right.current) return setEdits([]);
    const { changes, clear } = markPages([left.current], [right.current]);
    setEdits(changes);
    return clear;
  }, [before, after]);
  useListed(edits.map((edit) => ({ ...edit, go: goTo(edit.go) })));

  const said = before !== null && after !== null ? note(edits.length > 0) : null;
  const side = (text: string | null, ref: Ref<HTMLDivElement>, instead: string) =>
    text === null ? (
      <p className="compare-empty">{instead}</p>
    ) : (
      <div className="preview">
        <div className="preview-box">{draw(text, ref)}</div>
      </div>
    );
  return (
    <>
      <style>{MARK_CSS}</style>
      {said && <p className="compare-hint">{said}</p>}
      <div className="compare-columns">
        <Column which="gone" label={labels[0]}>
          {side(before, left, missing[0])}
        </Column>
        <Column which="new" label={labels[1]}>
          {side(after, right, missing[1])}
        </Column>
      </div>
    </>
  );
}

export function MarkdownCompare({ path, before, after, labels }: SidesProps & { path: string }) {
  const reformatted = useMemo(() => before !== null && after !== null && isReformatted(before, after), [before, after]);
  const note = (isMarked: boolean) => (isMarked && !reformatted ? null : `${isMarked ? "Some formatting or a link's address changed too." : 'No words changed, only formatting, spacing or where a link goes.'} The plain text shows it.`);
  return <SideBySide key={path} before={before} after={after} labels={labels} missing={['This file is new.', 'This deletes the file.']} note={note} draw={(text, ref) => <Markdown ref={ref} text={text} path={path} />} />;
}

/** The same for a text with no formatting, like an answer to a form. */
export function PlainCompare({ before, after, labels }: { before: string; after: string; labels: [string, string] }) {
  const note = (isMarked: boolean) => (isMarked ? null : before === after ? 'Both sides are the same.' : 'No words changed, only the spacing.');
  return <SideBySide before={before} after={after} labels={labels} missing={['', '']} note={note} draw={(text, ref) => <Plain ref={ref} text={text} />} />;
}
