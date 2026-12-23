/**
 * Fixes for the usual mistakes in a CV's text. Each one is only a guess from the error's
 * words, so it's tried with Typst first, and offered only when it takes the error away.
 */
import { callAt, type Named } from './language.ts';
import { FUNCTIONS } from './functions.ts';
import { placeBlock } from './source.ts';
import type { SourceProblem } from './typst.ts';

export interface Fix {
  label: string;
  from: number;
  to: number;
  insert: string;
}

export const applyFix = (text: string, { from, to, insert }: Fix) => text.slice(0, from) + insert + text.slice(to);

/** How many letters have to change to turn one word into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

const nearest = (word: string, names: string[]) =>
  [...new Set(names)]
    .map((name) => ({ name, far: distance(word.toLowerCase(), name.toLowerCase()) }))
    .filter(({ name, far }) => far > 0 && far <= Math.max(1, Math.floor(Math.min(word.length, name.length) / 3)))
    .sort((a, b) => a.far - b.far)
    .slice(0, 2)
    .map(({ name }) => name);

const CLOSES: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', '*': '*', _: '_', $: '$', '`': '`' };

/** What could fix a problem of this text, the likeliest first. `names` is what the CV and its layout define. */
export function guess(text: string, { line, column, message }: Pick<SourceProblem, 'line' | 'column' | 'message'>, names: Named[]): Fix[] {
  const lines = text.split('\n');
  const start = lines.slice(0, line - 1).reduce((sum, item) => sum + item.length + 1, 0);
  const at = start + column;
  const end = start + (lines[line - 1]?.length ?? 0);
  const char = text[at] ?? '';
  const escaped = (position: number): Fix => ({ label: `Show ${text[position]} as a plain character`, from: position, to: position, insert: '\\' });

  if (/^unclosed/.test(message)) {
    const close = CLOSES[char];
    if (!close) return [];
    const add = (position: number): Fix => ({ label: `Close it with ${close}`, from: position, to: position, insert: close });
    const rest = text.slice(at + 1, end);
    // Before the [content] of a call, or before what closes around it.
    const inside = rest.search(char === '(' ? /[[\]]/ : /[)\]]/);
    const atEnd = add(end - /\s*$/.exec(rest)![0].length);
    const early = inside === -1 ? [] : [add(at + 1 + inside)];
    const block = char === '[' || char === '{' ? [{ ...add(placeBlock(text, at + 1)), insert: `${close}\n` }] : [];
    if (/[$*_`]/.test(char)) return char === '$' ? [escaped(at)] : [atEnd, ...early, escaped(at)];
    return char === '[' ? [...block, atEnd] : [...early, atEnd, ...block];
  }
  if (/^unexpected closing/.test(message)) return [{ label: `Remove the extra ${char}`, from: at, to: at + 1, insert: '' }, ...(/[\])}]/.test(char) ? [escaped(at)] : [])];
  // The # of "C# and": what comes after it isn't code.
  if (/^expected expression/.test(message) && text[at - 1] === '#') return [escaped(at - 1)];
  if (/^label .* does not exist/.test(message)) return [at, at - 1].filter((position) => text[position] === '@').map(escaped);

  const option = /^unexpected argument: ([\w-]+)/.exec(message)?.[1];
  if (option) {
    const from = text.indexOf(option, at);
    const known = FUNCTIONS.find(({ name }) => name === callAt(text.slice(0, from)));
    return from === -1 || !known ? [] : nearest(option, known.options).map((name) => ({ label: `Change it to ${name}`, from, to: from + option.length, insert: name }));
  }
  const unknown = /^unknown variable: ([\w-]+)/.exec(message)?.[1];
  if (unknown) {
    const from = text.startsWith(unknown, at) ? at : text.indexOf(unknown, at);
    if (from === -1) return [];
    return [
      ...nearest(unknown, [...names, ...FUNCTIONS].map(({ name }) => name)).map((name) => ({ label: `Change it to ${name}`, from, to: from + unknown.length, insert: name })),
      ...(text[from - 1] === '#' ? [escaped(from - 1)] : []),
    ];
  }
  return [];
}

/**
 * True when a fix took the problem away: there are fewer errors than before, or the ones
 * left come further down, where they were hidden by this one.
 */
export function helped(problem: SourceProblem, before: SourceProblem[], after: SourceProblem[]): boolean {
  const errors = (problems: SourceProblem[]) => problems.filter((item) => item.severity === 'error' && item.file === problem.file);
  return errors(after).length < errors(before).length || errors(after).every((item) => item.line > problem.line);
}
