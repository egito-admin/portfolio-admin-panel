/**
 * The brackets of a Typst text: which call and which argument a place is in, and what is
 * text and what is code. Only as much of the language as the editor's help needs.
 */
export interface Frame {
  /** '#' is a statement in the text, like #let or #show, which ends with its line. */
  open: '(' | '[' | '{' | '#';
  /** Where it opens and closes. */
  at: number;
  end: number;
  /** The function these are the arguments of, like "project" for both parts of #project(…)[…]. */
  call: string | null;
  /** How many unnamed arguments the call already had, in the brackets before these. */
  before: number;
  /** Where each argument starts. */
  args: number[];
  parent: Frame | null;
}

export interface Syntax {
  frames: Frame[];
  strings: [number, number][];
  comments: [number, number][];
}

const CLOSES: Record<string, Frame['open']> = { ')': '(', ']': '[', '}': '{' };
const STATEMENT = /#(?:let|show|set|if|for|while|return|import|include|context)\b/y;
const NAME = /[a-zA-Z_][\w-]*(?:\.[a-zA-Z_][\w-]*)*$/;

/** What each unnamed or named argument of a frame is, in order. */
export const argumentsOf = (source: string, frame: Frame) =>
  frame.args
    .map((from, index) => {
      const to = (frame.args[index + 1] ?? frame.end + 1) - 1;
      const text = source.slice(from, to);
      return { from, to, text, name: frame.open === '(' ? (/^\s*([a-zA-Z_][\w-]*)\s*:/.exec(text)?.[1] ?? null) : null };
    })
    .filter(({ text }) => frame.open === '[' || text.trim() !== '');

export function syntaxOf(source: string): Syntax {
  const [frames, strings, comments]: [Frame[], Syntax['strings'], Syntax['comments']] = [[], [], []];
  let top: Frame | null = null;
  /** The brackets that just closed, which the next ones can belong with. */
  let last: Frame | null = null;
  const open = (bracket: Frame['open'], at: number, call: string | null = null, before = 0) => {
    top = { open: bracket, at, end: source.length, call, before, args: [at + 1], parent: top };
    frames.push(top);
  };
  const close = (at: number) => {
    top!.end = at;
    last = top;
    top = top!.parent;
  };
  /** Where something that starts at `from` ends, or the end of the text. */
  const past = (end: string, from: number) => {
    const found = source.indexOf(end, from);
    return found === -1 ? source.length : found + end.length;
  };

  for (let at = 0; at < source.length; at++) {
    const char = source[at]!;
    const now = top as Frame | null;
    const content = now === null || now.open === '[';
    if (char === '\\') at++;
    // Not the // of an address.
    else if (source.startsWith('/*', at) || (source.startsWith('//', at) && source[at - 1] !== ':')) {
      const end = source[at + 1] === '*' ? past('*/', at + 2) : Math.max(at, past('\n', at) - (source.indexOf('\n', at) === -1 ? 0 : 1));
      comments.push([at, end]);
      at = end - 1;
    } else if (char === '"' && !content) {
      const from = at;
      for (at++; at < source.length && source[at] !== '"'; at++) if (source[at] === '\\') at++;
      strings.push([from, at + 1]);
    } else if (char === '`' && content) {
      const ticks = /^`+/.exec(source.slice(at))![0];
      at = past(ticks.length === 2 ? '``' : ticks, ticks.length === 2 ? at : at + ticks.length) - 1;
    } else if (now?.open === '#' && (char === '\n' || char === ';')) close(at);
    else if (content && char === '#' && ((STATEMENT.lastIndex = at), STATEMENT.test(source))) {
      open('#', at);
      at = STATEMENT.lastIndex - 1;
    } else if (char === '(' || char === '[' || char === '{') {
      const previous = last as Frame | null;
      const joined = previous !== null && previous.end === at - 1 && previous.call !== null && char !== '{';
      const name = char === '{' ? null : (NAME.exec(source.slice(Math.max(0, at - 80), at))?.[0] ?? null);
      // In the text, only what comes after a # is code, and a lone parenthesis is only text.
      const called = name !== null && (!content || source[at - name.length - 1] === '#') ? name : null;
      if (joined) open(char, at, previous.call, previous.before + argumentsOf(source, previous).filter((item) => item.name === null).length);
      else if (char === '[' || !content || called || source[at - 1] === '#') open(char, at, called);
    } else if (char === ',' && now?.open === '(') now.args.push(at + 1);
    else if (CLOSES[char]) {
      let target = now;
      while (target?.open === '#') target = target.parent;
      if (target?.open === CLOSES[char]) while (top && last !== target) close(at);
    }
  }
  return { frames, strings, comments };
}

/** The innermost brackets around a place. */
export const frameAt = ({ frames }: Syntax, position: number): Frame | null => frames.findLast((frame) => frame.at < position && position <= frame.end) ?? null;

export const isContent = (frame: Frame | null) => frame === null || frame.open === '[';
export const isIn = (ranges: [number, number][], position: number) => ranges.find(([from, to]) => from <= position && position < to);

/** Which argument of its call a place is in: its name, or its number among the unnamed ones. */
export function argumentAt(source: string, frame: Frame, position: number): string | number | null {
  const all = argumentsOf(source, frame);
  const index = all.findLastIndex(({ from }) => from <= position);
  if (index === -1) return null;
  return all[index]!.name ?? frame.before + all.slice(0, index).filter(({ name }) => name === null).length;
}

/** Where the #let that starts at `from` ends. */
export const endOfStatement = (source: string, from: number) => from + (syntaxOf(source.slice(from)).frames[0]?.end ?? 0);
