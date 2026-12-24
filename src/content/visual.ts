/**
 * The write-up as a visual document (TipTap, on ProseMirror) and back, for the editor's
 * Visual mode. Code mode stays the exact file.
 *
 * Saving has to give back the file byte for byte when nothing was edited, and change only
 * the edited parts when something was. So every block remembers the text it was read
 * from (src) and the blank lines before it (gap). A block whose content still serializes
 * the way it did when it was read (fp) is written back as src. Only edited blocks go
 * through the Markdown serializer. Anything the converter can't map one to one, like a
 * paragraph with HTML or curly braces in it, becomes a raw block that shows its source
 * and is written back untouched.
 *
 * This file has no React in it, so the round trip runs in the tests over every real post.
 */
import { Extension, getSchema, mergeAttributes, Node } from '@tiptap/core';
import type { Editor as CoreEditor, JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Fragment, type Attrs, type Node as PMNode, type ResolvedPos, type Schema } from '@tiptap/pm/model';
import type { EditorState, Selection, Transaction } from '@tiptap/pm/state';
import type { Transform } from '@tiptap/pm/transform';
import MarkdownIt from 'markdown-it';
import { MarkdownParser, MarkdownSerializer, type MarkdownSerializerState } from 'prosemirror-markdown';
import { common } from './diff.ts';
import { attrText, parseAttrs, type Attr } from './mdx.ts';

/** Where a block came from. None of it is shown or survives a split: a split-off half is a new block. */
const SourceAttrs = Extension.create({
  name: 'sourceAttrs',
  addGlobalAttributes() {
    const kept = { default: null, keepOnSplit: false, rendered: false };
    return [
      { types: ['paragraph', 'heading', 'bulletList', 'raw', 'media', 'work'], attributes: { src: kept, gap: kept } },
      { types: ['paragraph', 'heading', 'bulletList'], attributes: { fp: kept } },
      { types: ['bulletList'], attributes: { tight: { default: true, rendered: false } } },
    ];
  },
});

/** A block the converter doesn't map, kept as its source. */
export const Raw = Node.create({
  name: 'raw',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: 'div[data-raw]' }],
  renderHTML: ({ node }) => ['div', { 'data-raw': '', class: 'visual-raw' }, String(node.attrs.src ?? '')],
});

