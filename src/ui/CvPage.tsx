/**
 * The finished page, as wide as its box. It's drawn inside a frame that can't run scripts
 * or follow links, since a CV's text can come from someone else's job post by way of
 * Claude. A click on it says which words were clicked.
 */
import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react';
import { MARK_CSS } from './compareMarks.ts';
import { watchPresses } from './outside.ts';

export interface CvPageHandle {
  /** Scrolls to the words and blinks them. */
  reveal: (words: string) => void;
}

interface Props {
  ref?: Ref<CvPageHandle>;
  svg: string;
  title: string;
  /** As big as fits in its box from top to bottom, instead of as wide as it. */
  whole?: boolean;
  /** The words clicked, and how many equal ones come before them on the page. */
  onPick?: (words: string, nth: number) => void;
  /** Called with the page each time it's drawn. */
  onDrawn?: (page: HTMLElement) => void;
}

const FRAME = `<!doctype html><meta charset="utf-8"><style>
/* The box around it scrolls. Here, a fraction of a pixel would add a second scrollbar. */
html { overflow: hidden; }
html, body { margin: 0; background: #fff; }
svg { display: block; width: 100%; height: auto; }
a { cursor: inherit; }
.flash { animation: flash 1.4s ease-out; }
@keyframes flash { from { background: rgb(120 169 255 / 0.6); } to { background: rgb(120 169 255 / 0); } }${MARK_CSS}
</style><body></body>`;

export function CvPage({ ref, svg, title, whole, onPick, onDrawn }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(0);
  const pick = useRef(onPick);
  pick.current = onPick;
  const drawn = useRef(onDrawn);
  drawn.current = onDrawn;

  const size = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const pages = (svg.match(/class="typst-page/g) ?? []).length;

  useEffect(() => {
    const inside = frame.current?.contentDocument;
    if (!inside?.body || !loaded) return;
    inside.body.innerHTML = svg;
    drawn.current?.(inside.body);
  }, [svg, loaded]);

  useEffect(() => {
    const inside = frame.current?.contentDocument;
    if (!inside || !loaded) return;
    watchPresses(inside);
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      // Selecting words to copy isn't pointing at them.
      if (inside.getSelection()?.toString()) return;
      const all = [...inside.querySelectorAll<HTMLElement>('.tsel')];
      const words = inside.elementsFromPoint(event.clientX, event.clientY).flatMap((element) => element.closest<HTMLElement>('.tsel') ?? element.closest('.typst-text')?.querySelector<HTMLElement>('.tsel') ?? [])[0];
      if (!words) return;
      const text = words.textContent ?? '';
      pick.current?.(text, all.filter((element) => element.textContent === text).indexOf(words));
    };
    inside.addEventListener('click', onClick);
    return () => inside.removeEventListener('click', onClick);
  }, [loaded]);

  useImperativeHandle(ref, () => ({
    reveal: (words) => {
      const inside = frame.current?.contentDocument;
      if (!inside || !words) return;
      const shown = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
      const all = [...inside.querySelectorAll<HTMLElement>('.tsel')];
      const text = (element: HTMLElement) => shown(element.textContent ?? '');
      // A long line of the text is several lines of the page: its first words find it.
      const start = words.split(' ').slice(0, 4).join(' ');
      const found = all.find((element) => text(element).includes(words)) ?? all.find((element) => text(element).includes(start));
      if (!found) return;
      const box = frame.current!.closest('.preview-box');
      const top = found.getBoundingClientRect().top;
      if (box) box.scrollTo({ top: top - box.clientHeight / 2, behavior: 'smooth' });
      found.classList.remove('flash');
      void found.offsetWidth;
      found.classList.add('flash');
    },
  }));

  return (
    <div className={`cv-page${whole ? ' whole' : ''}`} style={size ? ({ '--shape': Number(size[1]) / Number(size[2]) } as CSSProperties) : undefined}>
      <iframe ref={frame} title={title} sandbox="allow-same-origin" srcDoc={FRAME} onLoad={() => setLoaded((count) => count + 1)} />
      {Array.from({ length: Math.max(0, pages - 1) }, (_, index) => (
        <span key={index} className="cv-page-break" style={{ top: `${((index + 1) / pages) * 100}%` }}>
          Page {index + 2} starts here
        </span>
      ))}
    </div>
  );
}
