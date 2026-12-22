/**
 * A game's .mdx file as the editor sees it: front matter fields, and a body that's edited
 * as plain text.
 *
 * The body only ever holds three things, because that's all the site's write-ups use:
 * Markdown text, a <Media> (a picture or clip, beside its own text or on its own), and a
 * <Work> section that holds text and Media. parseBody reads that small set into blocks
 * for the preview. The editor itself changes the text directly, and tags one line at a
 * time (see body.ts), so a save only changes what was edited.
 *
 * Front matter is edited one field at a time on the original text, using the positions
 * the YAML parser reports. Every field nobody touched keeps its exact formatting, line
 * breaks and quotes included.
 */
import { isMap, isScalar, parse, parseDocument, stringify } from 'yaml';

// ── front matter ─────────────────────────────────────────────────────────────────────

export interface MdxFile {
  /** The YAML between the --- lines, without them. */
  frontmatter: string;
  /** Everything after the closing ---, starting right after its line break. */
  body: string;
}

export function splitMdx(text: string): MdxFile {
  const source = text.replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?\n)---\n/.exec(source);
  if (!match) return { frontmatter: '', body: source };
  return { frontmatter: match[1], body: source.slice(match[0].length) };
}

export const joinMdx = (file: MdxFile) => `---\n${file.frontmatter}---\n${file.body}`;

/** Every front matter field as plain values. */
export function readFields(frontmatter: string): Record<string, unknown> {
  const value = parseDocument(frontmatter).toJS();
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/**
 * Whether a list's item reads back as the same text without quotes. A tag like "2048" or
 * "1e5" would come back as a number, and one like "2024-05-01" as a date.
 */
const plainInList = (item: string) => /^[a-z0-9 &/.+#-]+$/i.test(item) && /[a-z]/i.test(item) && !/^(yes|no)$/i.test(item) && parse(`[${item}]`)?.[0] === item;

/** One field as YAML, on one line. Lists are written inline, the way the games write tags. */
function fieldYaml(key: string, value: unknown): string {
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    const items = value.map((item) => (plainInList(item) ? item : JSON.stringify(item)));
    return `${key}: [${items.join(', ')}]\n`;
  }
  return stringify({ [key]: value }, { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' });
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

/**
 * The front matter with one field set, or removed when the value is empty. Only that
 * field's own text changes. A new field goes at the end.
 */
export function setField(frontmatter: string, key: string, value: unknown): string {
  const doc = parseDocument(frontmatter);
  const contents = doc.contents;
  if (!isMap(contents)) return isEmpty(value) ? frontmatter : frontmatter + fieldYaml(key, value);

  const pair = contents.items.find((item) => isScalar(item.key) && item.key.value === key);
  if (!pair) return isEmpty(value) ? frontmatter : frontmatter + fieldYaml(key, value);

  const keyNode = pair.key as { range?: [number, number, number] };
  const valueNode = pair.value as { range?: [number, number, number] } | null;
  const start = keyNode.range![0];
  // The end of the value itself, before any comment trailing it on the same line, then
  // through that line's break.
  const valueEnd = valueNode?.range ? valueNode.range[1] : keyNode.range![2];
  const lineEnd = frontmatter.indexOf('\n', valueEnd);
  const end = lineEnd === -1 ? frontmatter.length : lineEnd + 1;

  const replacement = isEmpty(value) ? '' : fieldYaml(key, value);
  return frontmatter.slice(0, start) + replacement + frontmatter.slice(end);
}

// ── body blocks ──────────────────────────────────────────────────────────────────────

export type Side = 'left' | 'right' | 'center';

/**
 * Where a block came from in the body, as 0-based line indexes, so the preview can point
 * back at the text. parseBody fills them in.
 */
interface Lines {
  /** The block's first line: its tag, or its first line of text. */
  line?: number;
  /** The first line of the Markdown it holds. */
  markdownLine?: number;
}

export interface TextBlock extends Lines {
  kind: 'text';
  markdown: string;
}

export interface MediaBlock extends Lines {
  kind: 'media';
  /**
   * The tag's attributes in their written order, with the quote each one used, so a tag
   * nobody edited comes back exactly as it was.
   */
  attrs: Attr[];
  /** The Markdown inside it. Empty means the tag closes itself: <Media ... />. */
  markdown: string;
}

export interface WorkBlock extends Lines {
  kind: 'work';
  section: string;
  blocks: (TextBlock | MediaBlock)[];
}

export type Block = TextBlock | MediaBlock | WorkBlock;

export interface Attr {
  name: string;
  value: string;
  /** How the file quoted it, kept so an untouched attribute is written back the same way. */
  quote?: '"' | "'" | '{';
}

const ATTR = /([A-Za-z]+)=(?:"([^"]*)"|'([^']*)'|\{"((?:[^"\\]|\\.)*)"\})/g;

export function parseAttrs(tag: string): Attr[] {
  const attrs: Attr[] = [];
  for (const match of tag.matchAll(ATTR)) {
    if (match[2] !== undefined) attrs.push({ name: match[1], value: match[2], quote: '"' });
    else if (match[3] !== undefined) attrs.push({ name: match[1], value: match[3], quote: "'" });
    else attrs.push({ name: match[1], value: JSON.parse(`"${match[4]}"`) as string, quote: '{' });
  }
  return attrs;
}

/**
 * An attribute as MDX, in its original quotes while they still fit the value. Otherwise
 * double quotes, single when the value has a double quote, and a JSON string when it has
 * both.
 */
export function attrText({ name, value, quote }: Attr): string {
  if (quote === "'" && !value.includes("'")) return `${name}='${value}'`;
  if (quote === '{') return `${name}={${JSON.stringify(value)}}`;
  if (!value.includes('"')) return `${name}="${value}"`;
  if (!value.includes("'")) return `${name}='${value}'`;
  return `${name}={${JSON.stringify(value)}}`;
}

export const getAttr = (block: MediaBlock, name: string) => block.attrs.find((attr) => attr.name === name)?.value;

/**
 * The block with one attribute set, kept in its place, or added after the others.
 * Undefined removes it. An empty string keeps it, empty, for the ones a tag needs (alt).
 */
export function withAttr(block: MediaBlock, name: string, value: string | undefined): MediaBlock {
  const has = block.attrs.some((attr) => attr.name === name);
  const attrs = value === undefined
    ? block.attrs.filter((attr) => attr.name !== name)
    : has
      ? block.attrs.map((attr) => (attr.name === name ? { ...attr, value } : attr))
      : [...block.attrs, { name, value }];
  return { ...block, attrs };
}

export const sideOf = (block: MediaBlock): Side => (getAttr(block, 'side') as Side | undefined) ?? 'left';

const trimBlank = (lines: string[]) => {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === '') start++;
  while (end > start && lines[end - 1].trim() === '') end--;
  return lines.slice(start, end).join('\n');
};

/** The body as blocks. Anything that isn't a Work or Media tag is Markdown text. */
export function parseBody(body: string): Block[] {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const top: Block[] = [];
  let work: WorkBlock | null = null;
  let media: MediaBlock | null = null;
  let buffer: string[] = [];
  /** The line index of the buffer's first line. */
  let bufferStart = 0;

  const container = () => (work ? work.blocks : top) as Block[];
  const push = (line: string, index: number) => {
    if (!buffer.length) bufferStart = index;
    buffer.push(line);
  };
  /** The line index where the buffer's text starts, past the empty lines before it. */
  const textStart = () => bufferStart + Math.max(0, buffer.findIndex((line) => line.trim() !== ''));
  const flushText = () => {
    const markdown = trimBlank(buffer);
    const line = textStart();
    buffer = [];
    if (markdown) container().push({ kind: 'text', markdown, line, markdownLine: line });
  };

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    if (media) {
      if (trimmed === '</Media>') {
        media.markdown = trimBlank(buffer);
        media.markdownLine = textStart();
        buffer = [];
        container().push(media);
        media = null;
      } else push(line, index);
      continue;
    }
    if (/^<Work\b/.test(trimmed)) {
      flushText();
      work = { kind: 'work', section: parseAttrs(trimmed).find((attr) => attr.name === 'section')?.value ?? 'other', blocks: [], line: index };
      continue;
    }
    if (trimmed === '</Work>' && work) {
      flushText();
      top.push(work);
      work = null;
      continue;
    }
    if (/^<Media\b/.test(trimmed)) {
      flushText();
      const block: MediaBlock = { kind: 'media', attrs: parseAttrs(trimmed), markdown: '', line: index };
      if (trimmed.endsWith('/>')) container().push(block);
      else media = block;
      continue;
    }
    push(line, index);
  }
  flushText();
  if (work) top.push(work);
  return top;
}

/**
 * The body split into the blank lines it starts with and the text after them. The editor
 * shows only the text, and the blank lines go back in front when it saves, so a page's
 * first line is the box's first line.
 */
export function splitBody(body: string): { lead: string; text: string } {
  const lead = /^\n*/.exec(body)![0];
  return { lead, text: body.slice(lead.length) };
}

/** The body back from what the editor shows, ending in exactly one line break. */
export const joinBody = (lead: string, text: string) => `${lead}${text.replace(/\n*$/, '')}\n`;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * A title field as lines of plain text. Titles keep their line breaks as <br> in the file,
 * and that's the only markup they're meant to have, so every other tag is dropped and
 * entities become the characters they stand for. The lines are shown as text, never as
 * HTML: a title is something anyone with access can type, and HTML from it would run as
 * code in the panel of whoever opens the page next.
 */
export function titleLines(title: string): string[] {
  return title.split(/<br\s*\/?>/i).map((line) =>
    line
      .replace(/<[^>]*>/g, '')
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
        if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? entity;
        const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(point) && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
      })
      .trim(),
  );
}

