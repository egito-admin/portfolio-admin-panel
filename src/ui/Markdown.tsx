/**
 * The files of the career context as they read: one on its own, or before and after beside each
 * other with the words that changed marked. The tabs switch to the plain text, where each page
 * has its own: the one to write in, or the lines that changed.
 */
import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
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

/** `path` is the file's, which its links start from. */
export function Markdown({ ref, text, path }: { ref?: Ref<HTMLDivElement>; text: string; path: string }) {
  const html = useMemo(() => renderMarkdown(text, path), [text, path]);
  return <div ref={ref} className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

interface CompareProps {
  path: string;
  /** Null for a file that's new. */
  before: string | null;
  /** Null for one that's being deleted. */
  after: string | null;
  labels: [string, string];
}

export function MarkdownCompare({ path, before, after, labels }: CompareProps) {
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const [edits, setEdits] = useState<ListedChange[]>([]);
  const goTo = useScrollTogether(() => [left.current?.parentElement, right.current?.parentElement], [before, after]);
  useEffect(() => {
    if (!left.current || !right.current) return setEdits([]);
    const { changes, clear } = markPages([left.current], [right.current]);
    setEdits(changes);
    return clear;
  }, [path, before, after]);
  useListed(edits.map((edit) => ({ ...edit, go: goTo(edit.go) })));

  const isBoth = before !== null && after !== null;
  const reformatted = useMemo(() => isBoth && isReformatted(before, after), [isBoth, before, after]);
  const side = (text: string | null, ref: Ref<HTMLDivElement>, missing: string) =>
    text === null ? (
      <p className="compare-empty">{missing}</p>
    ) : (
      <div className="preview">
        <div className="preview-box">
          <Markdown ref={ref} text={text} path={path} />
        </div>
      </div>
    );
  return (
    <>
      <style>{MARK_CSS}</style>
      {isBoth && (reformatted || edits.length === 0) && (
        <p className="compare-hint">{edits.length > 0 ? "Some formatting or a link's address changed too." : 'No words changed, only formatting, spacing or where a link goes.'} The plain text shows it.</p>
      )}
      <div className="compare-columns">
        <Column which="gone" label={labels[0]}>
          {side(before, left, 'This file is new.')}
        </Column>
        <Column which="new" label={labels[1]}>
          {side(after, right, 'This deletes the file.')}
        </Column>
      </div>
    </>
  );
}