/** A <Media> tag: a picture or clip with the text beside it. */
export const Media = Node.create({
  name: 'media',
  group: 'block',
  content: '(paragraph | heading | bulletList | raw)*',
  defining: true,
  addAttributes: () => ({
    /**
     * The tag's attributes in their written order, as parseAttrs gives them. Written into
     * the copied HTML, so a picture cut and pasted elsewhere keeps its file and side.
     */
    attrs: {
      default: [],
      parseHTML: (element) => {
        try {
          return JSON.parse(element.getAttribute('data-attrs') ?? '[]') as unknown;
        } catch {
          return [];
        }
      },
      renderHTML: (attributes) => ({ 'data-attrs': JSON.stringify(attributes.attrs) }),
    },
    /** The attributes as read, to tell whether the tag line can be written back as it was. */
    original: { default: null, rendered: false },
    /** The closing line, and the blank lines between the last block and it. */
    close: { default: null, rendered: false },
    tail: { default: null, rendered: false },
    selfClosing: { default: false, rendered: false },
  }),
  parseHTML: () => [{ tag: 'section[data-media]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', mergeAttributes(HTMLAttributes, { 'data-media': '' }), 0],
});

/** A <Work section="..."> tag: one role's part of the post. */
export const Work = Node.create({
  name: 'work',
  group: 'block',
  content: '(paragraph | heading | bulletList | raw | media)*',
  defining: true,
  addAttributes: () => ({
    section: {
      default: 'developer',
      parseHTML: (element) => element.getAttribute('data-section') ?? 'developer',
      renderHTML: (attributes) => ({ 'data-section': String(attributes.section) }),
    },
    original: { default: null, rendered: false },
    close: { default: null, rendered: false },
    tail: { default: null, rendered: false },
  }),
  parseHTML: () => [{ tag: 'section[data-work]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', mergeAttributes(HTMLAttributes, { 'data-work': '' }), 0],
});

/** Whether the cursor sits in a line directly inside a section or beside a picture. */
const inContainer = ($from: ResolvedPos) => $from.depth >= 2 && $from.parent.isTextblock && ['work', 'media'].includes($from.node(-1).type.name);

/**
 * Sections and pictures change only on purpose (Heading 1, or their own settings), never
 * as a side effect of typing at their edges. ProseMirror's own keys would:
 * - Enter on an empty line lifts it out, splitting the section or picture block around it.
 * - Backspace at the start of the first line joins the block with the one before it, so
 *   two sections become one. Delete at the end of the last line does the same forward.
 * Here Enter adds a line, and Backspace and Delete stop at the edge. An empty line there
 * is just removed, as long as it isn't the only one.
 */
const KeepContainers = Extension.create({
  name: 'keepContainers',
  priority: 1000,
  addKeyboardShortcuts: () => ({
    Enter: ({ editor }) => {
      const { $from, empty } = editor.state.selection;
      if (!empty || !inContainer($from) || $from.parent.type.name !== 'paragraph' || $from.parent.content.size) return false;
      return editor.commands.splitBlock();
    },
    Backspace: ({ editor }) => edge(editor.state.selection, 'start') && removeEmptyLine(editor),
    Delete: ({ editor }) => edge(editor.state.selection, 'end') && removeEmptyLine(editor),
  }),
});

/** Whether an empty cursor is at the start of a container's first line, or the end of its last. */
function edge(selection: Selection, side: 'start' | 'end'): boolean {
  const { $from, empty } = selection;
  if (!empty || !inContainer($from)) return false;
  if (side === 'start') return $from.parentOffset === 0 && $from.index(-1) === 0;
  return $from.parentOffset === $from.parent.content.size && $from.index(-1) === $from.node(-1).childCount - 1;
}

/** Takes away the empty line the cursor is in, unless it's the container's only one. Always handles the key. */
function removeEmptyLine(editor: CoreEditor): boolean {
  const { $from } = editor.state.selection;
  if ($from.parent.content.size === 0 && $from.node(-1).childCount > 1) editor.commands.deleteRange({ from: $from.before(), to: $from.after() });
  return true;
}

/**
 * Heading 1 in the visual editor, as in a Google Doc: a section of the given role starts
 * at the block the cursor is in, and takes in everything after it up to the next section
 * or the end. Inside a section, that splits it there, and at a section's first block it
 * just changes which section it is.
 */
export function startSection(state: EditorState, section: string): Transaction {
  const { doc, schema, selection, tr } = state;
  const work = schema.nodes.work;
  const { $from } = selection;
  // Between two blocks (the gap cursor), there's no block to start from: an empty section goes there.
  if ($from.depth === 0) return tr.insert($from.pos, work.create({ section }, schema.nodes.paragraph.create()));

  const top = $from.index(0);
  const topNode = doc.child(top);
  if (topNode.type === work) {
    const inner = $from.depth >= 2 ? $from.index(1) : 0;
    if (inner === 0) return tr.setNodeMarkup($from.before(1), undefined, { ...topNode.attrs, section });
    const from = $from.posAtIndex(inner, 1);
    const to = $from.end(1);
    const moved = doc.slice(from, to).content;
    tr.delete(from, to);
    return tr.insert(tr.mapping.map($from.after(1)), work.create({ section }, moved));
  }
  let last = top;
  while (last + 1 < doc.childCount && doc.child(last + 1).type !== work) last++;
  const from = $from.posAtIndex(top, 0);
  const to = $from.posAtIndex(last + 1, 0);
  return tr.replaceWith(from, to, work.create({ section }, doc.slice(from, to).content));
}

/** Everything the visual editor is made of. The UI draws pictures and sections the way the site does, on top of these. */
export const visualExtensions = [
  StarterKit.configure({
    // Only what the posts use. Each of these would write Markdown the site doesn't expect.
    blockquote: false,
    code: false,
    codeBlock: false,
    hardBreak: false,
    horizontalRule: false,
    orderedList: false,
    strike: false,
    underline: false,
    // It adds an empty paragraph at the end, which would be an edit nobody made.
    trailingNode: false,
    heading: { levels: [3, 4] },
    link: { openOnClick: false, autolink: false },
  }),
  SourceAttrs,
  KeepContainers,
  Raw,
  Media,
  Work,
];

export const visualSchema: Schema = getSchema(visualExtensions);

// Markdown in and out ---------------------------------------------------------------

const markdown = new MarkdownIt('commonmark', { html: false });

const parser = new MarkdownParser(visualSchema, markdown, {
  paragraph: { block: 'paragraph' },
  heading: { block: 'heading', getAttrs: (token) => ({ level: Number(token.tag.slice(1)) }) },
  // markdown-it hides the paragraphs of a tight list.
  bullet_list: { block: 'bulletList', getAttrs: (_token, tokens, index) => ({ tight: Boolean(tokens[index + 2]?.hidden) }) },
  list_item: { block: 'listItem' },
  em: { mark: 'italic' },
  strong: { mark: 'bold' },
  link: { mark: 'link', getAttrs: (token) => ({ href: token.attrGet('href'), title: token.attrGet('title') || null }) },
});

/** Text as MDX reads it: Markdown's own escapes, plus the characters that start JSX or an expression. */
const escapeText = (state: MarkdownSerializerState, text: string) => state.esc(text).replace(/[{}<>]/g, (char) => `\\${char}`);

const serializer = new MarkdownSerializer(
  {
    paragraph(state, node) {
      state.renderInline(node);
      state.closeBlock(node);
    },
    heading(state, node) {
      state.write(`${'#'.repeat(node.attrs.level as number)} `);
      state.renderInline(node, false);
      state.closeBlock(node);
    },
    bulletList(state, node) {
      state.renderList(node, '  ', () => '- ');
    },
    listItem(state, node) {
      state.renderContent(node);
    },
    raw(state, node) {
      state.write(String(node.attrs.src ?? ''));
      state.closeBlock(node);
    },
    text(state, node) {
      state.text(escapeText(state, node.text ?? ''), false);
    },
  },
  {
    italic: { open: '*', close: '*', mixable: true, expelEnclosingWhitespace: true },
    bold: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
    link: {
      open: '[',
      close: (_state, mark) => `](${String(mark.attrs.href ?? '').replace(/[()\s]/g, (char) => encodeURIComponent(char))}${mark.attrs.title ? ` "${String(mark.attrs.title).replace(/"/g, '\\"')}"` : ''})`,
      mixable: false,
    },
  },
);

