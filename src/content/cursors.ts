/** The others' cursors and selections in the text, each in its own color with a name on it. */
import { StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';

export interface Cursor {
  /** The tab it's in. */
  tab: string;
  name: string;
  color: string;
  anchor: number;
  head: number;
  /** Goes up each time that person moves it, which shows the name again for a moment. */
  move: number;
}

export const setCursor = StateEffect.define<Cursor>({
  map: (cursor, changes) => ({ ...cursor, anchor: changes.mapPos(cursor.anchor), head: changes.mapPos(cursor.head) }),
});
/** Leaves only the cursors of these tabs. */
export const keepCursors = StateEffect.define<Set<string>>();

/** What's shown at someone's cursor. */
export function caretOf({ name, color }: Cursor): HTMLElement {
  const caret = document.createElement('span');
  caret.className = 'their-cursor';
  caret.style.setProperty('--who', color);
  caret.setAttribute('aria-hidden', 'true');
  const flag = caret.appendChild(document.createElement('span'));
  flag.textContent = name;
  // Zero-width, so the text around the caret doesn't move.
  caret.append('\u2060');
  return caret;
}

/** How the words someone selected look. */
export const selectedStyle = ({ color }: Cursor) => `background: color-mix(in srgb, ${color} 28%, transparent)`;

class Caret extends WidgetType {
  readonly cursor: Cursor;
  constructor(cursor: Cursor) {
    super();
    this.cursor = cursor;
  }
  override eq(other: Caret) {
    return other.cursor.tab === this.cursor.tab && other.cursor.move === this.cursor.move && other.cursor.name === this.cursor.name && other.cursor.color === this.cursor.color;
  }
  toDOM() {
    return caretOf(this.cursor);
  }
  override ignoreEvent() {
    return true;
  }
}

const field = StateField.define<Map<string, Cursor>>({
  create: () => new Map(),
  update(cursors, transaction) {
    let next = cursors;
    if (transaction.docChanged && cursors.size) {
      next = new Map([...cursors].map(([tab, cursor]) => [tab, { ...cursor, anchor: transaction.changes.mapPos(cursor.anchor), head: transaction.changes.mapPos(cursor.head) }]));
    }
    for (const effect of transaction.effects) {
      if (effect.is(setCursor)) next = new Map(next).set(effect.value.tab, effect.value);
      if (effect.is(keepCursors)) next = new Map([...next].filter(([tab]) => effect.value.has(tab)));
    }
    return next;
  },
  provide: (self) =>
    EditorView.decorations.from(self, (cursors) =>
      Decoration.set(
        [...cursors.values()].flatMap((cursor): Range<Decoration>[] => {
          const [from, to] = [Math.min(cursor.anchor, cursor.head), Math.max(cursor.anchor, cursor.head)];
          return [
            ...(from < to ? [Decoration.mark({ attributes: { style: selectedStyle(cursor) } }).range(from, to)] : []),
            Decoration.widget({ widget: new Caret(cursor), side: 1 }).range(cursor.head),
          ];
        }),
        true,
      ),
    ),
});

/** Where someone's cursor is now, for going there. */
export const cursorOf = (view: EditorView, tab: string) => view.state.field(field).get(tab)?.head;

export const cursors = field;
