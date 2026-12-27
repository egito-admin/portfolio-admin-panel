/**
 * The write-up edited on the page itself, like a Google Doc: one column that looks the way
 * the site draws it, with the game's header above and its store links below. Text is typed
 * in place. A click on a picture or a section's heading opens its settings.
 *
 * The write-up is drawn in a Shadow DOM root holding the site's own stylesheet, so its
 * styles reach the page and nothing else in the panel. Pictures and sections are built
 * with the same markup preview.ts gives the preview, which is what that stylesheet is
 * written for. They're plain DOM rather than React, since React's node views wrap each
 * block in elements of their own, and the stylesheet's `.text > :first-child` rules would
 * miss.
 *
 * It edits the same text the Code view does, through visual.ts, which writes back only
 * the blocks that changed.
 */
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import { Extension, InputRule, textblockTypeInputRule, type NodeViewRenderer } from '@tiptap/core';
import prosemirrorCss from 'prosemirror-view/style/prosemirror.css?raw';
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import commentsCss from '../comments.css?raw';
import cursorsCss from '../cursors.css?raw';
import { aboutDoc, lettersOfDoc, placeOf, type Anchor, type Range } from '../content/anchors.ts';
import type { Cursor } from '../content/cursors.ts';
import type { Attr } from '../content/mdx.ts';
import { GAMES_DIR } from '../content/paths.ts';
import { fromVisual, Media, startSection, toVisual, updateDoc, visualExtensions, Work } from '../content/visual.ts';
import { docToSource, sourceToDoc } from '../content/spots.ts';
import { showCursors, VisualCursors } from '../content/visualCursors.ts';
import { FoundMarks, partsOf, type Place } from '../content/visualFind.ts';
import { showComments, VisualComments } from '../content/visualComments.ts';
import { MarkWords, markWords, wordPlaces, type MarkedWord } from '../content/visualWords.ts';
import { useWorkspace } from '../workspace.tsx';
import { FindBar } from './FindBar.tsx';
import { ShadowPart } from './GameHeader.tsx';
import { attrOf, MediaFields } from './MediaFields.tsx';
import { Popover } from './Popover.tsx';
import { GoTo } from './textLook.tsx';
import type { PostComments } from './usePostComments.ts';
import type { Caret } from './usePostLive.ts';
import { QUIET, VisualMargin } from './VisualMargin.tsx';

/** What the blocks' views need from the editor around them, read when they need it. */
interface Host {
  urlOf: (path: string) => Promise<string | null>;
  label: (section: string) => string;
  pick: (kind: 'media' | 'work', pos: number) => void;
  /** Heading 1: asks which section to start at the cursor. */
  askSection: () => void;
  /** Opens the search, for what's selected if that's on one line. */
  find: () => void;
  /** Starts a comment about what's selected, or about the whole post. */
  comment: () => void;
  pickComment: (id: string | null) => void;
}

/**
 * The heading levels as Google Docs numbers them, for the shortcuts it uses (Ctrl+Alt+0 to
 * 3, and Markdown's # signs as you type). Heading 1 is a section with its open and close
 * toggle, Heading 2 a heading (### in the file) and Heading 3 a topic (####). The file keeps
 * the site's levels, where # would be the page's own title.
 */
