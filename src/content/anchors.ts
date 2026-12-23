/**
 * How a comment on a write-up finds its words again. A post has no numbered versions: it's
 * saved, committed, discarded and also edited in git, so a position alone would soon point
 * at something else. A comment keeps its words and some of the text on both sides instead,
 * as the W3C's Web Annotation model does (its TextQuoteSelector).
 *
 * Only letters and digits count, plus one name for each picture. They're the same in the
 * file and in the Visual document, so a comment made in one view is found in the other, and
 * bold or a comma doesn't lose it.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import { parseAttrs, type Attr } from './mdx.ts';

export interface Anchor {
  words: string;
  before: string;
  after: string;
  /** How many letters came before, to tell apart words that read the same all around. */
  place: number;
}

/** What a new comment is about: the words to show, and what finds them again. */
export interface About {
  quote: string;
  anchor: Anchor;
}

/** A text's letters in order, and the piece of the text each one stands for. */
export interface Letters {
  text: string;
  from: number[];
  to: number[];
}

export interface Range {
  from: number;
  to: number;
}

/** How many letters are kept on each side. The database takes up to 64. */
const AROUND = 40;
/** How many of them have to be there to say where changed words start or end. */
const NEAR = 12;
/** How many letters are enough to be found with nothing the same around them, like a paragraph that was moved. */
const SURE = 24;
const MOST = 4000;

// Around a picture's name, and at both ends of the text, so those can be recognized too.
const PICTURE = '\ue000';
const PICTURE_END = '\ue001';
const START = '\ue002';
const END = '\ue003';

const isLetter = /[\p{L}\p{N}]/u;

class Reader {
  text = START;
  from = [0];
  to = [0];

  put(letters: string, from: number, to: number) {
    this.text += letters;
    for (let index = 0; index < letters.length; index++) {
      this.from.push(from);
      this.to.push(to);
    }
  }

  words(text: string, at: number) {
    let position = at;
    for (const letter of text) {
      if (isLetter.test(letter)) this.put(letter.toLowerCase(), position, position + letter.length);
      position += letter.length;
    }
  }

  picture(attrs: Attr[], from: number, to: number) {
    this.put(`${PICTURE}${fileOf(attrs)}${PICTURE_END}`, from, to);
  }

  done(end: number): Letters {
    this.put(END, end, end);
    return { text: this.text, from: this.from, to: this.to };
  }
}

const valueOf = (attrs: Attr[], name: string) => attrs.find((attr) => attr.name === name)?.value;
const fileOf = (attrs: Attr[]) => valueOf(attrs, 'image') ?? valueOf(attrs, 'video') ?? '';
const nameOfPicture = (attrs: Attr[]) => `Picture: ${valueOf(attrs, 'caption') || valueOf(attrs, 'alt') || fileOf(attrs)}`;

/** The same length without a link's address, which the page doesn't show as text. */
const withoutAddresses = (line: string) => line.replace(/\]\([^)]*\)/g, (address) => ' '.repeat(address.length));

/** Each line of a file: a picture, a section's tag, or text. */
function linesOf(source: string) {
  let start = 0;
  return source.split('\n').map((line) => {
    const trimmed = line.trim();
    const from = start + line.indexOf(trimmed);
    start += line.length + 1;
    const tag = /^<\/?(Work|Media)\b/.exec(trimmed);
    return { from, to: from + trimmed.length, text: trimmed, attrs: tag && trimmed.startsWith('<Media') ? parseAttrs(trimmed) : null, isTag: tag !== null };
  });
}

function readSource(reader: Reader, source: string, place: (from: number, to: number) => [number, number]) {
  for (const line of linesOf(source)) {
    if (line.attrs) reader.picture(line.attrs, ...place(line.from, line.to));
    else if (!line.isTag) {
      let at = line.from;
      for (const letter of withoutAddresses(line.text)) {
        if (isLetter.test(letter)) reader.put(letter.toLowerCase(), ...place(at, at + letter.length));
        at += letter.length;
      }
    }
  }
}

/** The letters of the file's text, as positions in it. */
export function lettersOfSource(source: string): Letters {
  const reader = new Reader();
  readSource(reader, source, (from, to) => [from, to]);
  return reader.done(source.length);
}

/** The letters of the Visual document, as its positions. A picture's is the block itself, without the text beside it. */
export function lettersOfDoc(doc: PMNode): Letters {
  const reader = new Reader();
  doc.descendants((node, pos) => {
    if (node.type.name === 'media') reader.picture(node.attrs.attrs as Attr[], pos, pos + 1);
    // Shown as its source, and picked only as a whole.
    if (node.type.name === 'raw') readSource(reader, String(node.attrs.src ?? ''), () => [pos, pos + node.nodeSize]);
    if (node.isText) reader.words(node.text!, pos);
  });
  return reader.done(doc.content.size);
}

