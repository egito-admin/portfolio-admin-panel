/**
 * What changed between two versions of a text file, the way a code editor's diff shows
 * it: lines removed, lines added, and the lines around them. A write-up paragraph is one
 * long line, so a line that was edited (rather than added or removed) also says which
 * words changed inside it.
 *
 * Both diffs are the longest common subsequence, of lines and then of words. The files
 * here are a few hundred lines at most, so the plain table method is fast enough and
 * easy to check.
 */

export type Segment = { text: string; changed: boolean };

export type Row =
  | { kind: 'same'; text: string; before: number; after: number }
  | { kind: 'removed'; segments: Segment[]; before: number }
  | { kind: 'added'; segments: Segment[]; after: number };

/** Which items of `a` and `b` the longest common subsequence keeps, as index pairs. */
export function common<T>(a: T[], b: T[]): [number, number][] {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Words, the spaces between them and punctuation, as separate pieces. */
const words = (line: string) => line.match(/\s+|\w+|[^\s\w]/g) ?? [];

/** The two sides of an edited line, each split into pieces that stayed and pieces that changed. */
export function wordDiff(before: string, after: string): { before: Segment[]; after: Segment[] } {
  const a = words(before);
  const b = words(after);
  const kept = common(a, b);
  const side = (pieces: string[], keptAt: Set<number>) => {
    const segments: Segment[] = [];
    pieces.forEach((text, index) => {
      const changed = !keptAt.has(index);
      const last = segments.at(-1);
      if (last && last.changed === changed) last.text += text;
      else segments.push({ text, changed });
    });
    return segments;
  };
  return { before: side(a, new Set(kept.map(([i]) => i))), after: side(b, new Set(kept.map(([, j]) => j))) };
}

/** Whether so few of the words were kept (under a third) that it's another text rather than an edited one. */
export function isRewritten({ before, after }: { before: Segment[]; after: Segment[] }): boolean {
  const share = (segments: Segment[]) => {
    const kept = segments.flatMap((segment) => segment.text.match(/\w+/g)?.map(() => !segment.changed) ?? []);
    return kept.length ? kept.filter(Boolean).length / kept.length : 1;
  };
  return Math.min(share(before), share(after)) < 1 / 3;
}

/** Every line of both versions, in order, marked as kept, removed or added. Numbers count from 1. */
export function lineDiff(beforeText: string, afterText: string): Row[] {
  const a = beforeText.split('\n');
  const b = afterText.split('\n');
  const rows: Row[] = [];
  let i = 0;
  let j = 0;

  /** The lines between two kept ones: removed and added, with edited pairs diffed by word. */
  const flush = (untilA: number, untilB: number) => {
    const removed = a.slice(i, untilA);
    const added = b.slice(j, untilB);
    const pairs = Math.min(removed.length, added.length);
    const split = removed.map((line, index) => (index < pairs ? wordDiff(line, added[index]) : null));
    removed.forEach((line, index) => rows.push({ kind: 'removed', segments: split[index]?.before ?? [{ text: line, changed: false }], before: i + index + 1 }));
    added.forEach((line, index) => rows.push({ kind: 'added', segments: split[index]?.after ?? [{ text: line, changed: false }], after: j + index + 1 }));
    i = untilA;
    j = untilB;
  };

  for (const [keptA, keptB] of common(a, b)) {
    flush(keptA, keptB);
    rows.push({ kind: 'same', text: a[keptA], before: keptA + 1, after: keptB + 1 });
    i = keptA + 1;
    j = keptB + 1;
  }
  flush(a.length, b.length);
  return rows;
}

/**
 * The edits that turn one text into another, each as small as its lines allow, so whatever
 * points at the text around them (cursors, comments) stays where it was.
 */
export function editsBetween(before: string, after: string): { from: number; to: number; insert: string }[] {
  // Each line with its own line break, so the pieces join back into the text.
  const a = before.split(/(?<=\n)/);
  const b = after.split(/(?<=\n)/);
  const edits: { from: number; to: number; insert: string }[] = [];
  let [i, j, at] = [0, 0, 0];
  for (const [keptA, keptB] of [...common(a, b), [a.length, b.length]] as [number, number][]) {
    const removed = a.slice(i, keptA).join('');
    const added = b.slice(j, keptB).join('');
    let start = 0;
    while (start < removed.length && removed[start] === added[start]) start++;
    // Two emoji can share their first half, and half a character isn't text.
    if (/[\ud800-\udbff]/.test(removed[start - 1] ?? '')) start--;
    let end = 0;
    while (end < Math.min(removed.length, added.length) - start && removed.at(-1 - end) === added.at(-1 - end)) end++;
    if (/[\udc00-\udfff]/.test(removed.at(-end) ?? '') && end > 0) end--;
    if (removed !== added) edits.push({ from: at + start, to: at + removed.length - end, insert: added.slice(start, added.length - end) });
    at += removed.length + (a[keptA]?.length ?? 0);
    i = keptA + 1;
    j = keptB + 1;
  }
  return edits;
}

export type Shown = Row | { kind: 'gap'; count: number; from: number };

/**
 * The rows worth showing: every change, with `context` kept lines around each, and the
 * long stretches of kept lines between them folded into one gap.
 */
export function withContext(rows: Row[], context = 3): Shown[] {
  const near = rows.map(() => false);
  rows.forEach((row, index) => {
    if (row.kind === 'same') return;
    for (let k = Math.max(0, index - context); k <= Math.min(rows.length - 1, index + context); k++) near[k] = true;
  });
  const shown: Shown[] = [];
  rows.forEach((row, index) => {
    if (near[index]) return shown.push(row);
    const last = shown.at(-1);
    if (last?.kind === 'gap') last.count++;
    else shown.push({ kind: 'gap', count: 1, from: index });
  });
  return shown;
}