/** A page's title as plain text, line breaks as spaces, or null when it has none. */
export function pageTitle(text: string | undefined): string | null {
  if (!text) return null;
  const title = readFields(splitMdx(text).frontmatter).title;
  return typeof title === 'string' ? titleLines(title).join(' ') : null;
}

/**
 * The fields the site writes out as HTML for their line breaks. <br> is the only markup the
 * portfolio's build accepts in them (withLineBreaks in its content.config.ts), so the
 * panel warns about anything else before it can reach a commit.
 */
export const LINE_BREAK_FIELDS = ['title', 'description', 'gameDescription'] as const;

/** Whether a field's value holds markup other than <br>, which the site's build refuses. */
export const hasOtherMarkup = (value: unknown) => typeof value === 'string' && value.replace(/<br\s*\/?>/gi, '').includes('<');

/** A line-break field as it's typed: its lines, with an empty line between paragraphs. */
export const toLines = (value: unknown) => (typeof value === 'string' ? value.replace(/<br\s*\/?>\s*<br\s*\/?>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n') : '');

/** Typed lines as the file keeps them. Spaces and empty lines at either end are left out. */
export const fromLines = (typed: string) => typed.trim().replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');

/**
 * What a box for a line-break field shows: the text as typed while the file says the same,
 * so the space before the next word isn't taken away, and the file's own text once it
 * changes somewhere else (a revert, or another box for the same field).
 */
export const shownLines = (typed: string, value: unknown) => (fromLines(typed) === fromLines(toLines(value)) ? typed : toLines(value));
