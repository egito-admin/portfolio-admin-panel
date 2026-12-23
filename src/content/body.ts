/**
 * The write-up as one piece of text, and the few things the editor needs to know about it:
 * whether its tags are well formed, which tag the cursor is in, and how to add or change
 * a tag without touching the text around it.
 *
 * Tags follow the rules the site's components set (Media.astro and Work.astro): each tag
 * on a line of its own, an empty line after an opening tag and before a closing one, and
 * sections never inside each other or inside a picture. checkBody holds every one of
 * those rules, so a page that passes it is a page the site can build, as far as tags go.
 */
import { attrText, parseAttrs, type Attr } from './mdx.ts';

export interface Problem {
  /** 1-based, as the editor counts lines. */
  line: number;
  message: string;
  /** An error stops the commit, since the site wouldn't build. A warning doesn't. */
  severity: 'error' | 'warning';
  /** The part of the text it's about. The whole line, unless given. */
  span?: { from: number; to: number };
}

export interface CheckContext {
  /** The section ids the site knows. Left out, any section passes. */
  sections?: string[];
  /** Whether a picture or clip exists, given the path written in the tag. Left out, every path passes. */
  mediaExists?: (path: string) => boolean;
}

const SIDES = ['left', 'right', 'center'];
const TAG = /<\/?(Work|Media)\b/;
const TAG_AT_START = /^<\/?(Work|Media)\b/;

/** What's left of a tag once its name, its attributes and its closing are taken out. */
const unreadable = (tag: string) =>
  tag
    .replace(/^<(Work|Media)\b/, '')
    .replace(/([A-Za-z]+)=(?:"[^"]*"|'[^']*'|\{"(?:[^"\\]|\\.)*"\})/g, '')
    .replace(/\/?>$/, '')
    .trim();

export function checkBody(text: string, context: CheckContext = {}): Problem[] {
  const lines = text.split('\n');
  const problems: Problem[] = [];
  const error = (line: number, message: string) => problems.push({ line, message, severity: 'error' });
  const warn = (line: number, message: string) => problems.push({ line, message, severity: 'warning' });

  let work: number | null = null;
  let media: number | null = null;
  /** The line of an opening tag whose next line has to be empty. */
  let needsBlank: number | null = null;

  const blankBefore = (index: number, opener: number) => index - 1 === opener - 1 || lines[index - 1].trim() === '';

  lines.forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();

    if (needsBlank !== null) {
      // Straight to the closing tag is fine: an empty section or picture text.
      if (trimmed !== '' && !/^<\/(Work|Media)>$/.test(trimmed)) error(needsBlank, 'Leave an empty line after this tag, or the site shows the text under it without its formatting.');
      needsBlank = null;
    }

    if (TAG.test(trimmed) && !TAG_AT_START.test(trimmed)) {
      error(line, 'Put this tag on a line of its own.');
      return;
    }

    if (/^<Work\b/.test(trimmed)) {
      if (media !== null) return error(line, `A section can't start inside a picture's text. Close the picture from line ${media} with </Media> first.`);
      if (work !== null) return error(line, `A section can't start inside another one. Close the one from line ${work} with </Work> first.`);
      if (!/[^/]>$/.test(trimmed)) error(line, 'A section tag ends with > (and closes later with </Work>).');
      else if (unreadable(trimmed)) error(line, "Part of this tag can't be read. Check its quotes.");
      const section = parseAttrs(trimmed).find((attr) => attr.name === 'section')?.value;
      if (!section) error(line, 'Say which section this is, like <Work section="designer">.');
      else if (context.sections && !context.sections.includes(section)) error(line, `There's no section called "${section}". The site has ${context.sections.join(', ')}.`);
      work = line;
      needsBlank = line;
      return;
    }

    if (trimmed === '</Work>') {
      if (work === null) return error(line, 'This </Work> has no section to close.');
      if (media !== null) return error(line, `This closes the section while the picture from line ${media} is still open. Close the picture with </Media> first.`);
      if (!blankBefore(index, work)) error(line, 'Leave an empty line before </Work>.');
      work = null;
      return;
    }

    if (/^<Media\b/.test(trimmed)) {
      if (media !== null) return error(line, `A picture can't go inside another picture's text. Close the one from line ${media} with </Media> first.`);
      if (!trimmed.endsWith('>')) return error(line, 'Keep the whole <Media ...> tag on one line, ending with > or />.');
      if (unreadable(trimmed)) error(line, "Part of this tag can't be read. Check its quotes.");
      const attrs = parseAttrs(trimmed);
      const value = (name: string) => attrs.find((attr) => attr.name === name)?.value;
      const path = value('image') ?? value('video');
      if (value('image') !== undefined && value('video') !== undefined) error(line, 'A picture tag takes image or video, not both.');
      if (!path) error(line, 'Choose the picture or clip this tag shows.');
      else if (context.mediaExists && !context.mediaExists(path)) error(line, `There's no file at ${path}. Pick one from the game's folder, or upload it.`);
      const side = value('side');
      if (side !== undefined && !SIDES.includes(side)) error(line, `side has to be left, right or center, not "${side}".`);
      if (!value('alt')?.trim()) warn(line, 'This picture needs a description (alt), for people using screen readers.');
      if (!trimmed.endsWith('/>')) {
        media = line;
        needsBlank = line;
      }
      return;
    }

    if (trimmed === '</Media>') {
      if (media === null) return error(line, 'This </Media> has no picture to close.');
      if (!blankBefore(index, media)) error(line, 'Leave an empty line before </Media>.');
      media = null;
    }
  });

  if (media !== null) error(media, "This picture's text never ends. Add </Media> on its own line after it.");
  if (work !== null) error(work, 'This section never ends. Add </Work> on its own line at its end.');
  return problems.sort((a, b) => a.line - b.line);
}

