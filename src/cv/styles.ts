/**
 * Where the look of a piece of a CV comes from: the set and show rules that reach it, found
 * by following it out through every function it's inside of, up to the layout's cv(). It
 * reads the code without running it, so a rule behind an if counts too.
 */
import { definitionOf } from './functions.ts';
import { argumentAt, argumentsOf, frameAt, isContent, isIn, syntaxOf, type Frame, type Syntax } from './syntax.ts';

export interface Style {
  /** What it changes, like "heading", or "text" for a function the words go through. */
  element: string;
  code: string;
  /** Which text it's in, and where. */
  doc: 'here' | 'layout';
  from: number;
  to: number;
  /** The function it's inside of, or null outside of any. */
  within: string | null;
  /** The rule's own name inside that function, like "show-heading", or null for the whole function. */
  rule: string | null;
  /** What the names it uses stand for, like "small = 9.96pt". */
  values: string[];
}

export interface Styles {
  /** The piece these are about. */
  from: number;
  to: number;
  /** What it is, the most specific first. */
  elements: string[];
  styles: Style[];
}

interface Rule {
  kind: 'set' | 'show';
  /** Null for a rule about everything that follows, like #show: cv. */
  target: string | null;
  /** The function everything goes through, for such a rule. */
  through: string | null;
  /** The only level of heading it's for. */
  level: number | null;
  from: number;
  to: number;
}

/** What changes the letters themselves, so a function that uses one shapes the words that go through it. */
const LETTERS = new Set(['text', 'strong', 'emph', 'link', 'underline', 'overline', 'strike', 'highlight', 'smallcaps', 'super', 'sub', 'upper', 'lower']);
/** A longer function is shown only by the line the words are in. */
const SHORT = 8;

