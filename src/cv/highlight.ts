/**
 * Typst's colors in the code editor. A CV is text with code in it, so it keeps track of which
 * of the two it's in: "set" is a keyword in one and a word in the other.
 */
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { FUNCTIONS } from './functions.ts';

interface Reading {
  /** The open brackets. '#' is a statement like #let, which is code until its line ends. */
  open: ('(' | '[' | '{' | '#')[];
  comment: boolean;
  /** The backticks that end the raw text it's in. */
  raw: string | null;
  strong: boolean;
  emph: boolean;
  heading: boolean;
  math: boolean;
  /** Right after a function's name or its arguments, where a bracket belongs to it. */
  called: boolean;
  /** Right after set or show, where the name of what's styled comes. */
  styled: boolean;
}

const STATEMENTS = /^#(let|set|show|import|include|if|for|while|return|context|else|break|continue)\b/;
const KEYWORDS = /^(let|set|show|import|include|if|else|for|in|while|return|break|continue|context|and|or|not|as)\b(?!-|:)/;
const VALUES = /^(none|auto|true|false)\b(?!-|:)/;
const NAME = /^[a-zA-Z_][\w-]*/;
const CLOSES: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
const TYPSTS = new Set(FUNCTIONS.map(({ name }) => name));

const isText = (state: Reading) => state.open.length === 0 || state.open.at(-1) === '[';
const functionTag = (name: string) => (TYPSTS.has(name) ? 'variableName.function.standard' : 'variableName.function');

