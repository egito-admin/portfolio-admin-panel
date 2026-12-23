/** Typst in the code editor: the colors, the autocomplete, and what each function does. */
import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { highlightingFor, StreamLanguage } from '@codemirror/language';
import { hoverTooltip, type EditorView } from '@codemirror/view';
import { highlightCode } from '@lezer/highlight';
import { definitions, FUNCTIONS, KEYWORDS } from './functions.ts';
import { BLOCKS } from './source.ts';

const typst = StreamLanguage.define<{ comment: boolean }>({
  name: 'typst',
  startState: () => ({ comment: false }),
  token(stream, state) {
    if (state.comment || stream.match('/*')) {
      state.comment = !stream.match(/^.*?\*\//);
      if (state.comment) stream.skipToEnd();
      return 'comment';
    }
    // Not the // of an address.
    if (stream.match('//') && stream.string[stream.start - 1] !== ':') {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.sol() && stream.match(/^=+ .*/)) return 'heading';
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return 'string';
    if (stream.match(/^#(let|show|set|import|include|if|else|for|while|return|context)\b/)) return 'keyword';
    if (stream.match(/^#[a-zA-Z][\w-]*/)) return 'tagName';
    if (stream.match(/^\\./)) return null;
    if (stream.match(/^\*[^*\n]+\*/)) return 'strong';
    if (stream.sol() && stream.match(/^\s*- /)) return 'processingInstruction';
    if (stream.match(/^[\w-]+(?=:)/)) return 'attributeName';
    stream.next();
    stream.eatWhile(/[\w]/);
    return null;
  },
  languageData: { commentTokens: { line: '//' }, closeBrackets: { brackets: ['(', '[', '{', '"'] } },
});

/** A name the CV or its layout defines, with what it takes. */
export type Named = ReturnType<typeof definitions>[number];

/** The call a position is inside of: its name, or null outside of any, or inside its [content]. */
export function callAt(text: string): string | null {
  let depth = 0;
  for (let at = text.length - 1; at >= 0; at--) {
    const char = text[at]!;
    if (char === '"') {
      // Past the whole string, whatever is in it.
      at = text.lastIndexOf('"', at - 1);
      if (at === -1) return null;
    } else if (/[)\]}]/.test(char)) depth++;
    else if (/[([{]/.test(char)) {
      if (depth > 0) depth--;
      else return char === '(' ? (/([a-zA-Z][\w.-]*)$/.exec(text.slice(0, at))?.[1] ?? '') : null;
    }
  }
  return null;
}

const call = (name: string, takes: string[]) => `${name}(${takes.length ? takes.map((take) => `\${${take}}`).join(', ') : '${}'})`;

/** What can come after a #, or inside a call where code doesn't need one. `names` is what the CV and its layout define. */
function functions(names: Named[], sign: '#' | ''): Completion[] {
  const own = BLOCKS.filter((block) => names.some(({ name }) => name === block.name) || block.name === 'link' || block.name === 'box');
  const taken = new Set<string>(own.map((block) => block.name));
  const others = names.filter(({ name }) => !taken.has(name));
  for (const { name } of others) taken.add(name);
  return [
    ...(sign ? own.map((block) => snippetCompletion(block.code, { label: `#${block.name}`, detail: block.help, type: 'function', boost: 2 })) : []),
    ...others.map(({ name, takes }) => snippetCompletion(sign + (takes.length ? call(name, takes) : name), { label: sign + name, detail: "The CV's own", type: 'function', boost: 1 })),
    ...FUNCTIONS.filter(({ name }) => !taken.has(name) || !sign).map(({ name, help }) => snippetCompletion(sign + (name === 'context' ? 'context ' : call(name, [])), { label: sign + name, detail: help, type: 'function' })),
    ...(sign ? KEYWORDS.map(({ name, help, code }) => snippetCompletion(`#${code}`, { label: `#${name}`, detail: help, type: 'keyword' })) : []),
  ];
}

const complete = (names: () => Named[]) => (context: CompletionContext): CompletionResult | null => {
  const word = context.matchBefore(/#[\w-]*/);
  if (word) return { from: word.from, options: functions(names(), '#'), validFor: /^#[\w-]*$/ };
  const inside = callAt(context.state.sliceDoc(0, context.pos));
  if (inside === null) return context.explicit ? { from: context.pos, options: functions(names(), '#') } : null;
  const start = context.matchBefore(/[a-zA-Z][\w-]*/);
  if (!start && !context.explicit) return null;
  const from = start?.from ?? context.pos;
  // After "fill:" comes a value, not another option.
  const value = /:\s*$/.test(context.state.sliceDoc(Math.max(0, from - 20), from));
  const options = value ? [] : (FUNCTIONS.find(({ name }) => name === inside)?.options ?? []);
  return {
    from,
    options: [...options.map((name): Completion => ({ label: `${name}:`, apply: `${name}: `, detail: `An option of ${inside}`, type: 'property', boost: 3 })), ...functions(names(), '')],
    validFor: /^[\w-]*$/,
  };
};

/** The code that defines a name of the CV or its layout. */
export interface Definition {
  code: string;
  /** Where it's defined, like "Defined in the layout One page". */
  where: string;
  /** What the button that goes there says. */
  goLabel: string;
  go: () => void;
}

/** Whether the name at a place in a line is code, and not a word of the text or of a "string". */
function isCode(text: string, from: number, to: number, before: string): boolean {
  if ((before.slice(before.lastIndexOf('\n') + 1).match(/(?<!\\)"/g)?.length ?? 0) % 2) return false;
  if (text[from - 1] === '#' || text[to] === '(') return true;
  // An option's name, like the "size" of size: 11pt, isn't the function with that name.
  if (text[to] === ':') return false;
  return /^\.with\b/.test(text.slice(to)) || /^\s*#(let|show|set|if|for|context)\b[^[\]]*$/.test(text.slice(0, from)) || callAt(before) !== null;
}

/** Code with the editor's own colors. */
function colored(view: EditorView, code: string): HTMLElement {
  const pre = document.createElement('pre');
  highlightCode(
    code,
    typst.parser.parse(code),
    { style: (tags) => highlightingFor(view.state, tags) },
    (text, classes) => pre.append(classes ? Object.assign(document.createElement('span'), { className: classes, textContent: text }) : text),
    () => pre.append('\n'),
  );
  return pre;
}

/** What the name under the pointer does: the code that defines it, or what Typst's own function is for. */
const help = (define: (name: string) => Definition | null) =>
  hoverTooltip((view, position) => {
    const line = view.state.doc.lineAt(position);
    // A dash is part of a Typst name.
    const before = /[\w-]*$/.exec(line.text.slice(0, position - line.from))![0];
    const after = /^[\w-]*/.exec(line.text.slice(position - line.from))![0];
    const name = before + after;
    const from = position - before.length;
    if (!name || !isCode(line.text, from - line.from, from - line.from + name.length, view.state.sliceDoc(0, from))) return null;
    const own = define(name);
    const known = FUNCTIONS.find((item) => item.name === name);
    if (!own && !known) return null;
    return {
      pos: from,
      end: from + name.length,
      above: true,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cv-help';
        if (own) {
          const head = dom.appendChild(document.createElement('header'));
          head.append(Object.assign(document.createElement('small'), { textContent: own.where }));
          const go = head.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: own.goLabel }));
          go.addEventListener('click', own.go);
          dom.append(colored(view, own.code));
        } else {
          dom.append(Object.assign(document.createElement('p'), { textContent: known!.help }));
          if (known!.options.length) dom.append(Object.assign(document.createElement('small'), { textContent: `Options: ${known!.options.join(', ')}` }));
        }
        return { dom };
      },
    };
  });

/** Both are asked each time, since a layout can change while a CV is open. */
export const typstEditing = (names: () => Named[], define: (name: string) => Definition | null) => [typst, autocompletion({ override: [complete(names)], icons: false }), help(define)];