function docsHeadings(host: { current: Host }) {
  return Extension.create({
    name: 'docsHeadings',
    // Ahead of the heading extension's own Ctrl+Alt shortcuts, which follow the file's numbers.
    priority: 1000,
    addKeyboardShortcuts() {
      return {
        'Mod-Alt-0': () => this.editor.commands.setParagraph(),
        'Mod-Alt-1': () => {
          host.current.askSection();
          return true;
        },
        'Mod-Alt-2': () => this.editor.commands.toggleHeading({ level: 3 }),
        'Mod-Alt-3': () => this.editor.commands.toggleHeading({ level: 4 }),
      };
    },
    addInputRules() {
      const heading = this.editor.schema.nodes.heading;
      return [
        new InputRule({
          find: /^#\s$/,
          handler: ({ state, range }) => {
            state.tr.delete(range.from, range.to);
            host.current.askSection();
          },
        }),
        textblockTypeInputRule({ find: /^(#{2,3})\s$/, type: heading, getAttributes: (match) => ({ level: match[1].length + 1 }) }),
      ];
    },
  });
}

/** Text styles in the toolbar's menu, as Docs names them. */
const STYLES = [
  { id: 'p', label: 'Normal text', keys: 'Ctrl+Alt+0' },
  { id: 'h1', label: 'Heading 1 (section)', keys: 'Ctrl+Alt+1' },
  { id: 'h2', label: 'Heading 2', keys: 'Ctrl+Alt+2' },
  { id: 'h3', label: 'Heading 3', keys: 'Ctrl+Alt+3' },
] as const;

/** Font Awesome's chevron-down, as Work.astro draws it beside each section's name. */
const CHEVRON =
  '<svg class="work-chevron" viewBox="0 0 512 512" aria-hidden="true"><path d="M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"/></svg>';

/** A picture or clip, drawn as Media.astro draws it, with the text beside it editable. */
function mediaView(host: { current: Host }): NodeViewRenderer {
  return ({ node, getPos }) => {
    const dom = document.createElement('div');
    dom.className = 'media-block';
    const figure = document.createElement('figure');
    figure.contentEditable = 'false';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'inspect-open';
    open.title = 'Change this picture';
    figure.append(open);
    const caption = document.createElement('figcaption');
    const text = document.createElement('div');
    text.className = 'text';
    dom.append(figure, text);

    let current = node;
    let drawn = 0;
    const draw = () => {
      const attrs = current.attrs.attrs as Attr[];
      const file = attrOf(attrs, 'image') ?? attrOf(attrs, 'video');
      dom.dataset.side = attrOf(attrs, 'side') ?? 'left';
      const label = attrOf(attrs, 'caption');
      caption.textContent = label ?? '';
      if (label) figure.append(caption);
      else caption.remove();
      const missing = document.createElement('div');
      missing.className = 'missing';
      missing.textContent = file ? 'Loading…' : 'No picture chosen. Click to pick one.';
      open.replaceChildren(missing);
      if (!file) return;
      // A picture changed again before the last one loaded shouldn't be overwritten by it.
      const run = ++drawn;
      void host.current.urlOf(`${GAMES_DIR}/${file}`).then((url) => {
        if (run !== drawn) return;
        if (!url) {
          missing.textContent = `No file at ${file}`;
          return;
        }
        if (file.endsWith('.mp4')) {
          const video = Object.assign(document.createElement('video'), { src: url, autoplay: true, muted: true, loop: true, playsInline: true });
          open.replaceChildren(video);
          return;
        }
        const image = Object.assign(document.createElement('img'), { src: url, alt: attrOf(attrs, 'alt') ?? '' });
        // Media.astro sets --ratio from the picture's size, which caps tall shots beside text.
        image.addEventListener('load', () => figure.style.setProperty('--ratio', String(image.naturalWidth / image.naturalHeight)));
        open.replaceChildren(image);
      });
    };
    draw();

    open.addEventListener('click', (event) => {
      event.preventDefault();
      const pos = getPos();
      if (typeof pos === 'number') host.current.pick('media', pos);
    });

    return {
      dom,
      contentDOM: text,
      update: (next) => {
        if (next.type !== current.type) return false;
        const changed = next.attrs.attrs !== current.attrs.attrs;
        current = next;
        if (changed) draw();
        return true;
      },
      // The picture is the page's, not text: the editor keeps out of it.
      stopEvent: (event) => figure.contains(event.target as globalThis.Node),
      ignoreMutation: (mutation) => mutation.type !== 'selection' && figure.contains(mutation.target),
    };
  };
}

/** A role's section, drawn as Work.astro draws it: its name as a heading, then its blocks. */
function workView(host: { current: Host }): NodeViewRenderer {
  return ({ node, getPos }) => {
    const dom = document.createElement('details');
    dom.className = 'work';
    dom.open = true;
    const summary = document.createElement('summary');
    summary.contentEditable = 'false';
    summary.title = 'Change this section';
    const heading = document.createElement('h3');
    summary.append(heading);
    summary.insertAdjacentHTML('beforeend', CHEVRON);
    const body = document.createElement('div');
    body.className = 'work-body';
    dom.append(summary, body);

    let current = node;
    const draw = () => {
      heading.textContent = host.current.label(String(current.attrs.section));
    };
    draw();

    summary.addEventListener('click', (event) => {
      // A click here is for editing, so the section stays open.
      event.preventDefault();
      const pos = getPos();
      if (typeof pos === 'number') host.current.pick('work', pos);
    });

    return {
      dom,
      contentDOM: body,
      update: (next) => {
        if (next.type !== current.type) return false;
        current = next;
        draw();
        return true;
      },
      stopEvent: (event) => summary.contains(event.target as globalThis.Node),
      ignoreMutation: (mutation) => mutation.type !== 'selection' && (summary.contains(mutation.target) || (mutation.target === dom && mutation.type === 'attributes')),
    };
  };
}

/**
 * What the site's stylesheet doesn't cover: ProseMirror's own rules, the page's width as
 * the preview lays it out (preview.ts), and the marks that show what can be clicked.
 */
const EDITING_CSS = `
${prosemirrorCss}
.writeup { max-width: 856px; margin: 0 auto; padding: 0 20px; }
.ProseMirror { outline: none; min-height: 8rem; }
.ProseMirror[contenteditable=true] :is(.media-block figure, .work summary) { cursor: pointer; }
.ProseMirror[contenteditable=true] :is(.media-block figure, .work summary):hover { outline: 2px dashed rgb(120 169 255 / 0.6); outline-offset: 4px; border-radius: 4px; }
.ProseMirror .missing { display: grid; place-items: center; aspect-ratio: 16 / 9; padding: 1rem; border: 2px dashed var(--color-border); color: var(--color-muted); text-align: center; }
.ProseMirror .media-block .text:empty::before, .ProseMirror .work-body:empty::before { content: "Type here"; color: var(--color-muted); }
.ProseMirror .visual-raw { white-space: pre-wrap; font: 0.85rem/1.4 ui-monospace, monospace; padding: 0.4rem 0.6rem; border-left: 3px solid #f1c21b; opacity: 0.8; }
.ProseMirror .avoid { text-decoration: underline wavy #f1c21b 2px; text-underline-offset: 3px; }
.ProseMirror .avoid.private { text-decoration-color: #ff6b6b; background: rgb(255 107 107 / 0.18); }
.ProseMirror .media-block.avoid { text-decoration: none; background: none; }
.ProseMirror .media-block.avoid > figure { outline: 2px solid #f1c21b; outline-offset: 4px; }
.ProseMirror .media-block.avoid.private > figure { outline-color: #ff6b6b; }
.ProseMirror .found { background: rgb(255 159 90 / 0.3); }
.ProseMirror .found.on { background: rgb(255 159 90 / 0.65); }
${commentsCss}
${cursorsCss}
.ProseMirror .media-block.comment { border: 0; background: none; box-shadow: none; }
.ProseMirror .media-block.comment > figure { outline: 2px solid var(--bright, rgb(255 213 77 / 0.7)); outline-offset: 4px; }
.ProseMirror .media-block.comment.active > figure { outline-width: 4px; }
.ProseMirror-gapcursor:after { border-top-color: currentColor; }
`;

/** The panel's own search and comments, with the keys they have in Code. */
const panelKeys = (host: { current: Host }) =>
  Extension.create({
    name: 'panelKeys',
    addKeyboardShortcuts: () => ({
      'Mod-f': () => (host.current.find(), true),
      'Mod-Alt-m': () => (host.current.comment(), true),
    }),
  });

export interface VisualHandle {
  /** Selects one of a word's places, or opens the settings of the picture it's in. `nth` starts over past the last one. */
  goToWord: (word: string, nth: number) => void;
  /** Selects a comment's words. */
  goToComment: (anchor: Anchor) => void;
  /** Where the cursor is, as places in the text `onChange` gave last. */
  caret: () => Caret;
  /** Puts the cursor at a place in that text. */
  goTo: (place: number) => void;
}

interface Props {
  ref?: Ref<VisualHandle>;
  /** Words to avoid, underlined in the text. */
  words: MarkedWord[];
  notes: PostComments;
  /** Everyone else's cursors, by their places in `value`. */
  others: Cursor[];
  onCursor: () => void;
  value: string;
  onChange: (value: string) => void;
  slug: string;
  narrow: boolean;
  /** Whether the browser checks the spelling. */
  spelling: boolean;
  sections: { id: string; label: string }[];
  /** The stylesheet for the write-up's shadow root (useShadowCss), with the game's colors. */
  css: string;
  /** The game's page above and below the write-up (GameHeader.tsx). */
  above?: ReactNode;
  below?: ReactNode;
  /** Takes the writer to the Code view, for a write-up the visual one can't read. */
  onOpenCode: () => void;
  /** Claude is writing in it, so for now nobody else does. */
  isLocked: boolean;
}

/** Brings a part of the write-up to the middle of the screen. */
function reveal(editor: Editor, pos: number, block: boolean) {
  const dom = block ? editor.view.nodeDOM(pos) : editor.view.domAtPos(pos).node;
  (dom instanceof Element ? dom : dom?.parentElement)?.scrollIntoView({ block: 'center' });
}

export function VisualEditor({ ref, words, notes, others, onCursor, value, onChange, slug, narrow, spelling, sections, css, above, below, onOpenCode, isLocked }: Props) {
  const { urlOf } = useWorkspace();
  const visual = useMemo(() => toVisual(value), [value]);
  /** The text this editor last wrote, to tell its own changes from ones made elsewhere (a revert, a restored version). */
  const written = useRef(value);
  const tail = useRef(visual?.tail ?? '\n');
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [picked, setPicked] = useState<{ kind: 'media' | 'work'; pos: number } | null>(null);
  /** Where to show the list of sections for Heading 1. */
  const [asking, setAsking] = useState<DOMRect | null>(null);
  /** While the title or the description is being typed in, which take no formatting. */
  const [plain, setPlain] = useState(false);
  /** What the search was opened with, or null while it's closed. */
  const [finding, setFinding] = useState<{ words: string; count: number } | null>(null);
  const editorRef = useRef<Editor | null>(null);
  /** The editor's view exists only once the shadow root is there to hold it, a render after the editor. */
  const [mounted, setMounted] = useState(false);

  /** What's selected, as what a comment would be about. */
  const aboutSelection = () => {
    const { doc, selection } = editorRef.current!.state;
    return selection.empty ? null : aboutDoc(doc, selection);
  };

  const host = useRef<Host>({ urlOf, label: (id) => id, pick: () => {}, askSection: () => {}, find: () => {}, comment: () => {}, pickComment: () => {} });
  host.current = {
    urlOf,
    label: (id) => sections.find((section) => section.id === id)?.label ?? id,
    pick: (kind, pos) => !isLocked && setPicked({ kind, pos }),
    askSection: () => {
      const current = editorRef.current;
      if (!current) return;
      const at = current.view.coordsAtPos(current.state.selection.from);
      setAsking(new DOMRect(at.left, at.top, 0, at.bottom - at.top));
    },
    find: () => {
      const { doc, selection } = editorRef.current!.state;
      const { $from, $to, from, to } = selection;
      const words = $from.sameParent($to) ? doc.textBetween(from, to) : '';
      // At once, so what's typed right after Ctrl+F goes in the search and not in the text.
      flushSync(() => setFinding((now) => ({ words, count: (now?.count ?? 0) + 1 })));
    },
    comment: () => notes.start(aboutSelection()),
    pickComment: notes.pick,
  };

  const extensions = useMemo(
    () =>
      visualExtensions.map((extension) => {
        if (extension === Media) return Media.extend({ addNodeView: () => mediaView(host) });
        if (extension === Work) return Work.extend({ addNodeView: () => workView(host) });
        return extension;
      }).concat(docsHeadings(host), MarkWords, FoundMarks, VisualCursors, VisualComments(host), panelKeys(host)),
    [],
  );

  const editor = useEditor({
    extensions,
    content: visual?.doc ?? '',
    editable: Boolean(visual) && !isLocked,
    // Its styles go in the shadow root with the site's, where the page's head can't reach.
    injectCSS: false,
    // The heading extension's own rules follow the file's levels (### for a heading), so
    // docsHeadings has its own instead.
    enableInputRules: ['bold', 'italic', 'bulletList', 'docsHeadings'],
    editorProps: { attributes: { 'aria-label': 'Write-up', spellcheck: String(spelling) } },
    onCreate: () => setMounted(true),
    onUpdate: ({ editor: current }) => {
      const next = fromVisual(current.state.doc, tail.current);
      written.current = next;
      onChangeRef.current(next);
    },
  });
  editorRef.current = editor;
  const canType = Boolean(visual) && !isLocked;
  useEffect(() => {
    if (editor && mounted) editor.setEditable(canType, false);
  }, [editor, mounted, canType]);

  // Text changed somewhere else, like another person's edits: only what differs goes in, so the
  // cursor stays where it was. It's no edit of this person's, so it isn't saved or undone as one.
  // At once: a letter typed before it's in would be the old text's.
  useLayoutEffect(() => {
    if (!editor || !mounted || value === written.current || !visual) return;
    written.current = value;
    tail.current = visual.tail;
    const { tr } = editor.state;
    updateDoc(tr, editor.schema.nodeFromJSON(visual.doc));
    editor.view.dispatch(tr.setMeta('preventUpdate', true).setMeta('addToHistory', false));
    // The settings that are open stay with their picture or section, unless it's gone.
    setPicked((now) => {
      const at = now && tr.mapping.mapResult(now.pos, 1);
      return at && !at.deletedAfter ? { ...now, pos: at.pos } : null;
    });
  }, [editor, mounted, value, visual]);

  useEffect(() => {
    if (editor && mounted) markWords(editor.view, words);
  }, [editor, mounted, words]);
  const { shown } = notes;
  useEffect(() => {
    if (editor && mounted) showComments(editor.view, shown);
  }, [editor, mounted, shown]);

  useEffect(() => {
    if (!editor || !mounted) return;
    const place = (at: number) => sourceToDoc(written.current, editor.state.doc, at);
    showCursors(editor.view, others.map((cursor) => ({ ...cursor, anchor: place(cursor.anchor), head: place(cursor.head) })));
  }, [editor, mounted, others]);
  useEffect(() => {
    if (!editor) return;
    const listen = ({ transaction }: { transaction: { selectionSet: boolean } }) => void (transaction.selectionSet && onCursor());
    editor.on('transaction', listen);
    return () => void editor.off('transaction', listen);
  }, [editor, onCursor]);

  /** Selects a place without taking the cursor there from the search or the comments. */
  const show = ({ from, to }: Range, block = false) => {
    if (!block) editor!.chain().setTextSelection({ from, to }).setMeta(QUIET, true).run();
    reveal(editor!, from, block);
  };

  useImperativeHandle(ref, () => ({
    goToWord: (word, nth) => {
      if (!editor || !mounted) return;
      const places = wordPlaces(editor.state.doc, word);
      if (!places.length) return;
      const { from, to, block } = places[nth % places.length];
      if (!block) editor.chain().setTextSelection({ from, to }).setMeta(QUIET, true).focus(null, { scrollIntoView: false }).run();
      reveal(editor, from, block);
      if (block && editor.state.doc.nodeAt(from)?.type.name === 'media') setPicked({ kind: 'media', pos: from });
    },
    goToComment: (anchor) => {
      const place = editor && mounted && placeOf(lettersOfDoc(editor.state.doc), anchor);
      if (place) show(place, editor.state.doc.nodeAt(place.from)?.isBlock ?? false);
    },
    caret: () => {
      const { doc, selection } = editor!.state;
      return { anchor: docToSource(doc, written.current, selection.anchor), head: docToSource(doc, written.current, selection.head) };
    },
    goTo: (place) => {
      const at = sourceToDoc(written.current, editor!.state.doc, place);
      editor!.chain().setTextSelection(at).focus(null, { scrollIntoView: false }).run();
      reveal(editor!, at, false);
    },
  }), [editor, mounted]);

  // Section names arrive with the site's schema, which can be after the first draw.
  useEffect(() => {
    if (!editor || !mounted) return;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'work') return;
      const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
      const heading = dom?.querySelector(':scope > summary > h3');
      if (heading) heading.textContent = host.current.label(String(node.attrs.section));
      return false;
    });
  }, [editor, mounted, sections]);


  return (
    <div className="visual-editor">
      {editor && visual && <VisualToolbar isLocked={isLocked} editor={editor} slug={slug} narrow={narrow} plain={plain} onSection={() => host.current.askSection()} onFind={() => host.current.find()} onComment={() => host.current.comment()} sectionName={(id) => host.current.label(id)}>
        {finding && <FindBar isLocked={isLocked} editor={editor} asked={finding} onShow={(place) => show(place)} onClose={() => (setFinding(null), editor.commands.focus(null, { scrollIntoView: false }))} />}
      </VisualToolbar>}
      <div className="visual-scroll">
        <div className="visual-page">
          {editor && mounted && visual && <VisualMargin editor={editor} onSelect={() => notes.selected(aboutSelection())} onComment={() => host.current.comment()} onOpen={notes.open} />}
          {/* Outside a shadow root an event's target is the root's host, so what has the focus is read from its path. */}
          <div onFocus={(event) => setPlain(event.nativeEvent.composedPath()[0] instanceof HTMLTextAreaElement)} onBlur={() => setPlain(false)}>
            {above}
          </div>
          {visual ? (
            <ShadowPart css={`${css}\n${EDITING_CSS}`}>
              <div className="writeup">
                <EditorContent editor={editor} className="long-form" />
              </div>
            </ShadowPart>
          ) : (
            <div className="visual-off">
              <p>The tags in this write-up don't pair up, so it can only be edited as code until they do.</p>
              <button type="button" onClick={onOpenCode}>
                Open it in Code
              </button>
            </div>
          )}
          {below}
        </div>
      </div>
      {editor && asking && !isLocked && (
        <SectionPicker
          anchor={asking}
          narrow={narrow}
          sections={sections}
          onClose={() => setAsking(null)}
          onPick={(section) => {
            setAsking(null);
            editor.view.dispatch(startSection(editor.state, section));
            editor.commands.focus();
          }}
        />
      )}
      {editor && picked && !isLocked && <BlockSettings editor={editor} picked={picked} slug={slug} narrow={narrow} sections={sections} onComment={(place) => notes.start(aboutDoc(editor.state.doc, place))} onClose={() => setPicked(null)} />}
    </div>
  );
}

