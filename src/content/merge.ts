/**
 * Two people's edits to the same file, put together: what each changed since the version
 * they both started from. A game is merged field by field and its write-up paragraph by
 * paragraph, then word by word inside a paragraph both of them edited. The site's JSON is
 * merged setting by setting.
 *
 * In the same words it goes letter by letter, which is what two people typing at the same
 * place need. Where both rewrote the very same letters, no rule can tell which one is right.
 * A paragraph is kept both ways, one after the other, and a setting keeps the version of
 * whoever saves last. Either way it's named in `both`, so the person saving can be told to
 * look at it.
 */
import { common } from './diff.ts';
import { putBack } from './discard.ts';
import { joinMdx, readFields, setField, splitMdx } from './mdx.ts';
import { TAGS_PATH } from './paths.ts';
import { writeTags, type Tags } from './tags.ts';

export interface Merged {
  text: string;
  /** What both of them changed, in words: "the title", or the start of a paragraph. */
  both: string[];
}

interface Hunk {
  from: number;
  to: number;
  insert: string[];
}

/** Past this many comparisons, everything between the shared start and end counts as one edit. */
const MOST = 4_000_000;

/** The edits that turn one list of pieces into another. */
function hunksBetween(before: string[], after: string[]): Hunk[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < Math.min(before.length, after.length) - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  const kept = a.length * b.length > MOST ? [] : common(a, b);
  const hunks: Hunk[] = [];
  let [i, j] = [0, 0];
  for (const [keptA, keptB] of [...kept, [a.length, b.length]]) {
    if (keptA > i || keptB > j) hunks.push({ from: start + i, to: start + keptA, insert: b.slice(j, keptB) });
    i = keptA + 1;
    j = keptB + 1;
  }
  return hunks;
}

