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
import { common, isRewritten, wordDiff, type Row, type Segment } from './diff.ts';

/** A stretch of a unit's text, by character offsets: start included, end not. */
export type Span = [start: number, end: number];

/** Where a change is on one side. Without spans, only the other side has its words, and `at` is where they'd be. */
export interface Place {
  unit: number;
  spans: Span[];
  at: number;
}

/** One change, as the summary lists it. */
export interface Edit {
  before: Place[];
  after: Place[];
}

export interface Marks {
  /** For each unit on each side, the stretches only that side has. */
  before: Span[][];
  after: Span[][];
  edits: Edit[];
}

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

/** Two edits in one paragraph are listed as one when fewer characters than this are between them. */
const NEAR = 40;

/** The edits inside a unit both sides have. */
function editsInside(diff: { before: Segment[]; after: Segment[] }, spans: [Span[], Span[]], units: [number, number]): Edit[] {
  const [left, right] = [diff.before, diff.after].map((segments) => segments.map((segment) => ({ ...segment })));
  const found: { from: [number, number]; to: [number, number] }[] = [];
  const at: [number, number] = [0, 0];
  while (left.length || right.length) {
    const from: [number, number] = [...at];
    while (left[0]?.changed) at[0] += left.shift()!.text.length;
    while (right[0]?.changed) at[1] += right.shift()!.text.length;
    if (at[0] > from[0] || at[1] > from[1]) {
      const last = found.at(-1);
      if (last && from[1] - last.to[1] < NEAR) last.to = [...at];
      else found.push({ from, to: [...at] });
    }
    // What both kept is the same text, but an edit on one side can cut it in two there.
    const same = Math.min(left[0]?.text.length ?? 0, right[0]?.text.length ?? 0);
    for (const [side, segments] of [left, right].entries()) {
      at[side] += same;
      if (!segments.length) continue;
      segments[0].text = segments[0].text.slice(same);
      if (!segments[0].text) segments.shift();
    }
  }
  return found
    .map(({ from, to }) => {
      const [before, after] = ([0, 1] as const).map((side) => [{ unit: units[side], spans: spans[side].filter(([start, end]) => start >= from[side] && end <= to[side]), at: from[side] }]);
      return { before, after };
    })
    .filter(({ before, after }) => before[0].spans.length + after[0].spans.length > 0);
}

/**
 * For each unit on each side, the stretches only that side has. A paired unit that shares
 * less than a third of its words with its partner counts as replaced, marked whole, since
 * a few kept words like "the" scattered through it would only make it harder to read.
 */