/** One Markdown block, as the serializer writes it. */
function blockMarkdown(node: PMNode): string {
  if (node.type.name === 'raw') return String(node.attrs.src ?? '');
  // In the node's own schema: the editor builds its own from the same extensions.
  return serializer.serialize(node.type.schema.topNodeType.create(null, [node])).replace(/\n+$/, '');
}

/** Text the parser can't be trusted with: markup, expressions and entities. A sign with a \ in front of it is only that sign. */
const isUnsafe = (src: string) => /[<>{}&\\]/.test(src.replace(/\\[!-/:-@[-`{-~]/g, ''));

/** A sign no post uses, in the place of spaces the parser would take away. */
const SPACE = '\u2e2a';

/** Keeps the spaces at the end of a paragraph or a list's line. Someone may be about to type the next word. */
function parseBlocks(src: string): PMNode | null {
  const lines = src.split('\n');
  const kept = lines.map((line, index) => {
    const isEnd = index === lines.length - 1 || /^ *- /.test(lines[index + 1]);
    return isEnd && !/^ *(-|#+)? *$/.test(line) ? line.replace(/ +$/, (spaces) => SPACE.repeat(spaces.length)) : line;
  });
  const doc = parser.parse(kept.join('\n'));
  if (!kept.some((line) => line.endsWith(SPACE))) return doc;
  return doc && visualSchema.nodeFromJSON(JSON.parse(JSON.stringify(doc).replaceAll(SPACE, ' ')));
}

/**
 * A chunk of lines with no blank line between them, as its blocks. Markdown can read two
 * blocks there, like a heading with its paragraph on the next line, so each block's own
 * lines (markdown-it's token maps) become a block of their own.
 */
function leavesOf(src: string, gap: string): JSONContent[] {
  if (isUnsafe(src)) return [leafOf(src, gap)];
  const maps = markdown
    .parse(src, {})
    .filter((token) => token.level === 0 && token.nesting === 1 && token.map)
    .map((token) => token.map!);
  if (maps.length < 2) return [leafOf(src, gap)];
  const lines = src.split('\n');
  const starts = lines.map((_, index) => lines.slice(0, index).join('\n').length + (index ? 1 : 0));
  const endOf = (line: number) => starts[line - 1] + lines[line - 1].length;
  let end = 0;
  return maps.map(([from, to], index) => {
    const start = starts[from];
    const block = leafOf(src.slice(start, endOf(to)), index ? src.slice(end, start) : gap);
    end = endOf(to);
    return block;
  });
}

/** A block of Markdown as the one block it makes, carrying its source, or a raw block. */
function leafOf(src: string, gap: string): JSONContent {
  const raw = { type: 'raw', attrs: { src, gap } };
  if (isUnsafe(src)) return raw;
  try {
    const doc = parseBlocks(src);
    if (!doc || doc.childCount !== 1) return raw;
    const block = doc.child(0);
    return { ...block.toJSON(), attrs: { ...block.attrs, src, gap, fp: blockMarkdown(block) } } as JSONContent;
  } catch {
    return raw;
  }
}

// Reading -----------------------------------------------------------------------------

interface Open {
  node: JSONContent & { content: JSONContent[] };
  /** Where the text read so far ends. */
  end: number;
}

/**
 * The write-up as a visual document, plus the text after its last block, or null when
 * its tags don't nest the way the site's are written (fix those in Code first).
 */
export function toVisual(body: string): { doc: JSONContent; tail: string } | null {
  const text = body.replace(/\r\n/g, '\n');
  const lines: { start: number; end: number; text: string }[] = [];
  for (let start = 0; start <= text.length; ) {
    const newline = text.indexOf('\n', start);
    const end = newline < 0 ? text.length : newline;
    lines.push({ start, end, text: text.slice(start, end) });
    start = end + 1;
  }

  const root: Open = { node: { type: 'doc', content: [] }, end: 0 };
  const stack: Open[] = [root];
  const top = () => stack[stack.length - 1];
  let chunk: { from: number; to: number } | null = null;

  const flush = () => {
    if (!chunk) return;
    const open = top();
    open.node.content.push(...leavesOf(text.slice(chunk.from, chunk.to), text.slice(open.end, chunk.from)));
    open.end = chunk.to;
    chunk = null;
  };

  for (const line of lines) {
    const trimmed = line.text.trim();
    const inside = top().node.type;
    if (!trimmed) {
      flush();
      continue;
    }
    if (inside === 'media') {
      if (trimmed === '</Media>') {
        flush();
        const media = stack.pop()!;
        media.node.attrs = { ...media.node.attrs, tail: text.slice(media.end, line.start), close: line.text };
        top().end = line.end;
        continue;
      }
    } else if (/^<Work\b/.test(trimmed)) {
      if (inside !== 'doc') return null;
      flush();
      const section = parseAttrs(trimmed).find((attr) => attr.name === 'section')?.value ?? 'other';
      const work = { type: 'work', attrs: { section, original: section, src: line.text, gap: text.slice(root.end, line.start) }, content: [] };
      root.node.content.push(work);
      stack.push({ node: work, end: line.end });
      continue;
    } else if (trimmed === '</Work>') {
      if (inside !== 'work') return null;
      flush();
      const work = stack.pop()!;
      work.node.attrs = { ...work.node.attrs, tail: text.slice(work.end, line.start), close: line.text };
      root.end = line.end;
      continue;
    } else if (/^<Media\b/.test(trimmed)) {
      flush();
      const attrs = parseAttrs(trimmed);
      const open = top();
      const media = { type: 'media', attrs: { attrs, original: JSON.stringify(attrs), src: line.text, gap: text.slice(open.end, line.start), selfClosing: trimmed.endsWith('/>') }, content: [] as JSONContent[] };
      open.node.content.push(media);
      if (media.attrs.selfClosing) open.end = line.end;
      else stack.push({ node: media, end: line.end });
      continue;
    } else if (trimmed === '</Media>') {
      return null;
    }
    if (chunk) chunk.to = line.end;
    else chunk = { from: line.start, to: line.end };
  }
  flush();
  if (stack.length !== 1) return null;
  return { doc: root.node, tail: text.slice(root.end) };
}

// Writing -----------------------------------------------------------------------------

/** The blank lines before a block: as read, or one blank line for a new block. */
const gapOf = (node: PMNode, first: boolean, inContainer: boolean) => {
  if (typeof node.attrs.gap === 'string') return node.attrs.gap;
  return first && !inContainer ? '' : '\n\n';
};

function writeChildren(parent: PMNode, inContainer: boolean): string {
  let out = '';
  let first = true;
  parent.forEach((child) => {
    const block = writeBlock(child);
    // An emptied paragraph has nothing to write, and would only leave blank lines behind.
    if (block === '' && child.type.name === 'paragraph') return;
    out += gapOf(child, first, inContainer) + block;
    first = false;
  });
  return out;
}

const tagLine = (name: string, attrs: Attr[], selfClosing = false) => `<${name}${attrs.map((attr) => ` ${attrText(attr)}`).join('')}${selfClosing ? ' />' : '>'}`;

function writeBlock(node: PMNode): string {
  const name = node.type.name;
  if (name === 'media') {
    const attrs = node.attrs.attrs as Attr[];
    // A tag with nothing inside closes itself, as the site writes those.
    const selfClosing = node.childCount === 0 && Boolean(node.attrs.selfClosing);
    const unchanged = node.attrs.src && JSON.stringify(attrs) === node.attrs.original && selfClosing === Boolean(node.attrs.selfClosing);
    const open = unchanged ? String(node.attrs.src) : tagLine('Media', attrs, selfClosing);
    if (selfClosing) return open;
    return `${open}${writeChildren(node, true)}${node.attrs.tail ?? '\n\n'}${node.attrs.close ?? '</Media>'}`;
  }
  if (name === 'work') {
    const section = String(node.attrs.section);
    const open = node.attrs.src && section === node.attrs.original ? String(node.attrs.src) : tagLine('Work', [{ name: 'section', value: section }]);
    return `${open}${writeChildren(node, true)}${node.attrs.tail ?? '\n\n'}${node.attrs.close ?? '</Work>'}`;
  }
  if (name === 'raw') return String(node.attrs.src ?? '');
  const markdownText = blockMarkdown(node);
  return node.attrs.src != null && markdownText === node.attrs.fp ? String(node.attrs.src) : markdownText;
}

/** The write-up back from the visual document. */
export function fromVisual(doc: PMNode, tail: string): string {
  return writeChildren(doc, false) + tail;
}

/** The document from toVisual as ProseMirror nodes, the way the editor loads it. */
export const visualDoc = (json: JSONContent) => visualSchema.nodeFromJSON(json);

/** What a block says, however its file wrote it, to find the same one in another version. */
const saysOf = (node: PMNode): string =>
  JSON.stringify([node.type.name, node.attrs.attrs, node.attrs.section, node.type.name === 'media' || node.type.name === 'work' ? node.children.filter(isWritten).map(saysOf) : writeBlock(node)]);

/** An empty paragraph isn't in the file, so another version says nothing about it. */
const isWritten = (node: PMNode) => node.type.name !== 'paragraph' || node.textContent.trim() !== '';

/**
 * Turns the document into another version of it by changing only what differs, so a cursor
 * anywhere else stays where it was while someone else's edits come in. What the file can't
 * hold yet, like the empty line someone just started, stays too.
 */
export function updateDoc(transform: Transform, next: PMNode): void {
  updateChildren(transform, transform.doc, next, 0);
}

interface Child {
  node: PMNode;
  from: number;
  to: number;
}

/** `start` is where the content of `old` begins. Goes from the last child to the first, so the places before stay right. */
function updateChildren(transform: Transform, old: PMNode, next: PMNode, start: number) {
  const before: Child[] = [];
  old.forEach((node, offset) => {
    if (isWritten(node)) before.push({ node, from: start + offset, to: start + offset + node.nodeSize });
  });
  const after = next.children;
  let [i, j] = [before.length, after.length];
  for (const [keptOld, keptNext] of [...common(before.map(({ node }) => saysOf(node)), after.map(saysOf)).reverse(), [-1, -1]]) {
    const [removed, added] = [before.slice(keptOld + 1, i), after.slice(keptNext + 1, j)];
    if (removed.length === added.length) {
      for (let index = removed.length - 1; index >= 0; index--) updateNode(transform, removed[index], added[index]);
    } else if (!removed.length) transform.insert(before[keptOld]?.to ?? start, added);
    else replaceBlocks(transform, removed[0].from, removed.at(-1)!.to, Fragment.from(added));
    if (keptOld >= 0) updateNode(transform, before[keptOld], after[keptNext]);
    [i, j] = [keptOld, keptNext];
  }
}

/** The same block in both versions, or the one that's in its place. */
function updateNode(transform: Transform, { node: old, from, to }: Child, next: PMNode) {
  const isContainer = old.type.name === 'media' || old.type.name === 'work';
  if (old.type !== next.type && !(old.isTextblock && next.isTextblock)) return void transform.replaceWith(from, to, next);
  if (isContainer) updateChildren(transform, old, next, from + 1);
  // The same text can be read back a little differently from how it was typed, and that's no edit.
  else if (writeBlock(old) === writeBlock(next)) return setAttrs(transform, from, { gap: next.attrs.gap });
  else {
    if (old.isTextblock) transform.setNodeMarkup(from, next.type, next.attrs);
    replaceBlocks(transform, from, to, Fragment.from(next));
  }
  setAttrs(transform, from, next.attrs);
}

/** Settings of a block. Only what differs, and no cursor moves for it. */
function setAttrs(transform: Transform, at: number, attrs: Attrs) {
  const now = transform.doc.nodeAt(at)!.attrs;
  for (const [name, value] of Object.entries(attrs)) if (JSON.stringify(now[name]) !== JSON.stringify(value)) transform.setNodeAttribute(at, name, value);
}

/** Blocks without what's only about how the file wrote them. */
const bare = (blocks: Fragment): Fragment =>
  Fragment.from(blocks.content.map((node) => (node.isText ? node : node.type.create(Object.fromEntries(Object.entries(node.attrs).filter(([name]) => !HOW_WRITTEN.has(name))), bare(node.content), node.marks))));
const HOW_WRITTEN = new Set(['src', 'gap', 'fp', 'original', 'close', 'tail', 'selfClosing', 'tight']);

/** Puts blocks in the place of others, touching only what's between the first difference and the last. */
function replaceBlocks(transform: Transform, from: number, to: number, next: Fragment) {
  const wanted = bare(next);
  const old = bare(transform.doc.slice(from, to).content);
  const start = old.findDiffStart(wanted);
  if (start !== null) {
    const { a, b } = old.findDiffEnd(wanted)!;
    // The same letter on both sides of an edit counts for only one of them.
    const over = Math.max(0, start - Math.min(a, b));
    const rest = transform.doc.content.size - to;
    transform.replace(from + start, from + a + over, transform.doc.type.create(null, next).slice(start, b + over));
    const end = transform.doc.content.size - rest;
    // Fitting an edit across several blocks can take more than what's between those two places.
    if (!bare(transform.doc.slice(from, end).content).eq(wanted)) transform.replaceWith(from, end, next);
  }
  next.descendants((node, offset) => {
    if (!node.isText) setAttrs(transform, from + offset, node.attrs);
  });
}