/** Puts both sets of edits in one list. Where they touch the same pieces, `settle` says what goes there. */
function weave(base: string[], mine: string[], theirs: string[], settle: (base: string[], mine: string[], theirs: string[]) => string[]): string[] {
  const edits = [
    ...hunksBetween(base, mine).map((hunk) => ({ ...hunk, isMine: true })),
    ...hunksBetween(base, theirs).map((hunk) => ({ ...hunk, isMine: false })),
  ].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: string[] = [];
  let at = 0;
  for (let index = 0; index < edits.length; ) {
    const { from } = edits[index];
    let { to } = edits[index];
    const group = [edits[index++]];
    // Edits that share a piece, or that both add something at the same place.
    while (index < edits.length && (edits[index].from < to || (edits[index].from === from && edits[index].to === to))) {
      to = Math.max(to, edits[index].to);
      group.push(edits[index++]);
    }
    /** These pieces the way one of the two left them. */
    const side = (isMine: boolean) => {
      const pieces: string[] = [];
      let done = from;
      for (const hunk of group.filter((edit) => edit.isMine === isMine)) {
        pieces.push(...base.slice(done, hunk.from), ...hunk.insert);
        done = hunk.to;
      }
      return [...pieces, ...base.slice(done, to)];
    };
    out.push(...base.slice(at, from));
    const [ours, others] = [side(true), side(false)];
    if (group.every((edit) => edit.isMine) || same(ours, others)) out.push(...ours);
    else if (group.every((edit) => !edit.isMine)) out.push(...others);
    else out.push(...settle(base.slice(from, to), ours, others));
    at = to;
  }
  return [...out, ...base.slice(at)];
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Words, the spaces between them, punctuation and line breaks, as separate pieces. */
const words = (text: string) => text.match(/\n|[^\S\n]+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];

/** The one edit that turns a text into another, by its letters. */
function letterEdit(before: string, after: string) {
  // By whole characters, never half of an emoji.
  const [a, b] = [[...before], [...after]];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return { from: start, to: a.length - end, insert: b.slice(start, b.length - end).join('') };
}

/** Both people's edits inside the same words, or null when one of them rewrote letters the other changed too. */
function weaveLetters(base: string, mine: string, theirs: string): string | null {
  const [ours, others] = [letterEdit(base, mine), letterEdit(base, theirs)];
  const letters = [...base];
  const piece = (from: number, to: number) => letters.slice(from, to).join('');
  // Both only took letters out, some of them the same ones.
  if (!ours.insert && !others.insert && ours.from < others.to && others.from < ours.to) return piece(0, Math.min(ours.from, others.from)) + piece(Math.max(ours.to, others.to), letters.length);
  // At the very same place, theirs was there first.
  const isFirst = ours.to <= others.from && (ours.from < others.from || others.from < others.to);
  const [first, last] = isFirst ? [ours, others] : [others, ours];
  if (first.to > last.from) return null;
  return piece(0, first.from) + first.insert + piece(first.to, last.from) + last.insert + piece(last.to, letters.length);
}

/**
 * Both people's edits inside the same text, or null when they rewrote the same letters. With
 * `add`, two additions at the same place both go in, like a sentence each at a paragraph's end.
 */
function weaveWords(base: string, mine: string, theirs: string, add = false): string | null {
  let clash = false;
  const woven = weave(words(base), words(mine), words(theirs), (before, ours, others) => {
    if (add && !before.length) return [...others, ...ours];
    const letters = before.length ? weaveLetters(before.join(''), ours.join(''), others.join('')) : null;
    if (letters !== null) return [letters];
    clash = true;
    return [];
  });
  return clash ? null : woven.join('');
}

const isItem = (line: string) => /^\s*([-*+]|\d+\.)\s/.test(line);
/** Whether every tag that opens in these lines closes in them, so they can be there twice. */
const pairsUp = (lines: string[]) => {
  const count = (pattern: RegExp) => lines.filter((line) => pattern.test(line.trim())).length;
  return (['Work', 'Media'] as const).every((tag) => count(new RegExp(`^<${tag}\\b.*[^/]>$`)) === count(new RegExp(`^</${tag}>$`)));
};
/** How a place in the text is named to whoever has to look at it. */
const START = 40;
const nameOf = (lines: string[]) => {
  const line = lines.find((text) => text.trim())?.trim() ?? '';
  return `the text at “${line.length > START ? `${line.slice(0, START).replace(/\s+\S*$/, '')}…` : line}”`;
};

/**
 * Lines, each with its line break and the empty lines after it. An empty line counted on its
 * own would look the same as any other, and pair up paragraphs that have nothing in common.
 */
const paragraphs = (text: string) => (text ? text.split(/(?<=\n)(?=[^\n])/) : []);

/** Two versions of a text made of paragraphs, each on a line of its own. */
export function mergeText(base: string, mine: string, theirs: string): Merged {
  const both: string[] = [];
  const merged = weave(paragraphs(base), paragraphs(mine), paragraphs(theirs), (before, ours, others) => {
    if (before.length && ours.length && others.length) {
      const woven = weaveWords(before.join(''), ours.join(''), others.join(''), true);
      if (woven !== null) return [woven];
    }
    both.push(nameOf(ours.length ? ours : others));
    // One took it out while the other was editing it. The edit stays.
    if (!ours.length) return others;
    if (!others.length) return ours;
    // Half a pair of tags twice would break the page.
    if (!pairsUp(ours) || !pairsUp(others)) return ours;
    const last = others.at(-1)!;
    const breaks = isItem(last) && isItem(ours[0]) ? 1 : 2;
    return [...others, '\n'.repeat(Math.max(0, breaks - /\n*$/.exec(last)![0].length)), ...ours];
  });
  return { text: merged.join(''), both };
}

/** Two versions of a list where nothing repeats, like the games' order: my order, with what the other added and without what they took out. */
export function mergeList(base: string[], mine: string[], theirs: string[]): string[] {
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  const kept = mine.filter((item) => theirs.includes(item) || !base.includes(item));
  return theirs.filter((item) => !base.includes(item)).reduce((list, item) => putBack(list, theirs, item), kept);
}

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string') && new Set(value).size === value.length;
type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Two versions of a setting. `name` is what to call it when both changed it to different things. */
function mergeValue(base: unknown, mine: unknown, theirs: unknown, name: string, both: string[]): unknown {
  if (same(mine, theirs) || same(theirs, base)) return mine;
  if (same(mine, base)) return theirs;
  if (isFields(mine) && isFields(theirs)) {
    const before = isFields(base) ? base : {};
    const changed = (key: string) => key in mine && !same(mine[key], before[key]);
    // A setting one of them took out while the other changed it stays, changed.
    const keys = mergeList(Object.keys(before), Object.keys(mine), Object.keys(theirs));
    const back = [...Object.keys(mine).filter(changed), ...Object.keys(theirs).filter((key) => !same(theirs[key], before[key]))].filter((key) => !keys.includes(key));
    return Object.fromEntries(
      [...keys, ...new Set(back)].map((key) => {
        const inner = name ? `${name}.${key}` : key;
        if (key in mine && key in theirs) return [key, mergeValue(before[key], mine[key], theirs[key], inner, both)];
        if (key in before) both.push(`the ${inner}`);
        return [key, key in mine ? mine[key] : theirs[key]];
      }),
    );
  }
  if (isList(mine) && isList(theirs)) {
    const before = isList(base) ? base : [];
    const merged = mergeList(before, mine, theirs);
    // Both sorted what was already there, and only one order can stay.
    const sorted = (list: string[]) => list.filter((item) => before.includes(item) && mine.includes(item) && theirs.includes(item));
    if (!same(sorted(mine), sorted(theirs)) && !same(sorted(theirs), sorted(before)) && !same(sorted(mine), sorted(before))) both.push(name ? `the ${name}` : 'the order');
    return same(sorted(mine), sorted(before)) && !same(sorted(theirs), sorted(before)) ? mergeList(before, theirs, mine) : merged;
  }
  if (typeof base === 'string' && typeof mine === 'string' && typeof theirs === 'string') {
    const woven = /\s/.test(base.trim()) ? weaveWords(base, mine, theirs) : null;
    if (woven !== null) return woven;
  }
  both.push(`the ${name}`);
  return mine;
}

/** Two versions of a game's file. */
function mergePage(base: string, mine: string, theirs: string): Merged {
  const [before, ours, others] = [base, mine, theirs].map(splitMdx);
  const body = mergeText(before.body, ours.body, others.body);
  const both: string[] = [];
  let { frontmatter } = others;
  if (others.frontmatter === before.frontmatter) frontmatter = ours.frontmatter;
  else if (ours.frontmatter !== before.frontmatter) {
    const [was, my, their] = [before, ours, others].map((file) => readFields(file.frontmatter));
    for (const key of new Set([...Object.keys(was), ...Object.keys(my)])) {
      if (same(my[key], was[key]) || same(my[key], their[key])) continue;
      frontmatter = setField(frontmatter, key, mergeValue(was[key], my[key], their[key], key, both));
    }
  }
  return { text: joinMdx({ frontmatter, body: body.text }), both: [...both, ...body.both] };
}

function mergeJson(path: string, base: string, mine: string, theirs: string): Merged {
  const [before, ours, others] = [base, mine, theirs].map((text) => JSON.parse(text) as unknown);
  const both: string[] = [];
  const merged = mergeValue(before, ours, others, '', both);
  // A version that already says it keeps its own layout, so a file that's back to what the branch has is no change.
  const text = same(merged, others) ? theirs : same(merged, ours) ? mine : path === TAGS_PATH ? writeTags(merged as Tags) : `${JSON.stringify(merged, null, 2)}\n`;
  return { text, both };
}

/** My version and theirs of a file, both edited from `base`, as one. */
export function mergeFile(path: string, base: string, mine: string, theirs: string): Merged {
  if (mine === base || mine === theirs) return { text: theirs, both: [] };
  if (theirs === base) return { text: mine, both: [] };
  return path.endsWith('.json') ? mergeJson(path, base, mine, theirs) : mergePage(base, mine, theirs);
}