export function textChanges(before: string[], after: string[]): Marks {
  const result: Marks = { before: before.map((): Span[] => []), after: after.map((): Span[] => []), edits: [] };
  /** Where a unit the other side doesn't have would be: at the one that comes after it. */
  const beside = (units: string[], unit: number): Place[] => (units.length ? [{ unit: Math.min(unit, units.length - 1), spans: [], at: 0 }] : []);
  const listed = (unit: number, spans: Span[]): Place[] => [{ unit, spans, at: 0 }];
  const kept = common(before.map(squash), after.map(squash));
  let i = 0;
  let j = 0;
  for (const [untilA, untilB] of [...kept, [before.length, after.length] as [number, number]]) {
    const gone = before.slice(i, untilA);
    const added = after.slice(j, untilB);
    gone.forEach((text, index) => {
      const partner = added[index];
      const [a, b] = [i + index, j + index];
      if (partner === undefined) {
        result.before[a] = whole(text);
        result.edits.push({ before: listed(a, result.before[a]), after: beside(after, untilB) });
        return;
      }
      const diff = wordDiff(text, partner);
      const replaced = isRewritten(diff);
      result.before[a] = replaced ? whole(text) : spansOf(diff.before);
      result.after[b] = replaced ? whole(partner) : spansOf(diff.after);
      if (replaced) result.edits.push({ before: listed(a, result.before[a]), after: listed(b, result.after[b]) });
      else result.edits.push(...editsInside(diff, [result.before[a], result.after[b]], [a, b]));
    });
    added.slice(gone.length).forEach((text, index) => {
      const b = j + gone.length + index;
      result.after[b] = whole(text);
      result.edits.push({ before: beside(before, untilA), after: listed(b, result.after[b]) });
    });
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
 * can break inside a phrase, and a short line that's whole in both is shared too. Nothing
 * says which stretch became which, so each side's are edits of their own, neighboring lines
 * as one.
 */
export function phraseChanges(before: string[], after: string[]): Marks {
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
  const runs = (lines: Span[][]) => {
    const places: Place[][] = [];
    lines.forEach((marked, unit) => {
      if (!marked.length) return;
      const last = places.at(-1);
      const place = { unit, spans: marked, at: 0 };
      if (last?.at(-1)?.unit === unit - 1) last.push(place);
      else places.push([place]);
    });
    return places;
  };
  const [gone, added] = [spans(before, a, after), spans(after, b, before)];
  return { before: gone, after: added, edits: [...runs(gone).map((place) => ({ before: place, after: [] })), ...runs(added).map((place) => ({ before: [], after: place }))] };
}

/** How much of the unchanged text is quoted around a change, and how long a quote gets. */
const AROUND = 30;
const LONGEST = 160;

/** The words that changed with a few around them, for the summary. */
function quote(text: string, spans: Span[]): Segment[] {
  if (!spans.length) return [];
  const first = spans[0][0];
  const wanted = Math.max(0, first - AROUND);
  const space = wanted ? text.indexOf(' ', wanted) : -1;
  const from = space >= 0 && space < first ? space + 1 : wanted && first;
  let to = Math.min(text.length, spans.at(-1)![1] + AROUND, from + LONGEST);
  if (to < text.length && text.lastIndexOf(' ', to) > first) to = text.lastIndexOf(' ', to);

  const segments: Segment[] = [];
  const add = (start: number, end: number, changed: boolean) => {
    const words = text.slice(Math.max(start, from), Math.min(end, to)).replace(/\s+/g, ' ');
    if (words) segments.push({ text: words, changed });
  };
  if (from > 0) segments.push({ text: '…', changed: false });
  let at = from;
  for (const [start, end] of spans) {
    add(at, start, false);
    add(start, end, true);
    at = end;
  }
  add(at, to, false);
  if (to < text.length) segments.push({ text: '…', changed: false });
  return segments;
}

/** What one side of an edit says, or nothing when only the other side has words there. */
export function quoteOf(places: Place[], units: string[]): Segment[] {
  let text = '';
  const spans: Span[] = [];
  for (const place of places) {
    const start = text ? text.length + 1 : 0;
    text += `${text && ' '}${units[place.unit]}`;
    spans.push(...place.spans.map(([from, to]): Span => [start + from, start + to]));
  }
  return quote(text, spans);
}

/** A change in a text's diff: the row it starts at, and what it says on each side. */
export interface LineEdit {
  row: Row;
  before: Segment[];
  after: Segment[];
}

/** The changes of a line diff (diff.ts): an edited line each, and lines added or removed together as one. */
export function lineEdits(rows: Row[]): LineEdit[] {
  const edits: LineEdit[] = [];
  const textOf = (segments: Segment[]) => segments.map(({ text }) => text).join('');
  const quoteLines = (lines: { segments: Segment[] }[]) => {
    const text = lines.map(({ segments }) => textOf(segments)).join(' ');
    return quote(text, whole(text));
  };
  for (let index = 0; index < rows.length; ) {
    const removed: Extract<Row, { kind: 'removed' }>[] = [];
    const added: Extract<Row, { kind: 'added' }>[] = [];
    for (let row = rows[index]; row && row.kind !== 'same'; row = rows[++index]) {
      if (row.kind === 'removed') removed.push(row);
      else added.push(row);
    }
    if (!removed.length && !added.length) {
      index++;
      continue;
    }
    // Lines that were edited, each on its own, and between them the ones that came, went or were rewritten.
    let from = 0;
    const flush = (until: number) => {
      const [gone, fresh] = [removed.slice(from, until), added.slice(from, until)];
      if (gone.length || fresh.length) edits.push({ row: gone[0] ?? fresh[0], before: quoteLines(gone), after: quoteLines(fresh) });
      from = until + 1;
    };
    for (let line = 0; line < Math.min(removed.length, added.length); line++) {
      const [before, after] = [removed[line].segments, added[line].segments];
      if (!textOf(before).trim() || !textOf(after).trim() || isRewritten({ before, after })) continue;
      flush(line);
      edits.push({ row: removed[line], before: quote(textOf(before), spansOf(before)), after: quote(textOf(after), spansOf(after)) });
    }
    flush(Math.max(removed.length, added.length));
  }
  return edits;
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
