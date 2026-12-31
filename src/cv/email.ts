/**
 * An email of the library. Its text starts with who it's to, its subject and what's attached, a line each,
 * then an empty line and what it says, with a few marks for its look. Claude writes the same shape
 * (career/email.ts in egito-backend). Here it's read, changed and turned into what Outlook takes.
 */
const FIELDS = ['To', 'Cc', 'Subject', 'Attachments'] as const;
export type Field = (typeof FIELDS)[number];
const FIELD = new RegExp(`^(${FIELDS.join('|')}):[ \\t]?(.*)$`);

export interface Email {
  /** The lines on top, by their name, as they're typed. */
  fields: Partial<Record<Field, string>>;
  body: string;
  /** Where the body starts in the text. */
  at: number;
}

/** Null when the text doesn't start with those lines, like a letter's. */
export function emailOf(text: string): Email | null {
  const fields: Email['fields'] = {};
  let at = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) return at === 0 ? null : { fields, body: text.slice(Math.min(at + line.length + 1, text.length)), at: Math.min(at + line.length + 1, text.length) };
    const [, name, value] = FIELD.exec(line) ?? [];
    if (!name || name in fields) return null;
    fields[name as Field] = value!;
    at += line.length + 1;
  }
  return { fields, body: '', at: text.length };
}

const HEAD = FIELDS.map((name) => `${name}: \n`).join('');
/** Gives those lines to a text that has none. */
export const withHead = (text: string) => (emailOf(text) ? text : `${HEAD}\n${text}`);
export const BLANK_EMAIL = `${HEAD}\nHi team,\n\n\n\nBest regards,\nRoger Egito\n`;

/** The edit that gives a line on top another value. A line that isn't there yet goes after the others. */
export function fieldEdit(text: string, field: Field, value: string): { from: number; to: number; insert: string } {
  const said = value.replace(/\s*\n\s*/g, ' ');
  let at = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) break;
    if (FIELD.exec(line)?.[1] === field) return { from: at + field.length + 1, to: at + line.length, insert: ` ${said}` };
    at += line.length + 1;
  }
  return { from: at, to: at, insert: `${field}: ${said}\n` };
}

export const addressesIn = (line = '') => line.split(/[,;]/).map((one) => one.trim()).filter(Boolean);
export const isAddress = (address: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address);

export interface Attached {
  id: string;
  /** What it was called when it was attached. */
  name: string;
}
const ATTACHED = /^([^<>]*?)\s*<([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})>$/;
export const attachedIn = (line = ''): Attached[] => line.split(',').flatMap((one) => {
    const [, name, id] = ATTACHED.exec(one.trim()) ?? [];
    return id ? [{ id, name: name! }] : [];
  });
export const attachedLine = (all: Attached[]) => all.map(({ id, name }) => `${name.replace(/[,<>]/g, ' ').replace(/\s+/g, ' ').trim()} <${id}>`).join(', ');

/** An email as a person reads it as text: the attachments go by name alone. */
export const readable = (text: string) => {
  const email = emailOf(text);
  if (!email?.fields.Attachments) return text;
  const { from, to } = fieldEdit(text, 'Attachments', '');
  return `${text.slice(0, from)} ${attachedIn(email.fields.Attachments).map(({ name }) => name).join(', ')}${text.slice(to)}`;
};

// ── its look ──

export interface Piece {
  kind: 'strong' | 'em' | 'link';
  from: number;
  to: number;
  /** The words inside its marks. */
  start: number;
  end: number;
  href?: string;
  /** What's marked inside of it. */
  inside: Piece[];
}

const LOOK = /\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*(?![\w*])|\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;

/** What has a look of its own in a line. `at` is where the line starts. */
export const piecesIn = (line: string, at = 0): Piece[] =>
  [...line.matchAll(LOOK)].map(({ index, 0: whole, 1: strong, 2: em, 3: link, 4: href, 5: url, 6: address }) => {
    const from = at + index;
    const to = from + whole.length;
    if (url || address) return { kind: 'link', from, to, start: from, end: to, href: url ?? `mailto:${address}`, inside: [] };
    const words = (strong ?? em ?? link)!;
    const start = from + (strong ? 2 : 1);
    // A link inside of another one can't be.
    const inside = piecesIn(words, start).filter(({ kind }) => !link || kind !== 'link');
    return { kind: strong ? 'strong' : em ? 'em' : 'link', from, to, start, end: start + words.length, href, inside };
  });

export const BULLET = /^[-•*] +/;

/** A closing like "Best regards," */
const CLOSING = /^\p{Lu}[^.!?:]{1,38},$/u;
/** The most lines a signature has under its closing. */
const SIGNATURE = 8;