/**
 * Where a new picture goes: right after the block the cursor is in. In a section, that's
 * after the section's own block (another picture included), so it stays in the section.
 */
function placeAfter(editor: Editor): number {
  const { $from } = editor.state.selection;
  if ($from.depth === 0) return $from.pos;
  const inSection = $from.node(1).type.name === 'work' && $from.depth >= 2;
  return $from.after(inSection ? 2 : 1);
}

/** The text style under the cursor, by the toolbar menu's ids. */
function styleAt(editor: Editor): string {
  if (editor.isActive('heading', { level: 3 })) return 'h2';
  if (editor.isActive('heading', { level: 4 })) return 'h3';
  return 'p';
}

/** Heading 1's question: which section starts here. */
function SectionPicker({ anchor, narrow, sections, onPick, onClose }: { anchor: DOMRect; narrow: boolean; sections: { id: string; label: string }[]; onPick: (section: string) => void; onClose: () => void }) {
  return (
    <Popover title="Start a section here" anchor={narrow ? null : anchor} sheet={narrow} onClose={onClose}>
      <div className="menu-list">
        {sections.map((section) => (
          <button key={section.id} type="button" onClick={() => onPick(section.id)}>
            {section.label}
          </button>
        ))}
      </div>
      <p className="hint">This line and everything after it, up to the next section, goes in it.</p>
    </Popover>
  );
}