// ── where the cursor is ─────────────────────────────────────────────────────────────────

/** An opening tag's line, which is all the editor ever rewrites. */
export interface TagLine {
  /** 0-based line index. */
  index: number;
  attrs: Attr[];
  /** <Media ... />, with no text of its own. */
  selfClosing: boolean;
}

export interface CursorContext {
  media?: TagLine;
  work?: TagLine;
}

const tagLine = (index: number, trimmed: string): TagLine => ({ index, attrs: parseAttrs(trimmed), selfClosing: trimmed.endsWith('/>') });

/**
 * The picture and the section the given line sits in, found by walking up from it. A
 * line counts as inside a tag from its opening line through its closing line.
 */
export function contextAt(text: string, lineIndex: number): CursorContext {
  const lines = text.split('\n');
  const context: CursorContext = {};
  let mediaClosed = false;
  let workClosed = false;
  for (let index = Math.min(lineIndex, lines.length - 1); index >= 0; index--) {
    const trimmed = lines[index].trim();
    const own = index === lineIndex;
    if (!context.media && !mediaClosed) {
      if (trimmed === '</Media>' && !own) mediaClosed = true;
      else if (/^<Media\b/.test(trimmed) && (own || !trimmed.endsWith('/>'))) context.media = tagLine(index, trimmed);
      else if (/^<\/?Work\b/.test(trimmed) && !own) mediaClosed = true;
    }
    if (!context.work && !workClosed) {
      if (trimmed === '</Work>' && !own) workClosed = true;
      else if (/^<Work\b/.test(trimmed)) context.work = tagLine(index, trimmed);
    }
    if ((context.media || mediaClosed) && (context.work || workClosed)) break;
  }
  return context;
}

/** The text with one tag's line rewritten from new attributes, keeping its indent and kind. */
export function rewriteTag(text: string, tag: TagLine, name: 'Media' | 'Work', attrs: Attr[]): string {
  const lines = text.split('\n');
  const indent = /^\s*/.exec(lines[tag.index])![0];
  const inner = attrs.map(attrText).join(' ');
  lines[tag.index] = `${indent}<${name}${inner ? ` ${inner}` : ''}${tag.selfClosing ? ' />' : '>'}`;
  return lines.join('\n');
}

/**
 * The paragraph after a picture that closes itself, which attachParagraph would put
 * beside it: the lines from the next non-empty one to the empty line after it. Null when
 * the next thing is a tag, or the page ends.
 */
export function paragraphAfter(text: string, tag: TagLine): { from: number; to: number } | null {
  const lines = text.split('\n');
  let from = tag.index + 1;
  while (from < lines.length && lines[from].trim() === '') from++;
  if (from >= lines.length || lines[from].trim().startsWith('<')) return null;
  let to = from;
  while (to + 1 < lines.length && lines[to + 1].trim() !== '' && !lines[to + 1].trim().startsWith('<')) to++;
  return { from, to };
}

