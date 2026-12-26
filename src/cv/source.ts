/**
 * The CV's text: finding where a piece of the page was written, and the blocks the
 * toolbar and the autocomplete add.
 */
import type { Purpose } from './api.ts';

/** The text as the page shows it (no escapes, straight quotes), and where each character came from. */
function plain(source: string): { text: string; at: number[] } {
  let text = '';
  const at: number[] = [];
  for (let index = 0; index < source.length; index++) {
    const char = source[index]!;
    if (char === '\\' && source[index + 1] !== '\n') continue;
    text += /[‘’]/.test(char) ? "'" : /[“”]/.test(char) ? '"' : /\s/.test(char) ? ' ' : char;
    at.push(index);
  }
  return { text, at };
}

/**
 * Where a piece of the page is in the text, or null when it isn't there (the header comes
 * from the layout). `nth` picks between equal pieces, counted from 0 down the page. A line
 * that mixes bold or a link is found by its longest run of words that's written in one go.
 */
export function findInSource(source: string, shown: string, nth = 0): { from: number; to: number } | null {
  const { text, at } = plain(source);
  const wanted = plain(shown).text.trim();
  if (!wanted) return null;
  const range = (start: number, length: number) => ({ from: at[start]!, to: at[start + length - 1]! + 1 });

  let start = -1;
  for (let turn = 0; turn <= nth; turn++) {
    const found = text.indexOf(wanted, start + 1);
    if (found === -1) break;
    start = found;
  }
  if (start !== -1) return range(start, wanted.length);

  const words = wanted.split(' ');
  for (let length = words.length - 1; length > 0; length--) {
    for (let first = 0; first + length <= words.length; first++) {
      const piece = words.slice(first, first + length).join(' ');
      // One short word could be anywhere.
      if (piece.length < 6) continue;
      const found = text.indexOf(piece);
      if (found !== -1) return range(found, piece.length);
    }
  }
  return null;
}