interface ToolbarProps {
  editor: Editor;
  slug: string;
  narrow: boolean;
  plain: boolean;
  onSection: () => void;
  onFind: () => void;
  onComment: () => void;
  sectionName: (id: string) => string;
  isLocked: boolean;
  /** The search, while it's open. */
  children: ReactNode;
}

function VisualToolbar({ editor, slug, narrow, plain, onSection, onFind, onComment, sectionName, isLocked, children }: ToolbarProps) {
  const [adding, setAdding] = useState<DOMRect | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // Re-render as the selection moves, so the buttons show what's under it.
  const [, setTick] = useState(0);
  useEffect(() => {
    const update = () => setTick((tick) => tick + 1);
    editor.on('transaction', update);
    return () => {
      editor.off('transaction', update);
    };
  }, [editor]);

  const chain = () => editor.chain().focus();
  const link = () => {
    if (editor.isActive('link')) return chain().unsetLink().run();
    const url = window.prompt('Link address (https://...)');
    if (url) chain().setLink({ href: url }).run();
  };
  const button = (label: ReactNode, title: string, active: boolean, run: () => unknown) => (
    <button type="button" title={title} className={active ? 'on' : ''} aria-pressed={active} onMouseDown={(event) => event.preventDefault()} onClick={() => run()}>
      {label}
    </button>
  );

  return (
    <div className="toolbar visual-toolbar" role="toolbar" aria-label="Write-up formatting" inert={plain}>
      <fieldset className="unboxed" disabled={isLocked}>
        {button(<b>B</b>, 'Bold (Ctrl+B). Shown in the highlight color.', editor.isActive('bold'), () => chain().toggleBold().run())}
        {button(<i>I</i>, 'Italic (Ctrl+I)', editor.isActive('italic'), () => chain().toggleItalic().run())}
        <select
          aria-label="Text style"
          value={styleAt(editor)}
          title="Text style. Typing #, ## or ### and a space at the start of a line does the same."
          onChange={(event) => {
            const style = event.target.value;
            if (style === 'p') chain().setParagraph().run();
            else if (style === 'h1') onSection();
            else chain().setHeading({ level: style === 'h2' ? 3 : 4 }).run();
          }}
        >
          {STYLES.map((style) => (
            <option key={style.id} value={style.id}>
              {/* A phone has no keys for it. */}
              {narrow ? style.label : `${style.label} (${style.keys})`}
            </option>
          ))}
        </select>
        {button('• List', 'Bullet list (shown with gamepad bullets)', editor.isActive('bulletList'), () => chain().toggleBulletList().run())}
        {button('Link', editor.isActive('link') ? 'Remove the link' : 'Link', editor.isActive('link'), link)}
        <span className="toolbar-gap" />
        <button ref={addButton} type="button" className={adding ? 'on' : ''} title="Adds a picture or clip after the paragraph you're in" onClick={() => setAdding(addButton.current!.getBoundingClientRect())}>
          + Picture or clip
        </button>
        <span className="toolbar-gap" />
      </fieldset>
      <span className="toolbar-group">
        <GoTo
          parts={() => partsOf(editor.state.doc, sectionName)}
          onPick={({ pos }) => {
            // Into the heading, or a section's first line.
            editor.chain().setTextSelection(TextSelection.near(editor.state.doc.resolve(pos + 1)).from).focus(null, { scrollIntoView: false }).run();
            reveal(editor, pos, true);
          }}
        />
        <button type="button" title="Find and replace (Ctrl+F)" onClick={onFind}>
          Find
        </button>
        <button type="button" title="A comment about the selected words (Ctrl+Alt+M), or about the whole post" onMouseDown={(event) => event.preventDefault()} onClick={onComment}>
          Comment
        </button>
      </span>
      {children}
      {adding && !isLocked && (
        <NewPicture
          slug={slug}
          anchor={adding}
          narrow={narrow}
          onClose={() => setAdding(null)}
          onAdd={(attrs) => {
            setAdding(null);
            chain().insertContentAt(placeAfter(editor), { type: 'media', attrs: { attrs }, content: [{ type: 'paragraph' }] }).run();
          }}
        />
      )}
    </div>
  );
}

