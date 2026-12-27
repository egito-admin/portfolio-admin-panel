/**
 * A game's page as the site will draw it: the parts around the write-up (GameHeader.tsx,
 * passed in as `around`) and the write-up itself in a frame of its own, so the site's
 * stylesheet and the panel's never touch. It redraws a moment after typing stops.
 *
 * The page is laid out at a real page width and scaled to fit the column, because the
 * site's stylesheet decides the layout from the width: drawn at the column's own width,
 * which is often under the site's 768px breakpoint, every picture would stack above its
 * text, and the sides being edited wouldn't show. The whole page scrolls as one, so the
 * frame is as tall as the write-up in it rather than scrolling on its own.
 *
 * Every paragraph, picture and section in the write-up carries the line it starts on in
 * the editor (data-line, from preview.ts). That's how a click here finds its text, and how
 * the editor asks for the part its cursor is in to be shown.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import type { Block } from '../content/mdx.ts';
import { GAMES_DIR, THEME_PATH } from '../content/paths.ts';
import { mediaPaths, previewDocument, themeVariables } from '../content/preview.ts';
import { useWorkspace, type Source } from '../workspace.tsx';
import { watchPresses } from './outside.ts';

/** The article's width on a desktop screen (856px) plus the preview's padding on each side. */
const WIDTHS = { desktop: 896, phone: 390 } as const;
export type PreviewMode = keyof typeof WIDTHS;

export interface PreviewHandle {
  /** Scrolls the part that starts at or before a 1-based line to the middle, and blinks it if asked. */
  reveal: (line: number, flash: boolean) => void;
  /** Where a picture or section heading on a 1-based line sits, in the window's coordinates. */
  rectOf: (line: number) => DOMRect | null;
  /** The drawn page's parts in order: the shadow roots around the write-up and the write-up's own body. */
  parts: () => ParentNode[];
  /** The box that scrolls the page. */
  scroller: () => HTMLDivElement | null;
}

interface Props {
  ref?: Ref<PreviewHandle>;
  blocks: Block[];
  sections: { id: string; label: string }[];
  /** The game's own highlight color, already checked as #rrggbb. Left off, the theme's shows. */
  highlight?: string;
  initialMode?: PreviewMode;
  /** What the page shows above and below the write-up, for the preview's width. */
  around?: (mode: PreviewMode) => { above?: ReactNode; below?: ReactNode };
  /** A click on text: its element's 1-based line, and its text up to the click. */
  onPickText?: (line: number, before: string) => void;
  /** A click on a picture or clip: its tag's 1-based line. */
  onPickMedia?: (line: number) => void;
  /** A click on a section's heading: its tag's 1-based line. */
  onPickSection?: (line: number) => void;
  /** The view moved or redrew, so anything placed next to it should look again. */
  onViewChange?: () => void;
  /** Which version to draw from. Left off, the saved one. */
  source?: Source;
  /** More styles for the write-up's frame. */
  extraCss?: string;
  /** Hides the Desktop and Phone switch, for a parent that sets the width itself through initialMode. */
  fixedMode?: boolean;
  /** The write-up was drawn, so its parts can be read. */
  onDrawn?: () => void;
}

/** The text of `element` from its start to a point inside it. */
function textBefore(element: Element, node: Node, offset: number): string {
  const range = element.ownerDocument.createRange();
  range.setStart(element, 0);
  range.setEnd(node, offset);
  return range.toString();
}