export const typst = StreamLanguage.define<Reading>({
  name: 'typst',
  startState: () => ({ open: [], comment: false, raw: null, strong: false, emph: false, heading: false, math: false, called: false, styled: false }),
  copyState: (state) => ({ ...state, open: [...state.open] }),
  blankLine(state) {
    while (state.open.at(-1) === '#') state.open.pop();
    state.strong = state.emph = state.heading = state.called = false;
  },
  token(stream, state) {
    if (stream.sol()) {
      while (state.open.at(-1) === '#') state.open.pop();
      state.heading = state.called = state.styled = false;
    }
    if (state.comment || stream.match('/*')) {
      state.comment = !stream.match(/^.*?\*\//);
      if (state.comment) stream.skipToEnd();
      return 'comment';
    }
    if (state.raw !== null) {
      const end = stream.string.indexOf(state.raw, stream.pos);
      if (end === -1) stream.skipToEnd();
      else {
        stream.pos = end + state.raw.length;
        state.raw = null;
      }
      return 'monospace';
    }
    // Not the // of an address.
    if (stream.string.startsWith('//', stream.pos) && stream.string[stream.pos - 1] !== ':') {
      stream.skipToEnd();
      return 'comment';
    }
    const called = state.called;
    state.called = false;
    return isText(state) ? text(stream, state, called) : code(stream, state);
  },
  languageData: { commentTokens: { line: '//' }, closeBrackets: { brackets: ['(', '[', '{', '"'] } },
});

type Stream = Parameters<NonNullable<Parameters<typeof StreamLanguage.define>[0]['token']>>[0];

function closing(char: string, state: Reading): boolean {
  let at = state.open.length - 1;
  while (state.open[at] === '#') at--;
  if (at < 0 || state.open[at] !== CLOSES[char]) return false;
  state.open.length = at;
  state.called = true;
  return true;
}

function text(stream: Stream, state: Reading, called: boolean): string | null {
  const words = [state.heading && 'heading', state.strong && 'strong', state.emph && 'emphasis'].filter(Boolean).join(' ') || null;
  if (state.math) {
    if (stream.match('$')) state.math = false;
    else if (!stream.match(/^\\./)) stream.match(/^[^$\\]+/) || stream.next();
    return 'string.special';
  }
  if (stream.string.slice(0, stream.pos).trim() === '') {
    if (stream.eatSpace()) return null;
    if (stream.match(/^=+(?=\s)/)) {
      state.heading = true;
      return 'heading meta';
    }
    if (stream.match(/^([-+]|\d+\.|\/)(?=\s)/)) return 'list';
  }
  const statement = stream.match(STATEMENTS) as RegExpMatchArray | null;
  if (statement) {
    state.open.push('#');
    state.styled = /set|show/.test(statement[1]!);
    return 'keyword';
  }
  const name = stream.match(/^#([a-zA-Z_][\w-]*(?:\.[a-zA-Z_][\w-]*)*)/) as RegExpMatchArray | null;
  if (name) {
    state.called = true;
    if (/^(none|auto|true|false)$/.test(name[1]!)) return 'atom';
    return /[([]/.test(stream.peek() ?? '') || TYPSTS.has(name[1]!) ? functionTag(name[1]!) : 'variableName';
  }
  if (stream.match(/^#(?=[([{])/)) {
    state.called = true;
    return 'keyword';
  }
  const char = stream.peek()!;
  if (char === '[' || ((char === '(' || char === '{') && called)) {
    stream.next();
    state.open.push(char);
    return 'bracket';
  }
  if (char === ']' && closing(char, state)) {
    stream.next();
    return 'bracket';
  }
  if (stream.match(/^\\(u\{[^}]*\}|.)/) || stream.match(/^\\$/) || stream.match(/^~/)) return 'escape';
  const ticks = stream.match(/^`+/) as RegExpMatchArray | null;
  if (ticks) {
    if (ticks[0].length !== 2) state.raw = ticks[0];
    return 'monospace';
  }
  if (stream.match('$')) {
    state.math = true;
    return 'string.special';
  }
  if (stream.match(/^https?:\/\/[^\s\])]+/)) return 'url';
  if (stream.match(/^<[a-zA-Z_][\w:.-]*>/) || stream.match(/^@[a-zA-Z_][\w:.-]*/)) return 'labelName';
  const before = stream.string[stream.pos - 1] ?? ' ';
  // An asterisk or an underscore inside a word is only a character.
  if ((char === '*' || char === '_') && !(/\w/.test(before) && /\w/.test(stream.string[stream.pos + 1] ?? ' '))) {
    stream.next();
    if (char === '*') state.strong = !state.strong;
    else state.emph = !state.emph;
    return char === '*' ? 'strong meta' : 'emphasis meta';
  }
  stream.next();
  stream.eatWhile(/[^#[\](){}\\`$*_<@~/h]/);
  return words;
}

function code(stream: Stream, state: Reading): string | null {
  if (stream.eatSpace()) return null;
  const styled = state.styled;
  state.styled = false;
  if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return 'string';
  if (stream.match(/^\d+(\.\d+)?(pt|mm|cm|in|em|fr|deg|rad|%)?/)) return 'number';
  if (stream.match(VALUES)) return 'atom';
  const keyword = stream.match(KEYWORDS) as RegExpMatchArray | null;
  if (keyword) {
    state.styled = /^(set|show)$/.test(keyword[0]);
    return 'keyword';
  }
  const name = stream.match(NAME) as RegExpMatchArray | null;
  if (name) {
    const method = stream.string[stream.pos - name[0].length - 1] === '.';
    if (/[([]/.test(stream.peek() ?? '') || (!method && stream.match(/^\.with\b/, false))) return functionTag(name[0]);
    if (styled) return functionTag(name[0]);
    if (stream.match(/^\s*:/, false)) return 'propertyName';
    return method ? 'propertyName' : 'variableName';
  }
  const char = stream.next()!;
  if (/[([{]/.test(char)) {
    state.open.push(char as '(');
    return 'bracket';
  }
  if (CLOSES[char]) return closing(char, state) ? 'bracket' : null;
  if (char === '$') {
    stream.match(/^[^$]*\$?/);
    return 'string.special';
  }
  if (char === '.' && !stream.match('.')) return 'punctuation';
  if (/[=<>+\-*/!.]/.test(char)) {
    stream.eatWhile(/[=<>.]/);
    return 'operator';
  }
  return 'punctuation';
}

/** Code stands out in color, and the CV's own words stay plain. What the CV or its layout defines is blue, and what Typst has is teal. */
export const typstColors = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.heading, color: '#ffd68a', fontWeight: '700' },
    { tag: tags.meta, color: '#8b93a5' },
    { tag: tags.strong, color: '#ffffff', fontWeight: '700' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.list, color: '#ffd68a', fontWeight: '700' },
    { tag: tags.keyword, color: '#d19bff' },
    { tag: tags.function(tags.variableName), color: '#7db3ff', fontWeight: '600' },
    { tag: tags.standard(tags.function(tags.variableName)), color: '#59d0c5', fontWeight: '400' },
    { tag: tags.variableName, color: '#b9cdf5' },
    { tag: tags.propertyName, color: '#e3b991' },
    { tag: tags.string, color: '#9fd18b' },
    { tag: tags.special(tags.string), color: '#c8d98a' },
    { tag: tags.number, color: '#f7a072' },
    { tag: tags.atom, color: '#ff8fa3' },
    { tag: tags.operator, color: '#c3a8e8' },
    { tag: [tags.bracket, tags.punctuation], color: '#8b93a5' },
    { tag: tags.escape, color: '#ff8fa3' },
    { tag: tags.url, color: '#6fb8e0', textDecoration: 'underline' },
    { tag: tags.labelName, color: '#ff8fa3' },
    { tag: tags.monospace, color: '#c8d98a' },
    { tag: tags.comment, color: '#808a80', fontStyle: 'italic' },
  ]),
);