/** The body's lines with what each one is. A name and the ways to reach it, under the closing, are the signature. */
export function linesOf(body: string): { text: string; is: 'text' | 'bullet' | 'empty' | 'name' | 'reach' }[] {
  const lines = body.split('\n');
  const greeting = lines.findIndex((line) => line.trim());
  const closing = lines.findLastIndex((line, index) => index > greeting && CLOSING.test(line.trim()));
  const under = closing < 0 ? [] : lines.slice(closing + 1).filter((line) => line.trim());
  const isSigned = under.length > 0 && under.length <= SIGNATURE && !under.some((line) => BULLET.test(line));
  const name = isSigned ? lines.findIndex((line, index) => index > closing && line.trim()) : lines.length;
  return lines.map((text, index) => ({ text, is: !text.trim() ? 'empty' : index === name ? 'name' : index > name ? 'reach' : BULLET.test(text) ? 'bullet' : 'text' }));
}

const escaped = (text: string) => text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]!);
/** What Outlook writes new emails in, then what's closest where there's no Aptos. */
const FONT = "font-family: Aptos, Calibri, 'Segoe UI', Helvetica, Arial, sans-serif";
const INK = 'color: #1f1f1f';

function html(line: string): string {
  const write = (from: number, to: number, pieces: Piece[]): string => {
    let at = from;
    const parts = pieces.map((piece) => {
      const before = escaped(line.slice(at, piece.from));
      const words = write(piece.start, piece.end, piece.inside);
      at = piece.to;
      return before + (piece.kind === 'link' ? `<a href="${escaped(piece.href!)}" style="color: #0b57d0; text-decoration: underline">${words}</a>` : `<${piece.kind}>${words}</${piece.kind}>`);
    });
    return parts.join('') + escaped(line.slice(at, to));
  };
  return write(0, line.length, piecesIn(line));
}

/**
 * The body as Outlook takes it when it's pasted. Everything about the look is on each paragraph, since a pasted
 * style sheet is lost, and it's only what Outlook for Windows knows how to draw: no flex, no rounded boxes.
 */
export function emailHtml(body: string): string {
  const blocks: { is: 'text' | 'bullet' | 'name' | 'reach'; lines: string[] }[] = [];
  let isNew = true;
  for (const { text, is } of linesOf(body)) {
    if (is === 'empty') isNew = true;
    else {
      const last = blocks.at(-1);
      if (last?.is === is && !(isNew && is === 'text')) last.lines.push(html(text.trim().replace(is === 'bullet' ? BULLET : '', '')));
      else blocks.push({ is, lines: [html(text.trim().replace(is === 'bullet' ? BULLET : '', ''))] });
      isNew = false;
    }
  }
  const drawn = blocks.map(({ is, lines }) => {
    if (is === 'bullet') return `<ul style="margin: 0 0 12pt; padding-left: 22pt; ${FONT}; font-size: 11pt; line-height: 1.5; ${INK}">${lines.map((line) => `<li style="margin: 0 0 4pt">${line}</li>`).join('')}</ul>`;
    if (is === 'name') return `<p style="margin: 0; padding-top: 8pt; border-top: 1px solid #d0d0d0; ${FONT}; font-size: 12pt; line-height: 1.4; ${INK}"><strong>${lines.join('<br>')}</strong></p>`;
    if (is === 'reach') return `<p style="margin: 0; ${FONT}; font-size: 10pt; line-height: 1.5; color: #555555">${lines.join('<br>')}</p>`;
    return `<p style="margin: 0 0 12pt; ${FONT}; font-size: 11pt; line-height: 1.5; ${INK}">${lines.join('<br>')}</p>`;
  });
  return `<div style="${FONT}; font-size: 11pt; ${INK}">${drawn.join('')}</div>`;
}

/** The body without its marks, for a place that only takes text. */
export function plainBody(body: string): string {
  const write = (line: string, from: number, to: number, pieces: Piece[]): string => {
    let at = from;
    const parts = pieces.map((piece) => {
      const before = line.slice(at, piece.from);
      const words = write(line, piece.start, piece.end, piece.inside);
      at = piece.to;
      return before + (piece.kind === 'link' && piece.start !== piece.from ? `${words} (${piece.href!.replace(/^mailto:/, '')})` : words);
    });
    return parts.join('') + line.slice(at, to);
  };
  return body
    .split('\n')
    .map((line) => write(line, 0, line.length, piecesIn(line)))
    .join('\n')
    .trim();
}

/** Opens a new email in the computer's mail app with everything but the text, which a link can only give without its look. */
export function mailLink({ fields }: Email): string {
  const more = [
    ['cc', addressesIn(fields.Cc).join(',')],
    ['subject', fields.Subject?.trim()],
  ].flatMap(([name, value]) => (value ? [`${name}=${encodeURIComponent(value)}`] : []));
  return `mailto:${addressesIn(fields.To).map(encodeURIComponent).join(',').replaceAll('%40', '@')}${more.length ? `?${more.join('&')}` : ''}`;
}