/** A line of the text as words to look for on the page: its longest piece with no code in it. */
export function shownOf(line: string): string {
  if (/^\s*(#import|#show|#let|\/\/)/.test(line)) return '';
  const quoted = [...line.matchAll(/"([^"]+)"/g)].map((match) => match[1]!).filter((text) => !/^https?:|\/$/.test(text));
  const written = line
    .replace(/"[^"]*"/g, '\n')
    .replace(/#[a-z-]+/g, '\n')
    .replace(/^\s*(=+|-)\s+/, '')
    .split(/[\n()[\]*_]+|, *$/);
  return [...quoted, ...written].map((piece) => plain(piece).text.replace(/^[\s,:.]+/, '').trim()).reduce((longest, piece) => (piece.length > longest.length ? piece : longest), '');
}

/** The blocks a CV is made of. `$` marks what to fill in, the first one selected. */
export const BLOCKS = [
  { name: 'project', label: 'Project', help: 'A project with its link, role, facts, year and bullets', code: '#project("${Name}", "${https://}", "${Role}",\n  "${Studio | Platform | Unity}", "${2026}")[\n  - ${What I did}\n]\n' },
  { name: 'job', label: 'Job', help: 'A job with its employer, dates and bullets', code: '#job("${Title}", "${Employer}", "${Jan 2026 - Present}")[\n  - ${What I did}\n]\n' },
  { name: 'game', label: 'Game', help: "A link to a game's page on my site", code: '#game("${Name}", "games/${name}/")' },
  { name: 'link', label: 'Link', help: 'Any other link', code: '#link("${https://}")[${text}]' },
  { name: 'labels', label: 'Labeled lines', help: 'Lines that start with a bold label, like the skills', code: '#labels[\n  - *${Label}*: ${text}\n]\n' },
  { name: 'box', label: 'Keep together', help: "Words that never break across two lines", code: '#box[${words}]' },
] as const;

/** The blocks a CV can use: Typst's own, and the ones its layout defines. */
export const blocksFor = (defined: string[]) => BLOCKS.filter(({ name }) => name === 'link' || name === 'box' || defined.includes(name));

/** A block with its marks filled with their own hints, and where the first one is. */
export function blockText(code: string): { text: string; select: [number, number] } {
  let text = '';
  let select: [number, number] | null = null;
  let from = 0;
  for (const match of code.matchAll(/\$\{([^}]*)\}/g)) {
    text += code.slice(from, match.index);
    select ??= [text.length, text.length + match[1]!.length];
    text += match[1]!;
    from = match.index + match[0].length;
  }
  text += code.slice(from);
  return { text, select: select ?? [text.length, text.length] };
}

/**
 * Where a new project or job goes: before the next one, or the next heading, so it never
 * lands inside the one the cursor is in.
 */
export function placeBlock(text: string, position: number): number {
  const next = /^[#=](?!import|show|set|let)/gm;
  next.lastIndex = position;
  const found = next.exec(text);
  return found ? found.index : text.length;
}

/**
 * Where a new bullet goes, and how far in: under the bullet the cursor is on, or first in
 * the list when the cursor is on the line that starts a project or a job.
 */
export function placeBullet(text: string, position: number): { at: number; indent: string } {
  const endOf = (from: number) => {
    const next = text.indexOf('\n', from);
    return next === -1 ? text.length : next;
  };
  const start = text.lastIndexOf('\n', position - 1) + 1;
  const line = text.slice(start, endOf(start));
  const indent = /^\s*(?=- )/.exec(line)?.[0];
  if (indent !== undefined) return { at: endOf(start), indent };
  for (let from = start; from < text.length; from = endOf(from) + 1) {
    // Past this entry: another one starts here.
    if (from > start && /^[#=\]]/.test(text.slice(from))) break;
    if (text.slice(from, endOf(from)).endsWith('[')) return { at: endOf(from), indent: '  ' };
  }
  return { at: endOf(start), indent: '  ' };
}

/**
 * The library's own line on top of a downloaded file: which CV it is, at which version, and the
 * role its links need when it's built on a computer, with typst compile --input role=developer.
 */
const STAMP = /^\/\/ From the CV library: ([0-9a-f-]{36}), version (\d+)(?:, role=[a-z-]+)?\r?\n/;
export const stamp = (cv: { id: string; version: number; role: string | null; content: string }) => `// From the CV library: ${cv.id}, version ${cv.version}${cv.role ? `, role=${cv.role}` : ''}\n${cv.content}`;

export function readStamp(file: string): { content: string; id?: string; version?: number } {
  const match = STAMP.exec(file);
  const content = (match ? file.slice(match[0].length) : file).replace(/\r\n/g, '\n');
  return match ? { content, id: match[1]!, version: Number(match[2]) } : { content };
}

/** What a new, empty CV starts with. */
const BLANK_CV = `#import "layout.typ": *
#show: cv.with(title: "Roger Egito")

= Summary
#sm[One or two sentences about me.]

= Selected Projects

= Experience

= Core Skills
#labels[
  - *Skills*: Unity
]

#education
`;

/** A layout for letters defines letter(), and one for CVs cv(). What uses it starts with that. */
const definesLetter = (text: string) => /^#let letter\(/m.test(text);
export const isLayoutText = (text: string) => /^#let (cv|letter)\(/m.test(text);
/** Whether a file says it's for letters, a layout or not. One that doesn't can still be. */
export const saysLetter = (text: string) => definesLetter(text) || /^#show: letter\b/m.test(text);

/** What a new, empty one starts with. `layout` is its layout's text, or null when it uses none. */
export function blankFor(purpose: Purpose, layout: string | null): string {
  if (purpose === 'cv') return layout === null ? '' : BLANK_CV;
  const greeting = 'Hi team,\n\nWhy I\'m writing, in a sentence or two.\n\nBest, \\\nRoger Egito\n';
  return layout === null ? greeting : `#import "layout.typ": *\n#show: ${definesLetter(layout) ? 'letter' : 'cv'}.with(title: "Roger Egito")\n\n${greeting}`;
}

/** The look a first cover letter starts with, to change from there. */
export const PLAIN_LETTER_LAYOUT = `// The look of a cover letter. A letter starts with #show: letter.with(title: "...").
#let letter(title: "", body) = {
  set document(title: title, author: "Roger Egito")
  set page(paper: "us-letter", margin: (x: 2.4cm, y: 2.2cm))
  set text(font: "Latin Modern Roman", size: 11pt)
  set par(leading: 0.65em, spacing: 1.15em)
  show link: underline
  text(size: 17pt, weight: "bold")[Roger Egito]
  v(0.6em)
  body
}
`;

/** The text's headings, and the projects and jobs under them. In a layout, the names it defines. */
export function outlineOf(text: string, isLayout: boolean): { label: string; line: number; level: number }[] {
  return text.split('\n').flatMap((row, index) => {
    const line = index + 1;
    if (isLayout) {
      const name = /^#let ([a-zA-Z][\w-]*)/.exec(row)?.[1];
      return name ? [{ label: name, line, level: 1 }] : [];
    }
    const heading = /^(=+) +(.+)/.exec(row);
    if (heading) return [{ label: heading[2]!.trim(), line, level: heading[1]!.length }];
    const entry = /^#(?:project|job)\("((?:[^"\\]|\\.)*)"/.exec(row);
    return entry ? [{ label: entry[1]!.replace(/\\(.)/g, '$1'), line, level: 2 }] : [];
  });
}

export const countWords = (lines: string[]) => lines.join(' ').match(/[\p{L}\p{N}][\p{L}\p{N}'\u2019.+#-]*/gu)?.length ?? 0;
