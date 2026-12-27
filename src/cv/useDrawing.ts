/**
 * A CV drawn as it's typed: one drawing at a time, and each is followed by one of the text
 * as it is by then, so the page keeps moving however fast someone types. While the text has
 * an error, the last good page stays.
 */
import { useEffect, useRef, useState } from 'react';
import { filesKey, type Source } from './files.ts';
import { readPage, type DrawnPage } from './page.ts';
import { drawCv, typstReady, type SourceProblem } from './typst.ts';

export interface Drawing {
  /** The last page that could be drawn. */
  svg: string | null;
  /** The text of the last drawing, a moment behind while someone types. `page` and `problems` are about it. */
  content: string;
  /** What its page says, or null when it can't be drawn. */
  page: DrawnPage | null;
  /** True when that's the text as it is now. */
  current: boolean;
  problems: SourceProblem[];
  /** True while Typst itself is still loading. */
  loading: boolean;
  error: string | null;
}

/** Two sources that draw the same page. */
const same = (a: Source, b: Source) => a.content === b.content && a.layout === b.layout && a.role === b.role && a.job?.id === b.job?.id && a.job?.sent === b.job?.sent && filesKey(a.files) === filesKey(b.files);

/** `source` is null while something it needs is still on its way. */
export function useDrawing(source: Source | null): Drawing {
  const [drawn, setDrawn] = useState<{ source: Source; svg: string | null; page: DrawnPage | null; problems: SourceProblem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wanted = useRef<Source | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    wanted.current = source;
    if (!source || busy.current) return;
    const draw = async () => {
      busy.current = true;
      while (wanted.current) {
        const next: Source = wanted.current;
        wanted.current = null;
        try {
          const { svg, problems } = await drawCv(next);
          setError(null);
          setDrawn((before) => ({ source: next, svg: svg ?? before?.svg ?? null, page: svg ? readPage(svg) : null, problems }));
        } catch (failure) {
          setError((failure as Error).message);
        }
      }
      busy.current = false;
    };
    draw();
  }, [source]);
  // Nothing more to draw once the page is left.
  useEffect(() => () => void (wanted.current = null), []);

  const current = drawn !== null && source !== null && same(drawn.source, source);
  return { svg: drawn?.svg ?? null, content: drawn?.source.content ?? '', page: drawn?.page ?? null, current, problems: drawn?.problems ?? [], loading: !drawn && !error && !typstReady(), error };
}
