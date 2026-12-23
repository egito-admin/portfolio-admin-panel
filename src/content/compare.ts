/**
 * What the comparison screen marks: the same page drawn twice, before and after, with the
 * text and pictures only one side has. It works on the rendered text, not the Markdown, so
 * a mark can't land inside a tag, and the screen colors the text without changing it.
 *
 * The text arrives as units, one per paragraph, list item, heading or caption, in page
 * order. Units are matched whole first (the longest common subsequence, as diff.ts does with
 * lines). Units left between two matches are paired in order and compared word by word, and
 * anything unpaired is new or gone as a whole.
 */
import { common, wordDiff } from './diff.ts';

/** A stretch of a unit's text, by character offsets: start included, end not. */
export type Span = [start: number, end: number];

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The changed stretches of one side of a word diff, without the spaces around them. */
function spansOf(segments: { text: string; changed: boolean }[]): Span[] {
  const spans: Span[] = [];
  let at = 0;
  for (const { text, changed } of segments) {
    const start = at + (text.length - text.trimStart().length);
    const end = at + text.trimEnd().length;
    if (changed && end > start) spans.push([start, end]);
    at += text.length;
  }
  return spans;
}

const whole = (text: string): Span[] => {
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  return end > start ? [[start, end]] : [];
};

/**
 * For each unit on each side, the stretches only that side has. A paired unit that shares
 * less than a third of its words with its partner counts as replaced, marked whole, since
 * a few kept words like "the" scattered through it would only make it harder to read.
 */
export function textChanges(before: string[], after: string[]): { before: Span[][]; after: Span[][] } {
  const result = { before: before.map((): Span[] => []), after: after.map((): Span[] => []) };
  const kept = common(before.map(squash), after.map(squash));
  let i = 0;
  let j = 0;
  for (const [untilA, untilB] of [...kept, [before.length, after.length] as [number, number]]) {
    const gone = before.slice(i, untilA);
    const added = after.slice(j, untilB);
    gone.forEach((text, index) => {
      const partner = added[index];
      if (partner === undefined) return void (result.before[i + index] = whole(text));
      const diff = wordDiff(text, partner);
      const share = (segments: { text: string; changed: boolean }[]) => {
        const words = segments.flatMap((segment) => segment.text.match(/\w+/g)?.map(() => segment.changed) ?? []);
        return words.length ? words.filter((changed) => !changed).length / words.length : 1;
      };
      const replaced = Math.min(share(diff.before), share(diff.after)) < 1 / 3;
      result.before[i + index] = replaced ? whole(text) : spansOf(diff.before);
      result.after[j + index] = replaced ? whole(partner) : spansOf(diff.after);
    });
    added.slice(gone.length).forEach((text, index) => (result.after[j + gone.length + index] = whole(text)));
    i = untilA + 1;
    j = untilB + 1;
  }
  return result;
}

/** Words shared in a row that count as the same phrase. One or two, like "in Unity", turn up in any two CVs. */
const PHRASE = 3;
/** Bullets and dividers only decorate a line. */
const PIECES = /[\p{L}\p{N}]+|[^\s\p{L}\p{N}•◦‣|]/gu;

/**
 * For each line of two different texts, the stretches the other doesn't have anywhere. Two
 * CVs put the same project in different places, so shared phrases are matched wherever they
 * are, the longest first, until none has enough words left ("greedy string tiling"). Lines
 * can break inside a phrase, and a short line that's whole in both is shared too.
 */
export function phraseChanges(before: string[], after: string[]): { before: Span[][]; after: Span[][] } {
  const read = (lines: string[]) => lines.flatMap((text, line) => [...text.matchAll(PIECES)].map((match) => ({ text: match[0], line, at: match.index, isWord: /[\p{L}\p{N}]/u.test(match[0]), shared: false })));
  const [a, b] = [read(before), read(after)];

  for (;;) {
    let most = PHRASE;
    let found: { i: number; j: number; length: number }[] = [];
    // How long the phrase that starts at each place in `b` and at the current one in `a` is. Going
    // forward in `b`, the place after still has what the last turn of `a` left there.
    const lengths = new Uint32Array(b.length + 1);
    const words = new Uint32Array(b.length + 1);
    for (let i = a.length - 1; i >= 0; i--) {
      const { text, shared, isWord } = a[i];
      for (let j = 0; j < b.length; j++) {
        if (shared || b[j].shared || text !== b[j].text) {
          lengths[j] = words[j] = 0;
          continue;
        }
        lengths[j] = lengths[j + 1] + 1;
        words[j] = words[j + 1] + (isWord ? 1 : 0);
        if (words[j] > most) [most, found] = [words[j], []];
        if (words[j] === most) found.push({ i, j, length: lengths[j] });
      }
    }
    if (!found.length) break;
    // The longer of two that differ only in punctuation goes first, and one that overlaps it waits for the next round.
    for (const { i, j, length } of found.sort((one, two) => two.length - one.length)) {
      const pieces = [...a.slice(i, i + length), ...b.slice(j, j + length)];
      if (pieces.every((piece) => !piece.shared)) pieces.forEach((piece) => (piece.shared = true));
    }
  }

  const spans = (lines: string[], pieces: typeof a, others: string[]) => {
    const whole = new Set(others.map(squash));
    const result = lines.map((): Span[] => []);
    pieces.forEach((piece, index) => {
      if (piece.shared || whole.has(squash(lines[piece.line]))) return;
      const line = result[piece.line];
      const end = piece.at + piece.text.length;
      const last = pieces[index - 1];
      if (line.length && last && !last.shared) line[line.length - 1][1] = end;
      else line.push([piece.at, end]);
    });
    return result;
  };
  return { before: spans(before, a, after), after: spans(after, b, before) };
}