function readRule(code: string, from: number, to: number): Rule {
  const kind = /^#?(set|show)\b/.exec(code)![1] as Rule['kind'];
  const head = code.replace(/^#?(set|show)\s*/, '');
  const everything = kind === 'show' && head.startsWith(':');
  return {
    kind,
    target: everything ? null : (/^[a-zA-Z][\w-]*/.exec(head)?.[0] ?? ''),
    through: everything ? (/^:\s*([a-zA-Z][\w-]*)/.exec(head)?.[1] ?? null) : null,
    level: Number(/^heading\.where\(\s*level:\s*(\d)/.exec(head)?.[1]) || null,
    from,
    to,
  };
}

/** The rules written directly inside these brackets, or outside of all of them. */
function rulesOf(source: string, syntax: Syntax, frame: Frame | null): Rule[] {
  if (isContent(frame)) {
    return syntax.frames
      .filter((item) => item.open === '#' && item.parent === frame && /^#(set|show)\b/.test(source.slice(item.at, item.at + 6)))
      .map((item) => readRule(source.slice(item.at, item.end), item.at, item.end));
  }
  if (frame!.open !== '{') return [];
  return [...source.slice(frame!.at + 1, frame!.end).matchAll(/(?<=^|[\n;])[^\S\n]*(?=(?:set|show)\b)/g)].flatMap((match) => {
    const from = frame!.at + 1 + match.index + match[0].length;
    if (frameAt(syntax, from) !== frame || isIn(syntax.comments, from)) return [];
    let to = from;
    while (to < frame!.end && !(/[\n;]/.test(source[to]!) && frameAt(syntax, to) === frame)) to++;
    return [readRule(source.slice(from, to), from, to)];
  });
}

/** What a function takes, in order. */
function parametersOf(code: string): { name: string; named: boolean }[] {
  const frame = syntaxOf(code).frames.find((item) => item.open === '(');
  if (!frame || !/^#let [\w-]+$/.test(code.slice(0, frame.at))) return [];
  return argumentsOf(code, frame).map(({ name, text }) => ({ name: name ?? text.trim().replace(/^\.\./, ''), named: name !== null }));
}

/** Where a function first uses something it takes. */
function useOf(code: string, syntax: Syntax, parameter: string): number | null {
  const head = syntax.frames.find((item) => item.open === '(')!;
  for (const match of code.matchAll(new RegExp(`(?<![\\w.-])${parameter}(?![\\w-]|\\s*:)`, 'g'))) {
    const at = match.index;
    if (at <= head.end || isIn(syntax.strings, at) || isIn(syntax.comments, at)) continue;
    if (!isContent(frameAt(syntax, at)) || code[at - 1] === '#') return at;
  }
  return null;
}

/** The *bold* or _italics_ around a place in its line. */
function marksAt(source: string, position: number): string[] {
  const start = source.lastIndexOf('\n', position - 1) + 1;
  const line = source.slice(start, (source.indexOf('\n', position) + 1 || source.length + 1) - 1);
  const inside = (pattern: RegExp) => [...line.matchAll(pattern)].some((match) => match.index <= position - start && position - start < match.index + match[0].length);
  return [
    ...(inside(/(?<![\\\w])\*[^*]+\*(?!\w)/g) ? ['strong'] : []),
    ...(inside(/(?<![\\\w])_[^_]+_(?!\w)/g) ? ['emph'] : []),
    ...(inside(/\bhttps?:\/\/[^\s\])]+/g) ? ['link'] : []),
  ];
}

/** Without the indentation it has where it's written. */
function flush(source: string, from: number, to: number): string {
  const lines = source.slice(from, to).trimEnd().split('\n');
  const indent = Math.min(...lines.slice(1).filter((line) => line.trim()).map((line) => /^\s*/.exec(line)![0].length));
  return [lines[0], ...lines.slice(1).map((line) => line.slice(indent))].join('\n').replace(/^#(?=set|show)/, '');
}

const LINES: [RegExp, string][] = [
  [/^\s*=+\s/, 'heading'],
  [/^\s*-\s/, 'list'],
  [/^\s*(\+|\d+\.)\s/, 'enum'],
  [/^\s*\/\s.*:/, 'terms'],
];

/** The kind of line a place is in: a heading, an item of a list (also in its second line), or none. */
function lineKind(source: string, position: number): { kind: string; level: number } | null {
  let end = (source.indexOf('\n', position) + 1 || source.length + 1) - 1;
  let deepest = Infinity;
  while (end > 0) {
    const start = source.lastIndexOf('\n', end - 1) + 1;
    const line = source.slice(start, end);
    const indent = /^\s*/.exec(line)![0].length;
    const found = indent < deepest ? LINES.find(([pattern]) => pattern.test(line)) : undefined;
    if (found) return found[1] === 'heading' && deepest !== Infinity ? null : { kind: found[1], level: /^\s*(=*)/.exec(line)![1]!.length };
    if (!line.trim() || indent === 0) return null;
    deepest = Math.min(deepest, indent);
    end = start - 1;
  }
  return null;
}

/**
 * Where the look of what's at a place comes from. `layout` is null for a layout itself, whose
 * content is taken as what goes through its cv(). With `name`, it's about that function of
 * Typst's instead of the words.
 */
export function stylesAt(text: string, position: number, layout: string | null, name?: string): Styles | null {
  const syntax = syntaxOf(text);
  if (isIn(syntax.comments, position)) return null;
  const frame = frameAt(syntax, position);
  const lineStart = text.lastIndexOf('\n', position - 1) + 1;
  const lineEnd = (text.indexOf('\n', position) + 1 || text.length + 1) - 1;

  let [from, to] = [lineStart + /^\s*/.exec(text.slice(lineStart, lineEnd))![0].length, lineEnd];
  let elements: string[];
  let level: number | null = null;
  /** Whether it's an argument, whose look is up to the function that takes it. */
  let argument = false;
  if (name) elements = [name];
  else if (isContent(frame)) {
    if (/^[\s\])}]*$/.test(text.slice(from, to))) return null;
    const line = lineKind(text, position);
    level = line?.kind === 'heading' ? line.level : null;
    elements = [...marksAt(text, position), ...(line ? [line.kind] : []), 'text', ...(line?.kind === 'heading' ? [] : ['par'])];
  } else if (frame!.open === '(' && frame!.call) {
    const own = argumentsOf(text, frame!).find((item) => item.from <= position && position <= item.to);
    if (!own?.text.trim()) return null;
    from = own.from + /^\s*/.exec(own.text)![0].length;
    to = own.to - /\s*$/.exec(own.text)![0].length;
    argument = true;
    elements = ['text'];
  } else return null;

  const wanted = new Set(elements);
  const styles: Style[] = [];
  const define = (doc: Style['doc'], called: string) => {
    const here = definitionOf(doc === 'here' ? text : layout!, called);
    if (here) return { ...here, doc };
    const there = doc === 'here' && layout !== null ? definitionOf(layout, called) : null;
    return there && { ...there, doc: 'layout' as const };
  };
  const valuesIn = (doc: Style['doc'], code: string) =>
    [...new Set(code.match(/(?<![\w."-])[a-zA-Z][\w-]*(?![\w-]|\s*[:(])/g))].flatMap((word) => {
      const value = /^#let ([\w-]+) = ([^\n]+)$/.exec(define(doc, word)?.code ?? '');
      return value ? [`${value[1]} = ${value[2]!.trim()}`] : [];
    });

  /** Goes from a place out to the edge of its code. True when something on the way changes its letters. */
  const outward = (doc: Style['doc'], code: string, offset: number, within: string | null, at: number, depth: number): boolean => {
    const read = syntaxOf(code);
    let shaped = false;
    for (let around = frameAt(read, at); ; around = around.parent) {
      for (const rule of rulesOf(code, read, around).filter((item) => item.to <= at).reverse()) {
        if (rule.target === null) {
          if (rule.through) enter(doc, rule.through, null, false, depth);
        } else if (wanted.has(rule.target) && (rule.level === null || level === null || rule.level === level)) {
          const written = flush(code, rule.from, rule.to);
          styles.push({ element: rule.target, code: written, doc, from: offset + rule.from, to: offset + rule.to, within, rule: `${rule.kind}-${rule.target}`, values: valuesIn(doc, written) });
        }
      }
      if (!around) return shaped;
      // From here on it's part of a bigger text, and no longer one function's argument.
      if (around.open === '[') argument = false;
      if (around.call) {
        const called = around.call.replace(/\.with$/, '');
        if (define(doc, called)) shaped = enter(doc, called, argumentAt(code, around, at), around.open === '(', depth) || shaped;
        else if (LETTERS.has(called)) {
          shaped = true;
          if (!name) wanted.add(called);
        }
      }
    }
  };

  /** Goes on inside a function, from where it uses this argument. Null is the last one, what a #show: gives it. */
  const enter = (doc: Style['doc'], called: string, given: string | number | null, direct: boolean, depth: number): boolean => {
    const found = define(doc, called);
    const start = found ? found.from - '#let '.length : 0;
    // A function that calls itself would never end.
    if (!found || depth > 12) return false;
    const takes = parametersOf(found.code);
    const parameter = typeof given === 'string' ? given : given === null ? takes.at(-1)?.name : takes.filter(({ named }) => !named)[given]?.name;
    const read = syntaxOf(found.code);
    const at = parameter && takes.some((item) => item.name === parameter) ? useOf(found.code, read, parameter) : null;
    if (at === null) return false;
    const place = styles.length;
    const told = argument && direct;
    const marks = isContent(frameAt(read, at)) ? marksAt(found.code, at) : [];
    if (!name) for (const mark of marks) wanted.add(mark);
    const shaped = outward(found.doc, found.code, start, called, at, depth + 1) || marks.length > 0;
    if (!name && (shaped || told)) {
      const long = found.code.split('\n').length > SHORT;
      const first = long ? found.code.lastIndexOf('\n', at) + 1 : 0;
      const last = long ? (found.code.indexOf('\n', at) + 1 || found.code.length + 1) - 1 : found.code.length;
      const lead = long ? /^\s*/.exec(found.code.slice(first, last))![0].length : 0;
      const shown = found.code.slice(first + lead, last);
      styles.splice(place, 0, { element: 'text', code: shown, doc: found.doc, from: start + first + lead, to: start + last, within: called, rule: null, values: valuesIn(found.doc, shown) });
    }
    return shaped;
  };

  outward('here', text, 0, null, position, 0);
  if (layout === null) {
    const inside = [...text.slice(0, position).matchAll(/^#let ([\w-]+)/gm)].at(-1);
    const isInside = inside && syntax.frames.some((item) => item.at === inside.index && position <= item.end);
    if (!(isInside && inside[1] === 'cv')) enter('here', 'cv', null, false, 0);
  }

  // A function that several steps go through is only told once.
  const once = styles.filter((style, index) => styles.findIndex((other) => other.doc === style.doc && other.from === style.from && other.element === style.element) === index);
  const order = [...elements, ...[...wanted].filter((item) => !elements.includes(item))];
  return { from, to, elements, styles: once.sort((a, b) => order.indexOf(a.element) - order.indexOf(b.element)) };
}

/** Where a name is defined, or one of the rules inside of it, like "cv/show-heading". */
export function placeOf(source: string, at: string): { from: number; to: number } | null {
  const [name, rule] = at.split('/');
  const found = definitionOf(source, name!);
  if (!found || !rule) return found && { from: found.from, to: found.to };
  const start = found.from - '#let '.length;
  const read = syntaxOf(found.code);
  const match = [null, ...read.frames].flatMap((frame) => rulesOf(found.code, read, frame)).find((item) => `${item.kind}-${item.target}` === rule);
  return match ? { from: start + match.from, to: start + match.to } : { from: found.from, to: found.to };
}
