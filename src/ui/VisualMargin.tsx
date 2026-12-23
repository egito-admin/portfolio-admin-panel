/**
 * The margins of the page in the Visual editor, drawn over it: on the left a circle for each
 * person in the comments of a line, and on the right the faint symbol that starts a comment
 * about the words someone just selected. Like the ones in Code (content/comments.ts).
 */
import type { Editor } from '@tiptap/react';
import { faCommentMedical } from '@fortawesome/free-solid-svg-icons/faCommentMedical';
import { useEffect, useRef, useState } from 'react';
import { aboutCircle, circlesOf, STILL, type Circle } from '../content/comments.ts';
import { placedIn } from '../content/visualComments.ts';
import { Icon } from './Sidebar.tsx';

/** On a selection made by the panel itself, like Find's: it's no reason to offer a comment. */
export const QUIET = 'quietSelection';

interface Line {
  top: number;
  circles: Circle[];
}

/** The lines where comments start, from the top of `layer`. */
function linesIn(editor: Editor, layer: HTMLElement): Line[] {
  const { top } = layer.getBoundingClientRect();
  const lines = new Map<number, Circle[][]>();
  for (const mark of placedIn(editor.state)) {
    const block = editor.state.doc.nodeAt(mark.from)?.isBlock ? (editor.view.nodeDOM(mark.from) as HTMLElement) : null;
    const place = (block?.querySelector(':scope > figure') ?? block)?.getBoundingClientRect() ?? editor.view.coordsAtPos(mark.from, 1);
    // Inside a section that's closed.
    if (place.bottom === place.top) continue;
    const middle = Math.round((block ? place.top + 10 : (place.top + place.bottom) / 2) - top);
    lines.set(middle, [...(lines.get(middle) ?? []), mark.people.map((person) => ({ ...person, id: mark.id }))]);
  }
  return [...lines].map(([middle, circles]) => ({ top: middle, circles: circlesOf(circles.flat()) }));
}

/** `onSelect` hears about each selection first, and true means a comment about it is already being written. */
export function VisualMargin({ editor, onSelect, onComment, onOpen }: { editor: Editor; onSelect: () => boolean; onComment: () => void; onOpen: (id: string) => void }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [offer, setOffer] = useState<number | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const latest = useRef(onSelect);
  latest.current = onSelect;

  useEffect(() => {
    const measure = () => {
      if (editor.isDestroyed) return;
      const fresh = linesIn(editor, layer.current!);
      setLines((now) => (JSON.stringify(now) === JSON.stringify(fresh) ? now : fresh));
    };
    let shown = placedIn(editor.state);
    const listen = () => {
      const now = placedIn(editor.state);
      if (now !== shown) measure();
      shown = now;
    };
    measure();
    editor.on('transaction', listen);
    // A picture that finished loading, a section that was closed, or the page getting narrower.
    const resized = new ResizeObserver(measure);
    resized.observe(editor.view.dom);
    resized.observe(layer.current!);
    return () => {
      editor.off('transaction', listen);
      resized.disconnect();
    };
  }, [editor]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listen = ({ transaction }: { transaction: { selectionSet: boolean; docChanged: boolean; getMeta: (key: string) => unknown } }) => {
      if (!transaction.selectionSet && !transaction.docChanged) return;
      clearTimeout(timer);
      setOffer(null);
      if (transaction.docChanged || transaction.getMeta(QUIET)) return;
      timer = setTimeout(() => {
        if (editor.isDestroyed || latest.current() || editor.state.selection.empty) return;
        const line = editor.view.coordsAtPos(editor.state.selection.head);
        setOffer((line.top + line.bottom) / 2 - layer.current!.getBoundingClientRect().top);
      }, STILL);
    };
    editor.on('transaction', listen);
    return () => {
      clearTimeout(timer);
      editor.off('transaction', listen);
    };
  }, [editor]);

  return (
    <div ref={layer} className="visual-margin">
      {lines.map(({ top, circles }) => (
        <span key={top} className="comment-sign" style={{ top }}>
          {circles.map((circle) => (
            <span key={circle.user} style={{ background: circle.color }} title={aboutCircle(circle)} onClick={() => onOpen(circle.id)} />
          ))}
        </span>
      ))}
      {offer !== null && (
        <div className="comment-offer" style={{ top: offer }}>
          <button
            type="button"
            title="Comment on the selected words (Ctrl+Alt+M)"
            aria-label="Comment on the selected words"
            // Before the click takes the selection away.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => (setOffer(null), onComment())}
          >
            <Icon of={faCommentMedical} />
          </button>
        </div>
      )}
    </div>
  );
}
