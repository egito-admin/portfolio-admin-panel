/**
 * An email in the text editor as it will look: the lines on top are hidden, since they have fields of their own
 * (EmailText.tsx), and bold, links and the signature show as they are. The marks around them only show where the
 * cursor is, so they can be changed.
 */
import { EditorSelection, EditorState, Prec, RangeSetBuilder, StateField, Text, type ChangeSpec, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type Command, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { BULLET, emailOf, linesOf, piecesIn, type Piece } from './email.ts';

const bodyAt = (doc: Text) => emailOf(doc.toString())?.at ?? 0;

/** Where the body starts, and the lines above it as one hidden block. */
const head = StateField.define<{ at: number; hidden: DecorationSet }>({
  create: (state) => headOf(state),
  update: (value, transaction) => (transaction.docChanged ? headOf(transaction.state) : value),
  provide: (field) => [EditorView.decorations.from(field, ({ hidden }) => hidden), EditorView.atomicRanges.of((view) => view.state.field(field).hidden)],
});
function headOf(state: EditorState) {
  const at = bodyAt(state.doc);
  // A whole block of lines ends before the line break.
  return { at, hidden: at > 1 ? Decoration.set(Decoration.replace({ block: true }).range(0, at - 1)) : Decoration.none };
}

/** Nothing typed or deleted in the body reaches the lines on top, and neither does the cursor. What changes them on purpose says `filter: false`. */
const guard: Extension = [
  EditorState.changeFilter.of((transaction) => {
    const { at } = transaction.startState.field(head);
    return at > 0 ? [0, at] : true;
  }),
  EditorState.transactionFilter.of((transaction) => {
    if (!transaction.selection) return transaction;
    const at = bodyAt(transaction.newDoc);
    const selection = transaction.newSelection;
    if (selection.ranges.every(({ from }) => from >= at)) return transaction;
    return [transaction, { selection: EditorSelection.create(selection.ranges.map(({ anchor, head }) => EditorSelection.range(Math.max(anchor, at), Math.max(head, at))), selection.mainIndex), sequential: true }];
  }),
  EditorView.domEventHandlers({
    focus: (_event, view) => {
      const { at } = view.state.field(head);
      if (view.state.selection.main.from < at) view.dispatch({ selection: { anchor: at } });
    },
  }),
];

class Dot extends WidgetType {
  override eq() {
    return true;
  }
  toDOM() {
    const dot = document.createElement('span');
    dot.className = 'mail-dot';
    dot.textContent = '•';
    return dot;
  }
  override ignoreEvent() {
    return false;
  }
}
const DOT = Decoration.replace({ widget: new Dot() });
const MARK = Decoration.replace({});
const LINES = { bullet: Decoration.line({ class: 'mail-bullet' }), name: Decoration.line({ class: 'mail-name' }), reach: Decoration.line({ class: 'mail-reach' }) };
const LOOKS = { strong: Decoration.mark({ class: 'mail-strong' }), em: Decoration.mark({ class: 'mail-em' }), link: Decoration.mark({ class: 'mail-link' }) };

function draw(view: EditorView): DecorationSet {
  const { state } = view;
  const { at } = state.field(head);
  const isAt = (from: number, to: number) => view.hasFocus && state.selection.ranges.some((range) => range.from <= to && range.to >= from);
  const ranges: Range<Decoration>[] = [];
  const piece = ({ kind, from, to, start, end, inside }: Piece) => {
    ranges.push(LOOKS[kind].range(from, to));
    if (start > from && !isAt(from, to)) ranges.push(MARK.range(from, start), MARK.range(end, to));
    inside.forEach(piece);
  };
  let from = at;
  for (const { text, is } of linesOf(state.sliceDoc(at))) {
    if (is !== 'text' && is !== 'empty') ranges.push(LINES[is].range(from));
    if (is === 'bullet') {
      const { length } = BULLET.exec(text)![0];
      if (!isAt(from, from + length - 1)) ranges.push(DOT.range(from, from + length));
    }
    piecesIn(text, from).forEach(piece);
    from += text.length + 1;
  }
  const builder = new RangeSetBuilder<Decoration>();
  for (const range of ranges.sort((a, b) => a.from - b.from || a.value.startSide - b.value.startSide || b.to - a.to)) builder.add(range.from, range.to, range.value);
  return builder.finish();
}

const look = ViewPlugin.fromClass(
  class {
    drawn: DecorationSet;
    constructor(view: EditorView) {
      this.drawn = draw(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.focusChanged) this.drawn = draw(update.view);
    }
  },
  { decorations: (plugin) => plugin.drawn },
);

/** Puts a mark around what's selected, or takes it off. */
const around =
  (mark: string, words: string): Command =>
  (view) => {
    const { from, to } = view.state.selection.main;
    const chosen = view.state.sliceDoc(from, to);
    const isOn = view.state.sliceDoc(from - mark.length, from) === mark && view.state.sliceDoc(to, to + mark.length) === mark;
    if (isOn) view.dispatch({ changes: [{ from: from - mark.length, to: from }, { from: to, to: to + mark.length }], userEvent: 'input' });
    else if (chosen.length > 2 * mark.length && chosen.startsWith(mark) && chosen.endsWith(mark)) view.dispatch({ changes: { from, to, insert: chosen.slice(mark.length, -mark.length) }, selection: EditorSelection.range(from, to - 2 * mark.length), userEvent: 'input' });
    else view.dispatch({ changes: { from, to, insert: `${mark}${chosen || words}${mark}` }, selection: EditorSelection.range(from + mark.length, from + mark.length + (chosen || words).length), userEvent: 'input' });
    view.focus();
    return true;
  };
export const bold = around('**', 'bold text');
export const italic = around('*', 'italic text');

/** A link around what's selected, with its address ready to be typed over. */
export const link: Command = (view) => {
  const { from, to } = view.state.selection.main;
  const words = view.state.sliceDoc(from, to) || 'the words';
  const at = from + words.length + 3;
  view.dispatch({ changes: { from, to, insert: `[${words}](https://)` }, selection: EditorSelection.range(at, at + 'https://'.length), userEvent: 'input' });
  view.focus();
  return true;
};

/** Turns the lines of the selection into bullets, or back. */
export const bullets: Command = (view) => {
  const { doc, selection } = view.state;
  const [first, last] = [doc.lineAt(selection.main.from).number, doc.lineAt(selection.main.to).number];
  const lines = Array.from({ length: last - first + 1 }, (_, index) => doc.line(first + index));
  const isOn = lines.every(({ text }) => BULLET.test(text));
  const changes = lines.flatMap(({ from, text }): ChangeSpec[] => (isOn ? [{ from, to: from + BULLET.exec(text)![0].length }] : BULLET.test(text) ? [] : [{ from, insert: '- ' }]));
  view.dispatch({ changes, userEvent: 'input' });
  view.focus();
  return true;
};

/** A new line in a list is a bullet too, and an empty bullet ends the list. */
const nextBullet: Command = (view) => {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const mark = BULLET.exec(line.text)?.[0];
  if (!mark || from !== to || from < line.from + mark.length) return false;
  if (line.text.trim() === mark.trim()) view.dispatch({ changes: { from: line.from, to: line.to }, userEvent: 'input' });
  else view.dispatch({ changes: { from, insert: '\n- ' }, selection: { anchor: from + 3 }, scrollIntoView: true, userEvent: 'input' });
  return true;
};

export const emailLook: Extension = [
  head,
  guard,
  look,
  Prec.high(
    keymap.of([
      { key: 'Mod-b', run: bold },
      { key: 'Mod-i', run: italic },
      { key: 'Mod-k', run: link },
      { key: 'Enter', run: nextBullet },
    ]),
  ),
];