/** A picture that closed itself, now holding the paragraph after it as the text beside it. */
export function attachParagraph(text: string, tag: TagLine): string {
  const paragraph = paragraphAfter(text, tag);
  if (!tag.selfClosing || !paragraph) return text;
  const lines = text.split('\n');
  const opening = lines[tag.index].replace(/\s*\/>\s*$/, '>');
  const inner = lines.slice(paragraph.from, paragraph.to + 1);
  return [...lines.slice(0, tag.index), opening, '', ...inner, '', '</Media>', ...lines.slice(paragraph.to + 1)].join('\n');
}

// ── adding a tag ─────────────────────────────────────────────────────────────────────────

export interface Insertion {
  /** The range of the text to replace. */
  from: number;
  to: number;
  /** What goes there. */
  text: string;
}

/**
 * Where a new section or picture goes, and its text, so it lands as a block of its own
 * with an empty line on each side. With text selected, the whole lines it touches go
 * inside the new tag. Without, the tag goes on the cursor's line when that line is empty,
 * or after it.
 */
export function insertBlock(text: string, start: number, end: number, make: (inner: string) => string): Insertion {
  const lineStart = (at: number) => text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = (at: number) => {
    const next = text.indexOf('\n', at);
    return next === -1 ? text.length : next;
  };

  let from: number;
  let to: number;
  let inner = '';
  if (start === end) {
    from = lineStart(start);
    to = lineEnd(start);
    if (text.slice(from, to).trim() !== '') from = to;
  } else {
    // A selection ending at the very start of a line doesn't take that line in.
    const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
    from = lineStart(start);
    to = lineEnd(last);
    inner = text.slice(from, to).replace(/^\s*\n/, '').replace(/\n\s*$/, '');
  }

  const before = text.slice(0, from);
  const after = text.slice(to);
  const lead = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  // At the end of the page, the page's own last line break is enough.
  const trail = after.trim() === '' ? (after ? '' : '\n') : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  return { from, to, text: `${lead}${make(inner)}${trail}` };
}

/** The sections and the headings, with their 1-based lines. `sectionName` gives a section the name it has on the page. */
export function outlineOf(text: string, sectionName: (id: string) => string): { label: string; level: number; line: number }[] {
  return text.split('\n').flatMap((row, index) => {
    const line = index + 1;
    const section = /^\s*<Work\b/.test(row) && parseAttrs(row).find((attr) => attr.name === 'section')?.value;
    if (section) return [{ label: sectionName(section), level: 1, line }];
    const heading = /^(#{1,6}) +(.*\S)/.exec(row);
    return heading ? [{ label: heading[2]!.replace(/[*_\\]/g, ''), level: heading[1]!.length >= 4 ? 2 : 1, line }] : [];
  });
}

export const workTag = (section: string) => (inner: string) => `<Work section="${section}">\n\n${inner ? `${inner}\n\n` : ''}</Work>`;

/** A picture with the given text beside it, or closing itself when there's none. */
export const mediaTag = (attrs: Attr[]) => (inner: string) => {
  const tag = `<Media ${attrs.map(attrText).join(' ')}`;
  return inner.trim() ? `${tag}>\n\n${inner}\n\n</Media>` : `${tag} />`;
};

// ── from the preview back to the text ──────────────────────────────────────────────────

/**
 * Where in the text a click in the preview landed. `line` is the 1-based line the clicked
 * element starts on, and `before` is the element's text up to the click, as the preview
 * shows it. Walking the source from that line, every character the preview shows is
 * matched in order, and the rest (**, ###, "- ", a link's address) is skipped, since
 * Markdown only ever adds characters around the text it shows.
 */
export function sourceOffset(text: string, line: number, before: string): number {
  let at = 0;
  for (let index = 1; index < line; index++) {
    const next = text.indexOf('\n', at);
    if (next === -1) break;
    at = next + 1;
  }
  const isSpace = (char: string) => /\s/.test(char);
  let shown = 0;
  while (shown < before.length && at < text.length) {
    const want = before[shown];
    const have = text[at];
    if (want === have || (isSpace(want) && isSpace(have))) {
      // Runs of spaces and line breaks count as one, the way the preview shows them.
      if (isSpace(want)) {
        while (at + 1 < text.length && isSpace(text[at + 1])) at++;
        while (shown + 1 < before.length && isSpace(before[shown + 1])) shown++;
      }
      shown++;
    }
    at++;
  }
  return at;
}
