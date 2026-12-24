/**
 * One saved change, shown the way a code editor shows a diff: removed lines in red, added
 * lines in green, the words that changed inside an edited line marked more strongly, and
 * long stretches nobody touched folded away (a click unfolds them). An uploaded picture
 * or clip is shown before and after instead.
 */
import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import type { Change } from '../api.ts';
import { REPO } from '../config.ts';
import { lineEdits } from '../content/compare.ts';
import { lineDiff, withContext, type Row, type Segment } from '../content/diff.ts';
import { useWorkspace } from '../workspace.tsx';
import { showElement, useListed } from './ChangeList.tsx';

export function DiffView({ change }: { change: Change }) {
  const { branchText } = useWorkspace();
  const before = branchText(change.path);

  if (change.kind === 'file' || (change.kind === 'delete' && before === undefined)) return <MediaDiff change={change} />;
  return <TextDiff path={change.path} before={before ?? ''} after={change.kind === 'delete' ? '' : (change.content ?? '')} isNew={before === undefined} />;
}

export function TextDiff({ path, before, after, isNew }: { /** The file it's of, where there are others beside it. */ path?: string; before: string; after: string; isNew: boolean }) {
  const rows = useMemo(() => lineDiff(before, after), [before, after]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const shown = useMemo(() => withContext(rows), [rows]);
  const lines = useRef(new Map<Row, HTMLElement>());
  const placed = (row: Row) => (element: HTMLElement | null) => void (element ? lines.current.set(row, element) : lines.current.delete(row));
  const edits = useMemo(() => lineEdits(rows), [rows]);
  useListed(edits.map(({ row, before: old, after: now }) => ({ group: path, before: old, after: now, go: () => showElement(lines.current.get(row)) })));

  return (
    <div className="diff" role="table" aria-label="Changed lines">
      {isNew && <p className="hint">A new file.</p>}
      {shown.map((row, index) => {
        if (row.kind === 'gap') {
          if (!open.has(row.from)) {
            return (
              <button key={`gap-${row.from}`} type="button" className="diff-gap" onClick={() => setOpen(new Set([...open, row.from]))}>
                ⋯ {row.count} unchanged line{row.count === 1 ? '' : 's'}
              </button>
            );
          }
          return rows.slice(row.from, row.from + row.count).map((same) => same.kind === 'same' && <Line key={`same-${same.before}`} kind="same" before={same.before} after={same.after} segments={[{ text: same.text, changed: false }]} />);
        }
        if (row.kind === 'same') return <Line key={index} kind="same" before={row.before} after={row.after} segments={[{ text: row.text, changed: false }]} />;
        if (row.kind === 'removed') return <Line key={index} ref={placed(row)} kind="removed" before={row.before} segments={row.segments} />;
        return <Line key={index} ref={placed(row)} kind="added" after={row.after} segments={row.segments} />;
      })}
    </div>
  );
}

function Line({ ref, kind, before, after, segments }: { ref?: Ref<HTMLDivElement>; kind: 'same' | 'removed' | 'added'; before?: number; after?: number; segments: Segment[] }) {
  return (
    <div ref={ref} className={`diff-line ${kind}`} role="row">
      <span className="diff-number" role="cell">
        {before ?? ''}
      </span>
      <span className="diff-number" role="cell">
        {after ?? ''}
      </span>
      <span className="diff-mark" role="cell" aria-label={kind === 'same' ? undefined : kind}>
        {kind === 'removed' ? '−' : kind === 'added' ? '+' : ' '}
      </span>
      <code role="cell">
        {segments.map((segment, index) => (segment.changed ? <mark key={index}>{segment.text}</mark> : <span key={index}>{segment.text}</span>))}
        {segments.every((segment) => !segment.text) && ' '}
      </code>
    </div>
  );
}

/** An uploaded or deleted picture, clip or PDF: what the branch has next to what replaces it. */
function MediaDiff({ change }: { change: Change }) {
  const { urlOf, content } = useWorkspace();
  const [after, setAfter] = useState<string | null>(null);
  const committed = content && content.media.some((file) => file.path === change.path);
  const before = committed && content ? `https://raw.githubusercontent.com/${REPO}/${content.sha}/${change.path}` : null;

  useEffect(() => {
    if (change.kind === 'file') urlOf(change.path).then(setAfter);
  }, [change, urlOf]);

  return (
    <MediaPair
      path={change.path}
      before={{ url: before, label: committed ? 'On the branch now' : 'Not on the branch yet' }}
      after={change.kind === 'delete' ? { url: null, label: 'Deleted' } : { url: after, label: 'Uploaded' }}
    />
  );
}

interface Side {
  url: string | null;
  label: string;
}

/** A picture, clip or PDF before and after, side by side. A null address shows as none. */
export function MediaPair({ path, before, after }: { path: string; before: Side; after: Side }) {
  const box = useRef<HTMLDivElement>(null);
  useListed([{ label: path.split('/').at(-1), what: !before.url ? 'Added' : after.url ? 'Replaced' : 'Removed', go: () => showElement(box.current) }]);
  const show = ({ url, label }: Side) => (
    <figure>
      {url ? path.endsWith('.mp4') ? <video src={url} muted loop autoPlay playsInline /> : path.endsWith('.pdf') ? <a href={url} target="_blank" rel="noreferrer">Open the PDF</a> : <img src={url} alt="" /> : <div className="missing">None</div>}
      <figcaption>{label}</figcaption>
    </figure>
  );
  return (
    <div ref={box} className="media-diff">
      {show(before)}
      {show(after)}
    </div>
  );
}