/** The text node and offset under a point, in either browser's way of asking. */
function caretAt(doc: Document, x: number, y: number): { node: Node; offset: number } | null {
  const withPosition = doc as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  if (withPosition.caretPositionFromPoint) {
    const position = withPosition.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  const range = doc.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

export function Preview({ ref, blocks, sections, highlight, initialMode = 'desktop', around, onPickText, onPickMedia, onPickSection, onViewChange, source, extraCss, fixedMode, onDrawn }: Props) {
  const ws = useWorkspace();
  const { articleCss } = ws;
  const { urlOf, textOf } = source ?? ws;
  // The built stylesheet, with the colors as saved now laid over it, and the game's own
  // highlight over those, on the write-up the way the site sets it.
  const own = highlight ? `\n.long-form { --color-highlight: ${highlight}; }` : '';
  const css = `${articleCss ?? ''}\n${themeVariables(textOf(THEME_PATH))}${own}${extraCss ? `\n${extraCss}` : ''}`;
  const [doc, setDoc] = useState('');
  const [mode, setMode] = useState<PreviewMode>(initialMode);
  // A window turned or resized across the phone width starts over from its default.
  useEffect(() => setMode(initialMode), [initialMode]);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [pageHeight, setPageHeight] = useState(0);
  const [frameHeight, setFrameHeight] = useState(600);
  /** The drawn write-up's root element, a new one each time it's drawn. */
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const latest = useRef({ onPickText, onPickMedia, onPickSection, onViewChange, onDrawn });
  latest.current = { onPickText, onPickMedia, onPickSection, onViewChange, onDrawn };
  const parts = around?.(mode) ?? {};
  const hasAround = Boolean(around);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const paths = [...new Set(mediaPaths(blocks))];
      const urls = new Map(await Promise.all(paths.map(async (path) => [path, await urlOf(`${GAMES_DIR}/${path}`)] as const)));
      if (!cancelled) setDoc(previewDocument(blocks, urls, new Map(sections.map((section) => [section.id, section.label])), css, { between: hasAround }));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [blocks, sections, urlOf, css, hasAround]);

  useLayoutEffect(() => {
    const element = holder.current;
    const inner = page.current;
    if (!element || !inner) return;
    const observer = new ResizeObserver(() => {
      setBox({ width: element.clientWidth, height: element.clientHeight });
      setPageHeight(inner.offsetHeight);
    });
    observer.observe(element);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  // As tall as the write-up, so the page scrolls as one. It's watched, since the height
  // changes with the width, the pictures, the fonts, the open sections, and with the preview
  // being hidden behind another tab while it's drawn.
  useLayoutEffect(() => {
    if (!root) return;
    const observer = new ResizeObserver(() => setFrameHeight(Math.ceil(root.getBoundingClientRect().height)));
    observer.observe(root);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    latest.current.onViewChange?.();
  }, [box, mode, pageHeight]);

  const width = WIDTHS[mode];
  const scale = box.width ? Math.min(1, box.width / width) : 1;

  /** The element for a line: the last one starting at or before it, the innermost on a tie. */
  const elementFor = (line: number) => {
    const written = frame.current?.contentDocument;
    if (!written) return null;
    let best: HTMLElement | null = null;
    let bestLine = 0;
    for (const element of written.querySelectorAll<HTMLElement>('[data-line]')) {
      const start = Number(element.dataset.line);
      if (start <= line && start >= bestLine) {
        best = element;
        bestLine = start;
      }
    }
    return best;
  };

  useImperativeHandle(ref, () => ({
    reveal: (line, flash) => {
      const element = elementFor(line);
      const view = holder.current;
      const iframe = frame.current;
      if (!element || !view || !iframe) return;
      // Where it sits in the page, unscaled: the frame's place in the page plus its place
      // in the frame, which doesn't scroll. Centered when it fits, otherwise its top at the top.
      const rect = element.getBoundingClientRect();
      const y = (iframe.offsetTop + rect.top) * scale;
      const height = rect.height * scale;
      const top = height < view.clientHeight ? y - (view.clientHeight - height) / 2 : y - 16;
      view.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      if (flash) {
        for (const done of element.ownerDocument.querySelectorAll('.sync-flash')) done.classList.remove('sync-flash');
        void element.offsetWidth;
        element.classList.add('sync-flash');
      }
    },
    rectOf: (line) => {
      const element = elementFor(line);
      const iframe = frame.current;
      if (!element || !iframe || Number(element.dataset.line) !== line) return null;
      const part = element.querySelector(':scope > figure, :scope > summary') ?? element;
      const inner = part.getBoundingClientRect();
      const outer = iframe.getBoundingClientRect();
      return new DOMRect(outer.left + inner.left * scale, outer.top + inner.top * scale, inner.width * scale, inner.height * scale);
    },
    parts: () =>
      [...(page.current?.children ?? [])].flatMap((child): ParentNode[] => {
        if (child instanceof HTMLIFrameElement) return child.contentDocument?.body ? [child.contentDocument.body] : [];
        return child.shadowRoot ? [child.shadowRoot] : [];
      }),
    scroller: () => holder.current,
  }));

  /** Wires the freshly drawn write-up's clicks to the editor, and has the frame follow its height. */
  const onLoad = () => {
    const written = frame.current?.contentDocument;
    if (!written) return;
    watchPresses(written);
    setRoot(written.documentElement);
    // Each picture's shape, which Media.astro's layout reads from --ratio.
    for (const image of written.querySelectorAll('figure img')) {
      const setRatio = () => {
        (image.closest('figure') as HTMLElement | null)?.style.setProperty('--ratio', String((image as HTMLImageElement).naturalWidth / (image as HTMLImageElement).naturalHeight));
      };
      if ((image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth) setRatio();
      else image.addEventListener('load', setRatio);
    }
    written.addEventListener('click', (event) => {
      const target = event.target as Element;
      // Links and the sections' open-and-close stay put: a click here is for editing.
      if (target.closest('a, summary, button')) event.preventDefault();
      const media = target.closest('figure')?.closest<HTMLElement>('.media-block[data-line]');
      if (media) return latest.current.onPickMedia?.(Number(media.dataset.line));
      const section = target.closest('summary')?.closest<HTMLElement>('details[data-line]');
      if (section) return latest.current.onPickSection?.(Number(section.dataset.line));
      const text = target.closest<HTMLElement>('[data-line]');
      if (!text) return;
      const caret = caretAt(written, event.clientX, event.clientY);
      const before = caret && text.contains(caret.node) ? textBefore(text, caret.node, caret.offset) : '';
      latest.current.onPickText?.(Number(text.dataset.line), before);
    });
    latest.current.onViewChange?.();
    latest.current.onDrawn?.();
  };

  return (
    <div className="preview">
      {!fixedMode && (
        <div className="preview-modes" role="radiogroup" aria-label="Preview width">
          {(Object.keys(WIDTHS) as PreviewMode[]).map((option) => (
            <button key={option} type="button" role="radio" aria-checked={mode === option} className={mode === option ? 'on' : ''} onClick={() => setMode(option)}>
              {option === 'desktop' ? 'Desktop' : 'Phone'}
            </button>
          ))}
        </div>
      )}
      <div ref={holder} className="preview-box" onScroll={() => latest.current.onViewChange?.()}>
        {/* The page's scaled height, since a transform doesn't change the room it takes. */}
        <div className="preview-sizer" style={{ height: pageHeight * scale }}>
          <div
            ref={page}
            className="preview-page"
            style={{ width, transform: `scale(${scale})`, marginLeft: Math.max(0, (box.width - width * scale) / 2) }}
          >
            {parts.above}
            <iframe
              ref={frame}
              title="Preview"
              srcDoc={doc}
              // The write-up is text anyone with access can type, and Markdown lets HTML
              // through. A frame drawn from srcdoc shares the panel's origin, so a script in
              // it could act with the viewer's sign-in. Without allow-scripts nothing in it
              // runs. allow-same-origin keeps it readable from here, for the clicks and sizing.
              sandbox="allow-same-origin"
              style={{ height: frameHeight }}
              onLoad={onLoad}
            />
            {parts.below}
          </div>
        </div>
      </div>
    </div>
  );
}
