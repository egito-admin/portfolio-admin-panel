/** Typst in the code editor: the autocomplete, what each function does, and where a style comes from. */
import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { highlightingFor } from '@codemirror/language';
import { hoverTooltip, type EditorView } from '@codemirror/view';
import { highlightCode } from '@lezer/highlight';
import { definitions, FUNCTIONS, KEYWORDS } from './functions.ts';
import { typst, typstColors } from './highlight.ts';
import { BLOCKS } from './source.ts';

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

const complete = (named: () => Named[]) => (context: CompletionContext): CompletionResult | null => {
  const word = context.matchBefore(/#[\w-]*/);
  if (word) return { from: word.from, options: functions(named(), '#'), validFor: /^#[\w-]*$/ };
  const inside = callAt(context.state.sliceDoc(0, context.pos));
  if (inside === null) return context.explicit ? { from: context.pos, options: functions(named(), '#') } : null;
  const start = context.matchBefore(/[a-zA-Z][\w-]*/);
  if (!start && !context.explicit) return null;
  const from = start?.from ?? context.pos;
  // After "fill:" comes a value, not another option.
  const value = /:\s*$/.test(context.state.sliceDoc(Math.max(0, from - 20), from));
  const options = value ? [] : (FUNCTIONS.find(({ name }) => name === inside)?.options ?? []);
  return {
    from,
    options: [...options.map((name): Completion => ({ label: `${name}:`, apply: `${name}: `, detail: `An option of ${inside}`, type: 'property', boost: 3 })), ...functions(named(), '')],
    validFor: /^[\w-]*$/,
  };
};

/** A piece of code that explains something, and a way to go to it. */
export interface Snippet {
  code: string;
  /** Where it is, like "project, in the layout One page". */
  where: string;
  /** What the button that goes there says. */
  goLabel: string;
  go: () => void;
  /** What the names in it stand for, like "small = 9.96pt". */
  values?: string[];
}

/** What the editor can tell about the text. */
export interface Explain {
  /** The code that defines a name. */
  define: (name: string) => Snippet | null;
  /** What gives the piece at a place its look, by what it changes. With `name`, what changes that function of Typst's. */
  styles: (position: number, name?: string) => { from: number; to: number; groups: { label: string; snippets: Snippet[] }[] } | null;
}

/** Whether the name at a place in a line is code, and not a word of the text or of a "string". */
function isCode(text: string, from: number, to: number, before: string): boolean {
  if ((before.slice(before.lastIndexOf('\n') + 1).match(/(?<!\\)"/g)?.length ?? 0) % 2) return false;
  if (text[from - 1] === '#' || text[to] === '(') return true;
  // An option's name, like the "size" of size: 11pt, isn't the function with that name.
  if (text[to] === ':') return false;
  return /^\.with\b/.test(text.slice(to)) || /^\s*#(let|show|set|if|for|context)\b[^[\]]*$/.test(text.slice(0, from)) || callAt(before) !== null;
}

/** Code with the editor's own colors. A rule taken out of its function is code from its first word. */
function colored(view: EditorView, code: string): HTMLElement {
  const pre = document.createElement('pre');
  const lead = /^(set|show)\b/.test(code) ? '#' : '';
  highlightCode(
    lead + code,
    typst.parser.parse(lead + code),
    { style: (tags) => highlightingFor(view.state, tags) },
    (text, classes) => {
      const shown = lead && !pre.childNodes.length ? text.slice(1) : text;
      pre.append(classes ? Object.assign(document.createElement('span'), { className: classes, textContent: shown }) : shown);
    },
    () => pre.append('\n'),
  );
  return pre;
}

const write = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, textContent: string) => Object.assign(document.createElement(tag), { textContent });

function snippet(view: EditorView, { code, where, goLabel, go, values }: Snippet): HTMLElement {
  const part = document.createElement('section');
  const head = part.appendChild(document.createElement('header'));
  const button = write('button', goLabel);
  button.type = 'button';
  button.addEventListener('click', go);
  head.append(write('small', where), button);
  part.append(colored(view, code));
  if (values?.length) part.append(write('small', values.join(', ')));
  return part;
}

/** The name in the code at a place, if it's one the help can tell about. */
function nameAt(view: EditorView, position: number, define: Explain['define']) {
  const line = view.state.doc.lineAt(position);
  // A dash is part of a Typst name.
  const before = /[\w-]*$/.exec(line.text.slice(0, position - line.from))![0];
  const after = /^[\w-]*/.exec(line.text.slice(position - line.from))![0];
  const name = before + after;
  const from = position - before.length;
  if (!name || !isCode(line.text, from - line.from, from - line.from + name.length, view.state.sliceDoc(0, from))) return null;
  const own = define(name);
  const known = FUNCTIONS.find((item) => item.name === name);
  return own || known ? { name, from, own, known } : null;
}

/** The closest rule for each piece, with the ones it overrides folded under it. */
function groupsOf(view: EditorView, groups: { label: string; snippets: Snippet[] }[]): HTMLElement[] {
  return groups.flatMap(({ label, snippets: [closest, ...rest] }) => {
    const parts = [write('h4', label), snippet(view, closest!)];
    if (rest.length) {
      const more = document.createElement('details');
      more.append(write('summary', `${rest.length} more, for what this one leaves out`), ...rest.map((item) => snippet(view, item)));
      parts.push(more);
    }
    return parts;
  });
}

/** What the name under the pointer does: the code that defines it, or what Typst's own function is for and what changes its look. */
const names = ({ define, styles }: Explain) =>
  hoverTooltip((view, position) => {
    const found = nameAt(view, position, define);
    if (!found) return null;
    const { name, from, own, known } = found;
    return {
      pos: from,
      end: from + name.length,
      above: true,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cv-help';
        if (own) dom.append(snippet(view, own));
        else {
          dom.append(write('p', known!.help));
          if (known!.options.length) dom.append(write('small', `Options: ${known!.options.join(', ')}`));
          dom.append(...groupsOf(view, styles(from, name)?.groups ?? []));
        }
        return { dom };
      },
    };
  }, { hideOnChange: true });

/** Resting on the words themselves takes longer to show something, since the pointer is often left there. */
const REST = 600;

/** What gives the words under the pointer their look. */
const looks = ({ define, styles }: Explain) =>
  hoverTooltip(
    (view, position) => {
      // Words that were just selected are about to be commented on or replaced.
      const { from, to, empty } = view.state.selection.main;
      if ((!empty && from <= position && position <= to) || nameAt(view, position, define)) return null;
      const found = styles(position);
      if (!found?.groups.length) return null;
      // Over the row the pointer is in, also when its line takes several or starts out of sight.
      const row = view.coordsAtPos(position);
      const { left } = view.contentDOM.getBoundingClientRect();
      const edge = Math.max(left, view.scrollDOM.getBoundingClientRect().left + (view.scrollDOM.querySelector<HTMLElement>('.cm-gutters')?.offsetWidth ?? 0));
      const start = row ? view.posAtCoords({ x: edge + 1, y: (row.top + row.bottom) / 2 }, false) : position;
      return {
        pos: Math.min(position, Math.max(found.from, start)),
        end: found.to,
        above: true,
        create: () => {
          const dom = document.createElement('div');
          dom.className = 'cv-help';
          dom.append(...groupsOf(view, found.groups));
          return { dom };
        },
      };
    },
    { hoverTime: REST, hideOnChange: true },
  );

/** Everything is asked each time, since a layout can change while a CV is open. */
export const typstEditing = (named: () => Named[], explain: Explain) => [typst, typstColors, autocompletion({ override: [complete(named)], icons: false }), names(explain), looks(explain)];