/** What finds the words between two places again. Null when there are none to find. */
export function anchorOf({ text, from, to }: Letters, range: Range): (Anchor & { range: Range }) | null {
  let first = 1;
  while (first < text.length - 1 && to[first]! <= range.from) first++;
  let last = first;
  while (last < text.length - 1 && from[last]! < range.to) last++;
  // So the end kept is the end there is.
  last = Math.min(last, first + MOST);
  if (first === last) return null;
  return {
    words: text.slice(first, last),
    before: text.slice(Math.max(0, first - AROUND), first),
    after: text.slice(last, last + AROUND),
    place: first,
    range: { from: from[first]!, to: to[last - 1]! },
  };
}

/** How many letters are the same, going out from a place. */
const sameBefore = (text: string, at: number, before: string) => {
  let count = 0;
  while (count < before.length && count < at && text[at - 1 - count] === before[before.length - 1 - count]) count++;
  return count;
};
const sameAfter = (text: string, at: number, after: string) => {
  let count = 0;
  while (count < after.length && text[at + count] === after[count]) count++;
  return count;
};

/** Where the most of one side is, as long as enough of it is. */
function nearest(text: string, side: string, same: (at: number) => number): number[] {
  const enough = Math.min(NEAR, side.length);
  let most = enough;
  let places: number[] = [];
  for (let at = 0; at <= text.length; at++) {
    const count = same(at);
    if (count < most) continue;
    if (count > most) places = [];
    most = count;
    places.push(at);
  }
  return places;
}

/** Where a comment's words are now, also after they changed, as long as what was around them is still there. Null when they're gone. */
export function placeOf({ text, from, to }: Letters, { words, before, after, place }: Anchor): Range | null {
  const range = (first: number, last: number) => ({ from: from[first]!, to: to[last - 1]! });

  let best = { at: -1, score: -1 };
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    const score = sameBefore(text, at, before) + sameAfter(text, at + words.length, after);
    if (score > best.score || (score === best.score && Math.abs(at - place) < Math.abs(best.at - place))) best = { at, score };
  }
  const sure = words.length >= SURE || words.includes(PICTURE);
  if (best.at >= 0 && (sure || best.score >= Math.min(NEAR, before.length + after.length))) return range(best.at, best.at + words.length);

  // The words were changed: what's between the two sides is what they are now.
  const starts = nearest(text, before, (at) => sameBefore(text, at, before));
  const ends = nearest(text, after, (at) => sameAfter(text, at, after));
  const pairs = starts.flatMap((start) => ends.filter((end) => end > start && end - start <= words.length * 3 + 80).map((end) => ({ start, end })));
  const [closest] = pairs.sort((a, b) => Math.abs(a.end - a.start - words.length) - Math.abs(b.end - b.start - words.length) || Math.abs(a.start - place) - Math.abs(b.start - place));
  return closest ? range(closest.start, closest.end) : null;
}

/** Never half of an emoji, and never empty. */
const cut = (quote: string) => quote.trim().slice(0, 500).replace(/[\ud800-\udbff]$/, '');

/** What a comment on a piece of the file is about. Null when there are no words in it. */
export function aboutSource(source: string, selected: Range): About | null {
  const found = anchorOf(lettersOfSource(source), selected);
  if (!found) return null;
  const { range, ...anchor } = found;
  const from = Math.min(selected.from, range.from);
  const to = Math.max(selected.to, range.to);
  const quote = linesOf(source)
    .filter((line) => line.from < to && line.to > from && (line.attrs || !line.isTag))
    .map((line) => {
      if (line.attrs) return nameOfPicture(line.attrs);
      const piece = withoutAddresses(line.text).slice(Math.max(0, from - line.from), to - line.from);
      // As it reads, without Markdown's signs.
      return piece.replace(/^(#{1,6}|-) +/, '').replace(/[*[\\]/g, '').replace(/ {2,}/g, ' ').trim();
    });
  return { quote: cut(quote.filter(Boolean).join('\n')), anchor };
}

/** The same for a piece of the Visual document. */
export function aboutDoc(doc: PMNode, selected: Range): About | null {
  const found = anchorOf(lettersOfDoc(doc), selected);
  if (!found) return null;
  const { range, ...anchor } = found;
  const from = Math.min(selected.from, range.from);
  const to = Math.max(selected.to, range.to);
  const quote: string[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'media' && pos >= from) quote.push(nameOfPicture(node.attrs.attrs as Attr[]));
    if (node.type.name === 'raw') quote.push(String(node.attrs.src ?? ''));
    if (!node.isTextblock) return true;
    quote.push(node.textBetween(Math.max(0, from - pos - 1), Math.min(node.content.size, to - pos - 1)).trim());
    return false;
  });
  return { quote: cut(quote.filter(Boolean).join('\n')), anchor };
}