function NewPicture({ slug, anchor, narrow, onAdd, onClose }: { slug: string; anchor: DOMRect; narrow: boolean; onAdd: (attrs: Attr[]) => void; onClose: () => void }) {
  const [attrs, setAttrs] = useState<Attr[]>([
    { name: 'image', value: '' },
    { name: 'alt', value: '' },
  ]);
  const chosen = attrOf(attrs, 'image') || attrOf(attrs, 'video');
  return (
    <Popover title="New picture or clip" anchor={anchor} sheet={narrow} onClose={onClose}>
      <MediaFields slug={slug} attrs={attrs} onChange={setAttrs} />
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

/** The settings of the picture or section that was clicked, next to it, applied as they change. */
function BlockSettings({ editor, picked, slug, narrow, sections, onComment, onClose }: { editor: Editor; picked: { kind: 'media' | 'work'; pos: number }; slug: string; narrow: boolean; sections: { id: string; label: string }[]; onComment: (place: Range) => void; onClose: () => void }) {
  const node = editor.state.doc.nodeAt(picked.pos);
  /** What it sits next to: the picture, or the section's heading, wherever the page has scrolled them. */
  const anchorOf = () => {
    const dom = editor.view.nodeDOM(picked.pos) as HTMLElement | null;
    return dom?.querySelector(':scope > figure, :scope > summary')?.getBoundingClientRect() ?? null;
  };
  const [anchor, setAnchor] = useState(anchorOf);
  useEffect(() => {
    const follow = () => setAnchor(anchorOf());
    window.addEventListener('scroll', follow, true);
    return () => window.removeEventListener('scroll', follow, true);
  });
  if (!node || node.type.name !== picked.kind) return null;

  const set = (attrs: Record<string, unknown>) => editor.view.dispatch(editor.state.tr.setNodeMarkup(picked.pos, undefined, { ...node.attrs, ...attrs }));
  const $pos = editor.state.doc.resolve(picked.pos);
  const index = $pos.index();
  const parent = $pos.parent;
  /** Swaps it with the block before or after it. */
  const move = (by: -1 | 1) => {
    const other = parent.child(index + by);
    const tr = editor.state.tr.delete(picked.pos, picked.pos + node.nodeSize);
    tr.insert(by < 0 ? picked.pos - other.nodeSize : picked.pos + other.nodeSize, node);
    editor.view.dispatch(tr);
    onClose();
  };
  const remove = () => {
    editor.view.dispatch(editor.state.tr.delete(picked.pos, picked.pos + node.nodeSize));
    onClose();
  };
  /** Takes the section away and leaves what was in it where it was. */
  const unwrap = () => {
    editor.view.dispatch(editor.state.tr.replaceWith(picked.pos, picked.pos + node.nodeSize, node.content));
    onClose();
  };
  const moves = (
    <div className="row">
      <button type="button" disabled={index === 0} onClick={() => move(-1)}>
        ↑ Move up
      </button>
      <button type="button" disabled={index === parent.childCount - 1} onClick={() => move(1)}>
        ↓ Move down
      </button>
    </div>
  );

  return (
    <Popover title={picked.kind === 'media' ? 'Picture or clip' : 'Section'} anchor={narrow ? null : anchor} sheet={narrow} onClose={onClose}>
      {picked.kind === 'media' ? (
        <>
          <MediaFields slug={slug} attrs={node.attrs.attrs as Attr[]} onChange={(attrs) => set({ attrs })} />
          {moves}
          <button type="button" onClick={() => (onClose(), onComment({ from: picked.pos, to: picked.pos + 1 }))}>
            Comment on it
          </button>
          <button type="button" className="danger" onClick={remove}>
            Delete the picture and the text beside it
          </button>
        </>
      ) : (
        <>
          <label className="field">
            <span>Which section</span>
            <select value={String(node.attrs.section)} onChange={(event) => set({ section: event.target.value })}>
              {!sections.some((section) => section.id === node.attrs.section) && <option value={String(node.attrs.section)}>{String(node.attrs.section)}</option>}
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.label}
                </option>
              ))}
            </select>
          </label>
          {moves}
          <button type="button" onClick={unwrap}>
            Remove the section, keep what's in it
          </button>
        </>
      )}
    </Popover>
  );
}
