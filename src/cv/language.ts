/** Typst in the code editor: the colors, the autocomplete, and what each function does. */
import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { StreamLanguage } from '@codemirror/language';
import { hoverTooltip } from '@codemirror/view';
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

/** What the function under the pointer does. */
const help = hoverTooltip((view, position) => {
  const word = view.state.wordAt(position);
  if (!word) return null;
  // A dash is part of a Typst name.
  const line = view.state.doc.lineAt(position);
  const before = /[\w-]*$/.exec(line.text.slice(0, position - line.from))![0];
  const after = /^[\w-]*/.exec(line.text.slice(position - line.from))![0];
  const name = before + after;
  const from = position - before.length;
  const known = FUNCTIONS.find((item) => item.name === name);
  const isCode = view.state.sliceDoc(from - 1, from) === '#' || view.state.sliceDoc(from + name.length, from + name.length + 1) === '(';
  if (!known || !isCode) return null;
  return {
    pos: from,
    end: from + name.length,
    above: true,
    create: () => {
      const dom = document.createElement('div');
      dom.className = 'cv-help';
      dom.append(Object.assign(document.createElement('p'), { textContent: known.help }));
      if (known.options.length) dom.append(Object.assign(document.createElement('small'), { textContent: `Options: ${known.options.join(', ')}` }));
      return { dom };
    },
  };
});

/** `names` is read each time the list opens, since a layout can change while a CV is open. */
export const typstEditing = (names: () => Named[]) => [typst, autocompletion({ override: [complete(names)], icons: false }), help];