/** A game's fields the page itself doesn't show, by the labels the editor gives them. */
const UNSHOWN: [field: string, label: string][] = [
  ['roles', 'What I did'],
  ['blurb', 'Card line'],
  ['summary', 'Search result line'],
  ['alt', 'Cover description'],
  ['madeBy', 'Made by'],
  ['sole', 'Held alone'],
  ['highlight', 'Highlight color'],
];

const shown = (value: unknown) => (Array.isArray(value) ? value.join(', ') : value === undefined || value === null ? '' : String(value).trim());

/** The unshown fields that differ, before and after, so the screen can list them under the page. */
export function unshownChanges(before: Record<string, unknown>, after: Record<string, unknown>): { label: string; before: string; after: string }[] {
  return UNSHOWN.map(([field, label]) => ({ label, before: shown(before[field]), after: shown(after[field]) })).filter((field) => field.before !== field.after);
}

/**
 * The pictures to outline on each side: those only that side uses, and those both use whose
 * file this change replaces. `before` and `after` are the paths each side's page uses.
 */
export function changedMedia(before: string[], after: string[], replaced: string[]): { before: string[]; after: string[] } {
  const swapped = new Set(replaced);
  const mark = (own: string[], other: string[]) => [...new Set(own.filter((path) => !other.includes(path) || swapped.has(path)))];
  return { before: mark(before, after), after: mark(after, before) };
}

/** CSS that outlines the given pictures, by the data-path the preview and header give them. */
export const outlineCss = (paths: string[], color: string) =>
  paths.length ? `${paths.map((path) => `[data-path=${JSON.stringify(path)}]`).join(',\n')} { outline: 4px solid ${color}; outline-offset: -4px; }` : '';

/** A setting that differs, before and after. Colors carry `color` so the screen can show swatches. */
export interface SettingChange {
  label: string;
  before: string;
  after: string;
  color?: boolean;
}

const parse = (json: string | undefined): Record<string, unknown> => {
  try {
    return JSON.parse(json ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
};

/** A setting's dotted path as words: "location.region" reads "Location region". */
const labelOf = (path: string) => {
  const words = path.replace(/\./g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Every leaf of a settings file by its dotted path, lists as one comma-separated value. */
function leaves(value: unknown, path = '', into = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) into.set(path, value.map(String).join(', '));
  else if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) leaves(inner, path ? `${path}.${key}` : key, into);
  else if (path) into.set(path, value === undefined || value === null ? '' : String(value));
  return into;
}

/**
 * What the colors and site info changed, in the order the files have them: each color by the
 * label the theme gives it, each site field by its name.
 */
export function settingsChanges(theme: [string | undefined, string | undefined], site: [string | undefined, string | undefined]): SettingChange[] {
  type Colors = Record<string, { label?: string; value?: string }>;
  const [a, b] = theme.map((json) => (parse(json).colors ?? {}) as Colors);
  const colors = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .map((name) => ({ label: b[name]?.label ?? a[name]?.label ?? labelOf(name), before: a[name]?.value ?? '', after: b[name]?.value ?? '', color: true }))
    .filter((change) => change.before !== change.after);
  const [x, y] = site.map((json) => leaves(parse(json)));
  const fields = [...new Set([...x.keys(), ...y.keys()])]
    .map((path) => ({ label: labelOf(path), before: x.get(path) ?? '', after: y.get(path) ?? '' }))
    .filter((change) => change.before !== change.after);
  return [...colors, ...fields];
}

/** How a game order changed: games added, games removed, and games that moved among the rest. */
export function orderChanges(before: string[], after: string[]): { added: string[]; removed: string[]; moved: string[] } {
  const both = before.filter((slug) => after.includes(slug));
  const kept = new Set(common(both, after.filter((slug) => before.includes(slug))).map(([i]) => both[i]));
  return { added: after.filter((slug) => !before.includes(slug)), removed: before.filter((slug) => !after.includes(slug)), moved: both.filter((slug) => !kept.has(slug)) };
}
